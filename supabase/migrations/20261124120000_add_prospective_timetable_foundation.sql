-- P1 only: additive preview model. No provisioning, legacy migration or activation.
set local lock_timeout='5s';
set local statement_timeout='120s';

create table public.plannix_schedule_timelines (
 id uuid primary key default gen_random_uuid(), organisation_id uuid not null references public.plannix_organisations(id) on delete cascade,
 academic_year_id uuid not null, horizon_start date not null, horizon_end date not null,
 revision bigint not null default 0 check(revision>=0), created_at timestamptz not null default clock_timestamp(),
 foreign key(academic_year_id,organisation_id) references public.plannix_academic_years(id,organisation_id) on delete cascade,
 unique(id,organisation_id), unique(id,organisation_id,academic_year_id),
 check(horizon_end>=horizon_start and horizon_end-horizon_start<=370)
);
create table public.plannix_schedule_selection (
 organisation_id uuid not null references public.plannix_organisations(id) on delete cascade,
 academic_year_id uuid not null, timeline_id uuid not null, revision bigint not null default 0 check(revision>=0),
 active boolean not null default false check(active=false),
 primary key(organisation_id,academic_year_id),
 foreign key(timeline_id,organisation_id,academic_year_id) references public.plannix_schedule_timelines(id,organisation_id,academic_year_id) on delete cascade
);
create table public.plannix_schedule_versions (
 id uuid primary key default gen_random_uuid(), timeline_id uuid not null, organisation_id uuid not null,
 effective_from date not null, cadence smallint not null check(cadence in (1,2)), anchor_monday date not null check(extract(isodow from anchor_monday)=1),
 sealed boolean not null default false, created_at timestamptz not null default clock_timestamp(), actor_id uuid not null,
 foreign key(timeline_id,organisation_id) references public.plannix_schedule_timelines(id,organisation_id) on delete cascade,
 unique(timeline_id,effective_from), unique(id,timeline_id,organisation_id)
);
create table public.plannix_schedule_series (
 id uuid not null, timeline_id uuid not null, organisation_id uuid not null, class_id uuid not null,
 primary key(timeline_id,id), unique(timeline_id,id,class_id),
 foreign key(timeline_id,organisation_id) references public.plannix_schedule_timelines(id,organisation_id) on delete cascade
);
create table public.plannix_schedule_periods (
 version_id uuid not null, timeline_id uuid not null, organisation_id uuid not null, id uuid not null,
 label text not null check(length(btrim(label)) between 1 and 100), sort_order integer not null check(sort_order between 0 and 30),
 start_time time not null, end_time time not null,
 period_type text not null default 'teaching' check(period_type in ('teaching','registration','break','lunch')),
 period_number integer, is_enabled boolean not null default true, is_visible boolean not null default true,
 check((period_type='teaching' and period_number is not null and period_number between 1 and 12 and is_enabled and is_visible) or (period_type<>'teaching' and period_number is null)),
 check((is_enabled and end_time>start_time) or (not is_enabled and period_type<>'teaching' and end_time>=start_time)),
 unique(version_id,sort_order),
 primary key(version_id,id),
 foreign key(version_id,timeline_id,organisation_id) references public.plannix_schedule_versions(id,timeline_id,organisation_id) on delete cascade
);
create unique index plannix_schedule_teaching_number on public.plannix_schedule_periods(version_id,period_number) where period_type='teaching';
create unique index plannix_schedule_registration on public.plannix_schedule_periods(version_id) where period_type='registration';
create unique index plannix_schedule_lunch on public.plannix_schedule_periods(version_id) where period_type='lunch';
create table public.plannix_schedule_lines (
 version_id uuid not null, timeline_id uuid not null, organisation_id uuid not null, series_id uuid not null,
 class_id uuid not null, class_name text not null check(length(btrim(class_name)) between 1 and 200),
 week_code smallint not null check(week_code in (0,1)), day_number smallint not null check(day_number between 0 and 4), period_id uuid not null,
 room_id uuid, room_name text, check((room_id is null and room_name is null) or (room_id is not null and room_name is not null and length(btrim(room_name)) between 1 and 200)),
 primary key(version_id,series_id), unique(version_id,series_id,class_id), unique(version_id,week_code,day_number,period_id),
 foreign key(version_id,timeline_id,organisation_id) references public.plannix_schedule_versions(id,timeline_id,organisation_id) on delete cascade,
 foreign key(timeline_id,series_id,class_id) references public.plannix_schedule_series(timeline_id,id,class_id),
 foreign key(version_id,period_id) references public.plannix_schedule_periods(version_id,id)
);
create table public.plannix_schedule_closures (
 version_id uuid not null, timeline_id uuid not null, organisation_id uuid not null, id uuid primary key default gen_random_uuid(),
 start_date date not null, end_date date not null, label text not null check(length(btrim(label)) between 1 and 200), check(end_date>=start_date),
 holiday_type text not null default 'school' check(holiday_type in ('school','public')), closure_type text check(closure_type in ('holiday','closure')),
 foreign key(version_id,timeline_id,organisation_id) references public.plannix_schedule_versions(id,timeline_id,organisation_id) on delete cascade
);
create table public.plannix_lesson_occurrences (
 id uuid primary key default gen_random_uuid(), timeline_id uuid not null, organisation_id uuid not null,
 series_id uuid not null, nominal_week date not null check(extract(isodow from nominal_week)=1),
 version_id uuid not null, class_id uuid not null, base_date date not null, period_id uuid not null,
 superseded boolean not null default false, revision bigint not null default 0 check(revision>=0),
 unique(timeline_id,series_id,nominal_week), unique(id,timeline_id,organisation_id),
 foreign key(version_id,timeline_id,organisation_id) references public.plannix_schedule_versions(id,timeline_id,organisation_id) on delete cascade,
 foreign key(version_id,series_id,class_id) references public.plannix_schedule_lines(version_id,series_id,class_id),
 foreign key(version_id,period_id) references public.plannix_schedule_periods(version_id,id)
);
create index plannix_occurrences_date on public.plannix_lesson_occurrences(timeline_id,base_date,id);
create table public.plannix_lesson_plans (
 occurrence_id uuid primary key, timeline_id uuid not null, organisation_id uuid not null,
 title text not null default '' check(length(title)<=200), notes text not null default '' check(length(notes)<=5000),
 revision bigint not null default 0 check(revision>=0),
 foreign key(occurrence_id,timeline_id,organisation_id) references public.plannix_lesson_occurrences(id,timeline_id,organisation_id) on delete cascade
);
-- URL records belong to dated occurrences, independently of optional planning text.
create table public.plannix_lesson_resources (
 id uuid primary key default gen_random_uuid(), occurrence_id uuid not null, timeline_id uuid not null, organisation_id uuid not null,
 url text not null check(length(url) between 1 and 4096 and url ~* '^https?://[^[:space:]]+$'),
 label text not null default '' check(length(label)<=200), sort_order integer not null default 0 check(sort_order>=0),
 removed boolean not null default false, revision bigint not null default 0 check(revision>=0),
 foreign key(occurrence_id,timeline_id,organisation_id) references public.plannix_lesson_occurrences(id,timeline_id,organisation_id) on delete cascade
);
create index plannix_lesson_resources_occurrence on public.plannix_lesson_resources(occurrence_id,sort_order,id);
create table public.plannix_lesson_exceptions (
 occurrence_id uuid primary key, timeline_id uuid not null, organisation_id uuid not null,
 date_override date, start_time time, end_time time, period_label text check(length(btrim(period_label)) between 1 and 100),
 room_overridden boolean not null default false, room_id uuid, room_name text,
 cancelled boolean not null default false, revision bigint not null default 0 check(revision>=0),
 check((start_time is null and end_time is null and period_label is null) or (start_time is not null and end_time is not null and end_time>start_time and period_label is not null)),
 check((not room_overridden and room_id is null and room_name is null) or (room_overridden and ((room_id is null and room_name is null) or (room_id is not null and room_name is not null and length(btrim(room_name)) between 1 and 200)))),
 foreign key(occurrence_id,timeline_id,organisation_id) references public.plannix_lesson_occurrences(id,timeline_id,organisation_id) on delete cascade
);
create index plannix_exceptions_date on public.plannix_lesson_exceptions(timeline_id,date_override) where date_override is not null;
create table public.plannix_schedule_audit (
 id bigint generated always as identity primary key, organisation_id uuid not null references public.plannix_organisations(id) on delete cascade,
 timeline_id uuid not null, actor_id uuid not null, operation text not null check(operation in ('allocate','select_preview')),
 occurred_at timestamptz not null default clock_timestamp(), revision bigint not null check(revision>=0),
 foreign key(timeline_id,organisation_id) references public.plannix_schedule_timelines(id,organisation_id) on delete cascade
);

-- Clock is not client-configurable. Explicit as_of below is a pure testable predicate;
-- every guard supplies the actual server clock after acquiring its scope lock.
create function private.plannix_schedule_london_date(instant timestamptz) returns date language sql immutable strict set search_path='' as $$
 select (instant at time zone 'Europe/London')::date
$$;
-- InitPlan array avoids repeating role/enrolment queries for every frozen row.
create function private.plannix_schedule_staff_orgs() returns uuid[] language sql stable security definer set search_path='' as $$
 select coalesce(array_agg(distinct m.organisation_id),'{}'::uuid[]) from public.plannix_organisation_users m
 join public.plannix_organisation_user_access_roles a on a.organisation_user_id=m.id
 join public.plannix_access_roles r on r.id=a.access_role_id
 where m.user_id=auth.uid() and r.name in ('Organisation Admin','Staff','Read Only')
$$;
create function private.plannix_schedule_can_read(org uuid, cls uuid default null, scope_timeline uuid default null) returns boolean
language sql stable security definer set search_path='' as $$
 select private.plannix_has_access_role(org,'Organisation Admin') or private.plannix_has_access_role(org,'Staff') or private.plannix_has_access_role(org,'Read Only')
 or (private.plannix_has_access_role(org,'Student') and case when cls is not null then private.plannix_student_is_in_class(cls,org)
 else exists(select 1 from public.plannix_lesson_occurrences o where o.organisation_id=org and (scope_timeline is null or o.timeline_id=scope_timeline) and private.plannix_student_is_in_class(o.class_id,org)) end)
$$;

create function private.plannix_schedule_guard() returns trigger language plpgsql set search_path='' as $$
declare org uuid; tid uuid; d date; old_date date; new_date date; v uuid; is_sealed boolean; room_record record;
begin
 if TG_OP='TRUNCATE' then raise exception using errcode='23514',message='P1_TRUNCATE_DISABLED'; end if;
 org:=case when TG_OP='DELETE' then old.organisation_id else new.organisation_id end;
 -- Only a genuine organisation-root cascade may erase immutable records.
 if TG_OP='DELETE' and not exists(select 1 from public.plannix_organisations where id=org) then return old; end if;
 if TG_OP='DELETE' then raise exception using errcode='23514',message='P1_HISTORY_DELETE_REQUIRES_ORGANISATION_ERASURE'; end if;
 tid:=coalesce((to_jsonb(new)->>'timeline_id')::uuid,(to_jsonb(new)->>'id')::uuid);
 perform 1 from public.plannix_academic_years y join public.plannix_schedule_timelines t on t.academic_year_id=y.id where t.id=tid and t.organisation_id=org for share of y;
 perform 1 from public.plannix_schedule_timelines where id=tid and organisation_id=org for update;
 d:=private.plannix_schedule_london_date(clock_timestamp());
 if TG_OP='UPDATE' and (new.organisation_id<>old.organisation_id or (TG_TABLE_NAME<>'plannix_schedule_selection' and tid<>coalesce((to_jsonb(old)->>'timeline_id')::uuid,(to_jsonb(old)->>'id')::uuid)) or (TG_TABLE_NAME='plannix_schedule_selection' and (to_jsonb(new)->>'academic_year_id') is distinct from (to_jsonb(old)->>'academic_year_id'))) then
  raise exception using errcode='23514',message='P1_SCOPE_IMMUTABLE'; end if;
 if TG_OP='UPDATE' and TG_TABLE_NAME in ('plannix_schedule_timelines','plannix_schedule_selection','plannix_lesson_occurrences','plannix_lesson_plans','plannix_lesson_exceptions','plannix_lesson_resources') and (to_jsonb(new)->>'revision')::bigint<>(to_jsonb(old)->>'revision')::bigint+1 then raise exception using errcode='40001',message='P1_REVISION_INCREMENT_REQUIRED'; end if;
 if TG_TABLE_NAME='plannix_schedule_timelines' then
  if TG_OP='UPDATE' and (to_jsonb(new)-'revision')<>(to_jsonb(old)-'revision') then raise exception using errcode='23514',message='P1_TIMELINE_IMMUTABLE'; end if;
 elsif TG_TABLE_NAME='plannix_schedule_selection' then
  if new.active then raise exception using errcode='23514',message='P1_ACTIVATION_DISABLED'; end if;
 elsif TG_TABLE_NAME='plannix_schedule_versions' then
  if TG_OP='UPDATE' then
   if old.sealed or not new.sealed or (to_jsonb(new)-'sealed')<>(to_jsonb(old)-'sealed') then raise exception using errcode='23514',message='P1_VERSION_IMMUTABLE'; end if;
  else
   if new.sealed or not exists(select 1 from public.plannix_schedule_timelines t where t.id=tid and new.effective_from between t.horizon_start and t.horizon_end)
    or new.effective_from<d then raise exception using errcode='23514',message='P1_INVALID_EFFECTIVE_DATE'; end if;
   if exists(select 1 from public.plannix_schedule_versions where timeline_id=tid) and (new.effective_from<=d or extract(isodow from new.effective_from)<>1) then
    raise exception using errcode='23514',message='P1_FUTURE_MONDAY_REQUIRED'; end if;
  end if;
 elsif TG_TABLE_NAME in ('plannix_schedule_series','plannix_schedule_audit') then
  if TG_OP='UPDATE' then raise exception using errcode='23514',message='P1_IMMUTABLE_RECORD'; end if;
 elsif TG_TABLE_NAME in ('plannix_schedule_periods','plannix_schedule_lines','plannix_schedule_closures') then
  select sealed into is_sealed from public.plannix_schedule_versions where id=new.version_id;
  if TG_OP='UPDATE' or is_sealed then raise exception using errcode='23514',message='P1_BUNDLE_IMMUTABLE'; end if;
  if TG_TABLE_NAME='plannix_schedule_periods' then
   if new.period_type='teaching' then
   if exists(select 1 from public.plannix_schedule_periods p where p.version_id=new.version_id and p.period_type='teaching' and p.start_time<new.end_time and new.start_time<p.end_time) then raise exception using errcode='23514',message='P1_TEACHING_PERIOD_OVERLAP'; end if;
   end if;
  end if;
  if TG_TABLE_NAME='plannix_schedule_lines' then
   if not exists(select 1 from public.plannix_schedule_periods p where p.version_id=new.version_id and p.id=new.period_id and p.period_type='teaching' and p.is_enabled and p.is_visible) then raise exception using errcode='23514',message='P1_ENABLED_TEACHING_PERIOD_REQUIRED'; end if;
  end if;
 elsif TG_TABLE_NAME='plannix_lesson_occurrences' then
  if TG_OP='UPDATE' then
   if (new.id,new.series_id,new.nominal_week,new.class_id) is distinct from (old.id,old.series_id,old.nominal_week,old.class_id) then raise exception using errcode='23514',message='P1_LESSON_IDENTITY_IMMUTABLE'; end if;
   select coalesce(e.date_override,old.base_date) into old_date from (select 1) x left join public.plannix_lesson_exceptions e on e.occurrence_id=old.id;
   if old.base_date<=d or old_date<=d then raise exception using errcode='23514',message='P1_COMPLETED_OR_TODAY_SCHEDULE_PROTECTED'; end if;
  end if;
  if not exists(select 1 from public.plannix_schedule_lines l join public.plannix_schedule_versions v on v.id=l.version_id where l.version_id=new.version_id and l.series_id=new.series_id and l.period_id=new.period_id and new.base_date=new.nominal_week+l.day_number and new.base_date>=v.effective_from) then raise exception using errcode='23514',message='P1_BASELINE_LINE_MISMATCH'; end if;
  if new.base_date<d or not exists(select 1 from public.plannix_schedule_timelines t where t.id=tid and new.base_date between t.horizon_start and t.horizon_end) then
   raise exception using errcode='23514',message='P1_DATE_OUTSIDE_WRITABLE_HORIZON'; end if;
 elsif TG_TABLE_NAME='plannix_lesson_exceptions' then
  if new.room_overridden and new.room_id is not null then
   if TG_OP='UPDATE' and old.room_overridden and old.room_id=new.room_id then
    if new.room_name is distinct from old.room_name then raise exception using errcode='23514',message='P1_EXCEPTION_METADATA_IMMUTABLE'; end if;
   else
    select name,is_active into room_record from public.plannix_rooms where id=new.room_id and organisation_id=org for share;
    if not found or not room_record.is_active then raise exception using errcode='23514',message='P1_ACTIVE_ROOM_SCOPE'; end if;
    if new.room_name is distinct from room_record.name then raise exception using errcode='23514',message='P1_EXCEPTION_ROOM_METADATA'; end if;
   end if;
  end if;
  select o.base_date,coalesce(e.date_override,o.base_date) into old_date,new_date from public.plannix_lesson_occurrences o left join public.plannix_lesson_exceptions e on e.occurrence_id=o.id where o.id=new.occurrence_id;
  if old_date<d or new_date<d or coalesce(new.date_override,old_date)<d or not exists(select 1 from public.plannix_schedule_timelines t where t.id=tid and coalesce(new.date_override,old_date) between t.horizon_start and t.horizon_end) then
   raise exception using errcode='23514',message='P1_COMPLETED_DATE_OR_HORIZON'; end if;
  if TG_OP='UPDATE' and new.occurrence_id<>old.occurrence_id then raise exception using errcode='23514',message='P1_LESSON_IDENTITY_IMMUTABLE'; end if;
 elsif TG_TABLE_NAME in ('plannix_lesson_plans','plannix_lesson_resources') then
  if TG_OP='UPDATE' and (new.occurrence_id<>old.occurrence_id or (TG_TABLE_NAME='plannix_lesson_resources' and to_jsonb(new)->>'id' is distinct from to_jsonb(old)->>'id')) then raise exception using errcode='23514',message='P1_LESSON_IDENTITY_IMMUTABLE'; end if;
 end if;
 return new;
end $$;

-- Revoke ALL, including platform-copied TRUNCATE/REFERENCES/TRIGGER grants.
do $$declare n text;begin
 foreach n in array array['plannix_schedule_timelines','plannix_schedule_selection','plannix_schedule_versions','plannix_schedule_series','plannix_schedule_periods','plannix_schedule_lines','plannix_schedule_closures','plannix_lesson_occurrences','plannix_lesson_plans','plannix_lesson_exceptions','plannix_lesson_resources','plannix_schedule_audit'] loop
  execute format('revoke all on public.%I from public,anon,authenticated,service_role',n);
  execute format('alter table public.%I enable row level security',n);
  execute format('grant select on public.%I to authenticated',n);
  if n in ('plannix_schedule_series','plannix_schedule_lines','plannix_lesson_occurrences') then
   execute format('create policy p1_read on public.%I for select to authenticated using(case when organisation_id=any((select private.plannix_schedule_staff_orgs())::uuid[]) then true else private.plannix_schedule_can_read(organisation_id,class_id) end)',n);
  elsif n in ('plannix_lesson_plans','plannix_lesson_exceptions','plannix_lesson_resources') then
   execute format('create policy p1_read on public.%I for select to authenticated using(exists(select 1 from public.plannix_lesson_occurrences o where o.id=occurrence_id and o.organisation_id=%I.organisation_id))',n,n);
  elsif n='plannix_schedule_audit' then
   execute format('create policy p1_read on public.%I for select to authenticated using(private.plannix_is_organisation_admin(organisation_id))',n);
  else
   execute format('create policy p1_read on public.%I for select to authenticated using(case when organisation_id=any((select private.plannix_schedule_staff_orgs())::uuid[]) then true else private.plannix_schedule_can_read(organisation_id,null,%I) end)',n,case when n='plannix_schedule_timelines' then 'id' else 'timeline_id' end);
  end if;
  execute format('create trigger p1_guard before insert or update or delete on public.%I for each row execute function private.plannix_schedule_guard()',n);
  execute format('create trigger p1_no_truncate before truncate on public.%I for each statement execute function private.plannix_schedule_guard()',n);
 end loop;
end $$;
revoke all on sequence public.plannix_schedule_audit_id_seq from public,anon,authenticated,service_role;

-- An anchor denotes Week A. A fully closed school week consumes no phase;
-- any open Monday-Friday day inside the frozen year makes it one teaching week.
create function private.plannix_schedule_week_code(target_version uuid,target_monday date) returns smallint
language sql stable set search_path='' as $$
 with v as (select v.*,t.horizon_start,t.horizon_end from public.plannix_schedule_versions v join public.plannix_schedule_timelines t on t.id=v.timeline_id where v.id=target_version),
 open_weeks as (
 select w::date monday from v cross join lateral generate_series(least(v.anchor_monday,target_monday)::timestamp,(greatest(v.anchor_monday,target_monday)-7)::timestamp,interval '7 days')w
 where exists(select 1 from generate_series(0,4)d where w::date+d between v.horizon_start and v.horizon_end and not exists(select 1 from public.plannix_schedule_closures c where c.version_id=v.id and w::date+d between c.start_date and c.end_date))
 ) select mod(mod((select count(*)::integer from open_weeks)*case when target_monday<v.anchor_monday then -1 else 1 end,v.cadence)+v.cadence,v.cadence)::smallint from v
$$;
-- Controlled allocation primitive for disposable fixtures and future P2 review.
-- It is NOT exposed to any application role or public RPC schema.
create function private.plannix_p1_allocate(target_timeline uuid, expected_revision bigint, effective date, cadence integer, anchor date, periods jsonb, lines jsonb, closures jsonb default '[]')
returns uuid language plpgsql set search_path='' as $$
declare t public.plannix_schedule_timelines; v uuid; e jsonb; sid uuid; cls uuid; p uuid; existing_class uuid; current_date_london date;
begin
 perform set_config('lock_timeout','2s',true);
 select * into t from public.plannix_schedule_timelines where id=target_timeline;
 if found then perform 1 from public.plannix_academic_years where id=t.academic_year_id for share; end if;
 select * into t from public.plannix_schedule_timelines where id=target_timeline for update;
 if not found then raise exception using errcode='P0002',message='P1_TIMELINE_NOT_FOUND'; end if;
 if not private.plannix_is_confirmed_user() or not private.plannix_is_organisation_admin(t.organisation_id)
 or not exists(select 1 from private.plannix_personal_organisations m where m.organisation_id=t.organisation_id and m.user_id=auth.uid()) then raise exception using errcode='42501',message='P1_PERSONAL_ADMIN_REQUIRED'; end if;
 if expected_revision is null or t.revision<>expected_revision then raise exception using errcode='40001',message='P1_REVISION_CONFLICT'; end if;
 if periods is null or lines is null or closures is null or jsonb_typeof(periods)<>'array' or jsonb_typeof(lines)<>'array' or jsonb_typeof(closures)<>'array' or jsonb_array_length(periods) not between 1 and 30 or jsonb_array_length(lines)>120 or jsonb_array_length(closures)>200 then raise exception using errcode='22023',message='P1_INVALID_BUNDLE'; end if;
 if effective is null or cadence is null or anchor is null or effective<coalesce((select max(effective_from) from public.plannix_schedule_versions where timeline_id=t.id),effective) then raise exception using errcode='22023',message='P1_APPEND_ONLY_VERSION_REQUIRED'; end if;
 current_date_london:=private.plannix_schedule_london_date(clock_timestamp());
 if anchor<t.horizon_start-(extract(isodow from t.horizon_start)::integer-1) or anchor>t.horizon_end then raise exception using errcode='22023',message='P1_ANCHOR_OUTSIDE_HORIZON'; end if;
 if exists(select 1 from public.plannix_lesson_occurrences o left join public.plannix_lesson_plans p on p.occurrence_id=o.id left join public.plannix_lesson_exceptions x on x.occurrence_id=o.id left join public.plannix_lesson_resources r on r.occurrence_id=o.id and not r.removed
 where o.timeline_id=t.id and (o.base_date>=effective or coalesce(x.date_override,o.base_date)>=effective) and (p.occurrence_id is not null or x.occurrence_id is not null or r.id is not null)) then raise exception using errcode='23514',message='P1_PLANNED_FUTURE_CONFLICT'; end if;
 insert into public.plannix_schedule_versions(timeline_id,organisation_id,effective_from,cadence,anchor_monday,actor_id) values(t.id,t.organisation_id,effective,cadence,anchor,auth.uid()) returning id into v;
 for e in select value from jsonb_array_elements(periods) loop
  insert into public.plannix_schedule_periods(version_id,timeline_id,organisation_id,id,label,sort_order,start_time,end_time,period_type,period_number,is_enabled,is_visible)
  values(v,t.id,t.organisation_id,(e->>'id')::uuid,e->>'label',(e->>'order')::integer,(e->>'startTime')::time,(e->>'endTime')::time,coalesce(e->>'type','teaching'),
   case when coalesce(e->>'type','teaching')='teaching' then case when e ? 'number' then (e->>'number')::integer when e ? 'periodNumber' then (e->>'periodNumber')::integer else (e->>'order')::integer+1 end else (e->>'number')::integer end,coalesce((e->>'enabled')::boolean,true),coalesce((e->>'visible')::boolean,true));
 end loop;
 for e in select value from jsonb_array_elements(lines) loop
  sid:=(e->>'seriesId')::uuid;cls:=(e->>'classId')::uuid;p:=(e->>'periodId')::uuid;
  if not exists(select 1 from public.plannix_classes c where c.id=cls and c.organisation_id=t.organisation_id and c.academic_year_id=t.academic_year_id for share) then raise exception using errcode='23514',message='P1_CLASS_SCOPE'; end if;
  if not(e ? 'roomId') then raise exception using errcode='22023',message='P1_EXPLICIT_ROOM_REQUIRED'; end if;
  if e->>'roomId' is not null and not exists(select 1 from public.plannix_rooms r where r.id=(e->>'roomId')::uuid and r.organisation_id=t.organisation_id and (r.is_active or r.id=(select prior.room_id from public.plannix_schedule_lines prior join public.plannix_schedule_versions pv on pv.id=prior.version_id where prior.timeline_id=t.id and prior.series_id=sid and pv.id=(select id from public.plannix_schedule_versions where timeline_id=t.id and sealed order by effective_from desc limit 1))) for share) then raise exception using errcode='23514',message='P1_ACTIVE_ROOM_SCOPE'; end if;
  select class_id into existing_class from public.plannix_schedule_series where timeline_id=t.id and id=sid;
  if found and existing_class<>cls then raise exception using errcode='23514',message='P1_LINEAGE_CLASS_MISMATCH'; end if;
  insert into public.plannix_schedule_series values(sid,t.id,t.organisation_id,cls) on conflict do nothing;
  insert into public.plannix_schedule_lines values(v,t.id,t.organisation_id,sid,cls,
   (select name from public.plannix_classes where id=cls),(e->>'week')::smallint,(e->>'day')::smallint,p,(e->>'roomId')::uuid,
   (select name from public.plannix_rooms where id=(e->>'roomId')::uuid));
  if (e->>'week')::integer>=cadence then raise exception using errcode='22023',message='P1_CYCLE_LINE_INVALID'; end if;
 end loop;
 for e in select value from jsonb_array_elements(closures) loop
  insert into public.plannix_schedule_closures(version_id,timeline_id,organisation_id,start_date,end_date,label,holiday_type,closure_type) values(v,t.id,t.organisation_id,(e->>'start')::date,(e->>'end')::date,e->>'label',coalesce(e->>'holidayType','school'),e->>'closureType');
 end loop;
 -- Only future unplanned baseline rows can be superseded; never delete identities.
 update public.plannix_lesson_occurrences set superseded=true,revision=revision+1 where timeline_id=t.id and base_date>=effective;
 with weeks as materialized (
 select w::date monday,private.plannix_schedule_week_code(v,w::date) code
 from generate_series((effective-(extract(isodow from effective)::integer-1))::timestamp,t.horizon_end::timestamp,interval '7 days')w)
 insert into public.plannix_lesson_occurrences(timeline_id,organisation_id,series_id,nominal_week,version_id,class_id,base_date,period_id)
 select t.id,t.organisation_id,l.series_id,w.monday,v,l.class_id,w.monday+l.day_number,l.period_id
 from weeks w join public.plannix_schedule_lines l on l.version_id=v and l.week_code=w.code
 where w.monday+l.day_number between effective and t.horizon_end
 and not exists(select 1 from public.plannix_schedule_closures c where c.version_id=v and w.monday+l.day_number between c.start_date and c.end_date)
 on conflict(timeline_id,series_id,nominal_week) do update set version_id=excluded.version_id,base_date=excluded.base_date,period_id=excluded.period_id,superseded=false,revision=plannix_lesson_occurrences.revision+1;
 update public.plannix_schedule_versions set sealed=true where id=v;
 update public.plannix_schedule_timelines set revision=revision+1 where id=t.id;
 insert into public.plannix_schedule_audit(organisation_id,timeline_id,actor_id,operation,revision) values(t.organisation_id,t.id,auth.uid(),'allocate',t.revision+1);
 return v;
end $$;

create function private.plannix_p1_prepare(target_year uuid) returns uuid language plpgsql set search_path='' as $$
declare y public.plannix_academic_years; result uuid;
begin
 select * into y from public.plannix_academic_years where id=target_year for share;
 if not found or not private.plannix_is_confirmed_user() or not private.plannix_is_organisation_admin(y.organisation_id) or not exists(select 1 from private.plannix_personal_organisations where user_id=auth.uid() and organisation_id=y.organisation_id) then raise exception using errcode='42501',message='P1_PERSONAL_ADMIN_REQUIRED'; end if;
 insert into public.plannix_schedule_timelines(organisation_id,academic_year_id,horizon_start,horizon_end) values(y.organisation_id,y.id,y.start_date,y.end_date) returning id into result;
 return result;
end $$;
create function private.plannix_p1_select_preview(target_timeline uuid, expected_revision bigint, expected_selection_revision bigint default null) returns void language plpgsql set search_path='' as $$
declare t public.plannix_schedule_timelines; selected_rev bigint;
begin
 select * into t from public.plannix_schedule_timelines where id=target_timeline;
 if found then perform 1 from public.plannix_academic_years where id=t.academic_year_id for update; end if;
 select * into t from public.plannix_schedule_timelines where id=target_timeline for update;
 if not found or not private.plannix_is_confirmed_user() or not private.plannix_is_organisation_admin(t.organisation_id) or not exists(select 1 from private.plannix_personal_organisations where user_id=auth.uid() and organisation_id=t.organisation_id) then raise exception using errcode='42501',message='P1_PERSONAL_ADMIN_REQUIRED'; end if;
 if expected_revision is null or t.revision<>expected_revision then raise exception using errcode='40001',message='P1_REVISION_CONFLICT'; end if;
 select revision into selected_rev from public.plannix_schedule_selection where organisation_id=t.organisation_id and academic_year_id=t.academic_year_id for update;
 if selected_rev is distinct from expected_selection_revision then raise exception using errcode='40001',message='P1_SELECTION_REVISION_CONFLICT'; end if;
 insert into public.plannix_schedule_selection(organisation_id,academic_year_id,timeline_id) values(t.organisation_id,t.academic_year_id,t.id)
 on conflict(organisation_id,academic_year_id) do update set timeline_id=excluded.timeline_id,revision=plannix_schedule_selection.revision+1;
 insert into public.plannix_schedule_audit(organisation_id,timeline_id,actor_id,operation,revision) values(t.organisation_id,t.id,auth.uid(),'select_preview',t.revision);
end $$;

-- Single authoritative preview resolver. Reads allocate nothing; selection is P1 preview only.
create function public.plannix_resolve_schedule_week(target_year uuid, target_monday date, target_timeline uuid default null)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare t public.plannix_schedule_timelines; result jsonb;
begin
 if auth.uid() is null or not private.plannix_is_confirmed_user() then raise exception using errcode='42501',message='Authentication is required.'; end if;
 if target_monday is null or extract(isodow from target_monday)<>1 then raise exception using errcode='22023',message='P1_MONDAY_REQUIRED'; end if;
 select x.* into t from public.plannix_schedule_timelines x where x.academic_year_id=target_year and x.id=coalesce(target_timeline,(select s.timeline_id from public.plannix_schedule_selection s where s.academic_year_id=target_year and s.organisation_id=x.organisation_id));
 if not found then raise exception using errcode='P0002',message='P1_TIMELINE_UNAVAILABLE'; end if;
 if not exists(select 1 from public.plannix_schedule_versions where timeline_id=t.id and sealed) then raise exception using errcode='P0002',message='P1_TIMELINE_NOT_PUBLISHED'; end if;
 if target_monday+6<(select min(effective_from) from public.plannix_schedule_versions where timeline_id=t.id and sealed) then raise exception using errcode='22023',message='P1_BEFORE_TIMELINE_START'; end if;
 if exists(select 1 from public.plannix_lesson_occurrences o join public.plannix_schedule_versions v on v.id=o.version_id where o.timeline_id=t.id and not v.sealed) then raise exception using errcode='55000',message='P1_INCOMPLETE_RESOLUTION'; end if;
 if target_monday>t.horizon_end or target_monday+6<t.horizon_start then raise exception using errcode='22023',message='P1_OUTSIDE_ALLOCATED_HORIZON'; end if;
 select jsonb_build_object('contractVersion',2,'mode','preview','active',false,'timelineId',t.id,'academicYearId',t.academic_year_id,'organisationId',t.organisation_id,'revision',t.revision,'weekStartDate',target_monday,
 'startsOn',(select min(effective_from) from public.plannix_schedule_versions where timeline_id=t.id and sealed),'horizonEnd',t.horizon_end,'complete',true,
 'bundles',coalesce((select jsonb_agg(jsonb_build_object('versionId',v.id,'effectiveFrom',v.effective_from,'cadence',v.cadence,'anchorMonday',v.anchor_monday,
 'periods',(select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'label',p.label,'order',p.sort_order,'startTime',p.start_time,'endTime',p.end_time,'type',p.period_type,'number',p.period_number,'enabled',p.is_enabled,'visible',p.is_visible) order by p.sort_order,p.id),'[]'::jsonb) from public.plannix_schedule_periods p where p.version_id=v.id),
 'closures',(select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'label',c.label,'startDate',c.start_date,'endDate',c.end_date,'holidayType',c.holiday_type,'closureType',c.closure_type) order by c.start_date,c.id),'[]'::jsonb) from public.plannix_schedule_closures c where c.version_id=v.id)) order by v.effective_from)
 from public.plannix_schedule_versions v where v.timeline_id=t.id and v.sealed and (
 (v.effective_from<=target_monday+6 and not exists(select 1 from public.plannix_schedule_versions later where later.timeline_id=t.id and later.sealed and later.effective_from>v.effective_from and later.effective_from<=target_monday))
 or exists(select 1 from public.plannix_lesson_occurrences b left join public.plannix_lesson_exceptions x on x.occurrence_id=b.id where b.version_id=v.id and not b.superseded and coalesce(x.date_override,b.base_date) between target_monday and target_monday+6))),'[]'::jsonb),
 'lessons',coalesce(jsonb_agg(jsonb_build_object(
 'id',o.id,'classId',o.class_id,'className',l.class_name,'date',coalesce(e.date_override,o.base_date),'periodId',o.period_id,'periodLabel',coalesce(e.period_label,p.label),
 'startTime',coalesce(e.start_time,p.start_time),'endTime',coalesce(e.end_time,p.end_time),'roomId',case when e.room_overridden then e.room_id else l.room_id end,
 'roomName',case when e.room_overridden then e.room_name else l.room_name end,'cancelled',coalesce(e.cancelled,false),
 'resources',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'url',r.url,'label',r.label,'revision',r.revision) order by r.sort_order,r.id) from public.plannix_lesson_resources r where r.occurrence_id=o.id and not r.removed),'[]'::jsonb),'title',coalesce(n.title,''),'notes',coalesce(n.notes,''),'scheduleRevision',o.revision,'planRevision',coalesce(n.revision,0)) order by coalesce(e.date_override,o.base_date),coalesce(e.start_time,p.start_time),o.id) filter(where o.id is not null),'[]'::jsonb)) into result
 from public.plannix_lesson_occurrences o join public.plannix_schedule_versions v on v.id=o.version_id and v.sealed
 join public.plannix_schedule_lines l on l.version_id=o.version_id and l.series_id=o.series_id
 join public.plannix_schedule_periods p on p.version_id=o.version_id and p.id=o.period_id
 left join public.plannix_lesson_exceptions e on e.occurrence_id=o.id left join public.plannix_lesson_plans n on n.occurrence_id=o.id
 where o.timeline_id=t.id and o.id in (
 select b.id from public.plannix_lesson_occurrences b where b.timeline_id=t.id and b.base_date between target_monday and target_monday+6
 union select x.occurrence_id from public.plannix_lesson_exceptions x where x.timeline_id=t.id and x.date_override between target_monday and target_monday+6
 ) and not o.superseded and coalesce(e.date_override,o.base_date) between target_monday and target_monday+6;
 return result;
end $$;

-- No function inherits PUBLIC/default EXECUTE. Only read helpers and resolver are granted.
revoke all on function private.plannix_schedule_week_code(uuid,date),private.plannix_schedule_staff_orgs(),private.plannix_schedule_london_date(timestamptz),private.plannix_schedule_can_read(uuid,uuid,uuid),private.plannix_schedule_guard(),private.plannix_p1_allocate(uuid,bigint,date,integer,date,jsonb,jsonb,jsonb),private.plannix_p1_prepare(uuid),private.plannix_p1_select_preview(uuid,bigint,bigint),public.plannix_resolve_schedule_week(uuid,date,uuid) from public,anon,authenticated,service_role;
grant execute on function private.plannix_schedule_staff_orgs(),private.plannix_schedule_can_read(uuid,uuid,uuid),public.plannix_resolve_schedule_week(uuid,date,uuid) to authenticated;
comment on function public.plannix_resolve_schedule_week(uuid,date,uuid) is 'P1 preview only. No runtime selection, allocation or activation. Existing provisioning and default timetable unchanged.';
