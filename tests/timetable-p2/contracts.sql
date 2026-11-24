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

-- Real legacy read/save contract, retained unchanged by future activation.
insert into public.plannix_timetable_weeks(id,timetable_id,code,name) values('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001','A','Week A');
insert into public.plannix_timetable_periods(id,timetable_id,period_number,label,start_time,end_time,period_type,sort_order) values('33000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',1,'P1','09:00','10:00','teaching',0);
update public.plannix_classes set default_room_id='91000000-0000-4000-8000-000000000001' where id='41000000-0000-4000-8000-000000000001';
select * from public.plannix_save_dated_timetable_sessions(:'org','21000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',pg_temp.monday(),0,'[{"day":0,"periodId":"33000000-0000-4000-8000-000000000001","classId":"41000000-0000-4000-8000-000000000001","title":"Synthetic plan","notes":"Synthetic notes","roomId":null}]');
create function pg_temp.legacy_week() returns jsonb language sql as $$select to_jsonb(r) from public.plannix_get_dated_timetable_sessions((select organisation_id from public.plannix_academic_years where id='21000000-0000-4000-8000-000000000001'),'21000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',pg_temp.monday())r$$;
create temp table legacy_display as select pg_temp.legacy_week() doc;
update saved_legacy set doc=(select to_jsonb(t) from public.plannix_timetables t);
create temp table p2_receipts(key text primary key,doc jsonb);
insert into p2_receipts values('prepare',public.plannix_prepare_schedule('21000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000001'));
insert into p1_state values('timeline',(select (doc->>'timelineId')::uuid from p2_receipts where key='prepare'));
create function pg_temp.candidate(day date) returns jsonb language sql as $$select jsonb_build_object('effectiveFrom',day,'cadence',1,'anchorMonday',pg_temp.monday(),'periods',pg_temp.periods(),'lines',pg_temp.lines(),'closures','[]'::jsonb)$$;
create function pg_temp.preview(k integer,action text,rev bigint,c jsonb,srev bigint default null) returns jsonb language sql as $$select public.plannix_preview_schedule('21000000-0000-4000-8000-000000000001',pg_temp.t(),pg_temp.uid(100+k),action,rev,srev,c)$$;
create function pg_temp.commit(k integer,op integer) returns jsonb language sql as $$select public.plannix_commit_schedule('21000000-0000-4000-8000-000000000001',pg_temp.uid(100+k),pg_temp.uid(200+op),(select payload_hash from private.plannix_schedule_previews where id=pg_temp.uid(100+k)))$$;
select extensions.is(public.plannix_prepare_schedule('21000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000001'),(select doc from p2_receipts where key='prepare'),'prepare request idempotent');
select extensions.is((public.plannix_read_schedule_week('21000000-0000-4000-8000-000000000001',pg_temp.monday(),pg_temp.t())->>'state'),'empty','clean timeline starts empty');
select extensions.is((select count(*)::integer from public.plannix_schedule_selection),0,'preparation never changes live selection');
select pg_temp.preview(1,'publish',0,pg_temp.candidate(pg_temp.monday()+7));
select extensions.is((select count(*)::integer from public.plannix_lesson_occurrences),0,'preview validation retains no occurrences');
insert into p2_receipts values('publish',pg_temp.commit(1,1));
select extensions.is(((select summary->>'allocatedOccurrences' from private.plannix_schedule_previews where id=pg_temp.uid(101)))::integer,(select count(*)::integer from public.plannix_lesson_occurrences),'preview reports allocator-validated occurrence count');
select extensions.is(pg_temp.commit(1,1),(select doc from p2_receipts where key='publish'),'duplicate commit returns same receipt');
select extensions.is((select count(*)::integer from public.plannix_schedule_versions),1,'duplicate creates no extra version');
select extensions.is(public.plannix_schedule_request_status('21000000-0000-4000-8000-000000000001',pg_temp.uid(201))->>'state','committed','separate status confirms result');
select extensions.is((public.plannix_read_schedule_week('21000000-0000-4000-8000-000000000001',pg_temp.monday(),pg_temp.t())->>'state'),'before_effective','pre-effective date empty, no legacy fallback');
select extensions.ok(jsonb_array_length(public.plannix_read_schedule_week('21000000-0000-4000-8000-000000000001',pg_temp.monday()+7,pg_temp.t())->'lessons')=5,'effective week has only published lessons');
select extensions.is((select doc from saved_legacy),(select to_jsonb(t) from public.plannix_timetables t),'inactive publication preserves current planner');
select pg_temp.preview(2,'activate',1,jsonb_build_object('cutoverDate',pg_temp.monday()+7));
select extensions.throws_ok($$select pg_temp.commit(2,2)$$,'55000','P2_RELEASE_NOT_READY','release gate default closed');
select extensions.is((select count(*)::integer from public.plannix_schedule_selection),0,'failed activation leaves selector unchanged');
delete from private.plannix_schedule_release_gate;
select extensions.throws_ok($$select pg_temp.commit(2,2)$$,'55000','P2_RELEASE_NOT_READY','missing release gate fails closed');
insert into private.plannix_schedule_release_gate values(true,false);
update public.plannix_classes set name='Synthetic changed' where id='41000000-0000-4000-8000-000000000001';
select extensions.throws_ok($$select pg_temp.commit(2,2)$$,'40001','P2_STALE_PREVIEW','legacy save invalidates activation preview');
select pg_temp.preview(3,'activate',1,jsonb_build_object('cutoverDate',pg_temp.monday()+7));
update private.plannix_schedule_release_gate set ready=true;
select pg_temp.commit(3,3);
select extensions.ok((select active from public.plannix_schedule_selection),'activation arms a single scheduled timeline');
select extensions.is(pg_temp.legacy_week(),(select doc from legacy_display),'future activation does not change existing teacher GET response');
select extensions.is(public.plannix_read_schedule_week('21000000-0000-4000-8000-000000000001',pg_temp.monday()+7)->>'state','scheduled','future activation does not select new default reader early');
select extensions.is((select effective_from from public.plannix_schedule_selection),pg_temp.monday()+7,'cutover is persisted');
select extensions.lives_ok($$update public.plannix_classes set name=name where id='41000000-0000-4000-8000-000000000001'$$,'ordinary saves remain possible before cutover');
create function pg_temp.try_legacy(q text) returns void language plpgsql as $$begin
 execute 'set local role authenticated';execute q;execute 'reset role';
 raise exception using errcode='P2999',message='successful disposable probe rollback';
exception when sqlstate 'P2999' then null;end$$;
select extensions.lives_ok($probe$do $body$
declare org uuid:=(select organisation_id from public.plannix_schedule_timelines where id=pg_temp.t());yr uuid:='21000000-0000-4000-8000-000000000001';tt uuid:='31000000-0000-4000-8000-000000000001';q text;rev bigint;cls jsonb;begin
 select sessions_revision into rev from public.plannix_timetables where id=tt;
 select jsonb_agg(jsonb_build_object('id',id,'name',name,'frequency',frequency)) into cls from public.plannix_classes where academic_year_id=yr;
 for q in select unnest(array[
 format('select public.plannix_save_academic_year(%L,%L,%L,%L,%L,%L)',org,yr,'Synthetic year',(select start_date from public.plannix_academic_years where id=yr),(select end_date from public.plannix_academic_years where id=yr),'[]'),
 format('select public.plannix_save_classes(%L,%L,%s,%L)',org,yr,(select classes_revision from public.plannix_academic_years where id=yr),cls),
 format('select public.plannix_save_timetable_layout(%L,%L,%L,0,%L)',org,yr,tt,'{"name":"Unchanged test timetable","cadence":"one-week","schoolStartTime":"09:00","teachingPeriodMinutes":60,"periods":[{"id":"33000000-0000-4000-8000-000000000001","type":"teaching","periodNumber":1,"label":"P1","startTime":"09:00","endTime":"10:00","enabled":true,"visible":true}]}'),
 format('select public.plannix_apply_timetable_session_batch(%L,%L,%L,%s,%L)',org,yr,tt,rev,jsonb_build_array(jsonb_build_object('type','date_override','weekStartDate',pg_temp.monday(),'sessions','[]'::jsonb))),
 format('select public.plannix_save_recurring_timetable_sessions(%L,%L,%L,%L,%s,%L)',org,yr,tt,'32000000-0000-4000-8000-000000000001',rev,'[]'),
 format('select public.plannix_save_dated_timetable_sessions(%L,%L,%L,%L,%s,%L)',org,yr,tt,pg_temp.monday(),rev,'[]'),
 format('select public.plannix_remove_dated_timetable_override(%L,%L,%L,%L,%s)',org,yr,tt,pg_temp.monday(),rev),
 format('select private.plannix_reconcile_session_collection(%L,%L,%L,%L,%L)',org,yr,tt,(select id from public.plannix_timetable_session_collections where timetable_id=tt and collection_type='date_override'),'[]'),
 format('select public.plannix_delete_room(%L,%L)',org,'91000000-0000-4000-8000-000000000001')]) loop perform pg_temp.try_legacy(q);end loop;
end$body$;$probe$,'all nine ordinary legacy save/restore/helper/room-delete paths remain usable before future cutoff');
select extensions.is(pg_temp.legacy_week(),(select doc from legacy_display),'successful disposable legacy probes leave plans and display intact');
create or replace function pg_temp.today() returns date language sql as $$select (clock_timestamp() at time zone 'Europe/London')::date$$;
create temp table p2_clock(days integer);insert into p2_clock values(0);
create or replace function private.plannix_schedule_london_date(instant timestamptz) returns date language sql stable strict set search_path='' as $$select (instant at time zone 'Europe/London')::date+(select days from pg_temp.p2_clock)$$;
update p2_clock set days=(pg_temp.monday()+7-(clock_timestamp() at time zone 'Europe/London')::date);

select extensions.throws_ok($$update public.plannix_classes set name='Blocked' where id='41000000-0000-4000-8000-000000000001'$$,'P2001','PLANNER_LEGACY_SAVE_BLOCKED','old direct save rejected');
select extensions.is((public.plannix_read_schedule_week('21000000-0000-4000-8000-000000000001',pg_temp.monday()+7)->>'mode'),'active','authoritative selected new source');
create temp table early as select public.plannix_read_schedule_week('21000000-0000-4000-8000-000000000001',pg_temp.monday()+7)-'revision' doc;
select pg_temp.preview(4,'publish',1,pg_temp.candidate(pg_temp.monday()+14),0);
select pg_temp.commit(4,4);
select extensions.is(public.plannix_read_schedule_week('21000000-0000-4000-8000-000000000001',pg_temp.monday()+7)-'revision',(select doc from early),'later publication preserves earlier lessons');
select extensions.throws_ok($$select pg_temp.preview(5,'publish',1,pg_temp.candidate(pg_temp.monday()+21),0)$$,'40001','P2_STALE_PREVIEW','stale timeline revision rejected');
insert into public.plannix_lesson_resources(occurrence_id,timeline_id,organisation_id,url) select id,timeline_id,organisation_id,'https://example.test/fixture' from public.plannix_lesson_occurrences where base_date>=pg_temp.monday()+21 limit 1;
select extensions.throws_ok($$select pg_temp.preview(6,'publish',2,pg_temp.candidate(pg_temp.monday()+21),0)$$,'23514','P1_PLANNED_FUTURE_CONFLICT','future URL resource blocks publication without reassignment');
select extensions.is((select count(*)::integer from public.plannix_schedule_versions),2,'failed preview no partial version');
select extensions.throws_ok($$select pg_temp.run_role(5,format('select public.plannix_prepare_schedule(%L,%L)','21000000-0000-4000-8000-000000000001',pg_temp.uid(500)))$$,'42501','P2_PERSONAL_ADMIN_REQUIRED','other organisation cannot prepare');
select extensions.throws_ok($$select pg_temp.run_role(2,format('select public.plannix_prepare_schedule(%L,%L)','21000000-0000-4000-8000-000000000001',pg_temp.uid(501)))$$,'42501','P2_PERSONAL_ADMIN_REQUIRED','staff cannot prepare');
select extensions.ok(not has_table_privilege('authenticated','private.plannix_schedule_requests','TRUNCATE'),'authenticated cannot truncate durable ledger');
select extensions.ok(not has_table_privilege('service_role','private.plannix_schedule_previews','SELECT'),'service role cannot read private previews');
select extensions.ok(not has_table_privilege('authenticated','public.plannix_lesson_occurrences','UPDATE'),'no occurrence direct-write grant');
select extensions.throws_ok($$update public.plannix_schedule_selection set active=false,revision=revision+1$$,'23514','P1_ACTIVATION_DISABLED','no deactivation backdoor');

select extensions.is(jsonb_array_length(public.plannix_schedule_conflicts('21000000-0000-4000-8000-000000000001',pg_temp.t(),pg_temp.monday()+21)->'conflicts'),1,'conflicts identified without exposing plan content');
select extensions.throws_ok($$select pg_temp.run_role(3,format('select public.plannix_prepare_schedule(%L,%L)','21000000-0000-4000-8000-000000000001',pg_temp.uid(502)))$$,'42501','P2_PERSONAL_ADMIN_REQUIRED','read-only cannot prepare');
select extensions.throws_ok($$select pg_temp.run_role(4,format('select public.plannix_prepare_schedule(%L,%L)','21000000-0000-4000-8000-000000000001',pg_temp.uid(503)))$$,'42501','P2_PERSONAL_ADMIN_REQUIRED','student cannot prepare');
select extensions.throws_ok($$select pg_temp.run_role(6,format('select public.plannix_prepare_schedule(%L,%L)','21000000-0000-4000-8000-000000000001',pg_temp.uid(504)))$$,'42501','P2_PERSONAL_ADMIN_REQUIRED','unconfirmed cannot prepare');
select extensions.ok(not has_function_privilege('anon','public.plannix_prepare_schedule(uuid,uuid)','EXECUTE'),'anon no prepare execution');
select extensions.ok(not has_function_privilege('service_role','public.plannix_commit_schedule(uuid,uuid,uuid,text)','EXECUTE'),'service role no commit execution');
select extensions.throws_ok($$insert into public.plannix_timetable_weeks(timetable_id,code,name) values('31000000-0000-4000-8000-000000000001','A','Blocked')$$,'P2001','PLANNER_LEGACY_SAVE_BLOCKED','direct week insert cannot bypass activated scope');
set constraints all immediate;
select extensions.throws_ok($$truncate public.plannix_classes cascade$$,'P2001','PLANNER_LEGACY_SAVE_BLOCKED','legacy truncate cannot erase protected dependencies');
select extensions.throws_ok($$select pg_temp.run_role(5,format('select public.plannix_schedule_request_status(%L,%L)','21000000-0000-4000-8000-000000000001',pg_temp.uid(201)))$$,'42501','P2_PERSONAL_ADMIN_REQUIRED','request status reauthorizes organisation');
select extensions.is((public.plannix_read_schedule_week('21000000-0000-4000-8000-000000000001',pg_temp.monday()+14,pg_temp.t())->>'state'),'ready','after effective boundary new timeline remains readable');
select extensions.throws_ok($$select pg_temp.preview(7,'publish',2,pg_temp.candidate(pg_temp.monday()+15),0)$$,'22023','P2_FUTURE_MONDAY_REQUIRED','non-Monday publication rejected');
select extensions.is((select count(*)::integer from private.plannix_schedule_requests where result is null),0,'no incomplete operation receipt survives failed transactions');
select extensions.throws_ok($$insert into public.plannix_holidays(academic_year_id,name,start_date,end_date) values('21000000-0000-4000-8000-000000000001','Blocked closure',pg_temp.monday()+21,pg_temp.monday()+25)$$,'P2001','PLANNER_LEGACY_SAVE_BLOCKED','direct closure save resolves organisation through year');
select extensions.throws_ok($$insert into public.plannix_terms(academic_year_id,name,start_date,end_date) values('21000000-0000-4000-8000-000000000001','Blocked term',pg_temp.monday()+21,pg_temp.monday()+25)$$,'P2001','PLANNER_LEGACY_SAVE_BLOCKED','direct term save cannot bypass scope fence');
create temp table read_counts as select (select count(*) from public.plannix_lesson_occurrences) occurrences,(select count(*) from private.plannix_schedule_requests) requests,(select sum(revision) from public.plannix_schedule_timelines) revision;
select public.plannix_read_schedule_week('21000000-0000-4000-8000-000000000001',pg_temp.monday()+14);
select public.plannix_schedule_request_status('21000000-0000-4000-8000-000000000001',pg_temp.uid(201));
select extensions.ok((select occurrences=(select count(*) from public.plannix_lesson_occurrences) and requests=(select count(*) from private.plannix_schedule_requests) and revision=(select sum(revision) from public.plannix_schedule_timelines) from read_counts),'week and status reads do not allocate or revise records');
update public.plannix_lesson_resources set removed=true,revision=revision+1;
insert into public.plannix_lesson_plans(occurrence_id,timeline_id,organisation_id,title) select id,timeline_id,organisation_id,'Synthetic future plan' from public.plannix_lesson_occurrences where base_date=pg_temp.monday()+21 limit 1;
select extensions.throws_ok($$select pg_temp.preview(8,'publish',2,pg_temp.candidate(pg_temp.monday()+21),0)$$,'23514','P1_PLANNED_FUTURE_CONFLICT','plan-only future conflict rejected through public preview');
insert into public.plannix_lesson_exceptions(occurrence_id,timeline_id,organisation_id,room_overridden) select id,timeline_id,organisation_id,true from public.plannix_lesson_occurrences where base_date=pg_temp.monday()+28 limit 1;
select extensions.throws_ok($$select pg_temp.preview(9,'publish',2,pg_temp.candidate(pg_temp.monday()+28),0)$$,'23514','P1_PLANNED_FUTURE_CONFLICT','exception-only future conflict rejected through public preview');
select extensions.ok(not exists(select 1 from public.plannix_lesson_occurrences where base_date<pg_temp.monday()+7),'no lessons allocated before first effective date');
select extensions.ok(exists(select 1 from public.plannix_lesson_occurrences where base_date=pg_temp.monday()+8),'lessons after the effective date allocated normally');
select extensions.throws_ok($$select private.plannix_reconcile_session_collection((select organisation_id from public.plannix_schedule_timelines where id=pg_temp.t()),'21000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',gen_random_uuid(),'[]')$$,'P2001','PLANNER_LEGACY_SAVE_BLOCKED','direct empty reconciliation cannot bypass fence');

-- Entry fences run even when a helper/restore would affect no rows.
do $matrix$declare org uuid:=(select organisation_id from public.plannix_schedule_timelines where id=pg_temp.t());yr uuid:='21000000-0000-4000-8000-000000000001';tt uuid:='31000000-0000-4000-8000-000000000001';q text;begin
 for q in select unnest(array[
 format('select public.plannix_save_academic_year(%L,%L,%L,null,null,%L)',org,yr,'Unused','[]'),
 format('select public.plannix_save_classes(%L,%L,0,%L)',org,yr,'[]'),
 format('select public.plannix_save_timetable_layout(%L,%L,%L,0,%L)',org,yr,tt,'{}'),
 format('select public.plannix_apply_timetable_session_batch(%L,%L,%L,0,%L)',org,yr,tt,'[]'),
 format('select public.plannix_save_recurring_timetable_sessions(%L,%L,%L,%L,0,%L)',org,yr,tt,gen_random_uuid(),'[]'),
 format('select public.plannix_save_dated_timetable_sessions(%L,%L,%L,%L,0,%L)',org,yr,tt,pg_temp.monday()+7,'[]'),
 format('select public.plannix_remove_dated_timetable_override(%L,%L,%L,%L,0)',org,yr,tt,pg_temp.monday()+7),
 format('select private.plannix_reconcile_session_collection(%L,%L,%L,%L,%L)',org,yr,tt,gen_random_uuid(),'[]')]) loop
  perform set_config('request.jwt.claim.sub',pg_temp.uid(1)::text,true);
  begin
   execute 'set local role authenticated';execute q;execute 'reset role';raise exception 'legacy entry escaped protection';
  exception when sqlstate 'P2001' then execute 'reset role';end;
 end loop;
end$matrix$;
select extensions.pass('all eight legacy RPC/helper entry paths reject writes after cutoff, including no-op saves');
select extensions.throws_ok($$select public.plannix_delete_room((select organisation_id from public.plannix_schedule_timelines where id=pg_temp.t()),'91000000-0000-4000-8000-000000000001')$$,'P2001','PLANNER_LEGACY_SAVE_BLOCKED','room deletion clearing protected defaults rolls back');
select extensions.is((select default_room_id from public.plannix_classes where id='41000000-0000-4000-8000-000000000001'),'91000000-0000-4000-8000-000000000001'::uuid,'protected class default retained after failed deletion');
insert into p2_receipts values('otherPrepared',public.plannix_prepare_schedule('21000000-0000-4000-8000-000000000001',pg_temp.uid(2001)));
select public.plannix_preview_schedule('21000000-0000-4000-8000-000000000001',(select (doc->>'timelineId')::uuid from p2_receipts where key='otherPrepared'),pg_temp.uid(2002),'publish',0,0,pg_temp.candidate(pg_temp.monday()+35));
insert into p2_receipts values('otherPublished',public.plannix_commit_schedule('21000000-0000-4000-8000-000000000001',pg_temp.uid(2002),pg_temp.uid(2003),(select payload_hash from private.plannix_schedule_previews where id=pg_temp.uid(2002))));
select extensions.is((select doc->>'selectionState' from p2_receipts where key='otherPublished'),'unselected','publication receipt does not claim another selected timeline');
select extensions.is((select doc->'active' from p2_receipts where key='otherPublished'),'false'::jsonb,'inactive candidate reports inactive even when another timeline is effective');
select extensions.is((public.plannix_schedule_request_status('21000000-0000-4000-8000-000000000001',pg_temp.uid(203))->'result'->>'selectionState'),'scheduled','saved activation receipt remains original scheduled result after cutoff');
select extensions.throws_ok($$select pg_temp.run_role(5,format('select public.plannix_preview_schedule(%L,%L,%L,%L,0,null,%L)','21000000-0000-4000-8000-000000000002',pg_temp.t(),pg_temp.uid(3001),'activate','{}'))$$,'42501','P2_TIMELINE_SCOPE','direct preview RPC rejects another organisation timeline');
select extensions.throws_ok($$select pg_temp.run_role(5,format('select public.plannix_commit_schedule(%L,%L,%L,%L)','21000000-0000-4000-8000-000000000002',pg_temp.uid(103),pg_temp.uid(3002),(select payload_hash from private.plannix_schedule_previews where id=pg_temp.uid(103))))$$,'42501','P2_PREVIEW_SCOPE','direct commit RPC rejects another actor preview');
select extensions.throws_ok($$select pg_temp.run_role(5,format('select public.plannix_schedule_conflicts(%L,%L,%L)','21000000-0000-4000-8000-000000000002',pg_temp.t(),pg_temp.monday()+21))$$,'42501','P2_TIMELINE_SCOPE','direct conflicts RPC does not reveal another organisation lessons');
select extensions.throws_ok($$select pg_temp.run_role(5,format('select public.plannix_read_schedule_week(%L,%L,%L)','21000000-0000-4000-8000-000000000002',pg_temp.monday()+7,pg_temp.t()))$$,'42501','P2_TIMELINE_SCOPE','invoker reader rejects cross organisation timeline');
select extensions.is(pg_temp.run_role(5,format('select public.plannix_schedule_request_status(%L,%L)','21000000-0000-4000-8000-000000000002',pg_temp.uid(203)))->>'state','not_confirmed','foreign request UUID cannot reveal saved receipt even in valid own year');
select set_config('request.jwt.claim.sub',pg_temp.uid(1)::text,true);
select * from extensions.finish();rollback;
