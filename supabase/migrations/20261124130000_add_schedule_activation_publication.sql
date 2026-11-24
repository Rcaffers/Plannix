begin;
-- The selector can be armed in advance; ordinary legacy use continues until this date.
alter table public.plannix_schedule_selection add column effective_from date;
alter table public.plannix_schedule_selection add constraint plannix_schedule_selection_cutover check(not active or effective_from is not null);
-- P2 Part 1. No provisioning, release gate or legacy source pointer is enabled here.
create table private.plannix_schedule_release_gate(singleton boolean primary key default true check(singleton),ready boolean not null default false);
insert into private.plannix_schedule_release_gate values(true,false);
create table private.plannix_schedule_epochs(organisation_id uuid primary key references public.plannix_organisations(id) on delete cascade,revision bigint not null default 0 check(revision>=0));
create table private.plannix_schedule_requests(
 organisation_id uuid not null references public.plannix_organisations(id) on delete cascade,
 actor_id uuid not null,request_id uuid not null,academic_year_id uuid not null,
 foreign key(academic_year_id,organisation_id) references public.plannix_academic_years(id,organisation_id) on delete cascade,
 action text not null check(action in ('prepare','activate','publish')),payload_hash text not null,
 timeline_id uuid,foreign key(timeline_id,organisation_id,academic_year_id) references public.plannix_schedule_timelines(id,organisation_id,academic_year_id) on delete cascade,
 result jsonb,transaction_id xid8 not null default pg_current_xact_id(),created_at timestamptz not null default clock_timestamp(),
 primary key(organisation_id,actor_id,request_id));
create table private.plannix_schedule_previews(
 id uuid primary key,organisation_id uuid not null references public.plannix_organisations(id) on delete cascade,
 actor_id uuid not null,academic_year_id uuid not null,
 foreign key(academic_year_id,organisation_id) references public.plannix_academic_years(id,organisation_id) on delete cascade,
 timeline_id uuid not null,foreign key(timeline_id,organisation_id,academic_year_id) references public.plannix_schedule_timelines(id,organisation_id,academic_year_id) on delete cascade,
 action text not null check(action in ('activate','publish')),candidate jsonb not null,payload_hash text not null,summary jsonb not null,
 timeline_revision bigint not null,selection_revision bigint,source_hash text not null,
 expires_at timestamptz not null default clock_timestamp()+interval '15 minutes',consumed_by uuid);
do $$declare n text;begin foreach n in array array['plannix_schedule_release_gate','plannix_schedule_epochs','plannix_schedule_requests','plannix_schedule_previews'] loop
 execute format('alter table private.%I enable row level security',n);
 execute format('revoke all on private.%I from public,anon,authenticated,service_role',n);
end loop;end$$;

create function private.plannix_p2_lock(org uuid) returns void language plpgsql set search_path='' as $$begin
 perform set_config('lock_timeout','2s',true);
 perform pg_advisory_xact_lock(hashtextextended('plannix-p2:'||org::text,0));
end$$;
-- Invoker readers need the business date, not access to internal tables or clock fixtures.
create function private.plannix_p2_london_today() returns date language sql volatile security definer set search_path='' as $$select private.plannix_schedule_london_date(clock_timestamp())$$;
create function private.plannix_p2_authorize(yr uuid) returns uuid language plpgsql set search_path='' as $$declare org uuid;begin
 select organisation_id into org from public.plannix_academic_years where id=yr;
 if org is null or not private.plannix_is_confirmed_user() or not private.plannix_is_organisation_admin(org) or not exists(select 1 from private.plannix_personal_organisations where user_id=auth.uid() and organisation_id=org) then
 raise exception using errcode='42501',message='P2_PERSONAL_ADMIN_REQUIRED';end if;
 return org;
end$$;
create function private.plannix_p2_source(org uuid,yr uuid) returns text language sql stable set search_path='' as $$
 select encode(sha256(convert_to(jsonb_build_array(
 (select revision from private.plannix_schedule_epochs where organisation_id=org),
 (select to_jsonb(y) from public.plannix_academic_years y where id=yr),
 (select jsonb_agg(to_jsonb(c) order by id) from public.plannix_classes c where organisation_id=org and academic_year_id=yr),
 (select jsonb_agg(to_jsonb(r) order by id) from public.plannix_rooms r where organisation_id=org))::text,'UTF8')),'hex')
$$;
-- Serialise BEFORE existing RPCs take row locks. Invoker security and ACLs remain unchanged.
create function private.plannix_p2_before_legacy(org uuid) returns void language plpgsql security definer set search_path='' as $$declare locked_org uuid;begin
 if private.plannix_is_confirmed_user() and private.plannix_is_organisation_admin(org) and exists(select 1 from private.plannix_personal_organisations where organisation_id=org) then
  for locked_org in select organisation_id from private.plannix_personal_organisations m where private.plannix_is_organisation_admin(m.organisation_id) order by organisation_id loop perform private.plannix_p2_lock(locked_org);end loop;
 end if;
end$$;
create function private.plannix_p2_before_legacy(org uuid,yr uuid) returns void language plpgsql security definer set search_path='' as $$begin
 perform private.plannix_p2_before_legacy(org);
 if private.plannix_is_confirmed_user() and private.plannix_is_organisation_admin(org) and exists(select 1 from public.plannix_schedule_selection where organisation_id=org and academic_year_id=yr and active and effective_from<=private.plannix_schedule_london_date(clock_timestamp())) then raise exception using errcode='P2001',message='PLANNER_LEGACY_SAVE_BLOCKED';end if;
end$$;
do $$declare f record;d text;patched text;begin
 for f in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace where (n.nspname='private' and p.proname='plannix_reconcile_session_collection') or (n.nspname='public' and p.proname in ('plannix_save_academic_year','plannix_save_classes','plannix_save_timetable_layout','plannix_apply_timetable_session_batch','plannix_remove_dated_timetable_override','plannix_delete_room')) loop
 d:=pg_get_functiondef(f.oid);patched:=regexp_replace(d,E'\n[bB][eE][gG][iI][nN]\\s*\n',E'\nBEGIN\n  perform private.plannix_p2_before_legacy(target_organisation_id);\n');
 if f.oid<> 'public.plannix_delete_room(uuid,uuid)'::regprocedure then patched:=replace(patched,'perform private.plannix_p2_before_legacy(target_organisation_id);','perform private.plannix_p2_before_legacy(target_organisation_id,target_academic_year_id);');end if;
 if patched=d then raise exception 'P2 legacy entry point patch mismatch: %',f.oid::regprocedure;end if;execute patched;
 end loop;
end$$;
-- Direct Data API statement entry acquires locks before tuple locks; derive scopes from verified identity.
create function private.plannix_p2_legacy_statement() returns trigger language plpgsql security definer set search_path='' as $$declare org uuid;begin
 if TG_OP='TRUNCATE' then
  -- TRUNCATE has no row scope. Lock every affected personal scope, then invalidate previews.
  for org in select organisation_id from private.plannix_personal_organisations order by organisation_id loop
   perform private.plannix_p2_lock(org);
   insert into private.plannix_schedule_epochs values(org,1) on conflict(organisation_id) do update set revision=plannix_schedule_epochs.revision+1;
  end loop;
 else
  for org in select m.organisation_id from private.plannix_personal_organisations m where private.plannix_is_confirmed_user() and private.plannix_is_organisation_admin(m.organisation_id) order by m.organisation_id loop perform private.plannix_p2_lock(org);end loop;
 end if;
 if TG_OP='TRUNCATE' and exists(select 1 from public.plannix_schedule_selection where active and effective_from<=private.plannix_schedule_london_date(clock_timestamp())) then raise exception using errcode='P2001',message='PLANNER_LEGACY_SAVE_BLOCKED';end if;
 return null;
end$$;
create function private.plannix_p2_legacy_row() returns trigger language plpgsql security definer set search_path='' as $$declare doc jsonb;org uuid;yr uuid;other jsonb;begin
 doc:=case when TG_OP='DELETE' then to_jsonb(old) else to_jsonb(new) end;
 -- Check both old and new scopes; moving a row cannot evade a protected source.
 for other in select doc union select to_jsonb(old) where TG_OP='UPDATE' loop
 org:=(other->>'organisation_id')::uuid;yr:=(other->>'academic_year_id')::uuid;
 if TG_TABLE_NAME='plannix_academic_years' then yr:=(other->>'id')::uuid;end if;
 if (org is null or yr is null) and other ? 'timetable_id' then select organisation_id,academic_year_id into org,yr from public.plannix_timetables where id=(other->>'timetable_id')::uuid;end if;
 if yr is null and other ? 'session_id' then select academic_year_id into yr from public.plannix_timetable_sessions where id=(other->>'session_id')::uuid;end if;
 if org is null and yr is not null then select organisation_id into org from public.plannix_academic_years where id=yr;end if;
 if org is null or not exists(select 1 from public.plannix_organisations where id=org) then continue;end if;
 if not exists(select 1 from private.plannix_personal_organisations where organisation_id=org) then continue;end if;
 perform private.plannix_p2_lock(org);
 if TG_TABLE_NAME<>'plannix_rooms' and exists(select 1 from public.plannix_schedule_selection where organisation_id=org and academic_year_id=yr and active and effective_from<=private.plannix_schedule_london_date(clock_timestamp())) then raise exception using errcode='P2001',message='PLANNER_LEGACY_SAVE_BLOCKED';end if;
 insert into private.plannix_schedule_epochs values(org,1) on conflict(organisation_id) do update set revision=plannix_schedule_epochs.revision+1;
 end loop;
 return case when TG_OP='DELETE' then old else new end;
end$$;
do $$declare n text;begin foreach n in array array['plannix_academic_years','plannix_terms','plannix_holidays','plannix_classes','plannix_rooms','plannix_timetables','plannix_timetable_weeks','plannix_timetable_periods','plannix_timetable_session_collections','plannix_timetable_sessions','plannix_session_teachers'] loop
 execute format('create trigger p2_legacy_entry before insert or update or delete or truncate on public.%I for each statement execute function private.plannix_p2_legacy_statement()',n);
 execute format('create trigger p2_legacy_fence before insert or update or delete on public.%I for each row execute function private.plannix_p2_legacy_row()',n);
end loop;end$$;
-- Activation is possible only while the release gate AND an authorized transaction receipt agree.
alter table public.plannix_schedule_selection drop constraint plannix_schedule_selection_active_check;
create function private.plannix_p2_selection_allowed(org uuid,yr uuid,tid uuid) returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select ready from private.plannix_schedule_release_gate where singleton),false) and exists(select 1 from private.plannix_schedule_requests where organisation_id=org and academic_year_id=yr and timeline_id=tid and actor_id=auth.uid() and action='activate' and result is null and transaction_id=pg_current_xact_id())
$$;
do $$declare d text;p text;begin
 d:=pg_get_functiondef('private.plannix_schedule_guard()'::regprocedure);
 p:=replace(d,'if new.active then raise exception using errcode=''23514'',message=''P1_ACTIVATION_DISABLED''; end if;',
 'if (new.active or (TG_OP=''UPDATE'' and old.active)) and not coalesce(private.plannix_p2_selection_allowed(org,new.academic_year_id,new.timeline_id),false) then raise exception using errcode=''23514'',message=''P1_ACTIVATION_DISABLED''; end if;');
 if p=d then raise exception 'P2 selection guard patch mismatch';end if;execute p;
end$$;

create function public.plannix_prepare_schedule(target_year uuid,request_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare org uuid; prior private.plannix_schedule_requests;tid uuid;r jsonb;h text;begin
 org:=private.plannix_p2_authorize(target_year);perform private.plannix_p2_lock(org);org:=private.plannix_p2_authorize(target_year);
 if request_id is null then raise exception using errcode='22023',message='P2_REQUEST_ID_REQUIRED';end if;
 h:=target_year::text;
 select * into prior from private.plannix_schedule_requests q where q.organisation_id=org and q.actor_id=auth.uid() and q.request_id=plannix_prepare_schedule.request_id;
 if found then if prior.action<>'prepare' or prior.payload_hash<>h then raise exception using errcode='22023',message='P2_REQUEST_ID_REUSED';end if;return prior.result;end if;
 tid:=private.plannix_p1_prepare(target_year);
 r:=jsonb_build_object('requestId',request_id,'action','prepare','timelineId',tid,'revision',0,'active',false,'selectionState','unselected');
 insert into private.plannix_schedule_requests(organisation_id,actor_id,request_id,academic_year_id,action,payload_hash,timeline_id,result) values(org,auth.uid(),request_id,target_year,'prepare',h,tid,r);return r;
end$$;
create function public.plannix_preview_schedule(target_year uuid,target_timeline uuid,preview_id uuid,action text,expected_revision bigint,expected_selection_revision bigint,candidate jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare org uuid;t public.plannix_schedule_timelines;srev bigint;h text;src text;p private.plannix_schedule_previews;vid uuid;allocated integer:=0;affected integer:=0;begin
 org:=private.plannix_p2_authorize(target_year);perform private.plannix_p2_lock(org);org:=private.plannix_p2_authorize(target_year);
 perform 1 from public.plannix_academic_years where id=target_year for update;
 select * into t from public.plannix_schedule_timelines where id=target_timeline and academic_year_id=target_year and organisation_id=org for update;
 if not found then raise exception using errcode='42501',message='P2_TIMELINE_SCOPE';end if;
 org:=private.plannix_p2_authorize(target_year);
 select revision into srev from public.plannix_schedule_selection where organisation_id=org and academic_year_id=target_year;
 if expected_revision is null or expected_revision<>t.revision or srev is distinct from expected_selection_revision then raise exception using errcode='40001',message='P2_STALE_PREVIEW';end if;
 if preview_id is null or action is null or action not in ('activate','publish') or candidate is null or jsonb_typeof(candidate)<>'object' then raise exception using errcode='22023',message='P2_INVALID_PREVIEW';end if;
 h:=encode(sha256(convert_to(jsonb_build_array(target_year,target_timeline,action,expected_revision,expected_selection_revision,candidate)::text,'UTF8')),'hex');src:=private.plannix_p2_source(org,target_year);
 select * into p from private.plannix_schedule_previews where id=preview_id;
 if found then if p.actor_id<>auth.uid() or p.organisation_id<>org or p.payload_hash<>h then raise exception using errcode='22023',message='P2_PREVIEW_ID_REUSED';end if;
 else
 if action='publish' then
  select count(*) into affected from public.plannix_lesson_occurrences where timeline_id=t.id and not superseded and base_date>=(candidate->>'effectiveFrom')::date;
  if (candidate->>'effectiveFrom')::date<=private.plannix_schedule_london_date(clock_timestamp()) or extract(isodow from (candidate->>'effectiveFrom')::date)<>1 then raise exception using errcode='22023',message='P2_FUTURE_MONDAY_REQUIRED';end if;
  -- Use the real allocator in a rolled-back subtransaction: validate every constraint,
  -- never retain temporary versions/identities or depend on a mocked validator.
  begin
   vid:=private.plannix_p1_allocate(t.id,t.revision,(candidate->>'effectiveFrom')::date,(candidate->>'cadence')::integer,(candidate->>'anchorMonday')::date,candidate->'periods',candidate->'lines',candidate->'closures');
   select count(*) into allocated from public.plannix_lesson_occurrences where version_id=vid and not superseded;
   raise exception using errcode='P2099',message='P2_VALIDATION_ROLLBACK';
  exception when sqlstate 'P2099' then null;
  end;
 else
  if (candidate->>'cutoverDate')::date is distinct from (select min(effective_from) from public.plannix_schedule_versions where timeline_id=t.id and sealed) or (candidate->>'cutoverDate')::date<private.plannix_schedule_london_date(clock_timestamp()) or not exists(select 1 from public.plannix_schedule_versions where timeline_id=t.id and sealed) then raise exception using errcode='22023',message='P2_INVALID_CUTOVER';end if;
  if exists(select 1 from public.plannix_schedule_selection where organisation_id=org and academic_year_id=target_year and active) then raise exception using errcode='40001',message='P2_ALREADY_ACTIVE';end if;
 end if;
 insert into private.plannix_schedule_previews(id,organisation_id,actor_id,academic_year_id,timeline_id,action,candidate,payload_hash,summary,timeline_revision,selection_revision,source_hash) values(preview_id,org,auth.uid(),target_year,t.id,action,candidate,h,jsonb_build_object('allocatedOccurrences',allocated,'affectedExistingOccurrences',affected,'conflictCount',0),t.revision,srev,src) returning * into p;
 end if;
 return jsonb_build_object('previewId',p.id,'candidateHash',p.payload_hash,'expiresAt',p.expires_at,'revision',p.timeline_revision,'selectionRevision',p.selection_revision,'action',p.action,'summary',p.summary);
end$$;
create function public.plannix_commit_schedule(target_year uuid,preview_id uuid,request_id uuid,candidate_hash text) returns jsonb language plpgsql security definer set search_path='' as $$
declare org uuid;p private.plannix_schedule_previews;q private.plannix_schedule_requests;t public.plannix_schedule_timelines;srev bigint;vid uuid;r jsonb;h text;begin
 org:=private.plannix_p2_authorize(target_year);perform private.plannix_p2_lock(org);org:=private.plannix_p2_authorize(target_year);
 if request_id is null or preview_id is null or candidate_hash is null then raise exception using errcode='22023',message='P2_REQUEST_ID_REQUIRED';end if;
 h:=preview_id::text||':'||candidate_hash;
 select * into q from private.plannix_schedule_requests x where x.organisation_id=org and x.actor_id=auth.uid() and x.request_id=plannix_commit_schedule.request_id;
 if found then if q.payload_hash<>h or q.academic_year_id<>target_year or q.action='prepare' then raise exception using errcode='22023',message='P2_REQUEST_ID_REUSED';end if;return q.result;end if;
 perform 1 from public.plannix_academic_years where id=target_year for update;
 select * into p from private.plannix_schedule_previews x where x.id=preview_id and x.organisation_id=org and x.academic_year_id=target_year and x.actor_id=auth.uid() for update;
 if not found then raise exception using errcode='42501',message='P2_PREVIEW_SCOPE';end if;
 if p.payload_hash<>candidate_hash or p.expires_at<clock_timestamp() or p.consumed_by is not null then raise exception using errcode='40001',message='P2_STALE_PREVIEW';end if;
 select * into t from public.plannix_schedule_timelines where id=p.timeline_id for update;
 select revision into srev from public.plannix_schedule_selection where organisation_id=org and academic_year_id=target_year for update;
 if t.revision<>p.timeline_revision or srev is distinct from p.selection_revision or private.plannix_p2_source(org,target_year)<>p.source_hash then raise exception using errcode='40001',message='P2_STALE_PREVIEW';end if;
 org:=private.plannix_p2_authorize(target_year);
 insert into private.plannix_schedule_requests(organisation_id,actor_id,request_id,academic_year_id,action,payload_hash,timeline_id) values(org,auth.uid(),request_id,target_year,p.action,h,t.id);
 if p.action='publish' then
  if (p.candidate->>'effectiveFrom')::date<=private.plannix_schedule_london_date(clock_timestamp()) or extract(isodow from (p.candidate->>'effectiveFrom')::date)<>1 then raise exception using errcode='22023',message='P2_FUTURE_MONDAY_REQUIRED';end if;
  vid:=private.plannix_p1_allocate(t.id,t.revision,(p.candidate->>'effectiveFrom')::date,(p.candidate->>'cadence')::integer,(p.candidate->>'anchorMonday')::date,p.candidate->'periods',p.candidate->'lines',p.candidate->'closures');
 else
  if not coalesce((select ready from private.plannix_schedule_release_gate where singleton),false) then raise exception using errcode='55000',message='P2_RELEASE_NOT_READY';end if;
  if (p.candidate->>'cutoverDate')::date is distinct from (select min(effective_from) from public.plannix_schedule_versions where timeline_id=t.id and sealed) or (p.candidate->>'cutoverDate')::date<private.plannix_schedule_london_date(clock_timestamp()) then raise exception using errcode='22023',message='P2_INVALID_CUTOVER';end if;
  if exists(select 1 from public.plannix_schedule_selection where organisation_id=org and academic_year_id=target_year and active) then raise exception using errcode='40001',message='P2_ALREADY_ACTIVE';end if;
  insert into public.plannix_schedule_selection(organisation_id,academic_year_id,timeline_id,active,effective_from) values(org,target_year,t.id,true,(p.candidate->>'cutoverDate')::date)
   on conflict(organisation_id,academic_year_id) do update set timeline_id=excluded.timeline_id,active=true,effective_from=excluded.effective_from,revision=plannix_schedule_selection.revision+1;
 end if;
 select revision into srev from public.plannix_schedule_selection where organisation_id=org and academic_year_id=target_year;
 r:=jsonb_build_object('requestId',request_id,'action',p.action,'timelineId',t.id,'versionId',vid,'revision',(select revision from public.plannix_schedule_timelines where id=t.id),'selectionRevision',srev,'active',coalesce((select active and effective_from<=private.plannix_schedule_london_date(clock_timestamp()) from public.plannix_schedule_selection where organisation_id=org and academic_year_id=target_year and timeline_id=t.id),false),'cutoverDate',(select effective_from from public.plannix_schedule_selection where organisation_id=org and academic_year_id=target_year and timeline_id=t.id),'selectionState',coalesce((select case when effective_from>private.plannix_schedule_london_date(clock_timestamp()) then 'scheduled' else 'effective' end from public.plannix_schedule_selection where organisation_id=org and academic_year_id=target_year and timeline_id=t.id and active),'unselected'));
 update private.plannix_schedule_requests x set result=r where x.organisation_id=org and x.actor_id=auth.uid() and x.request_id=plannix_commit_schedule.request_id;
 update private.plannix_schedule_previews set consumed_by=request_id where id=p.id;return r;
end$$;
create function public.plannix_schedule_request_status(target_year uuid,request_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$declare org uuid;r jsonb;begin
 org:=private.plannix_p2_authorize(target_year);
 select x.result into r from private.plannix_schedule_requests x where x.organisation_id=org and x.academic_year_id=target_year and x.actor_id=auth.uid() and x.request_id=plannix_schedule_request_status.request_id;
 return jsonb_build_object('requestId',request_id,'state',case when r is null then 'not_confirmed' else 'committed' end,'result',r);
end$$;
-- New-model-only read contract: no import or legacy fallback. The P1 DTO remains untouched.
create function public.plannix_read_schedule_week(target_year uuid,target_monday date,target_timeline uuid default null) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare tid uuid;first_date date;r jsonb;is_active boolean;pending_date date;business_date date;begin
 if not private.plannix_is_confirmed_user() then raise exception using errcode='42501',message='P1_CONFIRMED_USER_REQUIRED';end if;
 business_date:=private.plannix_p2_london_today();
 if not exists(select 1 from public.plannix_academic_years where id=target_year) then raise exception using errcode='42501',message='P2_YEAR_SCOPE';end if;
 if target_monday is null or extract(isodow from target_monday)<>1 then raise exception using errcode='22023',message='P2_MONDAY_REQUIRED';end if;
 select t.id,coalesce(s.active and s.effective_from<=business_date,false) into tid,is_active from public.plannix_schedule_timelines t left join public.plannix_schedule_selection s on s.timeline_id=t.id where t.academic_year_id=target_year and ((target_timeline is not null and t.id=target_timeline) or (target_timeline is null and s.active and s.effective_from<=business_date));
 if tid is null then
 if target_timeline is not null then raise exception using errcode='42501',message='P2_TIMELINE_SCOPE';end if;
 select effective_from into pending_date from public.plannix_schedule_selection where academic_year_id=target_year and active and effective_from>business_date;
 return jsonb_build_object('contractVersion',2,'cutoverDate',pending_date,'state',case when pending_date is null then 'not_activated' else 'scheduled' end,'active',false,'academicYearId',target_year,'weekStartDate',target_monday,'lessons','[]'::jsonb);end if;
 if not exists(select 1 from public.plannix_schedule_timelines where id=tid and target_monday<=horizon_end and target_monday+6>=horizon_start) then raise exception using errcode='22023',message='P1_OUTSIDE_ALLOCATED_HORIZON';end if;
 select min(effective_from) into first_date from public.plannix_schedule_versions where timeline_id=tid and sealed;
 if first_date is null or target_monday+6<first_date then
 return jsonb_build_object('contractVersion',2,'state',case when first_date is null then 'empty' else 'before_effective' end,'timelineId',tid,'active',is_active,'academicYearId',target_year,'weekStartDate',target_monday,'lessons','[]'::jsonb);end if;
 r:=public.plannix_resolve_schedule_week(target_year,target_monday,tid);
 return r||jsonb_build_object('mode',case when is_active then 'active' else 'preview' end,'active',is_active,'state','ready');
end$$;
create function public.plannix_schedule_conflicts(target_year uuid,target_timeline uuid,effective date) returns jsonb language plpgsql stable security definer set search_path='' as $$declare org uuid;r jsonb;begin
 org:=private.plannix_p2_authorize(target_year);
 if effective is null or not exists(select 1 from public.plannix_schedule_timelines where id=target_timeline and organisation_id=org and academic_year_id=target_year) then raise exception using errcode='42501',message='P2_TIMELINE_SCOPE';end if;
 select coalesce(jsonb_agg(jsonb_build_object('occurrenceId',o.id,'date',coalesce(x.date_override,o.base_date),'hasPlan',p.occurrence_id is not null,'hasException',x.occurrence_id is not null,'hasResources',exists(select 1 from public.plannix_lesson_resources r where r.occurrence_id=o.id and not r.removed)) order by o.base_date,o.id),'[]'::jsonb) into r
 from public.plannix_lesson_occurrences o left join public.plannix_lesson_plans p on p.occurrence_id=o.id left join public.plannix_lesson_exceptions x on x.occurrence_id=o.id
 where o.timeline_id=target_timeline and (o.base_date>=effective or coalesce(x.date_override,o.base_date)>=effective) and (p.occurrence_id is not null or x.occurrence_id is not null or exists(select 1 from public.plannix_lesson_resources r where r.occurrence_id=o.id and not r.removed));
 return jsonb_build_object('timelineId',target_timeline,'effectiveFrom',effective,'conflicts',r);
end$$;
-- All private helpers are owner-only except the minimum legacy invoker lock hook.
do $$declare f record;begin for f in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname like 'plannix_p2_%' loop
 execute format('revoke all on function %s from public,anon,authenticated,service_role',f.oid::regprocedure);end loop;end$$;
grant execute on function private.plannix_p2_before_legacy(uuid),private.plannix_p2_before_legacy(uuid,uuid),private.plannix_p2_london_today() to authenticated;
do $$declare f record;begin for f in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('plannix_prepare_schedule','plannix_preview_schedule','plannix_commit_schedule','plannix_schedule_request_status','plannix_read_schedule_week','plannix_schedule_conflicts') loop
 execute format('revoke all on function %s from public,anon,authenticated,service_role',f.oid::regprocedure);
 execute format('grant execute on function %s to authenticated',f.oid::regprocedure);end loop;end$$;
commit;
