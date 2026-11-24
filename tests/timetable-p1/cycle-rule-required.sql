-- Confirmed acceptance rule: full closure pauses A/B; partial closure counts.
-- Exercise actual allocator/resolver and the legacy reference path.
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

update public.plannix_academic_years set start_date=pg_temp.monday()+7 where id='21000000-0000-4000-8000-000000000001';
update public.plannix_timetables set active_from=pg_temp.monday()+7,cadence='two-week' where id='31000000-0000-4000-8000-000000000001';
insert into public.plannix_timetable_weeks(id,timetable_id,code,name,sort_order) values
('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001','A','A',0),
('32000000-0000-4000-8000-000000000002','31000000-0000-4000-8000-000000000001','B','B',1);
insert into public.plannix_holidays(academic_year_id,name,start_date,end_date) values('21000000-0000-4000-8000-000000000001','Half-term',pg_temp.monday()+14,pg_temp.monday()+18);
select extensions.is(private.plannix_resolve_timetable_week('31000000-0000-4000-8000-000000000001',pg_temp.monday()+21),'32000000-0000-4000-8000-000000000002'::uuid,'current Plannix resumes B after would-be B half-term');
select extensions.is(private.plannix_resolve_timetable_week('31000000-0000-4000-8000-000000000001',pg_temp.monday()+28),'32000000-0000-4000-8000-000000000001'::uuid,'current Plannix follows with A');
insert into p1_state values('timeline',private.plannix_p1_prepare('21000000-0000-4000-8000-000000000001'));
select private.plannix_p1_allocate(pg_temp.t(),0,pg_temp.monday()+7,2,pg_temp.monday()+7,pg_temp.periods(),
 jsonb_build_array(
 jsonb_build_object('seriesId','71000000-0000-4000-8000-000000000001','classId','41000000-0000-4000-8000-000000000001','week',0,'day',0,'periodId','33000000-0000-4000-8000-000000000001','roomId',null),
 jsonb_build_object('seriesId','71000000-0000-4000-8000-000000000002','classId','41000000-0000-4000-8000-000000000002','week',1,'day',0,'periodId','33000000-0000-4000-8000-000000000001','roomId',null)),
 jsonb_build_array(jsonb_build_object('start',pg_temp.monday()+14,'end',pg_temp.monday()+18,'label','Half-term')));
select extensions.is(pg_temp.read_week(pg_temp.monday()+7)->'lessons'->0->>'className','Synthetic A','initial teaching week A');
select extensions.is(jsonb_array_length(pg_temp.read_week(pg_temp.monday()+14)->'lessons'),0,'would-be B half-term has no lessons');
select extensions.is(pg_temp.read_week(pg_temp.monday()+21)->'lessons'->0->>'className','Synthetic B','REQUIRED: after half-term in would-be B, first teaching week back is B');
select extensions.is(pg_temp.read_week(pg_temp.monday()+28)->'lessons'->0->>'className','Synthetic A','REQUIRED: following teaching week is A');
update public.plannix_holidays set start_date=pg_temp.monday()+15;
select extensions.is(private.plannix_resolve_timetable_week('31000000-0000-4000-8000-000000000001',pg_temp.monday()+21),'32000000-0000-4000-8000-000000000001'::uuid,'current Plannix counts partial B week and advances to A');
-- Same user, separate timeline, partial closure: Tuesday-Friday closed, Monday teaches.
update p1_state set id=private.plannix_p1_prepare('21000000-0000-4000-8000-000000000001') where key='timeline';
select private.plannix_p1_allocate(pg_temp.t(),0,pg_temp.monday()+7,2,pg_temp.monday()+7,pg_temp.periods(),
 jsonb_build_array(
 jsonb_build_object('seriesId','71000000-0000-4000-8000-000000000001','classId','41000000-0000-4000-8000-000000000001','week',0,'day',0,'periodId','33000000-0000-4000-8000-000000000001','roomId',null),
 jsonb_build_object('seriesId','71000000-0000-4000-8000-000000000002','classId','41000000-0000-4000-8000-000000000002','week',1,'day',0,'periodId','33000000-0000-4000-8000-000000000001','roomId',null)),
 jsonb_build_array(jsonb_build_object('start',pg_temp.monday()+15,'end',pg_temp.monday()+18,'label','Partial closure')));
select extensions.is(pg_temp.read_week(pg_temp.monday()+14)->'lessons'->0->>'className','Synthetic B','partial week with teaching day retains B');
select extensions.is(pg_temp.read_week(pg_temp.monday()+21)->'lessons'->0->>'className','Synthetic A','partial closure advances normally to A');
select * from extensions.finish();
rollback;
