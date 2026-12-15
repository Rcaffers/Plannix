begin;
create extension if not exists pgtap with schema extensions;

-- Fixed Wednesday in this rolled-back fixture; production date conversion is tested separately.
create or replace function private.plannix_schedule_london_date(instant timestamptz) returns date language sql immutable strict set search_path='' as $$select '2026-11-25'::date$$;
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

-- Runner supplies real personal identities/catalog and fixed London today.
-- Dates: year starts in the past; the version boundary is a future Wednesday.
update public.plannix_academic_years set start_date='2026-09-02',end_date='2027-07-30' where id='21000000-0000-4000-8000-000000000001';
insert into p1_state values('timeline',private.plannix_p1_prepare('21000000-0000-4000-8000-000000000001'));
create function pg_temp.did33() returns uuid language sql as $$select pg_temp.uid(230000)$$;
create function pg_temp.date_doc() returns jsonb language sql as $$select jsonb_build_object('effectiveFrom','2026-09-02','anchorMonday','2026-08-31','cadence',2,'periods',pg_temp.periods(),'classes',jsonb_build_array(jsonb_build_object('id','41000000-0000-4000-8000-000000000001','name','Old class')),'rooms',jsonb_build_array(jsonb_build_object('id','91000000-0000-4000-8000-000000000001','name','Old room','active',true)),'closures',jsonb_build_array(jsonb_build_object('id',pg_temp.uid(231000),'label','INSET','start','2026-09-03','end','2026-09-03','holidayType','school','closureType','closure'),jsonb_build_object('id',pg_temp.uid(231001),'label','Full closed week','start','2026-09-07','end','2026-09-11','holidayType','school','closureType','holiday')),'lines',(select jsonb_agg(jsonb_build_object('seriesId',pg_temp.uid(232000+w*10+d),'classId','41000000-0000-4000-8000-000000000001','week',w,'day',d,'periodId','33000000-0000-4000-8000-000000000001','roomId','91000000-0000-4000-8000-000000000001')) from generate_series(0,1)w cross join generate_series(0,4)d))$$;
create function pg_temp.ds(rev bigint,doc jsonb,n int) returns jsonb language sql as $$select public.plannix_save_schedule_draft('21000000-0000-4000-8000-000000000001',pg_temp.t(),pg_temp.did33(),rev,pg_temp.uid(233000+n),doc)$$;
create function pg_temp.dp(rev bigint,n int,choices jsonb default '[]') returns jsonb language sql as $$select public.plannix_preview_schedule('21000000-0000-4000-8000-000000000001',pg_temp.t(),pg_temp.uid(234000+n),'publish',(select revision from public.plannix_schedule_timelines where id=pg_temp.t()),(select revision from public.plannix_schedule_selection where academic_year_id='21000000-0000-4000-8000-000000000001'),jsonb_build_object('draftId',pg_temp.did33(),'draftRevision',rev,'decisions',choices))$$;
create function pg_temp.dc(n int,op int) returns jsonb language sql as $$select public.plannix_commit_schedule('21000000-0000-4000-8000-000000000001',pg_temp.uid(234000+n),pg_temp.uid(235000+op),(select payload_hash from private.plannix_schedule_previews where id=pg_temp.uid(234000+n)))$$;
create temp table dates33(k text primary key,v jsonb);
select pg_temp.ds(null,pg_temp.date_doc(),1);
insert into dates33 values('first',pg_temp.dp(0,1));
select pg_temp.dc(1,1);
insert into public.plannix_lesson_plans(occurrence_id,timeline_id,organisation_id,title,notes) select id,timeline_id,organisation_id,'Keep title','Keep private notes' from public.plannix_lesson_occurrences where timeline_id=pg_temp.t() and base_date between '2026-11-30' and '2026-12-04';
insert into public.plannix_lesson_resources(occurrence_id,timeline_id,organisation_id,url,label) select id,timeline_id,organisation_id,'https://example.test/kept','Keep link' from public.plannix_lesson_occurrences where timeline_id=pg_temp.t() and base_date between '2026-11-30' and '2026-12-04';
create temp table before33 as select o.*,to_jsonb(p) plan,(select jsonb_agg(to_jsonb(r) order by r.id) from public.plannix_lesson_resources r where r.occurrence_id=o.id) resources from public.plannix_lesson_occurrences o left join public.plannix_lesson_plans p on p.occurrence_id=o.id where o.timeline_id=pg_temp.t() and o.base_date between '2026-11-30' and '2026-12-04';
create function pg_temp.change_doc() returns jsonb language sql as $$select jsonb_set(jsonb_set(jsonb_set(pg_temp.date_doc(),'{effectiveFrom}','"2026-12-02"'),'{classes,0,name}','"New class"'),'{rooms,0,name}','"New room"')$$;
select pg_temp.ds(0,pg_temp.change_doc(),2);
insert into dates33 values('wednesday',pg_temp.dp(1,2));
select pg_temp.dc(2,2);
-- Default-source fixture only, rolled back with all synthetic records. Never open the release gate.
alter table public.plannix_schedule_selection disable trigger user;
insert into public.plannix_schedule_selection(organisation_id,academic_year_id,timeline_id,active,effective_from)
 select organisation_id,academic_year_id,id,true,'2026-11-25' from public.plannix_schedule_timelines where id=pg_temp.t();
alter table public.plannix_schedule_selection enable trigger user;
insert into public.plannix_lesson_exceptions(occurrence_id,timeline_id,organisation_id,cancelled)
 select id,timeline_id,organisation_id,true from public.plannix_lesson_occurrences where timeline_id=pg_temp.t() and base_date in ('2026-12-01','2026-12-03');
create temp table retained as select o.id,o.base_date,to_jsonb(o) occurrence,(select notes from public.plannix_lesson_plans where occurrence_id=o.id) notes,
 (select jsonb_agg(to_jsonb(r) order by r.id) from public.plannix_lesson_resources r where occurrence_id=o.id) resources
 from public.plannix_lesson_occurrences o where timeline_id=pg_temp.t();
create temp table csv_checks(label text primary key);create temp table csv_state(k text primary key,v jsonb);
grant all on csv_checks,csv_state,retained to authenticated;
create function pg_temp.ok(value boolean,label text) returns void language plpgsql as $$begin if value is not true then raise exception 'Assertion failed: %',label;end if;insert into csv_checks values(label);end$$;
create function pg_temp.denied(q text,code text,label text) returns void language plpgsql as $$declare observed text;begin begin execute q;exception when others then get stacked diagnostics observed=returned_sqlstate;end;perform pg_temp.ok(observed=code,label);end$$;
create function pg_temp.yr() returns uuid language sql as $$select '21000000-0000-4000-8000-000000000001'::uuid$$;
create function pg_temp.cid() returns uuid language sql as $$select '41000000-0000-4000-8000-000000000001'::uuid$$;
create function pg_temp.file(n integer) returns jsonb language sql as $$select public.plannix_download_lesson_titles(pg_temp.yr(),pg_temp.cid(),pg_temp.uid(880000+n))$$;
create function pg_temp.upload(f jsonb) returns jsonb language sql as $$select jsonb_agg(jsonb_set(r,'{cells,3}',to_jsonb(case when n<=2 then 'CSV title '||n else '' end)) order by n) from jsonb_array_elements(f->'rows') with ordinality x(r,n)$$;
create function pg_temp.preview(f jsonb,n integer) returns jsonb language sql as $$select public.plannix_preview_lesson_titles(pg_temp.yr(),(f->>'downloadId')::uuid,pg_temp.uid(881000+n),pg_temp.uid(882000+n),pg_temp.upload(f))$$;
create function pg_temp.commit(p jsonb) returns jsonb language sql as $$select public.plannix_commit_lesson_titles(pg_temp.yr(),(p->>'previewId')::uuid,(p->>'requestId')::uuid,p->>'candidateHash')$$;
set local role authenticated;
insert into csv_state values('file',pg_temp.file(1));
select pg_temp.denied($$select public.plannix_download_lesson_titles(pg_temp.yr(),null,pg_temp.uid(880001))$$,'22023','missing class rejected even for an existing own download');
select pg_temp.ok((select jsonb_array_length(v->'rows')>150 from csv_state where k='file'),'full year includes past active lessons');
select pg_temp.ok((select bool_or(r#>>'{cells,0}'='02/09/2026') from csv_state,jsonb_array_elements(v->'rows')r where k='file'),'first past active date is included');
select pg_temp.ok((select not bool_or(r#>>'{cells,0}' in ('01/12/2026','03/12/2026','03/09/2026','07/09/2026')) from csv_state,jsonb_array_elements(v->'rows')r where k='file'),'manual and school/INSET closed dates excluded');
select pg_temp.ok((select bool_or(r#>>'{cells,2}'='Old class') and bool_or(r#>>'{cells,2}'='New class') from csv_state,jsonb_array_elements(v->'rows')r where k='file'),'per-date frozen class labels across Wednesday');
select pg_temp.ok((select bool_or(r#>>'{cells,3}'='Keep title') and bool_or(r#>>'{cells,4}'='Keep private notes') from csv_state,jsonb_array_elements(v->'rows')r where k='file'),'existing titles and notes downloaded');
select pg_temp.ok((select v=pg_temp.file(1) from csv_state where k='file'),'same download ID returns original immutable file');
select pg_temp.denied($$select public.plannix_preview_lesson_titles(pg_temp.yr(),pg_temp.uid(880001),pg_temp.uid(881001),pg_temp.uid(882001),jsonb_set(pg_temp.upload((select v from csv_state where k='file')),'{0,cells,0}','"01/01/2026"'))$$,'22023','altered date rejected');
select pg_temp.denied($$select public.plannix_preview_lesson_titles(pg_temp.yr(),pg_temp.uid(880001),pg_temp.uid(881001),pg_temp.uid(882001),jsonb_set(pg_temp.upload((select v from csv_state where k='file')),'{0,cells,4}','"Changed notes"'))$$,'22023','altered notes rejected');
select pg_temp.denied($$select public.plannix_preview_lesson_titles(pg_temp.yr(),pg_temp.uid(880001),pg_temp.uid(881001),pg_temp.uid(882001),pg_temp.upload((select v from csv_state where k='file'))-0)$$,'22023','missing row rejected');
select pg_temp.denied($$select public.plannix_preview_lesson_titles(pg_temp.yr(),pg_temp.uid(880001),pg_temp.uid(881001),pg_temp.uid(882001),jsonb_set(pg_temp.upload((select v from csv_state where k='file')),'{0,lessonId}',(select v#>'{rows,1,lessonId}' from csv_state where k='file')))$$,'22023','duplicate lesson identity rejected');
select pg_temp.denied($$select public.plannix_preview_lesson_titles(pg_temp.yr(),pg_temp.uid(880001),pg_temp.uid(881001),pg_temp.uid(882001),jsonb_set(pg_temp.upload((select v from csv_state where k='file')),'{0,lessonId}',to_jsonb(pg_temp.uid(999999)::text)))$$,'22023','unknown lesson identity rejected');
select pg_temp.denied($$select public.plannix_download_lesson_titles(pg_temp.yr(),'41000000-0000-4000-8000-000000000003',pg_temp.uid(880099))$$,'23514','foreign class cannot be exported through this year');
select pg_temp.denied($$select public.plannix_download_lesson_titles('21000000-0000-4000-8000-000000000002',pg_temp.cid(),pg_temp.uid(880099))$$,'42501','foreign year denied even with own class identity');
select pg_temp.ok((select array_agg(to_date(r#>>'{cells,0}','DD/MM/YYYY') order by n)=array_agg(to_date(r#>>'{cells,0}','DD/MM/YYYY') order by to_date(r#>>'{cells,0}','DD/MM/YYYY'),r->>'lessonId') from csv_state,jsonb_array_elements(v->'rows') with ordinality x(r,n) where k='file'),'download uses chronological stable lesson ordering');
insert into csv_state values('review',pg_temp.preview((select v from csv_state where k='file'),1));
select pg_temp.ok((select jsonb_array_length(v->'changes')=2 from csv_state where k='review'),'only proposed nonblank title changes in preview');
select pg_temp.ok((select (v->>'blankPreservedCount')::integer>150 from csv_state where k='review'),'blank titles preserve defaults');
select pg_temp.ok((select public.plannix_lesson_titles_status(pg_temp.yr(),pg_temp.uid(881001),pg_temp.uid(882001),v->>'candidateHash')->>'state'='not_confirmed' from csv_state where k='review'),'preview is not a committed import');
select pg_temp.denied($$select public.plannix_commit_lesson_titles(pg_temp.yr(),pg_temp.uid(881001),pg_temp.uid(999999),(select v->>'candidateHash' from csv_state where k='review'))$$,'22023','changed request identity rejected');
-- An injected late write failure proves rollback of already-updated earlier rows.
reset role;
create function pg_temp.fail_second() returns trigger language plpgsql as $$begin if new.title='CSV title 2' then raise exception using errcode='23514',message='Synthetic late failure';end if;return new;end$$;
create trigger title_test_failure before insert or update on public.plannix_lesson_plans for each row execute function pg_temp.fail_second();
set local role authenticated;
select pg_temp.denied($$select pg_temp.commit((select v from csv_state where k='review'))$$,'23514','late failure rolls back entire batch');
select pg_temp.ok(not exists(select 1 from public.plannix_lesson_plans where title='CSV title 1'),'no partial first-row title survives rollback');
select pg_temp.ok((select public.plannix_lesson_titles_status(pg_temp.yr(),pg_temp.uid(881001),pg_temp.uid(882001),v->>'candidateHash')->>'state'='not_confirmed' from csv_state where k='review'),'failed transaction leaves no receipt');
reset role;drop trigger title_test_failure on public.plannix_lesson_plans;set local role authenticated;
insert into csv_state values('receipt',pg_temp.commit((select v from csv_state where k='review')));
select pg_temp.ok((select (v->>'changedCount')::integer=2 from csv_state where k='receipt'),'atomic batch succeeds');
select pg_temp.ok((select v=pg_temp.commit((select v from csv_state where k='review')) from csv_state where k='receipt'),'same original request returns receipt without duplicate application');
select pg_temp.ok((select public.plannix_lesson_titles_status(pg_temp.yr(),pg_temp.uid(881001),pg_temp.uid(882001),v->>'candidateHash')->'result'=(select v from csv_state where k='receipt') from csv_state where k='review'),'lost-reply recovery reads original committed receipt');
select pg_temp.denied($$select pg_temp.preview((select v from csv_state where k='file'),2)$$,'40001','used download cannot import again');
reset role;
select pg_temp.ok(not exists(select 1 from retained r join public.plannix_lesson_occurrences o using(id) where to_jsonb(o) is distinct from r.occurrence),'identities dates rooms and placements unchanged');
select pg_temp.ok(not exists(select 1 from retained r where r.notes is distinct from (select notes from public.plannix_lesson_plans where occurrence_id=r.id) and r.notes is not null),'all pre-existing notes unchanged');
select pg_temp.ok(not exists(select 1 from retained r where r.resources is distinct from (select jsonb_agg(to_jsonb(x) order by x.id) from public.plannix_lesson_resources x where occurrence_id=r.id)),'all resource associations and revisions unchanged');
select pg_temp.ok((select count(*)=2 from public.plannix_lesson_plans where title like 'CSV title %'),'only two titles changed');
set local role authenticated;
insert into csv_state values('stale-file',pg_temp.file(2));
reset role;
update public.plannix_lesson_plans set notes='Intervening synthetic notes',revision=revision+1 where occurrence_id=(select (v#>>'{rows,0,lessonId}')::uuid from csv_state where k='stale-file');
set local role authenticated;
select pg_temp.denied($$select pg_temp.preview((select v from csv_state where k='stale-file'),3)$$,'40001','intervening notes invalidate download');
insert into csv_state values('new-file',pg_temp.file(3));
insert into csv_state values('stale-review',pg_temp.preview((select v from csv_state where k='new-file'),4));
reset role;
update public.plannix_lesson_resources set label='Intervening link label',revision=revision+1 where id=(select r.id from public.plannix_lesson_resources r join private.plannix_edit_lessons l on l.id=r.occurrence_id where not l.cancelled and not l.superseded order by r.id limit 1);
set local role authenticated;
select pg_temp.denied($$select pg_temp.commit((select v from csv_state where k='stale-review'))$$,'40001','intervening resource edit invalidates sealed review');
insert into csv_state values('cancel-file',pg_temp.file(7));
insert into csv_state values('cancel-review',pg_temp.preview((select v from csv_state where k='cancel-file'),7));
reset role;
insert into public.plannix_lesson_exceptions(occurrence_id,timeline_id,organisation_id,cancelled)
 select id,timeline_id,organisation_id,true from public.plannix_lesson_occurrences where timeline_id=pg_temp.t() and base_date='2026-11-26';
set local role authenticated;
select pg_temp.denied($$select pg_temp.commit((select v from csv_state where k='cancel-review'))$$,'40001','new cancellation invalidates sealed import without dropping planning');
insert into csv_state values('mass-file',pg_temp.file(8));
insert into csv_state values('mass-review',public.plannix_preview_lesson_titles(pg_temp.yr(),pg_temp.uid(880008),pg_temp.uid(881008),pg_temp.uid(882008),
 (select jsonb_agg(jsonb_set(r,'{cells,3}',to_jsonb('Full-year title '||n)) order by n) from csv_state,jsonb_array_elements(v->'rows') with ordinality x(r,n) where k='mass-file')));
insert into csv_state values('mass-receipt',pg_temp.commit((select v from csv_state where k='mass-review')));
select pg_temp.ok((select (v->>'changedCount')::integer>150 from csv_state where k='mass-receipt'),'representative whole-year batch changes over 150 titles atomically');
select pg_temp.ok((select count(*)=(select (v->>'changedCount')::integer from csv_state where k='mass-receipt') from public.plannix_lesson_plans where title like 'Full-year title %'),'whole-year batch updates all intended titles');
select set_config('request.jwt.claim.sub',pg_temp.uid(5)::text,true);
select pg_temp.denied($$select pg_temp.file(4)$$,'42501','other owner cannot export this year');
select pg_temp.denied($$select pg_temp.preview((select v from csv_state where k='new-file'),5)$$,'42501','other owner cannot preview this file');
select pg_temp.denied($$select pg_temp.commit((select v from csv_state where k='review'))$$,'42501','other owner cannot commit this preview');
select pg_temp.denied($$select public.plannix_lesson_titles_status(pg_temp.yr(),pg_temp.uid(881001),pg_temp.uid(882001),(select v->>'candidateHash' from csv_state where k='review'))$$,'42501','other owner cannot read import receipt');
select set_config('request.jwt.claim.sub',pg_temp.uid(2)::text,true);
select pg_temp.denied($$select pg_temp.file(4)$$,'42501','staff denied');
select set_config('request.jwt.claim.sub',pg_temp.uid(3)::text,true);
select pg_temp.denied($$select pg_temp.file(4)$$,'42501','read-only member denied');
select set_config('request.jwt.claim.sub',pg_temp.uid(6)::text,true);
select pg_temp.denied($$select pg_temp.file(4)$$,'42501','unconfirmed caller denied');
reset role;
select pg_temp.ok(not has_function_privilege('anon','public.plannix_download_lesson_titles(uuid,uuid,uuid)','EXECUTE'),'anon has no export permission');
select pg_temp.ok(not has_function_privilege('service_role','private.plannix_title_snapshot(uuid,uuid)','EXECUTE'),'service role cannot invoke private snapshot');
select pg_temp.ok(not has_table_privilege('authenticated','private.plannix_title_files','SELECT'),'browser cannot read private file snapshots');
select pg_temp.ok(not (select ready from private.plannix_schedule_release_gate where singleton),'release gate remains closed');
select jsonb_build_object('passed',true,'checks',(select count(*) from csv_checks));
rollback;
