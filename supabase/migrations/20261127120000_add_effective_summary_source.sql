begin;
-- Owner-only copies of the reviewed reader bodies share their dated resolution
-- without granting the service role an unrestricted timetable read capability.
-- The public snapshot's existing confirmed personal-owner/year boundary is kept.
create function private.plannix_p35_check_scope(target_user uuid,target_year uuid)
returns void language plpgsql stable security invoker set search_path='' as $$
begin
 perform private.plannix_confirm_push_user(target_user);
 if not exists(select 1 from private.plannix_morning_summary_year(target_user,target_year)) then
  raise exception using errcode='42501',message='Daily summary is unavailable.';
 end if;
end$$;
revoke all on function private.plannix_p35_check_scope(uuid,uuid) from public,anon,authenticated,service_role;

do $copies$
declare s text;original text;pair text[];
begin
 foreach pair slice 1 in array array[
 ['plannix_resolve_schedule_week','plannix_p35_resolve_schedule_week'],
 ['plannix_read_schedule_week','plannix_p35_read_schedule_week'],
 ['plannix_read_lesson_week','plannix_p35_read_lesson_week']]
 loop
  original:=pg_get_functiondef(('public.'||pair[1]||'(uuid,date,uuid)')::regprocedure);
  s:=replace(original,'public.'||pair[1]||'(','private.'||pair[2]||'(');
  s:=replace(s,'(target_year uuid,','(target_user uuid, target_year uuid,');
  s:=replace(s,'public.plannix_resolve_schedule_week(target_year,','private.plannix_p35_resolve_schedule_week(target_user,target_year,');
  s:=replace(s,'public.plannix_read_schedule_week(target_year,','private.plannix_p35_read_schedule_week(target_user,target_year,');
  s:=replace(s,$q$if auth.uid() is null or not private.plannix_is_confirmed_user() then raise exception using errcode='42501',message='Authentication is required.'; end if;$q$,'perform private.plannix_p35_check_scope(target_user,target_year);');
  s:=replace(s,$q$if not private.plannix_is_confirmed_user() then raise exception using errcode='42501',message='P1_CONFIRMED_USER_REQUIRED';end if;$q$,'perform private.plannix_p35_check_scope(target_user,target_year);');
  if s=original or position('private.'||pair[2] in s)=0 or position('auth.uid()' in s)>0 or position('private.plannix_is_confirmed_user()' in s)>0 then raise exception 'P35 scoped reader copy mismatch';end if;
  execute s;
  execute format('revoke all on function private.%I(uuid,uuid,date,uuid) from public,anon,authenticated,service_role',pair[2]);
 end loop;
 -- Preserve the exact prior legacy resolver for explicit pre-activation only.
 s:=replace(pg_get_functiondef('public.plannix_morning_summary_snapshot(uuid,uuid,date)'::regprocedure),'public.plannix_morning_summary_snapshot(','private.plannix_p35_legacy_summary_snapshot(');
 execute s;
 revoke all on function private.plannix_p35_legacy_summary_snapshot(uuid,uuid,date) from public,anon,authenticated,service_role;
end$copies$;


-- Every live claim/dispatch/detail gate uses this same source decision. Keep
-- all existing lease/session/device/consent checks in their original routines.
create function private.plannix_p35_summary_day_open(target_user uuid,target_year uuid,target_date date)
returns boolean language plpgsql stable security invoker set search_path='' as $$
declare scope record;doc jsonb;monday date;
begin
 if target_date is null or extract(isodow from target_date) not between 1 and 5 then return false;end if;
 if not exists(select 1 from auth.users where id=target_user and email_confirmed_at is not null) then return false;end if;
 select * into scope from private.plannix_morning_summary_year(target_user,target_year);
 if not found or target_date not between scope.year_start and scope.year_end then return false;end if;
 monday:=target_date-(extract(isodow from target_date)::integer-1);
 doc:=private.plannix_p35_read_lesson_week(target_user,target_year,monday,null);
 if doc->>'state' in ('not_activated','scheduled') and doc->'active'='false'::jsonb and doc->'lessons'='[]'::jsonb and (doc->>'academicYearId')::uuid=target_year and (doc->>'weekStartDate')::date=monday then
  return not exists(select 1 from public.plannix_holidays h where h.academic_year_id=target_year and target_date between h.start_date and h.end_date);
 end if;
 if doc->>'state' is distinct from 'ready' or doc->'complete' is distinct from 'true'::jsonb or doc->'active' is distinct from 'true'::jsonb or (doc->>'organisationId')::uuid is distinct from scope.organisation_id then return false;end if;
 return exists(select 1 from jsonb_array_elements(doc->'days')d where (d->>'date')::date=target_date and d->'closed'='false'::jsonb);
end$$;
revoke all on function private.plannix_p35_summary_day_open(uuid,uuid,date) from public,anon,authenticated,service_role;

create or replace function public.plannix_morning_summary_snapshot(target_user uuid,target_year uuid,target_date date)
returns jsonb language plpgsql security definer set search_path='' as $$
declare scope record;doc jsonb;day jsonb;events jsonb;monday date;
begin
 perform private.plannix_p35_check_scope(target_user,target_year);
 select * into strict scope from private.plannix_morning_summary_year(target_user,target_year);
 if target_date is null or target_date not between scope.year_start and scope.year_end or extract(isodow from target_date) not between 1 and 5 then
  raise exception using errcode='P0002',message='Daily summary is unavailable.';
 end if;
 monday:=target_date-(extract(isodow from target_date)::integer-1);
 doc:=private.plannix_p35_read_lesson_week(target_user,target_year,monday,null);
 if doc->>'state' in ('not_activated','scheduled') and doc->'active'='false'::jsonb and doc->'lessons'='[]'::jsonb and (doc->>'academicYearId')::uuid=target_year and (doc->>'weekStartDate')::date=monday then
  return private.plannix_p35_legacy_summary_snapshot(target_user,target_year,target_date)||jsonb_build_object('source','legacy','sourceDecision',doc);
 end if;
 if doc->>'state'<>'ready' or doc->'complete' is distinct from 'true'::jsonb or doc->'active' is distinct from 'true'::jsonb or (doc->>'organisationId')::uuid is distinct from scope.organisation_id then
  raise exception using errcode='55000',message='Daily summary is unavailable.';
 end if;
 select d into day from jsonb_array_elements(doc->'days')d where (d->>'date')::date=target_date;
 if day is null or day->'closed' is distinct from 'false'::jsonb then raise exception using errcode='P0002',message='Daily summary is unavailable.';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'date',e.event_date,'title',e.title,'startTime',left(e.start_time::text,5),'endTime',left(e.end_time::text,5),'location',e.location) order by e.start_time nulls first,e.title,e.id),'[]'::jsonb) into events
 from private.plannix_personal_events e where e.owner_organisation_user_id=scope.membership_id and e.academic_year_id=target_year and e.event_date=target_date;
 return jsonb_build_object('source','dated','date',target_date,'year',jsonb_build_object('id',target_year,'organisationId',scope.organisation_id,'startDate',scope.year_start,'endDate',scope.year_end),'lessonWeek',doc,'events',events);
end$$;
-- CREATE OR REPLACE keeps the existing owner, signature, security and EXECUTE ACL.

do $calendar_gates$declare s text;original text;begin
 original:=pg_get_functiondef('private.plannix_claim_morning_summary_pilot_jobs_at(timestamp with time zone,integer,uuid)'::regprocedure);
 s:=replace(original,$old$not exists (select 1 from public.plannix_holidays as h
        where h.academic_year_id=p.academic_year_id and due.target_date between h.start_date and h.end_date)$old$,$new$private.plannix_p35_summary_day_open(p.user_id,p.academic_year_id,due.target_date)$new$);
 if s=original or position('public.plannix_holidays' in s)>0 then raise exception 'P35 calendar gate patch mismatch: private-plannix_claim_morning_summary_pilot_jobs_at';end if;execute s;
 original:=pg_get_functiondef('private.plannix_claim_morning_summary_device_at(uuid,date,uuid,text,bigint,uuid,timestamp with time zone)'::regprocedure);
 s:=replace(original,$old$exists (select 1 from public.plannix_holidays as h
      where h.academic_year_id=target_year and target_date between h.start_date and h.end_date)$old$,$new$not private.plannix_p35_summary_day_open(target_user,target_year,target_date)$new$);
 if s=original or position('public.plannix_holidays' in s)>0 then raise exception 'P35 calendar gate patch mismatch: private-plannix_claim_morning_summary_device_at';end if;execute s;
 original:=pg_get_functiondef('private.plannix_morning_summary_dispatch_seconds_at(uuid,date,uuid,text,uuid,bigint,uuid,timestamp with time zone,interval)'::regprocedure);
 s:=replace(original,$old$exists (select 1 from public.plannix_holidays as h
      where h.academic_year_id=target_year and target_date between h.start_date and h.end_date)$old$,$new$not private.plannix_p35_summary_day_open(target_user,target_year,target_date)$new$);
 if s=original or position('public.plannix_holidays' in s)>0 then raise exception 'P35 calendar gate patch mismatch: private-plannix_morning_summary_dispatch_seconds_at';end if;execute s;
 original:=pg_get_functiondef('public.plannix_authorize_morning_summary_detail(uuid,text,uuid,uuid,uuid)'::regprocedure);
 s:=replace(original,$old$exists (select 1 from public.plannix_holidays as h
      where h.academic_year_id=job.academic_year_id
        and job.london_date between h.start_date and h.end_date)$old$,$new$not private.plannix_p35_summary_day_open(authorized.owner_id,job.academic_year_id,job.london_date)$new$);
 if s=original or position('public.plannix_holidays' in s)>0 then raise exception 'P35 calendar gate patch mismatch: plannix_authorize_morning_summary_detail';end if;execute s;
end$calendar_gates$;
commit;
