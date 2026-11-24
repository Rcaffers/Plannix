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
select pg_temp.allocate(0,pg_temp.monday()+7);
create temp table lesson as select * from public.plannix_lesson_occurrences where base_date=pg_temp.monday()+7;
insert into public.plannix_lesson_resources(id,occurrence_id,timeline_id,organisation_id,url,label)
select 'a1000000-0000-4000-8000-000000000001',id,timeline_id,organisation_id,'https://example.test/lesson.pptx','Synthetic slides URL' from lesson;
select extensions.is((select count(*)::integer from public.plannix_lesson_plans),0,'URL resource can exist without any plan or notes row');
select extensions.is(pg_temp.read_week(pg_temp.monday()+7)->'lessons'->0->'resources'->0->>'id','a1000000-0000-4000-8000-000000000001','resource has its own stable ID under the occurrence');
insert into public.plannix_lesson_plans(occurrence_id,timeline_id,organisation_id,notes) select id,timeline_id,organisation_id,'Already written https://example.test/existing-in-notes.pptx' from lesson;
select extensions.is((select notes from public.plannix_lesson_plans),'Already written https://example.test/existing-in-notes.pptx','separate resources do not extract, rewrite or erase note URLs');
insert into public.plannix_lesson_exceptions(occurrence_id,timeline_id,organisation_id,date_override) select id,timeline_id,organisation_id,base_date+1 from lesson;
select extensions.ok(exists(select 1 from jsonb_array_elements(pg_temp.read_week(pg_temp.monday()+7)->'lessons')e where (e->>'date')::date=pg_temp.monday()+8 and e->'resources'->0->>'id'='a1000000-0000-4000-8000-000000000001' and e->>'notes'='Already written https://example.test/existing-in-notes.pptx'),'dated move preserves resource and notes through the occurrence ID');
select extensions.throws_ok($$update public.plannix_lesson_resources set occurrence_id=(select id from public.plannix_lesson_occurrences where id not in(select id from lesson) limit 1),revision=revision+1$$,'23514','P1_LESSON_IDENTITY_IMMUTABLE','resource cannot be retargeted to replacement or slot-coincident lesson');
select extensions.throws_ok($$insert into public.plannix_lesson_resources(occurrence_id,timeline_id,organisation_id,url) select id,timeline_id,'11000000-0000-4000-8000-000000000999','https://example.test/other' from lesson$$,'23503',null,'resource composite FK rejects wrong organisation');
select extensions.throws_ok($$insert into public.plannix_lesson_resources(occurrence_id,timeline_id,organisation_id,url) select id,timeline_id,organisation_id,'javascript:alert(1)' from lesson$$,'23514',null,'URL foundation rejects non-web schemes');
select extensions.throws_ok($$insert into public.plannix_lesson_resources(occurrence_id,timeline_id,organisation_id,url) select id,timeline_id,organisation_id,'https://example.test/has space' from lesson$$,'23514',null,'unencoded whitespace is not a valid resource URL');
select extensions.is(pg_temp.run_role(5,'select count(*)::text::jsonb from public.plannix_lesson_resources'),'0'::jsonb,'other personal organisation cannot read resources');
select extensions.is(pg_temp.run_role(4,'select count(*)::text::jsonb from public.plannix_lesson_resources'),'1'::jsonb,'existing enrolled-class read policy applies before/after planning');
select set_config('request.jwt.claim.sub',pg_temp.uid(1)::text,true);
select extensions.throws_ok($$select pg_temp.run_role(1,'update public.plannix_lesson_resources set url=''https://example.test/change''')$$,'42501','permission denied for table plannix_lesson_resources','app role cannot bypass resource write contracts');
select set_config('request.jwt.claim.sub',pg_temp.uid(1)::text,true);
insert into public.plannix_lesson_resources(occurrence_id,timeline_id,organisation_id,url) select id,timeline_id,organisation_id,'https://example.test/resource-without-plan' from public.plannix_lesson_occurrences where base_date>=pg_temp.monday()+21 limit 1;
select extensions.throws_ok($$select pg_temp.allocate(1,pg_temp.monday()+14)$$,'23514','P1_PLANNED_FUTURE_CONFLICT','resource-only future lesson is not silently replaced by publication');
update public.plannix_lesson_resources set removed=true,revision=revision+1 where id='a1000000-0000-4000-8000-000000000001';
select extensions.ok(not exists(select 1 from jsonb_array_elements(pg_temp.read_week(pg_temp.monday()+7)->'lessons')e cross join lateral jsonb_array_elements(e->'resources')r where r->>'id'='a1000000-0000-4000-8000-000000000001'),'soft removal retains resource identity without displaying the URL');
select extensions.is((select notes from public.plannix_lesson_plans),'Already written https://example.test/existing-in-notes.pptx','resource removal does not remove URLs independently written in notes');
-- Actual supported payloads generated by the shipped layout validator, checked by metadata.test.mjs.
create temp table metadata_cases(timeline uuid,version uuid,expected jsonb);
do $body$declare f jsonb;t uuid;v uuid;p uuid;begin
 for f in select value from jsonb_array_elements(current_setting('p1.test_layouts')::jsonb) loop
  t:=private.plannix_p1_prepare('21000000-0000-4000-8000-000000000001');
  select (e->>'id')::uuid into p from jsonb_array_elements(f->'periods')e where e->>'type'='teaching' limit 1;
  v:=private.plannix_p1_allocate(t,0,pg_temp.monday()+7,2,pg_temp.monday()+7,f->'periods',jsonb_build_array(jsonb_build_object('seriesId','71000000-0000-4000-8000-000000000901','classId','41000000-0000-4000-8000-000000000001','week',0,'day',0,'periodId',p,'roomId',null)),
  jsonb_build_array(jsonb_build_object('start',pg_temp.monday()+14,'end',pg_temp.monday()+14,'label','Bank holiday','holidayType','public'),jsonb_build_object('start',pg_temp.monday()+15,'end',pg_temp.monday()+15,'label','INSET label without explicit kind','holidayType','school'),jsonb_build_object('start',pg_temp.monday()+16,'end',pg_temp.monday()+16,'label','Explicit pupil closure','holidayType','school','closureType','closure')));
  insert into metadata_cases values(t,v,f);
 end loop;
end$body$;
select extensions.ok((select bool_and(p.period_type=e->>'type' and p.period_number is not distinct from (e->>'number')::integer and p.is_enabled=(e->>'enabled')::boolean and p.is_visible=(e->>'visible')::boolean and left(p.start_time::text,5)=e->>'startTime' and left(p.end_time::text,5)=e->>'endTime') from jsonb_array_elements(m.expected->'periods')e join public.plannix_schedule_periods p on p.version_id=m.version and p.id=(e->>'id')::uuid),'source period kind/number/visibility/times preserved: break visible='||(m.expected->>'visible')) from metadata_cases m;
select extensions.ok((select bool_and(jsonb_array_length(b->'periods')=jsonb_array_length(m.expected->'periods')) from jsonb_array_elements(public.plannix_resolve_schedule_week('21000000-0000-4000-8000-000000000001',pg_temp.monday()+7,m.timeline)->'bundles')b),'resolver returns complete frozen period rows') from metadata_cases m;
select extensions.ok(exists(select 1 from public.plannix_schedule_closures where version_id=m.version and holiday_type='public') and exists(select 1 from public.plannix_schedule_closures where version_id=m.version and holiday_type='school' and closure_type is null and label like 'INSET%') and exists(select 1 from public.plannix_schedule_closures where version_id=m.version and closure_type='closure'),'calendar category and explicit/unknown closure distinction preserved without guessing') from metadata_cases m;
select extensions.ok(exists(select 1 from public.plannix_schedule_periods where version_id=m.version and not is_enabled and start_time=end_time),'disabled zero-duration non-teaching row remains supported') from metadata_cases m;
-- Failed invalid layouts cannot reach a sealed bundle.
insert into p1_state values('invalid_layout',private.plannix_p1_prepare('21000000-0000-4000-8000-000000000001'));
create function pg_temp.bad_periods(p jsonb) returns uuid language sql as $$select private.plannix_p1_allocate((select id from p1_state where key='invalid_layout'),0,pg_temp.monday()+7,1,pg_temp.monday(),p,pg_temp.lines())$$;
select extensions.throws_ok($$select pg_temp.bad_periods(jsonb_set(pg_temp.periods(),'{1,order}','0'))$$,'23505',null,'unique version order prevents nondeterministic period row ordering');
select extensions.throws_ok($$select pg_temp.bad_periods(jsonb_set(pg_temp.periods(),'{1,startTime}','"09:30"'))$$,'23514','P1_TEACHING_PERIOD_OVERLAP','overlapping teaching lessons rejected, without banning fixed-block overlaps');
select extensions.throws_ok($$select pg_temp.bad_periods(jsonb_set(pg_temp.periods(),'{0,endTime}','"09:00"'))$$,'23514',null,'zero-length enabled teaching period rejected');
select extensions.throws_ok($$select pg_temp.bad_periods(jsonb_set(pg_temp.periods(),'{0,enabled}','false'))$$,'23514',null,'teaching periods cannot be disabled while used for lessons');
select extensions.throws_ok($$insert into public.plannix_schedule_selection(organisation_id,academic_year_id,timeline_id,revision) select organisation_id,academic_year_id,id,-1 from public.plannix_schedule_timelines where id=pg_temp.t()$$,'23514',null,'negative selection revision rejected');
select extensions.throws_ok($$insert into public.plannix_schedule_audit(organisation_id,timeline_id,actor_id,operation,revision) select organisation_id,id,pg_temp.uid(1),'allocate',-1 from public.plannix_schedule_timelines where id=pg_temp.t()$$,'23514',null,'negative audit revision rejected');
-- Full closures may be formed by a union of rows; partial school weeks still count once.
insert into p1_state values('union_closures',private.plannix_p1_prepare('21000000-0000-4000-8000-000000000001'));
select private.plannix_p1_allocate((select id from p1_state where key='union_closures'),0,pg_temp.monday()+7,2,pg_temp.monday()+7,pg_temp.periods(),pg_temp.lines(),jsonb_build_array(jsonb_build_object('start',pg_temp.monday()+14,'end',pg_temp.monday()+15,'label','Part 1'),jsonb_build_object('start',pg_temp.monday()+16,'end',pg_temp.monday()+18,'label','Part 2')));
select extensions.is((select private.plannix_schedule_week_code(id,pg_temp.monday()+21) from public.plannix_schedule_versions where timeline_id=(select id from p1_state where key='union_closures')),1::smallint,'union of closures covering Monday-Friday does not consume would-be B');
-- A partial initial academic week with any school day open counts, even with no assigned lesson that day.
update public.plannix_academic_years set start_date=pg_temp.monday()+11 where id='21000000-0000-4000-8000-000000000001';
insert into p1_state values('partial_year',private.plannix_p1_prepare('21000000-0000-4000-8000-000000000001'));
select private.plannix_p1_allocate((select id from p1_state where key='partial_year'),0,pg_temp.monday()+11,2,pg_temp.monday()+7,pg_temp.periods(),pg_temp.lines());
select extensions.is((select private.plannix_schedule_week_code(id,pg_temp.monday()+14) from public.plannix_schedule_versions where timeline_id=(select id from p1_state where key='partial_year')),1::smallint,'open Friday in initial partial year counts a teaching week independent of personal lesson count');
set constraints all immediate;
delete from auth.users where id=pg_temp.uid(1);
select extensions.is((select count(*)::integer from public.plannix_lesson_resources),0,'deliberate personal-account erasure removes URL resource records');
select * from extensions.finish();rollback;
