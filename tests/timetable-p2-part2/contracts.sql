begin;
create extension if not exists pgtap with schema extensions;
select extensions.no_plan();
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

insert into p1_state values('timeline',private.plannix_p1_prepare('21000000-0000-4000-8000-000000000001'));
select pg_temp.allocate(0,pg_temp.today());
create function pg_temp.cmd(kind text,oid uuid) returns jsonb language sql as $$select jsonb_build_object('action',kind,'occurrenceId',v.id,'expected',private.plannix_edit_expected(v),'expectedTimelineRevision',t.revision,'expectedSelectionRevision',(select revision from public.plannix_schedule_selection where organisation_id=t.organisation_id and academic_year_id=t.academic_year_id)) from private.plannix_edit_lessons v join public.plannix_schedule_timelines t on t.id=v.timeline_id where v.id=oid$$;
create function pg_temp.edit(c jsonb,k integer) returns jsonb language plpgsql as $$declare p jsonb;r jsonb;begin
 p:=public.plannix_preview_lesson_edit('21000000-0000-4000-8000-000000000001',pg_temp.t(),pg_temp.uid(1000+k),c);
 r:=public.plannix_commit_lesson_edit('21000000-0000-4000-8000-000000000001',pg_temp.uid(1000+k),pg_temp.uid(2000+k),p->>'candidateHash');return r;end$$;
create temp table lesson_ids as select id,row_number() over(order by base_date) n from public.plannix_lesson_occurrences where timeline_id=pg_temp.t();
select extensions.is((select count(*) from public.plannix_lesson_content_revisions),(select count(*) from public.plannix_lesson_occurrences),'publication creates content revision rows without plans');
select extensions.is((select count(*) from private.plannix_lesson_occupancy),(select count(*) from public.plannix_lesson_occurrences),'publication creates derived occupied intervals');
select pg_temp.edit(pg_temp.cmd('content',(select id from lesson_ids where n=1))||jsonb_build_object('plan',jsonb_build_object('title','Synthetic lesson','notes','https://example.test/notes')),1);
select extensions.is((select title from public.plannix_lesson_plans where occurrence_id=(select id from lesson_ids where n=1)),'Synthetic lesson','individual planning saved');
select extensions.ok(not has_table_privilege('authenticated','public.plannix_lesson_content_revisions','UPDATE'),'no direct content revision write');
select extensions.ok(not has_table_privilege('service_role','private.plannix_lesson_occupancy','TRUNCATE'),'service role cannot truncate occupancy');

create function pg_temp.n(k bigint) returns uuid language sql as $$select id from lesson_ids where n=k$$;
create function pg_temp.fresh(ls jsonb default null) returns void language plpgsql as $$declare t uuid;begin
 t:=private.plannix_p1_prepare('21000000-0000-4000-8000-000000000001');update p1_state set id=t where key='timeline';
 perform private.plannix_p1_allocate(t,0,pg_temp.today(),1,pg_temp.monday(),pg_temp.periods(),coalesce(ls,pg_temp.lines()));truncate lesson_ids;insert into lesson_ids select id,row_number() over(order by base_date) from public.plannix_lesson_occurrences where timeline_id=t;
end$$;
create function pg_temp.put(k bigint,title text,code integer) returns jsonb language sql as $$select pg_temp.edit(pg_temp.cmd('content',pg_temp.n(k))||jsonb_build_object('plan',jsonb_build_object('title',title,'notes','https://example.test/notes/'||title)),code)$$;
create function pg_temp.link(k bigint,code integer) returns jsonb language sql as $$select pg_temp.edit(pg_temp.cmd('content',pg_temp.n(k))||jsonb_build_object('resources',jsonb_build_array(jsonb_build_object('op','add','id',pg_temp.uid(5000+code),'url','https://example.test/resource/'||code,'label','Synthetic URL','order',0))),code)$$;
create function pg_temp.move(k bigint,day date,p uuid,code integer) returns jsonb language sql as $$select pg_temp.edit(pg_temp.cmd('move',pg_temp.n(k))||jsonb_build_object('date',day,'periodVersionId',(select version_id from public.plannix_lesson_occurrences where id=pg_temp.n(k)),'periodId',p),code)$$;
create function pg_temp.read() returns jsonb language sql as $$select public.plannix_read_lesson_week('21000000-0000-4000-8000-000000000001',pg_temp.monday(),pg_temp.t())$$;
select pg_temp.link(2,2);
select extensions.ok(not exists(select 1 from public.plannix_lesson_plans where occurrence_id=pg_temp.n(2)),'URL exists without a plan row');
select extensions.is((select revision from public.plannix_lesson_content_revisions where occurrence_id=pg_temp.n(2)),1::bigint,'resource-only change advances content revision');
select extensions.ok(exists(select 1 from jsonb_array_elements(pg_temp.read()->'lessons')e where e->>'id'=pg_temp.n(2)::text and e->>'planExists'='false' and jsonb_array_length(e->'resources')=1),'v3 reads complete resource-only lesson');
select extensions.throws_ok($$select public.plannix_preview_lesson_edit('21000000-0000-4000-8000-000000000001',pg_temp.t(),pg_temp.uid(9000),jsonb_set(pg_temp.cmd('content',pg_temp.n(2))||'{"plan":null}', '{expected,contentRevision}','0'))$$,'40001','P2E_LESSON_CHANGED','stale aggregate revision rejects write');
select pg_temp.edit(pg_temp.cmd('content',pg_temp.n(2))||jsonb_build_object('resources',jsonb_build_array(jsonb_build_object('op','update','id',pg_temp.uid(5002),'expectedRevision',0,'label','Changed URL label'))),3);
select extensions.is((select label from public.plannix_lesson_resources where id=pg_temp.uid(5002)),'Changed URL label','resource update preserves URL while changing label');
select extensions.throws_ok($$select pg_temp.edit(pg_temp.cmd('content',pg_temp.n(2))||jsonb_build_object('resources',jsonb_build_array(jsonb_build_object('op','update','id',pg_temp.uid(5002),'expectedRevision',0,'label','Stale'))),4)$$,'40001','P2E_RESOURCE_CHANGED','resource row revision is checked too');
select pg_temp.edit(pg_temp.cmd('content',pg_temp.n(1))||'{"plan":null}',5);
select extensions.is((select title||notes from public.plannix_lesson_plans where occurrence_id=pg_temp.n(1)),'','explicit null clears planning only');
select extensions.ok(exists(select 1 from public.plannix_lesson_resources where id=pg_temp.uid(5002) and not removed),'clearing notes does not clear another lesson resources');
select extensions.throws_ok($$select pg_temp.edit(pg_temp.cmd('content',pg_temp.n(1))||'{"resources":[{"op":"add","id":"01000000-0000-4000-8000-000000009999","url":"javascript:invalid","label":"","order":0}]}',6)$$,'22023','P2E_RESOURCE_URL','non-HTTP URL rejected');
select extensions.throws_ok($$select pg_temp.edit(pg_temp.cmd('content',pg_temp.n(1))||'{"classId":"41000000-0000-4000-8000-000000000002","plan":null}',7)$$,'22023','P2E_COMMAND','planning cannot replace a lesson class');
select extensions.ok((pg_temp.read()->>'contractVersion')::integer=3,'versioned DTO keeps old response separate');

-- Push stops at the first blank and transfers complete payloads without touching placements.
select pg_temp.fresh();select pg_temp.put(1,'A',10);select pg_temp.put(2,'B',11);select pg_temp.put(4,'C',12);select pg_temp.link(1,13);select pg_temp.link(1,16);select pg_temp.link(2,14);
create temp table before_placements as select id,base_date,baseline_version as version_id,baseline_period as period_id,room_id from private.plannix_edit_lessons where timeline_id=pg_temp.t();
select pg_temp.edit(pg_temp.cmd('push',pg_temp.n(1)),15);
select extensions.is((select title||notes from private.plannix_edit_lessons where id=pg_temp.n(1)),'','push clears selected planning');
select extensions.is((select title from private.plannix_edit_lessons where id=pg_temp.n(2)),'A','occupied destination cascades rather than discarding its plan');
select extensions.is((select title from private.plannix_edit_lessons where id=pg_temp.n(3)),'B','first blank receives last shifted plan');
select extensions.is((select title from private.plannix_edit_lessons where id=pg_temp.n(4)),'C','later populated lesson after first blank untouched');
select extensions.ok((select resources->0->>'url'='https://example.test/resource/13' and resources->0->>'id'<>pg_temp.uid(5013)::text from private.plannix_edit_lessons where id=pg_temp.n(2)),'pushed URL association gets a new destination ID');
select extensions.is((select resources->1->>'url' from private.plannix_edit_lessons where id=pg_temp.n(2)),'https://example.test/resource/16','bulk copies preserve displayed URL order even with tied original positions');
select extensions.ok((select removed from public.plannix_lesson_resources where id=pg_temp.uid(5013)),'outgoing URL record soft-removed and retained');
select extensions.is((select notes from private.plannix_edit_lessons where id=pg_temp.n(2)),'https://example.test/notes/A','URLs already inside notes remain exact');
select extensions.ok(not exists(select 1 from before_placements b join private.plannix_edit_lessons v using(id) where (b.base_date,b.version_id,b.period_id,b.room_id) is distinct from (v.base_date,v.baseline_version,v.baseline_period,v.room_id)),'bulk push never changes IDs, dates, periods or rooms');
-- Delete-and-pull shifts gaps through the last filled matching lesson.
select pg_temp.fresh();select pg_temp.put(1,'Discard selected',20);select pg_temp.link(2,21);select pg_temp.put(4,'Tail',22);
select pg_temp.edit(pg_temp.cmd('pull',pg_temp.n(1)),23);
select extensions.ok((select title='' and jsonb_array_length(resources)=1 from private.plannix_edit_lessons where id=pg_temp.n(1)),'resource-only later lesson counts as populated and pulls back');
select extensions.ok((select title='' and notes='' and resources='[]'::jsonb from private.plannix_edit_lessons where id=pg_temp.n(2)),'pull preserves an intervening blank gap');
select extensions.is((select title from private.plannix_edit_lessons where id=pg_temp.n(3)),'Tail','pull moves last later populated payload back one slot');
select extensions.ok((select title='' and notes='' and resources='[]'::jsonb from private.plannix_edit_lessons where id=pg_temp.n(4)),'pull clears tail without deleting lesson');
select pg_temp.fresh();select pg_temp.put(1,'Keep selected',30);
select extensions.is(pg_temp.edit(pg_temp.cmd('pull',pg_temp.n(1)),31)->>'noOpReason','NO_LATER_DETAIL_TO_PULL','pull without later content is unchanged');
select extensions.is((select title from private.plannix_edit_lessons where id=pg_temp.n(1)),'Keep selected','no-op pull does not delete selected plan');
-- Cancelled and superseded lessons retain content while being excluded from the chain.
select pg_temp.link(2,32);select pg_temp.put(4,'Superseded content',33);
select pg_temp.edit(pg_temp.cmd('cancel',pg_temp.n(2)),34);
update public.plannix_lesson_occurrences set superseded=true,revision=revision+1 where id=pg_temp.n(4);
select pg_temp.edit(pg_temp.cmd('push',pg_temp.n(1)),35);
select extensions.is((select title from private.plannix_edit_lessons where id=pg_temp.n(3)),'Keep selected','push skips cancelled destination');
select extensions.ok(exists(select 1 from public.plannix_lesson_resources where id=pg_temp.uid(5032) and not removed),'cancelled resource remains untouched');
select extensions.is((select title from private.plannix_edit_lessons where id=pg_temp.n(4)),'Superseded content','superseded planning remains untouched');
select pg_temp.fresh();select pg_temp.link(1,36);select pg_temp.edit(pg_temp.cmd('push',pg_temp.n(1)),37);
select extensions.ok(not exists(select 1 from public.plannix_lesson_plans where occurrence_id in (pg_temp.n(1),pg_temp.n(2))),'resource-only transfer does not create empty plan rows');
select extensions.is((select jsonb_array_length(resources) from private.plannix_edit_lessons where id=pg_temp.n(2)),1,'resource-only transfer reaches the destination without a plan');
-- Eight calendar weeks: no implicit extension into the ninth week to avoid a full chain.
select pg_temp.fresh();
insert into public.plannix_lesson_plans(occurrence_id,timeline_id,organisation_id,title) select id,timeline_id,organisation_id,'Filled' from public.plannix_lesson_occurrences where timeline_id=pg_temp.t() and base_date<pg_temp.monday()+56;
select extensions.is(pg_temp.edit(pg_temp.cmd('push',pg_temp.n(1)),40)->>'noOpReason','LAST_DETAIL_WOULD_DROP','full eight-week chain rejects rather than searching week nine');
select extensions.is((select title from private.plannix_edit_lessons where id=pg_temp.n(1)),'Filled','full-chain rejection leaves source intact');

-- Same-class matching never substitutes another class merely because it is next in the grid.
select pg_temp.fresh(jsonb_set(pg_temp.lines(),array[(extract(isodow from pg_temp.today())::integer%5)::text,'classId'],'"41000000-0000-4000-8000-000000000002"'));
select pg_temp.put(1,'Class A payload',41);select pg_temp.put(2,'Class B unchanged',42);
select pg_temp.edit(pg_temp.cmd('push',pg_temp.n(1)),43);
select extensions.is((select title from private.plannix_edit_lessons where id=pg_temp.n(2)),'Class B unchanged','bulk chain matches class UUID, skipping another class');
select extensions.is((select title from private.plannix_edit_lessons where id=pg_temp.n(3)),'Class A payload','payload reaches the next same-class occurrence');
-- Same-day moves and swaps use the destination version/period, not its grid index.
select pg_temp.fresh();select pg_temp.put(1,'Moving plan',50);select pg_temp.link(1,51);select pg_temp.put(2,'Other plan',52);
select extensions.is(pg_temp.move(1,pg_temp.today(),'33000000-0000-4000-8000-000000000001',59)->>'noOpReason','UNCHANGED_PLACEMENT','no-op move does not create a dated scheduling exception');
select pg_temp.move(1,pg_temp.today(),'33000000-0000-4000-8000-000000000002',53);
select extensions.is((select title from private.plannix_edit_lessons where id=pg_temp.n(1)),'Moving plan','move preserves individual plan');
select extensions.is((select occurrence_id from public.plannix_lesson_resources where id=pg_temp.uid(5051)),pg_temp.n(1),'move preserves resource identity and association');
select extensions.ok(exists(select 1 from jsonb_array_elements(pg_temp.read()->'lessons')e where e->>'id'=pg_temp.n(1)::text and e->>'periodId'='33000000-0000-4000-8000-000000000002' and e->>'baselinePeriodId'='33000000-0000-4000-8000-000000000001'),'v3 resolves actual target period while retaining baseline identity');
select pg_temp.edit(pg_temp.cmd('swap',pg_temp.n(1))||jsonb_build_object('otherId',pg_temp.n(2),'otherExpected',(select private.plannix_edit_expected(v) from private.plannix_edit_lessons v where id=pg_temp.n(2))),54);
select extensions.is((select title from private.plannix_edit_lessons where id=pg_temp.n(1)),'Moving plan','swap retains source content');
select extensions.is((select title from private.plannix_edit_lessons where id=pg_temp.n(2)),'Other plan','swap retains other content');
select extensions.is((select period_id from private.plannix_edit_lessons where id=pg_temp.n(2)),'33000000-0000-4000-8000-000000000002'::uuid,'swap exchanges placements atomically');
select extensions.throws_ok($$select pg_temp.move(3,(select lesson_date from private.plannix_edit_lessons where id=pg_temp.n(1)),'33000000-0000-4000-8000-000000000001',55)$$,'23P01','P2E_DESTINATION_OCCUPIED','move into occupied destination rejects without losing plans');
select pg_temp.edit(pg_temp.cmd('cancel',pg_temp.n(2)),56);
select extensions.is((select title from private.plannix_edit_lessons where id=pg_temp.n(2)),'Other plan','cancellation retains plan');
select extensions.ok(not exists(select 1 from private.plannix_lesson_occupancy where occurrence_id=pg_temp.n(2)),'cancellation frees its occupied interval');
select extensions.throws_ok($$select pg_temp.edit(pg_temp.cmd('move',pg_temp.n(3))||jsonb_build_object('date',pg_temp.today(),'periodVersionId',gen_random_uuid(),'periodId','33000000-0000-4000-8000-000000000001'),57)$$,'23514','P2E_DESTINATION_PERIOD','foreign version cannot be used as destination');
select extensions.throws_ok($$select pg_temp.move(3,pg_temp.today()-1,'33000000-0000-4000-8000-000000000001',58)$$,'23514',null,'past destination rejected');
select extensions.throws_ok($$do $b$begin insert into private.plannix_lesson_occupancy select pg_temp.n(2),timeline_id,organisation_id,span from private.plannix_lesson_occupancy where occurrence_id=pg_temp.n(1);set constraints private.plannix_lesson_occupancy_no_overlap immediate;end$b$;$$,'23P01',null,'database exclusion constraint rejects overlapping rows independently of API');
-- Assign explicitly before archiving; the source can have a deliberate null baseline room.
select pg_temp.edit(pg_temp.cmd('room',pg_temp.n(1))||'{"roomId":"91000000-0000-4000-8000-000000000001"}',66);
-- Archived room retention and explicit clearing.
update public.plannix_rooms set is_active=false where id='91000000-0000-4000-8000-000000000001';
select pg_temp.put(1,'Archived retained',60);
select extensions.is(pg_temp.edit(pg_temp.cmd('room',pg_temp.n(1))||'{"roomId":"91000000-0000-4000-8000-000000000001"}',61)->>'noOpReason','UNCHANGED_ROOM','retaining archived actual room is allowed');
select pg_temp.edit(pg_temp.cmd('room',pg_temp.n(1))||'{"roomId":null}',62);
select extensions.ok((select room_id is null from private.plannix_edit_lessons where id=pg_temp.n(1)),'explicit No room clears only assignment');
select extensions.throws_ok($$select pg_temp.edit(pg_temp.cmd('room',pg_temp.n(1))||'{"roomId":"91000000-0000-4000-8000-000000000001"}',63)$$,'23514','P2E_ACTIVE_ROOM_REQUIRED','new archived assignment rejected');
select extensions.throws_ok($$select pg_temp.edit(pg_temp.cmd('room',pg_temp.n(1))||'{"roomId":"91000000-0000-4000-8000-000000000002"}',64)$$,'23514','P2E_ACTIVE_ROOM_REQUIRED','another organisation room rejected');
-- Untyped prototype placements are not guessed into a target period by the v3 reader.
insert into public.plannix_lesson_exceptions(occurrence_id,timeline_id,organisation_id,start_time,end_time,period_label) select id,timeline_id,organisation_id,'12:00','13:00','Unmapped prototype' from public.plannix_lesson_occurrences where id=pg_temp.n(3);
select extensions.throws_ok($$select pg_temp.read()$$,'55000','P2E_UNTYPED_PLACEMENT','ambiguous prototype placement fails closed rather than returning the wrong period');
select pg_temp.move(3,(select lesson_date from private.plannix_edit_lessons where id=pg_temp.n(3)),'33000000-0000-4000-8000-000000000002',65);
select extensions.lives_ok($$select pg_temp.read()$$,'explicit typed move restores readable target identity without automatic mapping');
-- No new role or direct-write bypass.
select extensions.throws_ok($$select pg_temp.run_role(2,format('select public.plannix_preview_lesson_edit(%L,%L,%L,%L)','21000000-0000-4000-8000-000000000001',pg_temp.t(),pg_temp.uid(9998),pg_temp.cmd('content',pg_temp.n(1))||'{"plan":null}'))$$,'42501','P2_PERSONAL_ADMIN_REQUIRED','Staff cannot use new mutation RPC');
select extensions.throws_ok($$select pg_temp.run_role(5,format('select public.plannix_preview_lesson_edit(%L,%L,%L,%L)','21000000-0000-4000-8000-000000000001',pg_temp.t(),pg_temp.uid(9997),pg_temp.cmd('content',pg_temp.n(1))||'{"plan":null}'))$$,'42501','P2_PERSONAL_ADMIN_REQUIRED','other organisation cannot edit lesson');
select extensions.ok(not has_function_privilege('anon','public.plannix_commit_lesson_edit(uuid,uuid,uuid,text)','EXECUTE'),'anon cannot commit');
select extensions.ok(not has_function_privilege('service_role','public.plannix_commit_lesson_edit(uuid,uuid,uuid,text)','EXECUTE'),'service role cannot commit');
select extensions.ok(not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname like 'plannix_edit_%' and has_function_privilege('authenticated',p.oid,'EXECUTE')),'internal edit helpers not executable by app roles');
select extensions.throws_ok($$select pg_temp.run_role(3,format('select public.plannix_preview_lesson_edit(%L,%L,%L,%L)','21000000-0000-4000-8000-000000000001',pg_temp.t(),pg_temp.uid(9996),pg_temp.cmd('content',pg_temp.n(1))||'{"plan":null}'))$$,'42501','P2_PERSONAL_ADMIN_REQUIRED','Read Only cannot mutate planning');
select extensions.throws_ok($$select pg_temp.run_role(4,format('select public.plannix_preview_lesson_edit(%L,%L,%L,%L)','21000000-0000-4000-8000-000000000001',pg_temp.t(),pg_temp.uid(9995),pg_temp.cmd('content',pg_temp.n(1))||'{"plan":null}'))$$,'42501','P2_PERSONAL_ADMIN_REQUIRED','Student cannot mutate planning');
select extensions.throws_ok($$select pg_temp.run_role(6,format('select public.plannix_preview_lesson_edit(%L,%L,%L,%L)','21000000-0000-4000-8000-000000000001',pg_temp.t(),pg_temp.uid(9994),pg_temp.cmd('content',pg_temp.n(1))||'{"plan":null}'))$$,'42501','P2_PERSONAL_ADMIN_REQUIRED','unconfirmed identity cannot mutate planning');
select extensions.is(pg_temp.run_role(4,'select count(*)::text::jsonb from public.plannix_lesson_content_revisions c join public.plannix_lesson_occurrences o on o.id=c.occurrence_id where o.class_id=''41000000-0000-4000-8000-000000000002'''),'0'::jsonb,'content revision read scope does not reveal another class to Student');
select set_config('request.jwt.claim.sub',pg_temp.uid(1)::text,true);
select * from extensions.finish();rollback;
