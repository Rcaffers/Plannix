-- Runner prepends the existing contracts' rolled-back setup/helpers; no runtime fixtures.
create function pg_temp.review_candidate(day date, ps jsonb default null, ls jsonb default null, cs jsonb default '[]') returns jsonb language sql as $$select jsonb_build_object('effectiveFrom',day,'cadence',1,'anchorMonday',pg_temp.monday(),'periods',coalesce(ps,pg_temp.periods()),'lines',coalesce(ls,pg_temp.lines()),'closures',cs)$$;
create function pg_temp.review_preview(k integer,c jsonb) returns jsonb language sql as $$select public.plannix_preview_schedule('21000000-0000-4000-8000-000000000001',pg_temp.t(),pg_temp.uid(20000+k),'publish',(select revision from public.plannix_schedule_timelines where id=pg_temp.t()),(select revision from public.plannix_schedule_selection where academic_year_id='21000000-0000-4000-8000-000000000001' and organisation_id=(select organisation_id from public.plannix_schedule_timelines where id=pg_temp.t())),c)$$;
create function pg_temp.review_commit(k integer) returns jsonb language sql as $$select public.plannix_commit_schedule('21000000-0000-4000-8000-000000000001',pg_temp.uid(20000+k),pg_temp.uid(30000+k),(select payload_hash from private.plannix_schedule_previews where id=pg_temp.uid(20000+k)))$$;
create function pg_temp.review_digest() returns text language sql as $$select md5(jsonb_build_array(
 (select jsonb_agg(to_jsonb(v) order by id) from private.plannix_edit_lessons v where timeline_id=pg_temp.t()),
 (select jsonb_agg(to_jsonb(v) order by id) from public.plannix_schedule_versions v where timeline_id=pg_temp.t()),
 (select jsonb_agg(to_jsonb(v) order by occurrence_id) from private.plannix_lesson_occupancy v where timeline_id=pg_temp.t()),
 (select jsonb_agg(to_jsonb(v) order by request_id) from private.plannix_schedule_requests v where timeline_id=pg_temp.t()))::text)$$;
create temp table review_saved(key text primary key,doc jsonb);

-- Match the original JS trim() population test; retain all saved whitespace bytes.
select extensions.ok(not private.plannix_edit_text_populated(U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'),'all ECMAScript trim whitespace is empty for planning population');
select extensions.ok(private.plannix_edit_text_populated(U&'\00A0v\FEFF'),'real text inside whitespace stays populated');
select pg_temp.fresh();select pg_temp.edit(pg_temp.cmd('content',pg_temp.n(1))||jsonb_build_object('plan',jsonb_build_object('title',E'\t\n','notes',U&'\00A0\FEFF')),230);
select extensions.is(pg_temp.edit(pg_temp.cmd('push',pg_temp.n(1)),231)->>'noOpReason','PIVOT_NOTHING_TO_SHIFT','whitespace-only pivot is a no-op push');
select extensions.is((select notes from private.plannix_edit_lessons where id=pg_temp.n(1)),U&'\00A0\FEFF','no-op population check preserves Unicode whitespace bytes');
select pg_temp.put(1,'Payload',232);select pg_temp.edit(pg_temp.cmd('content',pg_temp.n(2))||jsonb_build_object('plan',jsonb_build_object('title',U&'\2003','notes',E'\t\n')),233);select pg_temp.put(3,'Later untouched',234);
select pg_temp.edit(pg_temp.cmd('push',pg_temp.n(1)),235);
select extensions.is((select title from private.plannix_edit_lessons where id=pg_temp.n(2)),'Payload','push stops at a whitespace-only destination');
select extensions.is((select title from private.plannix_edit_lessons where id=pg_temp.n(3)),'Later untouched','whitespace destination does not cause an extra cascade');
select pg_temp.fresh();select pg_temp.put(1,'Keep',236);select pg_temp.edit(pg_temp.cmd('content',pg_temp.n(2))||jsonb_build_object('plan',jsonb_build_object('title',U&'\202F','notes',E'\r\n')),237);
select extensions.is(pg_temp.edit(pg_temp.cmd('pull',pg_temp.n(1)),238)->>'noOpReason','NO_LATER_DETAIL_TO_PULL','whitespace-only later planning is not pulled as populated content');

-- Pull also skips cancelled/superseded content, and never reaches into week nine.
select pg_temp.fresh();select pg_temp.put(1,'Selected',210);select pg_temp.link(2,211);select pg_temp.put(3,'Next active',212);select pg_temp.put(4,'Superseded retained',213);
select pg_temp.edit(pg_temp.cmd('cancel',pg_temp.n(2)),214);update public.plannix_lesson_occurrences set superseded=true,revision=revision+1 where id=pg_temp.n(4);
select pg_temp.edit(pg_temp.cmd('pull',pg_temp.n(1)),215);
select extensions.is((select title from private.plannix_edit_lessons where id=pg_temp.n(1)),'Next active','pull skips cancelled/superseded destinations');
select extensions.ok(exists(select 1 from public.plannix_lesson_resources where id=pg_temp.uid(5211) and not removed),'pull preserves cancelled URL content');
select extensions.is((select title from private.plannix_edit_lessons where id=pg_temp.n(4)),'Superseded retained','pull preserves superseded planning');
select pg_temp.fresh();select pg_temp.put(1,'Keep pivot',216);
select pg_temp.edit(pg_temp.cmd('content',(select id from public.plannix_lesson_occurrences where timeline_id=pg_temp.t() and base_date>=pg_temp.monday()+56 order by base_date limit 1))||'{"plan":{"title":"Week nine","notes":"https://example.test/week-nine"}}',217);
select extensions.is(pg_temp.edit(pg_temp.cmd('pull',pg_temp.n(1)),218)->>'noOpReason','NO_LATER_DETAIL_TO_PULL','pull does not search a populated ninth week');
select extensions.is((select title from private.plannix_edit_lessons where id=pg_temp.n(1)),'Keep pivot','eight-week no-op pull retains selected plan');

-- A blank retained plan remains a conservative conflict, independently of active URLs.
select pg_temp.fresh();select pg_temp.put(4,'Ahead',201);
select pg_temp.edit(pg_temp.cmd('content',pg_temp.n(4))||'{"plan":null}',202);
select extensions.is((select title||notes from public.plannix_lesson_plans where occurrence_id=pg_temp.n(4)),'','cleared plan retains a blank row');
select extensions.throws_ok($$select pg_temp.review_preview(1,pg_temp.review_candidate(pg_temp.monday()+7))$$,'23514','P1_PLANNED_FUTURE_CONFLICT','blank plan row still blocks publication');
select extensions.ok(exists(select 1 from jsonb_array_elements(public.plannix_schedule_conflicts('21000000-0000-4000-8000-000000000001',pg_temp.t(),pg_temp.monday()+7)->'conflicts') e where e->>'occurrenceId'=pg_temp.n(4)::text and (e->>'hasPlan')::boolean and not(e->>'hasResources')::boolean),'conflict API identifies blank retained plan without exposing its text');

-- Move a v1 lesson into v2, then prove collisions do not depend on version/period identity.
select pg_temp.fresh();
select pg_temp.review_preview(2,pg_temp.review_candidate(pg_temp.monday()+7,
 jsonb_set(jsonb_set(pg_temp.periods(),'{0,id}','"33000000-0000-4000-8000-000000000003"'),'{1,id}','"33000000-0000-4000-8000-000000000004"'),
 (select jsonb_agg(jsonb_set(e,'{periodId}','"33000000-0000-4000-8000-000000000003"')) from jsonb_array_elements(pg_temp.lines())e)));
select pg_temp.review_commit(2);
insert into review_saved values('v2',to_jsonb((select id from public.plannix_schedule_versions where timeline_id=pg_temp.t() and effective_from=pg_temp.monday()+7)));
select pg_temp.edit(pg_temp.cmd('move',pg_temp.n(1))||jsonb_build_object('date',pg_temp.monday()+7,'periodVersionId',(select doc#>>'{}' from review_saved where key='v2'),'periodId','33000000-0000-4000-8000-000000000004'),203);
select extensions.ok((select baseline_version<>period_version and period_id='33000000-0000-4000-8000-000000000004'::uuid from private.plannix_edit_lessons where id=pg_temp.n(1)),'move pins destination in another version with a distinct period ID');
select extensions.throws_ok($$select pg_temp.edit(pg_temp.cmd('move',pg_temp.n(2))||jsonb_build_object('date',pg_temp.monday()+7,'periodVersionId',(select doc#>>'{}' from review_saved where key='v2'),'periodId','33000000-0000-4000-8000-000000000004'),204)$$,'23P01','P2E_DESTINATION_OCCUPIED','cross-version occupied destination rejects through the real edit API');
select extensions.throws_ok($$do $b$begin insert into public.plannix_lesson_exceptions(occurrence_id,timeline_id,organisation_id,date_override,target_version_id,target_period_id,start_time,end_time,period_label) select id,timeline_id,organisation_id,pg_temp.monday()+7,(select (doc#>>'{}')::uuid from review_saved where key='v2'),'33000000-0000-4000-8000-000000000004','10:00','11:00','P2' from public.plannix_lesson_occurrences where id=pg_temp.n(4);set constraints private.plannix_lesson_occupancy_no_overlap immediate;end$b$;$$,'23P01',null,'exclusion constraint independently rejects a v2 baseline colliding with a moved v1 lesson');

-- Validate final publication occupancy before its durable receipt. Owner-only corruption is
-- injected after preview to prove the constraint, not claimed as an app-role write capability.
select pg_temp.fresh();select pg_temp.edit(pg_temp.cmd('cancel',pg_temp.n(1)),205);
select pg_temp.review_preview(3,pg_temp.review_candidate(pg_temp.monday()+7,
 jsonb_set(jsonb_set(pg_temp.periods(),'{0,startTime}','"12:00"'),'{0,endTime}','"13:00"')));
insert into private.plannix_lesson_occupancy select id,timeline_id,organisation_id,tsrange((pg_temp.monday()+7)::timestamp+interval '12 hours',(pg_temp.monday()+7)::timestamp+interval '13 hours','[)') from public.plannix_lesson_occurrences where id=pg_temp.n(1);
insert into review_saved values('beforePublication',to_jsonb(pg_temp.review_digest()));
select extensions.throws_ok($$select pg_temp.review_commit(3)$$,'23P01',null,'publication checks final exclusion constraint before committing receipt');
select extensions.is(to_jsonb(pg_temp.review_digest()),(select doc from review_saved where key='beforePublication'),'failed publication retains all versions, lessons, content, occupancy and receipts');
select extensions.ok(not exists(select 1 from private.plannix_schedule_requests where request_id=pg_temp.uid(30003)),'failed colliding publication has no success receipt');
delete from private.plannix_lesson_occupancy where occurrence_id=pg_temp.n(1);

-- Save a real Settings-shaped school INSET record, then explicitly map it to a candidate.
-- No shipped Settings->candidate adapter exists: omission is deliberately characterised.
select pg_temp.fresh();
select public.plannix_save_academic_year(organisation_id,id,name,start_date,end_date,jsonb_build_array(jsonb_build_object('id',pg_temp.uid(40001),'name','Synthetic newly saved INSET','start_date',pg_temp.monday()+7,'end_date',pg_temp.monday()+7,'holiday_type','school'))) from public.plannix_academic_years where id='21000000-0000-4000-8000-000000000001';
select extensions.is((select holiday_type from public.plannix_holidays where id=pg_temp.uid(40001)),'school','new INSET saved as school closure in existing Settings storage');
select pg_temp.review_preview(4,pg_temp.review_candidate(pg_temp.monday()+7,null,null,
 (select jsonb_agg(jsonb_build_object('start',start_date,'end',end_date,'label',name,'holidayType',holiday_type,'closureType','closure')) from public.plannix_holidays where id=pg_temp.uid(40001))));
select pg_temp.review_commit(4);
select extensions.is((select count(*) from public.plannix_lesson_occurrences where timeline_id=pg_temp.t() and not superseded and base_date=pg_temp.monday()+7),0::bigint,'INSET carried into publication excludes lessons on the saved date');
select extensions.ok(exists(select 1 from public.plannix_schedule_closures where timeline_id=pg_temp.t() and holiday_type='school' and closure_type='closure' and start_date=pg_temp.monday()+7),'published INSET metadata frozen as school/closure');
select extensions.is((select count(*) from public.plannix_lesson_occurrences where timeline_id=pg_temp.t() and not superseded and base_date=pg_temp.monday()+8),1::bigint,'partial INSET closure leaves the next teaching day open');
select pg_temp.fresh();select pg_temp.review_preview(5,pg_temp.review_candidate(pg_temp.monday()+7));select pg_temp.review_commit(5);
select extensions.is((select count(*) from public.plannix_lesson_occurrences where timeline_id=pg_temp.t() and not superseded and base_date=pg_temp.monday()+7),1::bigint,'current gap: saved INSET is not automatically merged when candidate omits closures');
select * from extensions.finish();rollback;
