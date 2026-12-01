begin;
set local lock_timeout='5s';
-- The original phase origin is independent of the editable coverage horizon.
-- It prevents an earlier opening day from flipping already-published A/B weeks.
alter table public.plannix_schedule_timelines add column phase_start date;

create table private.plannix_year_date_reviews (
 id uuid primary key, academic_year_id uuid not null references public.plannix_academic_years(id) on delete cascade,
 organisation_id uuid not null references public.plannix_organisations(id) on delete cascade,
 actor_id uuid not null, start_date date not null,end_date date not null,
 source_hash text not null, impact jsonb not null, expires_at timestamptz not null,
 context_xid xid8, context_active boolean not null default false,
 request_id uuid, result jsonb, unique(organisation_id,actor_id,request_id)
);
create unique index plannix_year_date_active_context on private.plannix_year_date_reviews(academic_year_id,context_xid) where context_active;
revoke all on private.plannix_year_date_reviews from public,anon,authenticated,service_role;
create function private.plannix_year_date_context(yr uuid) returns boolean language sql stable set search_path='' as $$
 select exists(select 1 from private.plannix_year_date_reviews where academic_year_id=yr and actor_id=auth.uid() and context_active and context_xid=pg_current_xact_id())
$$;
-- Full source CAS includes every draft copy, publication, lesson exception and
-- content row. A different tab's change invalidates the review, not its work.
create function private.plannix_year_date_source(yr uuid) returns text language sql stable set search_path='' as $$
 select encode(sha256(convert_to(jsonb_build_array(
 (select to_jsonb(y) from public.plannix_academic_years y where id=yr),
 (select jsonb_agg(to_jsonb(h) order by id) from public.plannix_holidays h where academic_year_id=yr),
 (select jsonb_agg(to_jsonb(t) order by id) from public.plannix_schedule_timelines t where academic_year_id=yr),
 (select jsonb_agg(to_jsonb(v) order by v.id) from public.plannix_schedule_versions v join public.plannix_schedule_timelines t on t.id=v.timeline_id where t.academic_year_id=yr),
 (select jsonb_agg(to_jsonb(d) order by d.id) from private.plannix_schedule_drafts d where academic_year_id=yr),
 (select jsonb_agg(to_jsonb(o) order by o.id) from public.plannix_lesson_occurrences o join public.plannix_schedule_timelines t on t.id=o.timeline_id where t.academic_year_id=yr),
 (select jsonb_agg(to_jsonb(p) order by p.occurrence_id) from public.plannix_lesson_plans p join public.plannix_schedule_timelines t on t.id=p.timeline_id where t.academic_year_id=yr),
 (select jsonb_agg(to_jsonb(r) order by r.id) from public.plannix_lesson_resources r join public.plannix_schedule_timelines t on t.id=r.timeline_id where t.academic_year_id=yr),
 (select jsonb_agg(to_jsonb(e) order by e.occurrence_id) from public.plannix_lesson_exceptions e join public.plannix_schedule_timelines t on t.id=e.timeline_id where t.academic_year_id=yr),
 (select jsonb_agg(to_jsonb(s) order by s.timeline_id) from public.plannix_schedule_selection s where academic_year_id=yr),
 (select jsonb_agg(to_jsonb(e) order by e.id) from private.plannix_personal_events e where academic_year_id=yr)
 )::text,'UTF8')),'hex')
$$;

-- Only this private, transaction-bound context permits coverage metadata changes
-- and INSERTs outside the old range. Existing occurrences are never UPDATEd.
do $patch$declare s text;p text;begin
 s:=pg_get_functiondef('private.plannix_schedule_guard()'::regprocedure);
 p:=replace(s,'declare org uuid;', 'declare correction private.plannix_year_date_reviews; yr uuid; org uuid;');
 p:=replace(p,'d:=private.plannix_schedule_london_date(clock_timestamp());',$body$
 d:=private.plannix_schedule_london_date(clock_timestamp());
 select academic_year_id into yr from public.plannix_schedule_timelines where id=tid;
 select * into correction from private.plannix_year_date_reviews where academic_year_id=yr and actor_id=auth.uid() and context_active and context_xid=pg_current_xact_id();
 if found then
  if TG_TABLE_NAME='plannix_schedule_timelines' and TG_OP='UPDATE' then
   if (to_jsonb(new)-array['revision','horizon_start','horizon_end','phase_start'])=(to_jsonb(old)-array['revision','horizon_start','horizon_end','phase_start'])
   and new.revision=old.revision+1 and new.horizon_start=correction.start_date and new.horizon_end=correction.end_date
   and new.phase_start=(case when exists(select 1 from public.plannix_schedule_versions where timeline_id=tid and sealed) then coalesce(old.phase_start,old.horizon_start) else correction.start_date end) then return new;end if;end if;
  if TG_TABLE_NAME='plannix_schedule_versions' and TG_OP='UPDATE' then
   if old.sealed and new.sealed
   and (to_jsonb(new)-'effective_from')=(to_jsonb(old)-'effective_from') and new.effective_from=correction.start_date and new.effective_from<old.effective_from
   and old.id=(select id from public.plannix_schedule_versions where timeline_id=tid and sealed order by effective_from limit 1) then return new;end if;end if;
  if TG_TABLE_NAME='plannix_schedule_closures' and TG_OP='INSERT' then
   if exists(select 1 from public.plannix_holidays h where h.academic_year_id=yr and ((new.start_date=greatest(h.start_date,correction.start_date) and new.end_date=least(h.end_date,(correction.impact->>'oldStart')::date-1)) or (new.start_date=greatest(h.start_date,(correction.impact->>'oldEnd')::date+1) and new.end_date=least(h.end_date,correction.end_date))) and h.name=new.label and h.holiday_type=new.holiday_type)
   and (new.end_date<(correction.impact->>'oldStart')::date or new.start_date>(correction.impact->>'oldEnd')::date) then return new;end if;end if;
  if TG_TABLE_NAME='plannix_lesson_occurrences' and TG_OP='INSERT' then
   if not new.superseded and new.revision=0
   and (new.base_date<(correction.impact->>'oldStart')::date or new.base_date>(correction.impact->>'oldEnd')::date)
   and new.base_date between correction.start_date and correction.end_date
   and exists(select 1 from public.plannix_schedule_lines l join public.plannix_schedule_versions v on v.id=l.version_id
    where l.version_id=new.version_id and l.series_id=new.series_id and l.class_id=new.class_id and l.period_id=new.period_id
    and new.base_date=new.nominal_week+l.day_number and l.week_code=private.plannix_schedule_week_code(v.id,new.nominal_week)
    and v.id=(select id from public.plannix_schedule_versions where timeline_id=tid and sealed and effective_from<=new.base_date order by effective_from desc limit 1)
    and not exists(select 1 from public.plannix_schedule_closures c where c.version_id=v.id and new.base_date between c.start_date and c.end_date)) then return new;end if;end if;
 end if;
$body$);
 if p=s then raise exception 'Year correction guard patch mismatch';end if;execute p;
 s:=pg_get_functiondef('private.plannix_p2_legacy_row()'::regprocedure);
 p:=replace(s,$needle$if TG_TABLE_NAME<>'plannix_rooms' and exists$needle$,$body$if TG_TABLE_NAME='plannix_academic_years' and TG_OP='UPDATE' then if private.plannix_year_date_context(yr)
 and (to_jsonb(new)-array['start_date','end_date','updated_at'])=(to_jsonb(old)-array['start_date','end_date','updated_at']) then continue;end if;end if;
 if TG_TABLE_NAME<>'plannix_rooms' and exists$body$);
 if p=s then raise exception 'Year legacy fence patch mismatch';end if;execute p;
 -- Preserve the original partial opening week's contribution for existing dates.
 s:=pg_get_functiondef('private.plannix_p33_week_code(uuid,date,date,jsonb)'::regprocedure);
 p:=replace(s,'between t.horizon_start and t.horizon_end', 'between case when monday>=(doc->>''anchorMonday'')::date then coalesce(t.phase_start,t.horizon_start) else t.horizon_start end and t.horizon_end');
 if p=s then raise exception 'Year cycle patch mismatch';end if;execute p;
 -- Sealed versions use their actual per-date published calendars, including
 -- closures copied into newly covered dates. Unsealed publication candidates
 -- continue to use their reviewed document calendar.
 s:=pg_get_functiondef('private.plannix_schedule_week_code(uuid,date)'::regprocedure);
 p:=replace(s,'select v.timeline_id,v.effective_from,r.document','select v.timeline_id,v.effective_from,v.sealed,r.document');
 p:=replace(p,'target_monday,effective_from,document)','target_monday,case when sealed then ''infinity''::date else effective_from end,document)');
 p:=replace(p,'v.*,t.horizon_start,t.horizon_end','v.*,case when target_monday>=v.anchor_monday then coalesce(t.phase_start,t.horizon_start) else t.horizon_start end as horizon_start,t.horizon_end');
 if p=s or position('case when sealed' in p)=0 then raise exception 'Year sealed phase patch mismatch';end if;execute p;
 -- The worker has private copies of the reader. Patch both, keeping permissions.
 foreach s in array array['public.plannix_read_lesson_week(uuid,date,uuid)','private.plannix_p35_read_lesson_week(uuid,uuid,date,uuid)'] loop
 p:=pg_get_functiondef(s::regprocedure);
 p:=replace(p,'monday+d between t.horizon_start and t.horizon_end','monday+d between case when target_monday>=v.anchor_monday then coalesce(t.phase_start,t.horizon_start) else t.horizon_start end and t.horizon_end');
 if p=pg_get_functiondef(s::regprocedure) then raise exception 'Year reader phase patch mismatch: %',s;end if;execute p;
 end loop;
end$patch$;

create function private.plannix_year_date_apply(review uuid) returns void language plpgsql set search_path='' as $$
declare r private.plannix_year_date_reviews;t public.plannix_schedule_timelines;v record;d record;doc jsonb;begin
 select * into strict r from private.plannix_year_date_reviews where id=review and actor_id=auth.uid();
 if not private.plannix_year_date_context(r.academic_year_id) then raise exception using errcode='42501',message='YEAR_DATE_CONTEXT_REQUIRED';end if;
 for t in select * from public.plannix_schedule_timelines where academic_year_id=r.academic_year_id order by id for update loop
  update public.plannix_schedule_timelines set horizon_start=r.start_date,horizon_end=r.end_date,phase_start=case when exists(select 1 from public.plannix_schedule_versions where timeline_id=t.id and sealed) then coalesce(phase_start,horizon_start) else r.start_date end,revision=revision+1 where id=t.id;
  if r.start_date<t.horizon_start then
   update public.plannix_schedule_versions set effective_from=r.start_date where id=(select id from public.plannix_schedule_versions where timeline_id=t.id and sealed order by effective_from limit 1);
  end if;
  -- Saved Settings closures are copied only into newly covered dates. Existing
  -- published calendars and frozen bundles remain untouched on all old dates.
  for v in select * from public.plannix_schedule_versions where timeline_id=t.id and sealed and id in
   ((select id from public.plannix_schedule_versions where timeline_id=t.id and sealed order by effective_from limit 1),
    (select id from public.plannix_schedule_versions where timeline_id=t.id and sealed order by effective_from desc limit 1)) loop
   insert into public.plannix_schedule_closures(version_id,timeline_id,organisation_id,start_date,end_date,label,holiday_type)
    select v.id,t.id,t.organisation_id,segment.lo,segment.hi,h.name,h.holiday_type from public.plannix_holidays h
    cross join lateral (values(greatest(h.start_date,r.start_date),least(h.end_date,t.horizon_start-1)),(greatest(h.start_date,t.horizon_end+1),least(h.end_date,r.end_date))) segment(lo,hi)
    where h.academic_year_id=r.academic_year_id and segment.lo<=segment.hi
    and not exists(select 1 from public.plannix_schedule_closures c where c.version_id=v.id and c.start_date=segment.lo and c.end_date=segment.hi and c.label=h.name);
  end loop;
  insert into public.plannix_lesson_occurrences(timeline_id,organisation_id,series_id,nominal_week,version_id,class_id,base_date,period_id)
   select t.id,t.organisation_id,l.series_id,w.monday,sv.id,l.class_id,w.monday+l.day_number,l.period_id
   from generate_series((r.start_date-(extract(isodow from r.start_date)::int-1))::timestamp,r.end_date::timestamp,interval '7 days')weeks
   cross join lateral(select weeks::date monday)w
   join public.plannix_schedule_versions sv on sv.timeline_id=t.id and sv.sealed
   join public.plannix_schedule_lines l on l.version_id=sv.id and l.week_code=private.plannix_schedule_week_code(sv.id,w.monday)
   where w.monday+l.day_number between r.start_date and r.end_date and (w.monday+l.day_number<t.horizon_start or w.monday+l.day_number>t.horizon_end)
   and sv.id=(select id from public.plannix_schedule_versions where timeline_id=t.id and sealed and effective_from<=w.monday+l.day_number order by effective_from desc limit 1)
   and not exists(select 1 from public.plannix_schedule_closures c where c.version_id=sv.id and w.monday+l.day_number between c.start_date and c.end_date);
  -- Append an immutable revision for every saved draft copy. No placements or
  -- editor preferences are discarded; stale tabs will fail their revision CAS.
  for d in select x.*,z.document from private.plannix_schedule_drafts x join private.plannix_schedule_draft_revisions z on (z.draft_id,z.revision)=(x.id,x.revision) where x.timeline_id=t.id order by x.id loop
   doc:=d.document;
   doc:=jsonb_set(doc,'{closures}',(doc->'closures')||coalesce((select jsonb_agg(jsonb_build_object('id',h.id,'start',greatest(h.start_date,r.start_date),'end',least(h.end_date,r.end_date),'label',h.name,'holidayType',h.holiday_type,'closureType',null)) from public.plannix_holidays h
    where h.academic_year_id=r.academic_year_id and (h.start_date<t.horizon_start or h.end_date>t.horizon_end) and h.end_date>=r.start_date and h.start_date<=r.end_date
    and not exists(select 1 from jsonb_array_elements(doc->'closures')c where c->>'id'=h.id::text or (c->>'start'=h.start_date::text and c->>'end'=h.end_date::text and c->>'label'=h.name))),'[]'::jsonb));
   if not exists(select 1 from public.plannix_schedule_versions where timeline_id=t.id and sealed) then
    doc:=doc||jsonb_build_object('effectiveFrom',r.start_date,'anchorMonday',r.start_date-(extract(isodow from r.start_date)::int-1));
   end if;
   perform public.plannix_save_schedule_draft(r.academic_year_id,t.id,d.id,d.revision,gen_random_uuid(),doc);
  end loop;
 end loop;
 update public.plannix_academic_years set start_date=r.start_date,end_date=r.end_date where id=r.academic_year_id;
 set constraints private.plannix_lesson_occupancy_no_overlap immediate;
 set constraints private.plannix_lesson_occupancy_no_overlap deferred;
end$$;
create function public.plannix_preview_year_dates(target_year uuid, proposed_start date, proposed_end date, review_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
<<date_preview>>
declare org uuid;y public.plannix_academic_years;impact jsonb;blocked jsonb;before_rows jsonb;after_rows jsonb;phases jsonb;added jsonb;begin
 org:=private.plannix_p2_authorize(target_year);perform private.plannix_p2_lock(org);
 select * into strict y from public.plannix_academic_years where id=target_year for update;
 if review_id is null or proposed_start is null or proposed_end is null or proposed_end<=proposed_start or proposed_end-proposed_start>370 then raise exception using errcode='22023',message='YEAR_DATES_INVALID';end if;
 if (select count(*) from public.plannix_schedule_timelines where academic_year_id=target_year)>50 then raise exception using errcode='22023',message='YEAR_TOO_MANY_TIMELINES';end if;
 -- Repeat preview IDs are not writes to an old review. They must be unique.
 if exists(select 1 from private.plannix_year_date_reviews where id=review_id) then raise exception using errcode='22023',message='YEAR_REVIEW_ID_REUSED';end if;
 select coalesce(jsonb_agg(x order by x->>'date',x->>'reason'),'[]') into blocked from (
  select distinct jsonb_build_object('date',o.base_date,'reason','Saved lesson (including retained or superseded history)') x
  from public.plannix_lesson_occurrences o join public.plannix_schedule_timelines t on t.id=o.timeline_id where t.academic_year_id=target_year and o.base_date not between proposed_start and proposed_end
  union select distinct jsonb_build_object('date',e.date_override,'reason','Moved lesson') from public.plannix_lesson_exceptions e join public.plannix_schedule_timelines t on t.id=e.timeline_id where t.academic_year_id=target_year and e.date_override not between proposed_start and proposed_end
  union select jsonb_build_object('date',event_date,'reason','Saved event') from private.plannix_personal_events where academic_year_id=target_year and event_date not between proposed_start and proposed_end
  union select jsonb_build_object('date',start_date,'reason','Saved holiday outside proposed year') from public.plannix_holidays where academic_year_id=target_year and (start_date<proposed_start or end_date>proposed_end)
  union select jsonb_build_object('date',s.effective_from,'reason','Scheduled go-live outside proposed year') from public.plannix_schedule_selection s where academic_year_id=target_year and s.effective_from not between proposed_start and proposed_end
  union select jsonb_build_object('date',v.effective_from,'reason','Published schedule boundary outside proposed year') from public.plannix_schedule_versions v join public.plannix_schedule_timelines t on t.id=v.timeline_id where t.academic_year_id=target_year and v.sealed and (v.effective_from>proposed_end or (v.effective_from<proposed_start and proposed_start>y.start_date))
  union select jsonb_build_object('date',(c->>'start')::date,'reason','Saved draft closure outside proposed year') from private.plannix_schedule_drafts d join private.plannix_schedule_draft_revisions r on (r.draft_id,r.revision)=(d.id,d.revision) cross join jsonb_array_elements(r.document->'closures')c where d.academic_year_id=target_year and ((c->>'start')::date<proposed_start or (c->>'end')::date>proposed_end)
 )reasons;
 impact:=jsonb_build_object('academicYearId',target_year,'oldStart',y.start_date,'oldEnd',y.end_date,'startDate',proposed_start,'endDate',proposed_end,'blocked',jsonb_array_length(blocked)>0,'affectedDates',blocked,
 'goLive',(select effective_from from public.plannix_schedule_selection where academic_year_id=target_year),'goLiveUnchanged',true,
 'preparedTimelines',(select count(*) from public.plannix_schedule_timelines where academic_year_id=target_year));
 insert into private.plannix_year_date_reviews values(review_id,target_year,org,auth.uid(),proposed_start,proposed_end,private.plannix_year_date_source(target_year),impact,clock_timestamp()+interval '15 minutes',null,false,null,null);
 if jsonb_array_length(blocked)=0 then
  select coalesce(jsonb_agg(to_jsonb(o) order by o.id),'[]') into before_rows from private.plannix_edit_lessons o join public.plannix_schedule_timelines t on t.id=o.timeline_id where t.academic_year_id=target_year;
  begin
   update private.plannix_year_date_reviews set context_active=true,context_xid=pg_current_xact_id() where id=review_id;
   perform private.plannix_year_date_apply(review_id);
   select coalesce(jsonb_agg(jsonb_build_object('date',o.base_date,'timelineId',o.timeline_id,'className',l.class_name,'roomName',l.room_name,'startTime',p.start_time,'endTime',p.end_time) order by o.base_date,o.timeline_id,p.start_time),'[]') into added
    from public.plannix_lesson_occurrences o join public.plannix_schedule_timelines t on t.id=o.timeline_id join public.plannix_schedule_lines l on (l.version_id,l.series_id)=(o.version_id,o.series_id) join public.plannix_schedule_periods p on (p.version_id,p.id)=(o.version_id,o.period_id)
    where t.academic_year_id=target_year and (o.base_date<y.start_date or o.base_date>y.end_date);
   select coalesce(jsonb_agg(to_jsonb(o) order by o.id),'[]') into after_rows from private.plannix_edit_lessons o join public.plannix_schedule_timelines t on t.id=o.timeline_id where t.academic_year_id=target_year and o.id in (select (x->>'id')::uuid from jsonb_array_elements(before_rows)x);
   if before_rows<>after_rows then raise exception using errcode='23514',message='YEAR_EXISTING_LESSON_CHANGED';end if;
   select coalesce(jsonb_agg(jsonb_build_object('timelineId',t.id,'weekStart',w::date,'cadence',v.cadence,'weekCode',private.plannix_schedule_week_code(v.id,w::date)) order by t.id,w),'[]') into phases
    from public.plannix_schedule_timelines t join public.plannix_schedule_versions v on v.id=(select id from public.plannix_schedule_versions where timeline_id=t.id and sealed order by effective_from limit 1)
    cross join generate_series((proposed_start-(extract(isodow from proposed_start)::int-1))::timestamp,least(proposed_end,y.start_date+14)::timestamp,interval '7 days')w where t.academic_year_id=target_year;
   raise exception using errcode='P2099',message='YEAR_PREVIEW_ROLLBACK';
  exception when sqlstate 'P2099' then null;
  end;
  impact:=impact||jsonb_build_object('addedLessons',added,'addedLessonCount',jsonb_array_length(added),'weeks',phases,'existingLessonsUnchanged',true,'existingCycleUnchanged',true);
 else impact:=impact||jsonb_build_object('addedLessons','[]'::jsonb,'addedLessonCount',0,'weeks','[]'::jsonb);end if;
 update private.plannix_year_date_reviews set impact=date_preview.impact where id=review_id;
 return impact||jsonb_build_object('reviewId',review_id,'expiresInMinutes',15);
end$$;

create function public.plannix_commit_year_dates(target_year uuid, review_id uuid, request_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare org uuid;r private.plannix_year_date_reviews;receipt jsonb;begin
 org:=private.plannix_p2_authorize(target_year);perform private.plannix_p2_lock(org);
 perform 1 from public.plannix_academic_years where id=target_year for update;
 if request_id is null then raise exception using errcode='22023',message='YEAR_REQUEST_REQUIRED';end if;
 select * into r from private.plannix_year_date_reviews where id=review_id and academic_year_id=target_year and organisation_id=org and actor_id=auth.uid() for update;
 if not found then raise exception using errcode='42501',message='YEAR_REVIEW_SCOPE';end if;
 if r.result is not null then
  if r.request_id<>request_id then raise exception using errcode='22023',message='YEAR_REQUEST_MISMATCH';end if;return r.result;
 end if;
 if r.expires_at<clock_timestamp() or r.source_hash<>private.plannix_year_date_source(target_year) then raise exception using errcode='40001',message='YEAR_REVIEW_STALE';end if;
 if (r.impact->>'blocked')::boolean then raise exception using errcode='23514',message='YEAR_EXCLUDED_LESSONS';end if;
 update private.plannix_year_date_reviews set request_id=plannix_commit_year_dates.request_id,context_active=true,context_xid=pg_current_xact_id() where id=review_id;
 perform private.plannix_year_date_apply(review_id);
 receipt:=jsonb_build_object('state','committed','academicYearId',target_year,'reviewId',review_id,'requestId',request_id,'startDate',r.start_date,'endDate',r.end_date,'goLiveUnchanged',true);
 update private.plannix_year_date_reviews set context_active=false,result=receipt where id=review_id;
 return receipt;
end$$;
create function public.plannix_year_dates_status(target_year uuid, request_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$declare org uuid;r jsonb;begin
 org:=private.plannix_p2_authorize(target_year);
 select result into r from private.plannix_year_date_reviews x where x.academic_year_id=target_year and x.organisation_id=org and x.actor_id=auth.uid() and x.request_id=plannix_year_dates_status.request_id;
 return coalesce(r,jsonb_build_object('state','not_confirmed','academicYearId',target_year,'requestId',request_id));
end$$;
alter table private.plannix_year_date_reviews enable row level security;
revoke all on function private.plannix_year_date_context(uuid),private.plannix_year_date_source(uuid),private.plannix_year_date_apply(uuid) from public,anon,authenticated,service_role;
revoke all on function public.plannix_preview_year_dates(uuid,date,date,uuid),public.plannix_commit_year_dates(uuid,uuid,uuid),public.plannix_year_dates_status(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.plannix_preview_year_dates(uuid,date,date,uuid),public.plannix_commit_year_dates(uuid,uuid,uuid),public.plannix_year_dates_status(uuid,uuid) to authenticated;
-- Legacy date writes cannot bypass impact review on a prepared personal year.
create function private.plannix_year_date_guard() returns trigger language plpgsql security definer set search_path='' as $$begin
 if (new.start_date,new.end_date) is distinct from (old.start_date,old.end_date)
 and exists(select 1 from public.plannix_schedule_timelines where academic_year_id=old.id)
 and not private.plannix_year_date_context(old.id) then raise exception using errcode='23514',message='YEAR_DATE_REVIEW_REQUIRED';end if;
 return new;
end$$;
revoke all on function private.plannix_year_date_guard() from public,anon,authenticated,service_role;
create trigger year_date_review_guard before update of start_date,end_date on public.plannix_academic_years for each row execute function private.plannix_year_date_guard();
notify pgrst,'reload schema';
commit;
