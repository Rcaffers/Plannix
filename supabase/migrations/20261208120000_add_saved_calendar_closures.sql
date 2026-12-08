begin;
set local lock_timeout='5s';
-- An unexpected closure changes occupancy, not the already-published A/B pattern.
alter table public.plannix_schedule_versions add column phase_closures jsonb
 check(phase_closures is null or jsonb_typeof(phase_closures)='array');
create table private.plannix_calendar_requests(
 request_id uuid primary key,actor_id uuid not null,organisation_id uuid not null references public.plannix_organisations(id) on delete cascade,
 academic_year_id uuid not null references public.plannix_academic_years(id) on delete cascade,
 draft_id uuid not null, draft_revision bigint not null, timeline_id uuid not null,
 context_xid xid8 not null,result jsonb
);
alter table private.plannix_calendar_requests enable row level security;
revoke all on private.plannix_calendar_requests from public,anon,authenticated,service_role;
-- Only server-confirmed closure transfers can hide retained cancelled sources.
alter table public.plannix_lesson_exceptions
 add column closure_transfer_request_id uuid,
 add column closure_transfer_content_revision bigint,
 add constraint plannix_closure_transfer_pair check((closure_transfer_request_id is null)=(closure_transfer_content_revision is null)),
 add constraint plannix_closure_transfer_revision check(closure_transfer_content_revision>=0);
create table private.plannix_calendar_transfer_history(
 request_id uuid not null references private.plannix_calendar_requests(request_id) on delete cascade,
 occurrence_id uuid not null,organisation_id uuid not null references public.plannix_organisations(id) on delete cascade,
 timeline_id uuid not null,source boolean not null,before_lesson jsonb not null,after_payload jsonb not null,from_occurrence_id uuid,
 primary key(request_id,occurrence_id)
);
alter table private.plannix_calendar_transfer_history enable row level security;
revoke all on private.plannix_calendar_transfer_history from public,anon,authenticated,service_role;
create function private.plannix_calendar_context(tid uuid) returns boolean language sql stable set search_path='' as $$
 select exists(select 1 from private.plannix_calendar_requests where timeline_id=tid and actor_id=auth.uid() and context_xid=pg_current_xact_id() and result is null)
$$;
revoke all on function private.plannix_calendar_context(uuid) from public,anon,authenticated,service_role;
-- Only this owner-only transaction context may append an unexpected closure or
-- freeze the old phase calendar. Ordinary bundle and history guards stay intact.
do $patch$declare s text;p text;signature text;begin
 s:=pg_get_functiondef('private.plannix_schedule_guard()'::regprocedure);
 p:=replace(s,'d:=private.plannix_schedule_london_date(clock_timestamp());',$body$
 d:=private.plannix_schedule_london_date(clock_timestamp());
 if TG_TABLE_NAME='plannix_lesson_exceptions' then
  if (TG_OP='INSERT' and new.closure_transfer_request_id is not null) or (TG_OP='UPDATE' and (new.closure_transfer_request_id,new.closure_transfer_content_revision) is distinct from (old.closure_transfer_request_id,old.closure_transfer_content_revision)) then
   if not private.plannix_calendar_context(tid) or not new.cancelled
    or new.closure_transfer_content_revision is distinct from (select revision from public.plannix_lesson_content_revisions where occurrence_id=new.occurrence_id)
    or not exists(select 1 from private.plannix_calendar_requests r join private.plannix_calendar_transfer_history h on h.request_id=r.request_id
      where r.request_id=new.closure_transfer_request_id and r.timeline_id=tid and r.actor_id=auth.uid() and r.context_xid=pg_current_xact_id() and r.result is null and h.source and h.occurrence_id=new.occurrence_id)
   then raise exception using errcode='42501',message='CALENDAR_TRANSFER_MARKER_PROTECTED';end if;
  end if;
 end if;
 if private.plannix_calendar_context(tid) then
  if TG_TABLE_NAME='plannix_schedule_versions' and TG_OP='UPDATE' then
   if old.sealed and new.sealed and old.phase_closures is null and new.phase_closures is not null
    and (to_jsonb(new)-'phase_closures')=(to_jsonb(old)-'phase_closures')
    and new.phase_closures=coalesce((select jsonb_agg(jsonb_build_object('start',start_date,'end',end_date) order by id) from public.plannix_schedule_closures where version_id=old.id),'[]'::jsonb) then return new;end if;
  end if;
  if TG_TABLE_NAME='plannix_schedule_closures' and TG_OP='INSERT' then
   if new.start_date>=d and exists(select 1 from private.plannix_calendar_requests r
    join private.plannix_schedule_draft_revisions dr on (dr.draft_id,dr.revision)=(r.draft_id,r.draft_revision)
    cross join jsonb_array_elements(dr.document->'closures') c
    join public.plannix_schedule_versions v on v.id=new.version_id and v.timeline_id=tid and v.sealed
    join public.plannix_schedule_timelines t on t.id=tid
    where r.timeline_id=tid and r.actor_id=auth.uid() and r.context_xid=pg_current_xact_id() and r.result is null
    and new.start_date=greatest((c->>'start')::date,v.effective_from)
    and new.end_date=least((c->>'end')::date,t.horizon_end,coalesce((select min(effective_from)-1 from public.plannix_schedule_versions where timeline_id=tid and sealed and effective_from>v.effective_from),t.horizon_end))
    and new.label=c->>'label' and new.holiday_type=c->>'holidayType' and new.organisation_id=t.organisation_id) then return new;end if;
  end if;
 end if;
$body$);
 if p=s then raise exception 'Calendar guard patch mismatch';end if;execute p;
 -- Patch only phase predicates. Display, closure labels, worker eligibility and
 -- occupancy continue to use the actual applied closures.
 foreach signature in array array['private.plannix_p33_week_code(uuid,date,date,jsonb)','private.plannix_schedule_week_code(uuid,date)','public.plannix_read_lesson_week(uuid,date,uuid)','private.plannix_p35_read_lesson_week(uuid,uuid,date,uuid)'] loop
  s:=pg_get_functiondef(signature::regprocedure);p:=s;
  p:=replace(p,'select 1 from public.plannix_schedule_closures c where c.version_id=v.id and w.monday+d between c.start_date and c.end_date',
   'select 1 from jsonb_array_elements(coalesce(v.phase_closures,(select jsonb_agg(jsonb_build_object(''start'',start_date,''end'',end_date)) from public.plannix_schedule_closures where version_id=v.id),''[]''::jsonb)) c where w.monday+d between (c->>''start'')::date and (c->>''end'')::date');
  p:=replace(p,'select 1 from public.plannix_schedule_closures c where c.version_id=v.id and w::date+d between c.start_date and c.end_date',
   'select 1 from jsonb_array_elements(coalesce(v.phase_closures,(select jsonb_agg(jsonb_build_object(''start'',start_date,''end'',end_date)) from public.plannix_schedule_closures where version_id=v.id),''[]''::jsonb)) c where w::date+d between (c->>''start'')::date and (c->>''end'')::date');
  p:=replace(p,'select 1 from public.plannix_schedule_closures c where c.version_id=owned.id and monday+d between c.start_date and c.end_date',
   'select 1 from jsonb_array_elements(coalesce(owned.phase_closures,(select jsonb_agg(jsonb_build_object(''start'',start_date,''end'',end_date)) from public.plannix_schedule_closures where version_id=owned.id),''[]''::jsonb)) c where monday+d between (c->>''start'')::date and (c->>''end'')::date');
  if p=s then raise exception 'Calendar phase patch mismatch: %',signature;end if;
  if signature in ('public.plannix_read_lesson_week(uuid,date,uuid)','private.plannix_p35_read_lesson_week(uuid,uuid,date,uuid)') then
   if position($needle$'planExists',n.occurrence_id is not null$needle$ in p)=0 then raise exception 'Calendar reader marker patch mismatch';end if;
   p:=replace(p,$needle$'planExists',n.occurrence_id is not null$needle$,
    $replacement$'closureTransferRequestId',x.closure_transfer_request_id,'closureTransferContentRevision',x.closure_transfer_content_revision,'closurePlanningTransferred',coalesce(x.cancelled and x.closure_transfer_request_id is not null and x.closure_transfer_content_revision=c.revision,false),'planExists',n.occurrence_id is not null$replacement$);
  end if;
  execute p;
 end loop;
end$patch$;

-- The saved revision is the sole input. Never publishes draft periods, lines,
-- rooms or labels. Each segment belongs to the version effective on its date.
create function private.plannix_calendar_additions(did uuid,rev bigint)
returns table(version_id uuid,timeline_id uuid,organisation_id uuid,start_date date,end_date date,label text,holiday_type text)
language sql stable set search_path='' as $$
 select v.id,t.id,t.organisation_id,s.lo,s.hi,c->>'label',c->>'holidayType'
 from private.plannix_schedule_drafts d join private.plannix_schedule_draft_revisions r on (r.draft_id,r.revision)=(d.id,rev)
 join public.plannix_schedule_timelines t on t.id=d.timeline_id
 join public.plannix_schedule_versions v on v.timeline_id=t.id and v.sealed
 cross join jsonb_array_elements(r.document->'closures')c
 cross join lateral(select greatest((c->>'start')::date,v.effective_from) lo,
 least((c->>'end')::date,t.horizon_end,coalesce((select min(effective_from)-1 from public.plannix_schedule_versions where timeline_id=t.id and sealed and effective_from>v.effective_from),t.horizon_end)) hi)s
 where d.id=did and s.lo<=s.hi and exists(select 1 from generate_series(s.lo::timestamp,s.hi::timestamp,interval '1 day')day
 where not exists(select 1 from public.plannix_schedule_closures old where old.version_id=v.id and day::date between old.start_date and old.end_date and old.label=c->>'label' and old.holiday_type=c->>'holidayType'))
$$;
revoke all on function private.plannix_calendar_additions(uuid,bigint) from public,anon,authenticated,service_role;
-- Build the entire stable FIFO cascade before writing anything. One continuous
-- wave has the same eight-calendar-week bound as an existing single push.
create function private.plannix_calendar_transfer_plan(tid uuid,added jsonb) returns jsonb
language plpgsql stable set search_path='' as $$
declare cls uuid;l private.plannix_edit_lessons;changes jsonb:='[]';queue jsonb;packet jsonb;payload jsonb;closing boolean;wave_end date;horizon date;sources integer:=0;transferred integer:=0;begin
 select horizon_end into strict horizon from public.plannix_schedule_timelines where id=tid;
 for cls in select distinct q.class_id from private.plannix_edit_lessons q where q.timeline_id=tid and not q.superseded and not q.cancelled
  and exists(select 1 from jsonb_array_elements(added)a where a->>'holiday_type'='school' and q.lesson_date between (a->>'start_date')::date and (a->>'end_date')::date) order by q.class_id loop
  queue:='[]';wave_end:=null;
  for l in select * from private.plannix_edit_lessons q where q.timeline_id=tid and q.class_id=cls and not q.superseded and q.lesson_date>=private.plannix_p2_london_today() order by q.lesson_date,q.start_time,q.id loop
   if jsonb_array_length(queue)>0 and l.lesson_date>=wave_end then raise exception using errcode='23514',message='CALENDAR_TRANSFER_EIGHT_WEEKS';end if;
   closing:=not l.cancelled and exists(select 1 from jsonb_array_elements(added)a where a->>'holiday_type'='school' and l.lesson_date between (a->>'start_date')::date and (a->>'end_date')::date);
   payload:=private.plannix_edit_payload(l);
   if closing then
    sources:=sources+1;
    if private.plannix_edit_populated(l) then
     if jsonb_array_length(queue)=0 then wave_end:=l.lesson_date-(extract(isodow from l.lesson_date)::integer-1)+56;end if;
     queue:=queue||jsonb_build_array(jsonb_build_object('id',l.id,'payload',payload));transferred:=transferred+1;
    end if;
    changes:=changes||jsonb_build_array(jsonb_build_object('id',l.id,'source',true,'before',to_jsonb(l),'write',private.plannix_edit_populated(l),
      'payload',case when private.plannix_edit_populated(l) then jsonb_build_object('title','','notes','','resources','[]'::jsonb,'planExists',l.plan_exists) else payload end));
   elsif not l.cancelled and jsonb_array_length(queue)>0 and not exists(select 1 from jsonb_array_elements(added)a where l.lesson_date between (a->>'start_date')::date and (a->>'end_date')::date) and not exists(
     select 1 from public.plannix_schedule_versions v join public.plannix_schedule_closures c on c.version_id=v.id
     where v.id=(select id from public.plannix_schedule_versions where timeline_id=tid and sealed and effective_from<=l.lesson_date order by effective_from desc limit 1)
     and l.lesson_date between c.start_date and c.end_date) then
    if private.plannix_edit_populated(l) then queue:=queue||jsonb_build_array(jsonb_build_object('id',l.id,'payload',payload));end if;
    packet:=queue->0;queue:=queue-0;
    changes:=changes||jsonb_build_array(jsonb_build_object('id',l.id,'source',false,'before',to_jsonb(l),'write',true,'from',packet->'id','payload',packet->'payload'));
    if jsonb_array_length(queue)=0 then wave_end:=null;end if;
   end if;
  end loop;
  if jsonb_array_length(queue)>0 then raise exception using errcode='23514',message=case when horizon<wave_end then 'CALENDAR_TRANSFER_YEAR_END' else 'CALENDAR_TRANSFER_EIGHT_WEEKS' end;end if;
 end loop;
 return jsonb_build_object('changes',changes,'sourceCount',sources,'transferredPlanCount',transferred,'destinationCount',(select count(*) from jsonb_array_elements(changes)c where not (c->>'source')::boolean));
end$$;
-- New destination associations retain URL/label and sparse display order.
-- Old associations are soft-removed; original snapshots stay private for recovery.
create function private.plannix_calendar_write_payload(oid uuid,payload jsonb) returns void
language plpgsql set search_path='' as $$declare o public.plannix_lesson_occurrences;r jsonb;begin
 select * into strict o from public.plannix_lesson_occurrences where id=oid;
 if coalesce((payload->>'planExists')::boolean,false) or payload->>'title'<>'' or payload->>'notes'<>'' or exists(select 1 from public.plannix_lesson_plans where occurrence_id=oid) then perform private.plannix_edit_write_plan(oid,payload);end if;
 update public.plannix_lesson_resources set removed=true,revision=revision+1 where occurrence_id=oid and not removed;
 for r in select value from jsonb_array_elements(payload->'resources') loop
  insert into public.plannix_lesson_resources(occurrence_id,timeline_id,organisation_id,url,label,sort_order) values(oid,o.timeline_id,o.organisation_id,r->>'url',r->>'label',(r->>'order')::integer);
 end loop;
end$$;
revoke all on function private.plannix_calendar_transfer_plan(uuid,jsonb),private.plannix_calendar_write_payload(uuid,jsonb) from public,anon,authenticated,service_role;

create function public.plannix_apply_saved_calendar(target_year uuid,draft_id uuid,expected_revision bigint,request_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
<<apply_calendar>>
declare org uuid;dr private.plannix_schedule_drafts;prior private.plannix_calendar_requests;added jsonb;affected uuid[];receipt jsonb;transfer jsonb;change jsonb;begin
 org:=private.plannix_p2_authorize(target_year);perform private.plannix_p2_lock(org);
 if request_id is null or expected_revision is null or expected_revision<0 then raise exception using errcode='22023',message='CALENDAR_REQUEST_INVALID';end if;
 select * into prior from private.plannix_calendar_requests r where r.request_id=plannix_apply_saved_calendar.request_id;
 if found then
  if (prior.actor_id,prior.organisation_id,prior.academic_year_id,prior.draft_id,prior.draft_revision) is distinct from (auth.uid(),org,target_year,plannix_apply_saved_calendar.draft_id,expected_revision) then raise exception using errcode='42501',message='CALENDAR_REQUEST_SCOPE';end if;
  if prior.result is null then raise exception using errcode='55000',message='CALENDAR_REQUEST_UNCONFIRMED';end if;return prior.result;
 end if;
 perform 1 from public.plannix_academic_years where id=target_year for update;
 select * into dr from private.plannix_schedule_drafts d where d.id=plannix_apply_saved_calendar.draft_id and d.academic_year_id=target_year and d.organisation_id=org for update;
 if not found then raise exception using errcode='42501',message='CALENDAR_DRAFT_SCOPE';end if;
 if exists(select 1 from public.plannix_schedule_selection where academic_year_id=target_year and timeline_id is distinct from dr.timeline_id) then raise exception using errcode='23514',message='CALENDAR_SELECTED_TIMELINE_REQUIRED';end if;
 if dr.revision<>expected_revision then raise exception using errcode='40001',message='CALENDAR_DRAFT_CHANGED';end if;
 perform 1 from public.plannix_schedule_timelines where id=dr.timeline_id for update;
 select coalesce(jsonb_agg(to_jsonb(a)),'[]'::jsonb) into added from private.plannix_calendar_additions(dr.id,dr.revision)a;
 if exists(select 1 from jsonb_array_elements(added)a where (a->>'start_date')::date<private.plannix_p2_london_today()) then raise exception using errcode='23514',message='CALENDAR_PAST_CHANGE';end if;
 -- Lock the identities to be cancelled before changing either calendar or occupancy.
 perform 1 from public.plannix_lesson_occurrences where timeline_id=dr.timeline_id order by id for update;
 select coalesce(array_agg(l.id order by l.id),'{}'::uuid[]) into affected from private.plannix_edit_lessons l
 where l.timeline_id=dr.timeline_id and not l.superseded and not l.cancelled and exists(select 1 from jsonb_array_elements(added)a where l.lesson_date between (a->>'start_date')::date and (a->>'end_date')::date);
 transfer:=private.plannix_calendar_transfer_plan(dr.timeline_id,added);
 insert into private.plannix_calendar_requests values(request_id,auth.uid(),org,target_year,dr.id,dr.revision,dr.timeline_id,pg_current_xact_id(),null);
 for change in select value from jsonb_array_elements(transfer->'changes') loop
  insert into private.plannix_calendar_transfer_history values(request_id,(change->>'id')::uuid,org,dr.timeline_id,(change->>'source')::boolean,change->'before',change->'payload',(change->>'from')::uuid);
 end loop;
 update public.plannix_schedule_versions v set phase_closures=coalesce((select jsonb_agg(jsonb_build_object('start',start_date,'end',end_date) order by id) from public.plannix_schedule_closures where version_id=v.id),'[]'::jsonb)
 where v.timeline_id=dr.timeline_id and v.sealed and v.phase_closures is null and jsonb_array_length(added)>0;
 -- Cancel first: moved lessons retain every destination/room field and are
 -- validated while that destination is still open. The precomputed transfer
 -- then moves complete planning bundles before closure rows become visible.
 insert into public.plannix_lesson_exceptions(occurrence_id,timeline_id,organisation_id,cancelled,date_override,start_time,end_time,period_label,target_version_id,target_period_id)
 select o.id,o.timeline_id,o.organisation_id,true,x.date_override,x.start_time,x.end_time,x.period_label,x.target_version_id,x.target_period_id
 from public.plannix_lesson_occurrences o left join public.plannix_lesson_exceptions x on x.occurrence_id=o.id where o.id=any(affected)
 on conflict(occurrence_id) do update set cancelled=true,revision=plannix_lesson_exceptions.revision+1;
 for change in select value from jsonb_array_elements(transfer->'changes') loop
  if (change->>'write')::boolean then perform private.plannix_calendar_write_payload((change->>'id')::uuid,change->'payload');end if;
 end loop;
 update public.plannix_lesson_exceptions x set closure_transfer_request_id=request_id,
  closure_transfer_content_revision=(select revision from public.plannix_lesson_content_revisions where occurrence_id=x.occurrence_id),revision=x.revision+1
 where x.occurrence_id=any(affected) and exists(select 1 from private.plannix_calendar_transfer_history h where h.request_id=plannix_apply_saved_calendar.request_id and h.occurrence_id=x.occurrence_id and h.source);
 insert into public.plannix_schedule_closures(version_id,timeline_id,organisation_id,start_date,end_date,label,holiday_type)
 select (a->>'version_id')::uuid,(a->>'timeline_id')::uuid,(a->>'organisation_id')::uuid,(a->>'start_date')::date,(a->>'end_date')::date,a->>'label',a->>'holiday_type' from jsonb_array_elements(added)a;
 if jsonb_array_length(added)>0 then update public.plannix_schedule_timelines set revision=revision+1 where id=dr.timeline_id;end if;
 set constraints private.plannix_lesson_occupancy_no_overlap immediate;
 set constraints private.plannix_lesson_occupancy_no_overlap deferred;
 receipt:=jsonb_build_object('state','committed','academicYearId',target_year,'draftId',dr.id,'draftRevision',dr.revision,'timelineId',dr.timeline_id,'requestId',request_id,'closureCount',jsonb_array_length(added),'cancelledLessonCount',cardinality(affected),'goLiveUnchanged',true,'transferredPlanCount',(transfer->>'transferredPlanCount')::integer,'shiftedLessonCount',(transfer->>'destinationCount')::integer,'transferComplete',true);
 update private.plannix_calendar_requests r set result=receipt where r.request_id=plannix_apply_saved_calendar.request_id;
 return receipt;
end$$;
create function public.plannix_saved_calendar_status(target_year uuid,request_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare org uuid;r jsonb;begin
 org:=private.plannix_p2_authorize(target_year);
 select result into r from private.plannix_calendar_requests q where q.academic_year_id=target_year and q.organisation_id=org and q.actor_id=auth.uid() and q.request_id=plannix_saved_calendar_status.request_id;
 return coalesce(r,jsonb_build_object('state','not_confirmed','academicYearId',target_year,'requestId',request_id));
end$$;
create function public.plannix_saved_calendar_state(target_year uuid,draft_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare org uuid;d private.plannix_schedule_drafts;begin
 org:=private.plannix_p2_authorize(target_year);
 select * into d from private.plannix_schedule_drafts x where x.id=plannix_saved_calendar_state.draft_id and x.academic_year_id=target_year and x.organisation_id=org;
 if not found then raise exception using errcode='42501',message='CALENDAR_DRAFT_SCOPE';end if;
 return jsonb_build_object('academicYearId',target_year,'draftId',d.id,'draftRevision',d.revision,
 'published',exists(select 1 from public.plannix_schedule_versions where timeline_id=d.timeline_id and sealed),
 'unappliedCount',(select count(*) from private.plannix_calendar_additions(d.id,d.revision)));
end$$;
create function public.plannix_closure_plan_history(target_year uuid,target_occurrence uuid,target_request uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$declare org uuid;r jsonb;begin
 org:=private.plannix_p2_authorize(target_year);
 select jsonb_build_object('academicYearId',target_year,'occurrenceId',h.occurrence_id,'requestId',h.request_id,
  'original',h.before_lesson,'transferred',true) into r
 from private.plannix_calendar_transfer_history h join private.plannix_calendar_requests q on q.request_id=h.request_id
 where q.academic_year_id=target_year and q.organisation_id=org and q.actor_id=auth.uid() and q.result is not null
 and h.request_id=target_request and h.occurrence_id=target_occurrence and h.source;
 if r is null then raise exception using errcode='42501',message='CALENDAR_HISTORY_SCOPE';end if;
 return r;
end$$;
revoke all on function public.plannix_closure_plan_history(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.plannix_closure_plan_history(uuid,uuid,uuid) to authenticated;
revoke all on function public.plannix_saved_calendar_state(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.plannix_saved_calendar_state(uuid,uuid) to authenticated;
revoke all on function public.plannix_apply_saved_calendar(uuid,uuid,bigint,uuid),public.plannix_saved_calendar_status(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.plannix_apply_saved_calendar(uuid,uuid,bigint,uuid),public.plannix_saved_calendar_status(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
