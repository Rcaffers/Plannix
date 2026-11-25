begin;
create extension if not exists btree_gist with schema extensions;
alter table public.plannix_lesson_exceptions add column target_version_id uuid,add column target_period_id uuid,
 add constraint plannix_exception_target_pair check((target_version_id is null)=(target_period_id is null)),
 add constraint plannix_exception_target_version foreign key(target_version_id,timeline_id,organisation_id) references public.plannix_schedule_versions(id,timeline_id,organisation_id) on delete cascade,
 add constraint plannix_exception_target_period foreign key(target_version_id,target_period_id) references public.plannix_schedule_periods(version_id,id) on delete cascade;
create table public.plannix_lesson_content_revisions(
 occurrence_id uuid primary key,timeline_id uuid not null,organisation_id uuid not null,revision bigint not null default 0 check(revision>=0),
 foreign key(occurrence_id,timeline_id,organisation_id) references public.plannix_lesson_occurrences(id,timeline_id,organisation_id) on delete cascade);
alter table public.plannix_lesson_content_revisions enable row level security;
revoke all on public.plannix_lesson_content_revisions from public,anon,authenticated,service_role;
grant select on public.plannix_lesson_content_revisions to authenticated;
create policy lesson_content_read on public.plannix_lesson_content_revisions for select to authenticated using(exists(select 1 from public.plannix_lesson_occurrences o where o.id=occurrence_id and o.organisation_id=plannix_lesson_content_revisions.organisation_id));
create table private.plannix_lesson_occupancy(
 occurrence_id uuid primary key,timeline_id uuid not null,organisation_id uuid not null,span tsrange not null,
 foreign key(occurrence_id,timeline_id,organisation_id) references public.plannix_lesson_occurrences(id,timeline_id,organisation_id) on delete cascade,
 constraint plannix_lesson_occupancy_no_overlap exclude using gist(timeline_id extensions.gist_uuid_ops with =,span with &&) deferrable initially deferred);
create table private.plannix_lesson_edit_previews(
 id uuid primary key,organisation_id uuid not null references public.plannix_organisations(id) on delete cascade,academic_year_id uuid not null,
 timeline_id uuid not null,actor_id uuid not null,command jsonb not null,snapshot jsonb not null,candidate_hash text not null,
 expires_at timestamptz not null default clock_timestamp()+interval '15 minutes',consumed_by uuid,
 foreign key(academic_year_id,organisation_id) references public.plannix_academic_years(id,organisation_id) on delete cascade,
 foreign key(timeline_id,organisation_id,academic_year_id) references public.plannix_schedule_timelines(id,organisation_id,academic_year_id) on delete cascade);
alter table private.plannix_lesson_occupancy enable row level security;
alter table private.plannix_lesson_edit_previews enable row level security;
revoke all on private.plannix_lesson_occupancy,private.plannix_lesson_edit_previews from public,anon,authenticated,service_role;
alter table private.plannix_schedule_requests drop constraint plannix_schedule_requests_action_check;
alter table private.plannix_schedule_requests add constraint plannix_schedule_requests_action_check check(action in ('prepare','activate','publish','lesson_edit'));

-- A dated exception protects the actual resolved lesson date. A nominal slot moved
-- away before it occurred is not a completed lesson; its immutable baseline is retained.
do $$declare s text;p text;begin
 s:=pg_get_functiondef('private.plannix_schedule_guard()'::regprocedure);
 p:=replace(s,'if old_date<d or new_date<d or coalesce(new.date_override,old_date)<d','if new_date<d or coalesce(new.date_override,old_date)<d');
 if p=s then raise exception 'P2E resolved-date guard patch mismatch';end if;execute p;
end$$;
create function private.plannix_edit_content_guard() returns trigger language plpgsql set search_path='' as $$begin
 if TG_OP='TRUNCATE' then raise exception using errcode='23514',message='P1_TRUNCATE_DISABLED';end if;
 if TG_OP='DELETE' then
  if not exists(select 1 from public.plannix_organisations where id=old.organisation_id) then return old;end if;
  raise exception using errcode='23514',message='P1_HISTORY_DELETE_REQUIRES_ORGANISATION_ERASURE';
 end if;
 if TG_OP='UPDATE' and ((new.occurrence_id,new.timeline_id,new.organisation_id) is distinct from (old.occurrence_id,old.timeline_id,old.organisation_id) or new.revision<>old.revision+1) then raise exception using errcode='40001',message='P2E_CONTENT_REVISION';end if;
 return new;
end$$;
create trigger content_revision_guard before insert or update or delete on public.plannix_lesson_content_revisions for each row execute function private.plannix_edit_content_guard();
create trigger content_no_truncate before truncate on public.plannix_lesson_content_revisions for each statement execute function private.plannix_edit_content_guard();

-- This private view is not a second writable schedule: every value derives from baseline + exception.
create view private.plannix_edit_lessons as
 select o.id,o.timeline_id,o.organisation_id,o.class_id,o.base_date,o.version_id baseline_version,o.period_id baseline_period,o.revision occurrence_revision,o.superseded,
 coalesce(x.date_override,o.base_date) lesson_date,coalesce(x.start_time,p.start_time) start_time,coalesce(x.end_time,p.end_time) end_time,
 coalesce(x.target_version_id,o.version_id) period_version,coalesce(x.target_period_id,o.period_id) period_id,coalesce(x.period_label,p.label) period_label,
 coalesce(x.cancelled,false) cancelled,x.revision exception_revision,c.revision content_revision,n.occurrence_id is not null plan_exists,
 coalesce(n.title,'') title,coalesce(n.notes,'') notes,
 case when x.room_overridden then x.room_id else l.room_id end room_id,case when x.room_overridden then x.room_name else l.room_name end room_name,
 coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'url',r.url,'label',r.label,'order',r.sort_order,'revision',r.revision) order by r.sort_order,r.id) from public.plannix_lesson_resources r where r.occurrence_id=o.id and not r.removed),'[]'::jsonb) resources
 from public.plannix_lesson_occurrences o join public.plannix_schedule_periods p on (p.version_id,p.id)=(o.version_id,o.period_id)
 join public.plannix_schedule_lines l on (l.version_id,l.series_id)=(o.version_id,o.series_id)
 left join public.plannix_lesson_exceptions x on x.occurrence_id=o.id left join public.plannix_lesson_plans n on n.occurrence_id=o.id
 left join public.plannix_lesson_content_revisions c on c.occurrence_id=o.id;
revoke all on private.plannix_edit_lessons from public,anon,authenticated,service_role;
create function private.plannix_edit_sync() returns trigger language plpgsql security definer set search_path='' as $$declare oid uuid;v record;begin
 if TG_TABLE_NAME='plannix_lesson_occurrences' then oid:=new.id;else oid:=new.occurrence_id;end if;
 select * into v from private.plannix_edit_lessons where id=oid;
 if not found then return new;end if;
 insert into public.plannix_lesson_content_revisions(occurrence_id,timeline_id,organisation_id) values(v.id,v.timeline_id,v.organisation_id) on conflict do nothing;
 if v.superseded or v.cancelled then delete from private.plannix_lesson_occupancy where occurrence_id=oid;
 else
  insert into private.plannix_lesson_occupancy values(v.id,v.timeline_id,v.organisation_id,tsrange(v.lesson_date+v.start_time,v.lesson_date+v.end_time,'[)'))
  on conflict(occurrence_id) do update set span=excluded.span;
 end if;
 return new;
end$$;
create trigger edit_occupancy after insert or update on public.plannix_lesson_occurrences for each row execute function private.plannix_edit_sync();
create trigger edit_occupancy after insert or update on public.plannix_lesson_exceptions for each row execute function private.plannix_edit_sync();
create function private.plannix_edit_content_changed() returns trigger language plpgsql security definer set search_path='' as $$begin
 update public.plannix_lesson_content_revisions set revision=revision+1 where occurrence_id=new.occurrence_id;
 if not found then raise exception using errcode='55000',message='P2E_CONTENT_STATE_UNAVAILABLE';end if;
 return new;
end$$;
create trigger edit_content after insert or update on public.plannix_lesson_plans for each row execute function private.plannix_edit_content_changed();
create trigger edit_content after insert or update on public.plannix_lesson_resources for each row execute function private.plannix_edit_content_changed();
-- Add derived bookkeeping for any existing NEW-model preview occurrences only. No legacy row is read or modified.
insert into public.plannix_lesson_content_revisions(occurrence_id,timeline_id,organisation_id) select id,timeline_id,organisation_id from public.plannix_lesson_occurrences;
insert into private.plannix_lesson_occupancy select id,timeline_id,organisation_id,tsrange(lesson_date+start_time,lesson_date+end_time,'[)') from private.plannix_edit_lessons where not superseded and not cancelled;
set constraints private.plannix_lesson_occupancy_no_overlap immediate;
set constraints private.plannix_lesson_occupancy_no_overlap deferred;

create function private.plannix_edit_target_guard() returns trigger language plpgsql set search_path='' as $$declare p public.plannix_schedule_periods;v public.plannix_schedule_versions;begin
 if new.target_version_id is not null then
  select * into v from public.plannix_schedule_versions where id=new.target_version_id and timeline_id=new.timeline_id and organisation_id=new.organisation_id;
  select * into p from public.plannix_schedule_periods where version_id=new.target_version_id and id=new.target_period_id;
  if v.id is null or not v.sealed or p.id is null or p.period_type<>'teaching' or not p.is_enabled or not p.is_visible or new.date_override is null
   or new.start_time is distinct from p.start_time or new.end_time is distinct from p.end_time or new.period_label is distinct from p.label
   or v.id is distinct from (select id from public.plannix_schedule_versions where timeline_id=new.timeline_id and sealed and effective_from<=new.date_override order by effective_from desc limit 1)
   or extract(isodow from new.date_override)>5
   or exists(select 1 from public.plannix_schedule_closures where version_id=v.id and new.date_override between start_date and end_date) then raise exception using errcode='23514',message='P2E_DESTINATION_PERIOD';end if;
 end if;
 return new;
end$$;
create trigger edit_target_guard before insert or update on public.plannix_lesson_exceptions for each row execute function private.plannix_edit_target_guard();

create function private.plannix_edit_expected(v private.plannix_edit_lessons) returns jsonb language sql immutable set search_path='' as $$
 select jsonb_build_object('occurrenceRevision',v.occurrence_revision,'exceptionRevision',v.exception_revision,'contentRevision',v.content_revision)
$$;
create function private.plannix_edit_keys(doc jsonb,allowed text[]) returns boolean language sql immutable set search_path='' as $$select coalesce(jsonb_typeof(doc)='object' and not exists(select 1 from jsonb_object_keys(case when jsonb_typeof(doc)='object' then doc else '{}'::jsonb end) k where not k=any(allowed)),false)$$;
create function private.plannix_edit_target(tid uuid,day date,ver uuid,period uuid) returns jsonb language plpgsql stable set search_path='' as $$declare p public.plannix_schedule_periods;v public.plannix_schedule_versions;begin
 select * into v from public.plannix_schedule_versions where timeline_id=tid and sealed and effective_from<=day order by effective_from desc limit 1;
 select * into p from public.plannix_schedule_periods where version_id=ver and id=period;
 if day is null or v.id is distinct from ver or p.id is null or p.period_type<>'teaching' or not p.is_enabled or not p.is_visible or extract(isodow from day)>5
 or not exists(select 1 from public.plannix_schedule_timelines where id=tid and day between horizon_start and horizon_end)
 or exists(select 1 from public.plannix_schedule_closures where version_id=ver and day between start_date and end_date) then raise exception using errcode='23514',message='P2E_DESTINATION_PERIOD';end if;
 return jsonb_build_object('date',day,'versionId',ver,'periodId',period,'startTime',p.start_time,'endTime',p.end_time,'label',p.label);
end$$;
create function private.plannix_edit_payload(v private.plannix_edit_lessons) returns jsonb language sql immutable set search_path='' as $$select jsonb_build_object('title',v.title,'notes',v.notes,'resources',v.resources,'planExists',v.plan_exists)$$;
-- Match ECMAScript String.trim emptiness (legacy helpers), without trimming saved text.
create function private.plannix_edit_text_populated(value text) returns boolean language sql immutable set search_path='' as $$
 select translate(coalesce(value,''),U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF','')<>''
$$;
create function private.plannix_edit_populated(v private.plannix_edit_lessons) returns boolean language sql immutable set search_path='' as $$select private.plannix_edit_text_populated(v.title) or private.plannix_edit_text_populated(v.notes) or jsonb_array_length(v.resources)>0$$;
create function private.plannix_edit_build(yr uuid,tid uuid,cmd jsonb) returns jsonb language plpgsql set search_path='' as $$
declare t public.plannix_schedule_timelines;v private.plannix_edit_lessons;w private.plannix_edit_lessons;r private.plannix_edit_lessons;
 action text;today date;sel bigint;rows jsonb:='[]';changes jsonb:='[]';chain uuid[]:='{}';payloads jsonb[]:='{}';i integer;stop_at integer:=-1;target jsonb;other_target jsonb;snapshot jsonb;res jsonb;room record;room_snapshot jsonb:='null';reason text;begin
 select * into t from public.plannix_schedule_timelines where id=tid and academic_year_id=yr;
 if not found then raise exception using errcode='42501',message='P2E_TIMELINE_SCOPE';end if;
 if not private.plannix_edit_keys(cmd,array['action','occurrenceId','expected','expectedTimelineRevision','expectedSelectionRevision','plan','resources','roomId','date','periodVersionId','periodId','otherId','otherExpected'])
 or not(cmd ?& array['action','occurrenceId','expected','expectedTimelineRevision','expectedSelectionRevision']) then raise exception using errcode='22023',message='P2E_COMMAND';end if;
 action:=cmd->>'action';today:=private.plannix_schedule_london_date(clock_timestamp());
 if action is null or action not in ('content','room','cancel','move','swap','push','pull') then raise exception using errcode='22023',message='P2E_ACTION';end if;
 -- No cross-action fields can accidentally turn a planning save into a placement change.
 if exists(select 1 from jsonb_object_keys(cmd) k where not k=any(array['action','occurrenceId','expected','expectedTimelineRevision','expectedSelectionRevision']||case action when 'content' then array['plan','resources'] when 'room' then array['roomId'] when 'move' then array['date','periodVersionId','periodId'] when 'swap' then array['otherId','otherExpected'] else '{}'::text[] end)) then raise exception using errcode='22023',message='P2E_COMMAND_FIELDS';end if;
 select revision into sel from public.plannix_schedule_selection where organisation_id=t.organisation_id and academic_year_id=yr;
 if jsonb_typeof(cmd->'expectedTimelineRevision')<>'number' or (cmd->>'expectedTimelineRevision')::bigint is distinct from t.revision or (cmd->>'expectedSelectionRevision')::bigint is distinct from sel then raise exception using errcode='40001',message='P2E_CONTEXT_CHANGED';end if;
 select * into v from private.plannix_edit_lessons where id=(cmd->>'occurrenceId')::uuid and timeline_id=tid;
 if not found or v.superseded then raise exception using errcode='42501',message='P2E_OCCURRENCE_SCOPE';end if;
 if v.content_revision is null then raise exception using errcode='55000',message='P2E_CONTENT_STATE_UNAVAILABLE';end if;
 if cmd->'expected' is distinct from private.plannix_edit_expected(v) then raise exception using errcode='40001',message='P2E_LESSON_CHANGED';end if;
 if action<>'content' and (v.cancelled or v.lesson_date<today) then raise exception using errcode='23514',message='P2E_COMPLETED_OR_CANCELLED';end if;
 rows:=jsonb_build_array(to_jsonb(v));
 if action='content' then
  if not(cmd ? 'plan' or cmd ? 'resources') then raise exception using errcode='22023',message='P2E_CONTENT_EMPTY_COMMAND';end if;
  if cmd ? 'plan' and cmd->'plan'<>'null'::jsonb and (not private.plannix_edit_keys(cmd->'plan',array['title','notes']) or not(cmd->'plan' ?& array['title','notes']) or jsonb_typeof(cmd->'plan'->'title')<>'string' or jsonb_typeof(cmd->'plan'->'notes')<>'string' or length(cmd->'plan'->>'title')>200 or length(cmd->'plan'->>'notes')>5000) then raise exception using errcode='22023',message='P2E_PLAN';end if;
  if cmd ? 'resources' then
   if jsonb_typeof(cmd->'resources')<>'array' or jsonb_array_length(cmd->'resources')>50 then raise exception using errcode='22023',message='P2E_RESOURCES';end if;
   if exists(select 1 from jsonb_array_elements(cmd->'resources') e group by e->>'id' having count(*)>1) then raise exception using errcode='22023',message='P2E_RESOURCE_DUPLICATE';end if;
   for res in select value from jsonb_array_elements(cmd->'resources') loop
    if not private.plannix_edit_keys(res,array['op','id','expectedRevision','url','label','order']) or res->>'op' is null or res->>'op' not in ('add','update','remove') or (res->>'id')::uuid is null then raise exception using errcode='22023',message='P2E_RESOURCE';end if;
    if res->>'op'='add' then
     if res ? 'expectedRevision' or not(res ?& array['url','label','order']) or exists(select 1 from public.plannix_lesson_resources where id=(res->>'id')::uuid) then raise exception using errcode='23514',message='P2E_RESOURCE_SCOPE';end if;
    elsif not exists(select 1 from public.plannix_lesson_resources where id=(res->>'id')::uuid and occurrence_id=v.id and not removed and revision=(res->>'expectedRevision')::bigint) then raise exception using errcode='40001',message='P2E_RESOURCE_CHANGED';end if;
    if res->>'op'='remove' and (res ? 'url' or res ? 'label' or res ? 'order') then raise exception using errcode='22023',message='P2E_RESOURCE';end if;
    if res ? 'url' and (jsonb_typeof(res->'url')<>'string' or length(res->>'url') not between 1 and 4096 or res->>'url' !~* '^https?://[^[:space:]]+$') then raise exception using errcode='22023',message='P2E_RESOURCE_URL';end if;
    if res ? 'label' and (jsonb_typeof(res->'label')<>'string' or length(res->>'label')>200) then raise exception using errcode='22023',message='P2E_RESOURCE_LABEL';end if;
    if res ? 'order' and (jsonb_typeof(res->'order')<>'number' or (res->>'order') !~ '^[0-9]+$' or (res->>'order')::numeric>2147483647) then raise exception using errcode='22023',message='P2E_RESOURCE_ORDER';end if;
   end loop;
   if jsonb_array_length(v.resources)+(select count(*) from jsonb_array_elements(cmd->'resources') e where e->>'op'='add')-(select count(*) from jsonb_array_elements(cmd->'resources') e where e->>'op'='remove')>50 then raise exception using errcode='22023',message='P2E_RESOURCE_LIMIT';end if;
  end if;
 elsif action='room' then
  if not(cmd ? 'roomId') then raise exception using errcode='22023',message='P2E_ROOM_REQUIRED';end if;
  if (cmd->>'roomId')::uuid is not distinct from v.room_id then reason:='UNCHANGED_ROOM';
  elsif cmd->>'roomId' is not null then
   select id,name,is_active into room from public.plannix_rooms where id=(cmd->>'roomId')::uuid and organisation_id=t.organisation_id for share;
   if not found or not room.is_active then raise exception using errcode='23514',message='P2E_ACTIVE_ROOM_REQUIRED';end if;
   room_snapshot:=to_jsonb(room);
  end if;
 elsif action in ('move','swap') then
  if action='swap' and exists(select 1 from public.plannix_lesson_exceptions where occurrence_id=v.id and target_version_id is null and (date_override is not null or start_time is not null)) then raise exception using errcode='55000',message='P2E_UNTYPED_PLACEMENT';end if;
  if action='move' then target:=private.plannix_edit_target(tid,(cmd->>'date')::date,(cmd->>'periodVersionId')::uuid,(cmd->>'periodId')::uuid);
  else
   select * into w from private.plannix_edit_lessons where id=(cmd->>'otherId')::uuid and timeline_id=tid;
   if not found or w.id=v.id or w.superseded or w.cancelled or w.lesson_date<today then raise exception using errcode='23514',message='P2E_SWAP_SCOPE';end if;
   if cmd->'otherExpected' is distinct from private.plannix_edit_expected(w) then raise exception using errcode='40001',message='P2E_LESSON_CHANGED';end if;
   if exists(select 1 from public.plannix_lesson_exceptions where occurrence_id=w.id and target_version_id is null and (date_override is not null or start_time is not null)) then raise exception using errcode='55000',message='P2E_UNTYPED_PLACEMENT';end if;
   rows:=rows||jsonb_build_array(to_jsonb(w));
   target:=private.plannix_edit_target(tid,w.lesson_date,w.period_version,w.period_id);
   other_target:=private.plannix_edit_target(tid,v.lesson_date,v.period_version,v.period_id);
  end if;
  if (target->>'date')::date<today then raise exception using errcode='23514',message='P2E_COMPLETED_OR_CANCELLED';end if;
  if action='move' and ((target->>'date')::date,(target->>'versionId')::uuid,(target->>'periodId')::uuid,(target->>'startTime')::time,(target->>'endTime')::time)=(v.lesson_date,v.period_version,v.period_id,v.start_time,v.end_time) then reason:='UNCHANGED_PLACEMENT';end if;
  if exists(select 1 from private.plannix_lesson_occupancy q where timeline_id=tid and occurrence_id<>v.id and (action<>'swap' or occurrence_id<>w.id) and span && tsrange((target->>'date')::date+(target->>'startTime')::time,(target->>'date')::date+(target->>'endTime')::time,'[)')) then raise exception using errcode='23P01',message='P2E_DESTINATION_OCCUPIED';end if;
  if action='swap' and exists(select 1 from private.plannix_lesson_occupancy q where timeline_id=tid and occurrence_id not in (v.id,w.id) and span && tsrange((other_target->>'date')::date+(other_target->>'startTime')::time,(other_target->>'date')::date+(other_target->>'endTime')::time,'[)')) then raise exception using errcode='23P01',message='P2E_DESTINATION_OCCUPIED';end if;
 elsif action in ('push','pull') then
  rows:='[]';
  for r in select * from private.plannix_edit_lessons q where q.timeline_id=tid and q.class_id=v.class_id and not q.superseded and not q.cancelled and q.lesson_date>=today
   and (q.lesson_date,q.start_time,q.id)>=(v.lesson_date,v.start_time,v.id)
   and q.lesson_date< (v.lesson_date-(extract(isodow from v.lesson_date)::integer-1))+56 order by q.lesson_date,q.start_time,q.id loop
   if r.content_revision is null then raise exception using errcode='55000',message='P2E_CONTENT_STATE_UNAVAILABLE';end if;
   rows:=rows||jsonb_build_array(to_jsonb(r));chain:=array_append(chain,r.id);payloads:=array_append(payloads,private.plannix_edit_payload(r));
  end loop;
  if coalesce(array_length(chain,1),0)<2 then reason:='NO_FURTHER_SAME_CLASS_SLOT';
  elsif action='push' then
   if not private.plannix_edit_populated(v) then reason:='PIVOT_NOTHING_TO_SHIFT';
   else
    for i in 2..array_length(chain,1) loop
     if not private.plannix_edit_text_populated(payloads[i]->>'title') and not private.plannix_edit_text_populated(payloads[i]->>'notes') and jsonb_array_length(payloads[i]->'resources')=0 then stop_at:=i;exit;end if;
    end loop;
    if stop_at=-1 then reason:='LAST_DETAIL_WOULD_DROP';
    else
     changes:=jsonb_build_array(jsonb_build_object('id',v.id,'payload',jsonb_build_object('title','','notes','','resources','[]'::jsonb)));
     for i in 2..stop_at loop changes:=changes||jsonb_build_array(jsonb_build_object('id',chain[i],'payload',payloads[i-1]));end loop;
    end if;
   end if;
  else
   for i in 2..array_length(chain,1) loop
    if private.plannix_edit_text_populated(payloads[i]->>'title') or private.plannix_edit_text_populated(payloads[i]->>'notes') or jsonb_array_length(payloads[i]->'resources')>0 then stop_at:=i;end if;
   end loop;
   if stop_at=-1 then reason:='NO_LATER_DETAIL_TO_PULL';
   else
    for i in 1..stop_at-1 loop changes:=changes||jsonb_build_array(jsonb_build_object('id',chain[i],'payload',payloads[i+1]));end loop;
    changes:=changes||jsonb_build_array(jsonb_build_object('id',chain[stop_at],'payload',jsonb_build_object('title','','notes','','resources','[]'::jsonb)));
   end if;
  end if;
 end if;
 snapshot:=jsonb_build_object('today',today,'timelineRevision',t.revision,'selectionRevision',sel,'rows',rows,'target',target,'otherTarget',other_target,'room',room_snapshot,'changes',changes,'noOpReason',reason);
 if jsonb_array_length(rows)>512 or octet_length(snapshot::text)>4194304 then raise exception using errcode='22023',message='P2E_OPERATION_TOO_LARGE';end if;
 return snapshot;
end$$;
create function private.plannix_edit_lock(yr uuid,tid uuid) returns uuid language plpgsql set search_path='' as $$declare org uuid;begin
 org:=private.plannix_p2_authorize(yr);perform private.plannix_p2_lock(org);
 perform 1 from public.plannix_academic_years where id=yr for update;
 perform 1 from public.plannix_schedule_timelines where id=tid and academic_year_id=yr and organisation_id=org for update;
 if not found then raise exception using errcode='42501',message='P2E_TIMELINE_SCOPE';end if;
 org:=private.plannix_p2_authorize(yr);
 -- A personal academic-year horizon is bounded. Sorted locks also cover newly occupied destinations.
 perform 1 from public.plannix_lesson_occurrences where timeline_id=tid order by id for update;
 return org;
end$$;
create function public.plannix_preview_lesson_edit(target_year uuid,target_timeline uuid,preview_id uuid,command jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare org uuid;s jsonb;p private.plannix_lesson_edit_previews;h text;begin
 org:=private.plannix_edit_lock(target_year,target_timeline);
 if preview_id is null then raise exception using errcode='22023',message='P2E_PREVIEW_ID';end if;
 s:=private.plannix_edit_build(target_year,target_timeline,command);
 h:=encode(sha256(convert_to(jsonb_build_array(target_year,target_timeline,command,s)::text,'UTF8')),'hex');
 select * into p from private.plannix_lesson_edit_previews where id=preview_id;
 if found then
  if p.actor_id<>auth.uid() or p.organisation_id<>org or p.candidate_hash<>h or p.consumed_by is not null or p.expires_at<clock_timestamp() then raise exception using errcode='40001',message='P2E_PREVIEW_CHANGED';end if;
 else
  insert into private.plannix_lesson_edit_previews(id,organisation_id,academic_year_id,timeline_id,actor_id,command,snapshot,candidate_hash) values(preview_id,org,target_year,target_timeline,auth.uid(),command,s,h) returning * into p;
 end if;
 return jsonb_build_object('previewId',p.id,'candidateHash',p.candidate_hash,'expiresAt',p.expires_at,'action',command->>'action','noOpReason',s->'noOpReason',
  'affectedOccurrences',case when command->>'action' in ('push','pull') then (select coalesce(jsonb_agg(x->'id'),'[]'::jsonb) from jsonb_array_elements(s->'changes')x) else (select jsonb_agg(x->'id') from jsonb_array_elements(s->'rows')x) end);
end$$;

create function private.plannix_edit_write_plan(oid uuid,doc jsonb) returns void language plpgsql set search_path='' as $$begin
 insert into public.plannix_lesson_plans(occurrence_id,timeline_id,organisation_id,title,notes)
 select id,timeline_id,organisation_id,coalesce(doc->>'title',''),coalesce(doc->>'notes','') from public.plannix_lesson_occurrences where id=oid
 on conflict(occurrence_id) do update set title=excluded.title,notes=excluded.notes,revision=plannix_lesson_plans.revision+1;
end$$;
create function private.plannix_edit_replace_payload(oid uuid,payload jsonb) returns void language plpgsql set search_path='' as $$declare r jsonb;o public.plannix_lesson_occurrences;position integer:=0;begin
 select * into o from public.plannix_lesson_occurrences where id=oid;
 if coalesce((payload->>'planExists')::boolean,false) or payload->>'title'<>'' or payload->>'notes'<>'' or exists(select 1 from public.plannix_lesson_plans where occurrence_id=oid) then perform private.plannix_edit_write_plan(oid,payload);end if;
 update public.plannix_lesson_resources set removed=true,revision=revision+1 where occurrence_id=oid and not removed;
 for r in select value from jsonb_array_elements(payload->'resources') loop
  insert into public.plannix_lesson_resources(occurrence_id,timeline_id,organisation_id,url,label,sort_order) values(oid,o.timeline_id,o.organisation_id,r->>'url',r->>'label',position);
  position:=position+1;
 end loop;
end$$;
create function private.plannix_edit_place(oid uuid,target jsonb) returns void language plpgsql set search_path='' as $$begin
 insert into public.plannix_lesson_exceptions(occurrence_id,timeline_id,organisation_id,date_override,target_version_id,target_period_id,start_time,end_time,period_label)
 select id,timeline_id,organisation_id,(target->>'date')::date,(target->>'versionId')::uuid,(target->>'periodId')::uuid,(target->>'startTime')::time,(target->>'endTime')::time,target->>'label'
 from public.plannix_lesson_occurrences where id=oid
 on conflict(occurrence_id) do update set date_override=excluded.date_override,target_version_id=excluded.target_version_id,target_period_id=excluded.target_period_id,start_time=excluded.start_time,end_time=excluded.end_time,period_label=excluded.period_label,revision=plannix_lesson_exceptions.revision+1;
end$$;
create function public.plannix_commit_lesson_edit(target_year uuid,preview_id uuid,request_id uuid,candidate_hash text) returns jsonb language plpgsql security definer set search_path='' as $$
declare org uuid;p private.plannix_lesson_edit_previews;q private.plannix_schedule_requests;s jsonb;h text;cmd jsonb;oid uuid;r jsonb;receipt jsonb;o public.plannix_lesson_occurrences;action text;begin
 org:=private.plannix_p2_authorize(target_year);perform private.plannix_p2_lock(org);org:=private.plannix_p2_authorize(target_year);
 if request_id is null or preview_id is null or candidate_hash is null then raise exception using errcode='22023',message='P2_REQUEST_ID_REQUIRED';end if;
 h:='lesson:'||preview_id::text||':'||candidate_hash;
 select * into q from private.plannix_schedule_requests x where x.organisation_id=org and x.actor_id=auth.uid() and x.request_id=plannix_commit_lesson_edit.request_id;
 if found then
  if q.action<>'lesson_edit' or q.academic_year_id<>target_year or q.payload_hash<>h then raise exception using errcode='22023',message='P2_REQUEST_ID_REUSED';end if;
  return q.result;
 end if;
 select * into p from private.plannix_lesson_edit_previews x where x.id=preview_id and x.academic_year_id=target_year and x.organisation_id=org and x.actor_id=auth.uid();
 if not found then raise exception using errcode='42501',message='P2E_PREVIEW_SCOPE';end if;
 org:=private.plannix_edit_lock(target_year,p.timeline_id);
 if p.candidate_hash<>candidate_hash or p.consumed_by is not null or p.expires_at<clock_timestamp() then raise exception using errcode='40001',message='P2E_PREVIEW_CHANGED';end if;
 cmd:=p.command;action:=cmd->>'action';oid:=(cmd->>'occurrenceId')::uuid;
 s:=private.plannix_edit_build(target_year,p.timeline_id,cmd);
 if s is distinct from p.snapshot then raise exception using errcode='40001',message='P2E_PREVIEW_CHANGED';end if;
 insert into private.plannix_schedule_requests(organisation_id,actor_id,request_id,academic_year_id,timeline_id,action,payload_hash) values(org,auth.uid(),request_id,target_year,p.timeline_id,'lesson_edit',h);
 set constraints private.plannix_lesson_occupancy_no_overlap deferred;
 if s->>'noOpReason' is null then
  if action='content' then
   if cmd ? 'plan' then perform private.plannix_edit_write_plan(oid,cmd->'plan');end if;
   select * into o from public.plannix_lesson_occurrences where id=oid;
   for r in select value from jsonb_array_elements(coalesce(cmd->'resources','[]'::jsonb)) loop
    if r->>'op'='add' then
     insert into public.plannix_lesson_resources(id,occurrence_id,timeline_id,organisation_id,url,label,sort_order) values((r->>'id')::uuid,oid,o.timeline_id,o.organisation_id,r->>'url',r->>'label',(r->>'order')::integer);
    else
     update public.plannix_lesson_resources set removed=case when r->>'op'='remove' then true else removed end,
      url=case when r ? 'url' then r->>'url' else url end,label=case when r ? 'label' then r->>'label' else label end,
      sort_order=case when r ? 'order' then (r->>'order')::integer else sort_order end,revision=revision+1
     where id=(r->>'id')::uuid and occurrence_id=oid;
    end if;
   end loop;
  elsif action='room' then
   insert into public.plannix_lesson_exceptions(occurrence_id,timeline_id,organisation_id,room_overridden,room_id,room_name,date_override,start_time,end_time,period_label,target_version_id,target_period_id)
   select occ.id,occ.timeline_id,occ.organisation_id,true,(cmd->>'roomId')::uuid,s->'room'->>'name',x.date_override,x.start_time,x.end_time,x.period_label,x.target_version_id,x.target_period_id from public.plannix_lesson_occurrences occ left join public.plannix_lesson_exceptions x on x.occurrence_id=occ.id where occ.id=oid
   on conflict(occurrence_id) do update set room_overridden=true,room_id=excluded.room_id,room_name=excluded.room_name,revision=plannix_lesson_exceptions.revision+1;
  elsif action='cancel' then
   insert into public.plannix_lesson_exceptions(occurrence_id,timeline_id,organisation_id,cancelled,date_override,start_time,end_time,period_label,target_version_id,target_period_id) select occ.id,occ.timeline_id,occ.organisation_id,true,x.date_override,x.start_time,x.end_time,x.period_label,x.target_version_id,x.target_period_id from public.plannix_lesson_occurrences occ left join public.plannix_lesson_exceptions x on x.occurrence_id=occ.id where occ.id=oid
   on conflict(occurrence_id) do update set cancelled=true,revision=plannix_lesson_exceptions.revision+1;
  elsif action in ('move','swap') then
   perform private.plannix_edit_place(oid,s->'target');
   if action='swap' then perform private.plannix_edit_place((cmd->>'otherId')::uuid,s->'otherTarget');end if;
  else
   for r in select value from jsonb_array_elements(s->'changes') loop perform private.plannix_edit_replace_payload((r->>'id')::uuid,r->'payload');end loop;
  end if;
 end if;
 -- Check the FINAL arrangement, so swaps can pass through temporary overlap inside this transaction.
 set constraints private.plannix_lesson_occupancy_no_overlap immediate;
 receipt:=jsonb_build_object('requestId',request_id,'action','lesson_edit','kind',action,'timelineId',p.timeline_id,'revision',(select revision from public.plannix_schedule_timelines where id=p.timeline_id),
 'changed',s->>'noOpReason' is null,'noOpReason',s->'noOpReason',
 'lessons',(select coalesce(jsonb_agg(jsonb_build_object('id',v.id,'expected',private.plannix_edit_expected(v),'resources',v.resources) order by v.id),'[]'::jsonb) from private.plannix_edit_lessons v where v.id in (select (x->>'id')::uuid from jsonb_array_elements(s->'rows')x)));
 update private.plannix_schedule_requests x set result=receipt where x.organisation_id=org and x.actor_id=auth.uid() and x.request_id=plannix_commit_lesson_edit.request_id;
 update private.plannix_lesson_edit_previews set consumed_by=request_id where id=p.id;
 return receipt;
end$$;

create function public.plannix_lesson_destination_periods(target_year uuid,target_timeline uuid,target_date date) returns jsonb language plpgsql stable security definer set search_path='' as $$declare org uuid;vid uuid;begin
 org:=private.plannix_p2_authorize(target_year);
 if target_date is null or target_date<private.plannix_schedule_london_date(clock_timestamp()) or not exists(select 1 from public.plannix_schedule_timelines where id=target_timeline and academic_year_id=target_year and organisation_id=org and target_date between horizon_start and horizon_end) then raise exception using errcode='23514',message='P2E_DESTINATION_PERIOD';end if;
 select id into vid from public.plannix_schedule_versions where timeline_id=target_timeline and sealed and effective_from<=target_date order by effective_from desc limit 1;
 if vid is null then raise exception using errcode='23514',message='P2E_DESTINATION_PERIOD';end if;
 return jsonb_build_object('timelineId',target_timeline,'date',target_date,'versionId',vid,'periods',
 case when extract(isodow from target_date)>5 or exists(select 1 from public.plannix_schedule_closures where version_id=vid and target_date between start_date and end_date) then '[]'::jsonb
 else (select coalesce(jsonb_agg(jsonb_build_object('id',id,'versionId',version_id,'label',label,'startTime',start_time,'endTime',end_time,'order',sort_order) order by sort_order,id),'[]'::jsonb) from public.plannix_schedule_periods where version_id=vid and period_type='teaching' and is_enabled and is_visible) end);
end$$;
-- Separate v3 DTO keeps the strict P1/P2 session response contracts unchanged.
create function public.plannix_read_lesson_week(target_year uuid,target_monday date,target_timeline uuid default null) returns jsonb language plpgsql stable security invoker set search_path='' as $$declare doc jsonb;ls jsonb;begin
 doc:=public.plannix_read_schedule_week(target_year,target_monday,target_timeline);
 if exists(select 1 from jsonb_array_elements(doc->'lessons')e join public.plannix_lesson_exceptions x on x.occurrence_id=(e->>'id')::uuid where x.target_version_id is null and (x.date_override is not null or x.start_time is not null)) then raise exception using errcode='55000',message='P2E_UNTYPED_PLACEMENT';end if;
 select coalesce(jsonb_agg(e||jsonb_build_object('baselinePeriodId',o.period_id,'baselineVersionId',o.version_id,
 'periodId',coalesce(x.target_period_id,o.period_id),'periodVersionId',coalesce(x.target_version_id,o.version_id),
 'resources',(select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'url',r.url,'label',r.label,'order',r.sort_order,'revision',r.revision) order by r.sort_order,r.id),'[]'::jsonb) from public.plannix_lesson_resources r where r.occurrence_id=o.id and not r.removed),
 'planExists',n.occurrence_id is not null,'exceptionRevision',x.revision,'contentRevision',c.revision,
 'expected',jsonb_build_object('occurrenceRevision',o.revision,'exceptionRevision',x.revision,'contentRevision',c.revision)) order by e->>'date',e->>'startTime',e->>'id'),'[]'::jsonb) into ls
 from jsonb_array_elements(doc->'lessons')e join public.plannix_lesson_occurrences o on o.id=(e->>'id')::uuid
 left join public.plannix_lesson_exceptions x on x.occurrence_id=o.id left join public.plannix_lesson_plans n on n.occurrence_id=o.id
 join public.plannix_lesson_content_revisions c on c.occurrence_id=o.id;
 if jsonb_array_length(ls)<>jsonb_array_length(doc->'lessons') then raise exception using errcode='55000',message='P2E_INCOMPLETE_CONTENT_READ';end if;
 return doc||jsonb_build_object('contractVersion',3,'lessons',ls,'selectionRevision',(select revision from public.plannix_schedule_selection where academic_year_id=target_year and organisation_id=(doc->>'organisationId')::uuid));
end$$;

-- Existing publication must validate derived occupancy too, and reject cross-protocol request IDs.
do $$declare s text;p text;begin
 s:=pg_get_functiondef('public.plannix_commit_schedule(uuid,uuid,uuid,text)'::regprocedure);
 p:=replace(s,'q.action=''prepare''','q.action not in (''activate'',''publish'')');
 p:=replace(p,'r:=jsonb_build_object(''requestId'',request_id,''action'',p.action', 'set constraints private.plannix_lesson_occupancy_no_overlap immediate;'||chr(10)||' r:=jsonb_build_object(''requestId'',request_id,''action'',p.action');
 if p=s then raise exception 'P2E publication patch mismatch';end if;execute p;
end$$;
do $$declare f record;begin
 for f in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname like 'plannix_edit_%' loop execute format('revoke all on function %s from public,anon,authenticated,service_role',f.oid::regprocedure);end loop;
 for f in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('plannix_preview_lesson_edit','plannix_commit_lesson_edit','plannix_lesson_destination_periods','plannix_read_lesson_week') loop
 execute format('revoke all on function %s from public,anon,authenticated,service_role',f.oid::regprocedure);
 execute format('grant execute on function %s to authenticated',f.oid::regprocedure);end loop;
end$$;
commit;
