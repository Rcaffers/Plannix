begin;
create extension if not exists pgtap with schema extensions;
select extensions.no_plan();
create function pg_temp.uid(n integer) returns uuid language sql immutable as $$select ('01000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid$$;
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
select '00000000-0000-0000-0000-000000000000',pg_temp.uid(n),'authenticated','authenticated','p1-'||n||'@example.test','',case when n<>6 then now() end,'{"provider":"email","providers":["email"]}',jsonb_build_object('first_name','Synthetic','last_name','P1'),now(),now() from generate_series(1,6)n;
select set_config('request.jwt.claim.sub',pg_temp.uid(1)::text,true);
select organisation_id as org from public.plannix_ensure_personal_organisation() \gset
select set_config('request.jwt.claim.sub',pg_temp.uid(5)::text,true);
select organisation_id as other_org from public.plannix_ensure_personal_organisation() \gset
select set_config('request.jwt.claim.sub',pg_temp.uid(1)::text,true);
insert into public.plannix_academic_years(id,organisation_id,name,start_date,end_date) values('21000000-0000-4000-8000-000000000001',:'org','Synthetic year',private.plannix_schedule_london_date(clock_timestamp())-20,private.plannix_schedule_london_date(clock_timestamp())+340),('21000000-0000-4000-8000-000000000002',:'other_org','Other year',current_date-20,current_date+340);
insert into public.plannix_classes(id,organisation_id,academic_year_id,name,frequency) values
('41000000-0000-4000-8000-000000000001',:'org','21000000-0000-4000-8000-000000000001','Synthetic A',5),
('41000000-0000-4000-8000-000000000002',:'org','21000000-0000-4000-8000-000000000001','Synthetic B',5),
('41000000-0000-4000-8000-000000000003',:'other_org','21000000-0000-4000-8000-000000000002','Other class',5);
insert into public.plannix_organisation_users(organisation_id,user_id) select :'org',pg_temp.uid(n) from generate_series(2,4)n;
insert into public.plannix_organisation_user_access_roles(organisation_user_id,access_role_id) select u.id,r.id from public.plannix_organisation_users u join public.plannix_access_roles r on r.name=case u.user_id when pg_temp.uid(2) then 'Staff' when pg_temp.uid(3) then 'Read Only' else 'Student' end where u.organisation_id=:'org' and u.user_id in (pg_temp.uid(2),pg_temp.uid(3),pg_temp.uid(4));
insert into public.plannix_students(id,organisation_id,organisation_user_id,first_name,last_name) select '92000000-0000-4000-8000-000000000001',:'org',id,'Synthetic','Student' from public.plannix_organisation_users where user_id=pg_temp.uid(4);
insert into public.plannix_class_students(class_id,student_id,organisation_id) values('41000000-0000-4000-8000-000000000001','92000000-0000-4000-8000-000000000001',:'org');
insert into public.plannix_rooms(id,organisation_id,name) values('91000000-0000-4000-8000-000000000001',:'org','Synthetic room'),('91000000-0000-4000-8000-000000000002',:'other_org','Other room');
insert into public.plannix_timetables(id,organisation_id,academic_year_id,name,active_from,active_to,is_default) select '31000000-0000-4000-8000-000000000001',organisation_id,id,'Unchanged test timetable',start_date,end_date,true from public.plannix_academic_years where id='21000000-0000-4000-8000-000000000001';
create temp table saved_legacy as select to_jsonb(t) doc from public.plannix_timetables t;
create temp table p1_state(key text primary key,id uuid);
create function pg_temp.t() returns uuid language sql as $$select id from p1_state where key='timeline'$$;
create function pg_temp.today() returns date language sql as $$select private.plannix_schedule_london_date(clock_timestamp())$$;
create function pg_temp.monday() returns date language sql as $$select pg_temp.today()-(extract(isodow from pg_temp.today())::integer-1)$$;
create function pg_temp.periods() returns jsonb language sql as $$select '[{"id":"33000000-0000-4000-8000-000000000001","label":"P1","order":0,"startTime":"09:00","endTime":"10:00"},{"id":"33000000-0000-4000-8000-000000000002","label":"P2","order":1,"startTime":"10:00","endTime":"11:00"}]'::jsonb$$;
create function pg_temp.lines(moved boolean default false, replacement boolean default false) returns jsonb language sql as $$select jsonb_agg(jsonb_build_object('seriesId',('71000000-0000-4000-8000-'||lpad((n+case when replacement and n=1 then 100 else 0 end)::text,12,'0'))::uuid,'classId',case when replacement and n=1 then '41000000-0000-4000-8000-000000000002' else '41000000-0000-4000-8000-000000000001' end,'week',0,'day',n-1,'periodId',case when moved and n=1 then '33000000-0000-4000-8000-000000000002' else '33000000-0000-4000-8000-000000000001' end,'roomId',case when n=3 then null else '91000000-0000-4000-8000-000000000001' end)) from generate_series(1,5)n$$;
create function pg_temp.allocate(rev bigint,day date,ls jsonb default null) returns uuid language sql as $$select private.plannix_p1_allocate(pg_temp.t(),rev,day,1,pg_temp.monday(),pg_temp.periods(),coalesce(ls,pg_temp.lines()))$$;
create function pg_temp.read_week(day date) returns jsonb language sql as $$select public.plannix_resolve_schedule_week('21000000-0000-4000-8000-000000000001',day,pg_temp.t())$$;
create function pg_temp.run_role(n integer,query text, db_role text default 'authenticated') returns jsonb language plpgsql as $$declare r jsonb;begin
 perform set_config('request.jwt.claim.sub',pg_temp.uid(n)::text,true);execute 'set local role '||quote_ident(db_role);execute query into r;execute 'reset role';return r;
 exception when others then execute 'reset role';raise;end$$;
insert into p1_state values('timeline',private.plannix_p1_prepare('21000000-0000-4000-8000-000000000001'));
select extensions.is((select count(*)::integer from public.plannix_schedule_timelines),1,'prepare creates only proposed preview timeline');
select extensions.is((select count(*)::integer from public.plannix_schedule_selection),0,'no active timeline provisioned');
select extensions.is((select count(*)::integer from public.plannix_lesson_occurrences),0,'prepare/read path does not allocate occurrences');
select extensions.throws_ok($$select pg_temp.read_week(pg_temp.monday())$$,'P0002','P1_TIMELINE_NOT_PUBLISHED','unpublished timeline is unavailable, not an empty schedule');
select extensions.throws_ok($$select private.plannix_p1_select_preview(pg_temp.t(),null)$$,'40001','P1_REVISION_CONFLICT','null expected revision cannot bypass selection CAS');
select private.plannix_p1_select_preview(pg_temp.t(),0);
select extensions.ok((select not active from public.plannix_schedule_selection),'selection is explicitly preview; activation disabled');
select extensions.throws_ok($$update public.plannix_schedule_selection set active=true,revision=revision+1$$,'23514','P1_ACTIVATION_DISABLED','P1 cannot activate selection');
select extensions.is((select to_jsonb(t) from public.plannix_timetables t),(select doc from saved_legacy),'legacy default timetable unchanged');
select pg_temp.allocate(0,pg_temp.today());
select extensions.ok((select count(*)>200 from public.plannix_lesson_occurrences),'publication primitive allocates bounded horizon, not a read/job');
select extensions.throws_ok($$select pg_temp.read_week(pg_temp.monday()-7)$$,'22023','P1_BEFORE_TIMELINE_START','before initial publication does not imply empty historical timetable');
create temp table first_ids as select id,series_id,nominal_week from public.plannix_lesson_occurrences;
create temp table earlier as select pg_temp.read_week(pg_temp.monday()) doc;
update public.plannix_classes set name='Renamed catalogue' where id='41000000-0000-4000-8000-000000000001';
update public.plannix_rooms set name='Renamed room' where id='91000000-0000-4000-8000-000000000001';
select extensions.is(pg_temp.read_week(pg_temp.monday()),(select doc from earlier),'catalogue rename cannot rewrite earlier frozen names or rooms');
select pg_temp.allocate(1,pg_temp.monday()+7,pg_temp.lines(true));
select extensions.is(pg_temp.read_week(pg_temp.monday())-'revision',(select doc-'revision' from earlier),'future schedule change preserves earlier resolved dates and IDs');
select extensions.is((select count(*)::integer from first_ids f join public.plannix_lesson_occurrences o using(id,series_id,nominal_week)),(select count(*)::integer from first_ids),'same lineage retains occurrence IDs across publication');
select extensions.ok((select bool_and(period_id='33000000-0000-4000-8000-000000000002') from public.plannix_lesson_occurrences where series_id='71000000-0000-4000-8000-000000000001' and base_date>=pg_temp.monday()+7),'identity follows lineage when period changes');
select extensions.throws_ok($$select pg_temp.allocate(1,pg_temp.monday()+14)$$,'40001','P1_REVISION_CONFLICT','stale revision rejects allocation');
select extensions.throws_ok($$select pg_temp.allocate(2,pg_temp.today())$$,'22023','P1_APPEND_ONLY_VERSION_REQUIRED','earlier version insertion is not an ordinary edit');
-- Planned lessons before a future publication remain attached to their original IDs.
insert into public.plannix_lesson_plans(occurrence_id,timeline_id,organisation_id,title,notes)
select id,timeline_id,organisation_id,'Synthetic plan','https://example.test/resource' from public.plannix_lesson_occurrences where base_date<pg_temp.monday()+14 order by base_date limit 1;
select extensions.is((select count(*)::integer from public.plannix_lesson_plans),1,'plan is individual, not a whole-week copy');
select extensions.throws_ok($$update public.plannix_schedule_lines set class_name='Changed'$$,'23514','P1_BUNDLE_IMMUTABLE','sealed bundle cannot be edited');
select extensions.throws_ok($$update public.plannix_lesson_occurrences set class_id='41000000-0000-4000-8000-000000000002',revision=revision+1$$,'23514','P1_LESSON_IDENTITY_IMMUTABLE','replacement class cannot reuse lesson identity/planning');
select pg_temp.allocate(2,pg_temp.monday()+14,pg_temp.lines(false,true));
select extensions.ok((select count(*)>0 from public.plannix_lesson_occurrences o where o.series_id='71000000-0000-4000-8000-000000000101' and not exists(select 1 from first_ids f where f.id=o.id)),'replacement lineage gets new IDs, not slot-coincident old IDs');
select extensions.ok(not exists(select 1 from public.plannix_lesson_occurrences o join public.plannix_lesson_plans p on p.occurrence_id=o.id where o.series_id='71000000-0000-4000-8000-000000000101'),'replacement lesson has no accidental inherited plan');
select extensions.throws_ok($$select pg_temp.allocate(3,pg_temp.monday()+21,jsonb_set(pg_temp.lines(),'{0,classId}','"41000000-0000-4000-8000-000000000002"'))$$,'23514','P1_LINEAGE_CLASS_MISMATCH','same series cannot be reclassified');
select extensions.throws_ok($$select pg_temp.allocate(3,pg_temp.monday()+21,jsonb_set(pg_temp.lines(),'{0,classId}','"41000000-0000-4000-8000-000000000003"'))$$,'23514','P1_CLASS_SCOPE','cross-organisation class rejected');
select extensions.throws_ok($$select pg_temp.allocate(3,pg_temp.monday()+21,jsonb_set(pg_temp.lines(),'{0,roomId}','"91000000-0000-4000-8000-000000000002"'))$$,'23514','P1_ACTIVE_ROOM_SCOPE','cross-organisation room rejected');
update public.plannix_rooms set is_active=false where id='91000000-0000-4000-8000-000000000001';
select extensions.throws_ok($probe$do $body$begin perform pg_temp.allocate(3,pg_temp.monday()+21,pg_temp.lines(false,true));raise exception 'rollback retained archive probe';end$body$;$probe$,'P0001','rollback retained archive probe','retained active-series archived assignment can be republished without reactivation');
select extensions.throws_ok($$select pg_temp.allocate(3,pg_temp.monday()+21,jsonb_set(pg_temp.lines(false,true),'{0,seriesId}','"71000000-0000-4000-8000-000000000201"'))$$,'23514','P1_ACTIVE_ROOM_SCOPE','new archived assignment rejected');
-- Plans or exceptions in the affected future range require P2 decisions, not replay/merge.
insert into public.plannix_lesson_plans(occurrence_id,timeline_id,organisation_id,title) select id,timeline_id,organisation_id,'Future plan' from public.plannix_lesson_occurrences where base_date>=pg_temp.monday()+21 and not superseded limit 1;
select extensions.throws_ok($$select pg_temp.allocate(3,pg_temp.monday()+21)$$,'23514','P1_PLANNED_FUTURE_CONFLICT','ambiguous planned future scope blocks publication atomically');
-- Explicit no-room and cancellation preserve identity and planning.
insert into public.plannix_lesson_exceptions(occurrence_id,timeline_id,organisation_id,room_overridden,cancelled)
select id,timeline_id,organisation_id,true,true from public.plannix_lesson_occurrences where base_date between pg_temp.monday()+7 and pg_temp.monday()+13 and not superseded limit 1;
select extensions.throws_ok($$update public.plannix_lesson_exceptions set room_overridden=true,room_id='91000000-0000-4000-8000-000000000002',room_name='Other room',revision=revision+1$$,'23514','P1_ACTIVE_ROOM_SCOPE','cross-organisation exception assignment is rejected');
select extensions.throws_ok($$update public.plannix_lesson_exceptions set start_time='09:00',revision=revision+1$$,'23514',null,'partial exception clock values rejected');
select extensions.ok(exists(select 1 from jsonb_array_elements(pg_temp.read_week(pg_temp.monday()+7)->'lessons') e where e->>'cancelled'='true' and e->'roomId'='null'::jsonb),'explicit no room and cancelled state resolve without deleting occurrence');
select extensions.throws_ok($$update public.plannix_lesson_exceptions set date_override=pg_temp.today()-1,revision=revision+1$$,'23514','P1_COMPLETED_DATE_OR_HORIZON','dated exception cannot move into a completed date');
select extensions.throws_ok($$delete from public.plannix_lesson_plans$$,'23514','P1_HISTORY_DELETE_REQUIRES_ORGANISATION_ERASURE','ordinary deletion cannot discard planning history');
select extensions.throws_ok($$truncate public.plannix_lesson_occurrences cascade$$,'23514','P1_TRUNCATE_DISABLED','truncate guard protects even controlled SQL paths');
-- Exact new-model role grants, including non-DML privileges and PUBLIC.
select extensions.is((select count(*)::integer from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and (c.relname like 'plannix_schedule_%' or c.relname like 'plannix_lesson_%')),12,'all twelve new relations included in privilege tests');
select extensions.ok(not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace cross join (values('anon'),('authenticated'),('service_role')) r(role) cross join unnest(array['INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p where n.nspname='public' and c.relkind='r' and (c.relname like 'plannix_schedule_%' or c.relname like 'plannix_lesson_%') and has_table_privilege(r.role,c.oid,p)),'every application role denied direct DML/TRUNCATE/REFERENCES/TRIGGER on every new table');
select extensions.ok(not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace cross join lateral aclexplode(c.relacl)a where n.nspname='public' and c.relkind='r' and (c.relname like 'plannix_schedule_%' or c.relname like 'plannix_lesson_%') and a.grantee=0),'PUBLIC has no new-table privileges');
select extensions.ok(not exists(select 1 from pg_proc p cross join (values('anon'),('authenticated'),('service_role')) r(role) where p.proname like 'plannix_p1_%' and has_function_privilege(r.role,p.oid,'EXECUTE')),'prepare/select/allocation unavailable to browser and service roles');
select extensions.ok(not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace cross join (values('anon'),('service_role')) r(role) where n.nspname='public' and c.relkind='r' and (c.relname like 'plannix_schedule_%' or c.relname like 'plannix_lesson_%') and has_table_privilege(r.role,c.oid,'SELECT')),'anon and service role cannot directly read any new table');
select extensions.ok(not has_sequence_privilege('authenticated','public.plannix_schedule_audit_id_seq','USAGE'),'audit sequence not writable by browser');
select extensions.throws_ok($$select pg_temp.run_role(1,'insert into public.plannix_lesson_plans values(null,null,null,'''','''',0)')$$,'42501','permission denied for table plannix_lesson_plans','direct planning insert cannot bypass API');
select extensions.throws_ok($$select pg_temp.run_role(1,'select to_jsonb(private.plannix_p1_prepare(''21000000-0000-4000-8000-000000000001''))')$$,'42501','permission denied for function plannix_p1_prepare','authenticated cannot call allocation/setup helper');
select extensions.is(pg_temp.run_role(5,'select count(*)::text::jsonb from public.plannix_lesson_occurrences'),'0'::jsonb,'different personal organisation cannot read occurrences');
select extensions.is(pg_temp.run_role(5,'select count(*)::text::jsonb from public.plannix_lesson_plans'),'0'::jsonb,'different personal organisation cannot read planning');
select extensions.throws_ok($$select pg_temp.run_role(5,'select public.plannix_resolve_schedule_week(''21000000-0000-4000-8000-000000000001'','''||pg_temp.monday()||'''::date)')$$,'P0002','P1_TIMELINE_UNAVAILABLE','resolver does not enumerate another organisation');
select extensions.ok((pg_temp.run_role(2,'select count(*)::text::jsonb from public.plannix_lesson_occurrences')::text)::integer>0,'Staff retains organisation read access');
select extensions.ok((pg_temp.run_role(3,'select count(*)::text::jsonb from public.plannix_lesson_occurrences')::text)::integer>0,'Read Only retains organisation read access');
select extensions.is(pg_temp.run_role(4,'select count(*)::text::jsonb from public.plannix_schedule_lines where class_id=''41000000-0000-4000-8000-000000000002'''),'0'::jsonb,'student cannot read replacement class metadata');
select extensions.ok((pg_temp.run_role(4,'select count(*)::text::jsonb from public.plannix_lesson_occurrences')::text)::integer>0,'student reads enrolled-class occurrences only');
select extensions.throws_ok($$select pg_temp.run_role(6,'select public.plannix_resolve_schedule_week(''21000000-0000-4000-8000-000000000001'','''||pg_temp.monday()||'''::date)')$$,'42501','Authentication is required.','unconfirmed caller rejected');
-- Reads do not change state, including sequence, revision and count.
select set_config('request.jwt.claim.sub',pg_temp.uid(1)::text,true);
create temp table read_counts as select (select count(*) from public.plannix_lesson_occurrences) n,(select sum(revision) from public.plannix_lesson_occurrences) rev,(select count(*) from public.plannix_schedule_audit) aud;
select pg_temp.run_role(1,'select public.plannix_resolve_schedule_week(''21000000-0000-4000-8000-000000000001'','''||pg_temp.monday()||'''::date)') is not null;
select extensions.ok((select n=(select count(*) from public.plannix_lesson_occurrences) and rev=(select sum(revision) from public.plannix_lesson_occurrences) and aud=(select count(*) from public.plannix_schedule_audit) from read_counts),'resolver performs no allocation, revision or audit writes');
select extensions.throws_ok($$select pg_temp.read_week(pg_temp.monday()+364)$$,'22023','P1_OUTSIDE_ALLOCATED_HORIZON','outside allocated horizon does not use legacy fallback or create lessons');
select extensions.is(private.plannix_schedule_london_date('2026-06-23 23:30+00'),'2026-06-24'::date,'London business date respects BST midnight');
select extensions.is(private.plannix_schedule_london_date('2026-11-23 23:30+00'),'2026-11-23'::date,'London winter date respects GMT');
select extensions.is(('2026-03-29 09:00'::timestamp at time zone 'Europe/London') at time zone 'UTC','2026-03-29 08:00'::timestamp,'daytime spring lesson uses BST');
select extensions.is(('2026-10-25 09:00'::timestamp at time zone 'Europe/London') at time zone 'UTC','2026-10-25 09:00'::timestamp,'daytime autumn lesson uses GMT');
-- Selection is distinct from the unchanged legacy default; stale selectors cannot silently win.
select set_config('request.jwt.claim.sub',pg_temp.uid(1)::text,true);
insert into p1_state values('other_preview',private.plannix_p1_prepare('21000000-0000-4000-8000-000000000001'));
select extensions.throws_ok($$select private.plannix_p1_select_preview((select id from p1_state where key='other_preview'),0)$$,'40001','P1_SELECTION_REVISION_CONFLICT','selection requires exact current selection revision');
select private.plannix_p1_select_preview((select id from p1_state where key='other_preview'),0,0);
select extensions.is((select count(*)::integer from public.plannix_schedule_selection),1,'one selected candidate per personal year');
select extensions.is((select to_jsonb(t) from public.plannix_timetables t),(select doc from saved_legacy),'selecting new preview never changes legacy default');
select extensions.is(pg_temp.run_role(4,'select count(*)::text::jsonb from public.plannix_schedule_timelines'),'1'::jsonb,'student cannot see metadata of unrelated second timeline');
-- Proposed rollover creates a different timeline/horizon, not more rows in the old year.
select set_config('request.jwt.claim.sub',pg_temp.uid(1)::text,true);
insert into public.plannix_academic_years(id,organisation_id,name,start_date,end_date) select '21000000-0000-4000-8000-000000000003',organisation_id,'Next year',horizon_end+1,horizon_end+365 from public.plannix_schedule_timelines where id=pg_temp.t();
insert into p1_state values('rollover',private.plannix_p1_prepare('21000000-0000-4000-8000-000000000003'));
select extensions.is((select count(*)::integer from public.plannix_lesson_occurrences where timeline_id=(select id from p1_state where key='rollover')),0,'new-year setup alone does not allocate or activate lessons');
update public.plannix_lesson_exceptions set date_override=pg_temp.today(),revision=revision+1;
select extensions.ok(exists(select 1 from jsonb_array_elements(pg_temp.read_week(pg_temp.monday())->'lessons') e where (e->>'date')::date=pg_temp.today() and e->>'cancelled'='true'),'explicit same-day exception is practical even when source anchor is later');
-- Version-owned A/B phase and closures: no current calendar join.
insert into p1_state values('calendar',private.plannix_p1_prepare('21000000-0000-4000-8000-000000000001'));
select private.plannix_p1_allocate((select id from p1_state where key='calendar'),0,pg_temp.today(),2,pg_temp.monday(),pg_temp.periods(),
 (select jsonb_agg(e||'{"roomId":null}'::jsonb) from jsonb_array_elements(pg_temp.lines())e)||jsonb_build_array(jsonb_build_object('seriesId','71000000-0000-4000-8000-000000000900','classId','41000000-0000-4000-8000-000000000001','week',1,'day',0,'periodId','33000000-0000-4000-8000-000000000001','roomId',null)),
 jsonb_build_array(jsonb_build_object('start',pg_temp.monday()+7,'end',pg_temp.monday()+11,'label','Synthetic closure')));
select extensions.is(jsonb_array_length(public.plannix_resolve_schedule_week('21000000-0000-4000-8000-000000000001',pg_temp.monday()+7,(select id from p1_state where key='calendar'))->'lessons'),0,'frozen multi-day closure excludes all allocated lessons in that range');
select extensions.is(jsonb_array_length(public.plannix_resolve_schedule_week('21000000-0000-4000-8000-000000000001',pg_temp.monday()+14,(select id from p1_state where key='calendar'))->'lessons'),1,'teaching-week anchor resumes B after full closure');
select extensions.is(jsonb_array_length(public.plannix_resolve_schedule_week('21000000-0000-4000-8000-000000000001',pg_temp.monday()+21,(select id from p1_state where key='calendar'))->'lessons'),5,'teaching-week anchor advances to A after resumed B');
-- Advance the clock only inside this rolled-back fixture; no client clock override exists.
do $b$begin execute format('create or replace function private.plannix_schedule_london_date(instant timestamptz) returns date language sql immutable strict set search_path='''' as %L','select '||quote_literal(pg_temp.today()+1)||'::date');end$b$;
select extensions.throws_ok($$update public.plannix_lesson_occurrences set revision=revision+1 where id in(select occurrence_id from public.plannix_lesson_exceptions)$$,'23514','P1_COMPLETED_OR_TODAY_SCHEDULE_PROTECTED','once day completes an ordinary future edit cannot rewrite it');
select extensions.lives_ok($$update public.plannix_lesson_plans set notes=notes||' edited',revision=revision+1$$,'past notes remain separate from scheduling locks under controlled existing authority');
-- Existing explicit personal-account erasure may remove all new scoped history.
select set_config('request.jwt.claim.sub',pg_temp.uid(1)::text,true);
set constraints all immediate;
delete from auth.users where id=pg_temp.uid(1);
select extensions.is((select count(*)::integer from public.plannix_schedule_timelines),0,'authorised account erasure cascades timelines');
select extensions.is((select count(*)::integer from public.plannix_schedule_versions),0,'erasure removes immutable versions');
select extensions.is((select count(*)::integer from public.plannix_lesson_occurrences),0,'erasure removes occurrences');
select extensions.is((select count(*)::integer from public.plannix_lesson_plans),0,'erasure removes planning');
select extensions.is((select count(*)::integer from public.plannix_schedule_audit),0,'erasure removes scoped audit, not retained personal identifiers');
select * from extensions.finish();
rollback;
