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

select extensions.is(private.plannix_p35_read_lesson_week(pg_temp.uid(1),'21000000-0000-4000-8000-000000000001','2026-11-30',pg_temp.t()), public.plannix_read_lesson_week('21000000-0000-4000-8000-000000000001','2026-11-30',pg_temp.t()),'worker scoped reader equals authenticated reader including split labels, plans, resources and phase');
select extensions.throws_ok($$select private.plannix_p35_read_lesson_week(pg_temp.uid(5),'21000000-0000-4000-8000-000000000001','2026-11-30',pg_temp.t())$$,'42501',null,'worker other owner cannot select this year');
select extensions.throws_ok($$select private.plannix_p35_read_lesson_week(pg_temp.uid(1),'21000000-0000-4000-8000-000000000002','2026-11-30',pg_temp.t())$$,'42501',null,'worker owner cannot combine foreign year and timeline');
select extensions.throws_ok($$select private.plannix_p35_read_lesson_week(pg_temp.uid(6),'21000000-0000-4000-8000-000000000001','2026-11-30',pg_temp.t())$$,'42501',null,'unconfirmed worker target denied');
select extensions.ok(not has_function_privilege('service_role','private.plannix_p35_read_lesson_week(uuid,uuid,date,uuid)','execute'),'worker role cannot call general scoped week helper directly');
select extensions.ok(not has_function_privilege('authenticated','private.plannix_p35_read_lesson_week(uuid,uuid,date,uuid)','execute'),'browser cannot call owner helper');
insert into public.plannix_holidays(academic_year_id,name,start_date,end_date,holiday_type) values('21000000-0000-4000-8000-000000000001','Legacy calendar only','2026-12-02','2026-12-02','school');
-- Synthetic selection injection, confined to this rollback-only disposable SQL
-- transaction. No activation API, release-gate change or persistent selection.
alter table public.plannix_schedule_selection disable trigger user;
insert into public.plannix_schedule_selection(organisation_id,academic_year_id,timeline_id,active,effective_from) select organisation_id,academic_year_id,id,true,'2026-11-25' from public.plannix_schedule_timelines where id=pg_temp.t();
alter table public.plannix_schedule_selection enable trigger user;
create temp table p35_snapshot as select public.plannix_morning_summary_snapshot(pg_temp.uid(1),'21000000-0000-4000-8000-000000000001','2026-12-02') v;
select extensions.is((select v->>'source' from p35_snapshot),'dated','worker active source is dated');
select extensions.is((select v#>>'{lessonWeek,days,0,versionId}' from p35_snapshot),(select v#>>'{lessonWeek,days,1,versionId}' from p35_snapshot),'worker Monday and Tuesday retain baseline');
select extensions.is((select v#>>'{lessonWeek,lessons,2,className}' from p35_snapshot),'New class','worker Wednesday uses new frozen class');
select extensions.throws_ok($$select public.plannix_morning_summary_snapshot(pg_temp.uid(1),'21000000-0000-4000-8000-000000000002','2026-12-02')$$,'42501',null,'public worker snapshot denies foreign year');
select extensions.throws_ok($$select public.plannix_morning_summary_notification_snapshot(pg_temp.uid(5),'11111111-1111-4111-8111-111111111111')$$,'P0002',null,'foreign or unknown notification reference is denied');
insert into private.plannix_morning_summary_jobs(user_id,london_date,preference_revision,academic_year_id,notification_ref) values(pg_temp.uid(1),'2026-12-02',0,'21000000-0000-4000-8000-000000000001','11111111-1111-4111-8111-111111111111');
select extensions.is(public.plannix_morning_summary_notification_snapshot(pg_temp.uid(1),'11111111-1111-4111-8111-111111111111'),(select v from p35_snapshot),'notification detail snapshot resolves original date with same effective data');
select extensions.throws_ok($$select public.plannix_morning_summary_notification_snapshot(pg_temp.uid(5),'11111111-1111-4111-8111-111111111111')$$,'P0002',null,'actual foreign notification reference denies another organisation');
select extensions.is((private.plannix_p35_read_lesson_week(pg_temp.uid(1),'21000000-0000-4000-8000-000000000001','2026-09-14',pg_temp.t())->>'weekCode')::int,1,'worker phase preserves partial/full closure cadence');
select extensions.throws_ok($$select public.plannix_morning_summary_snapshot(pg_temp.uid(1),'21000000-0000-4000-8000-000000000001','2026-09-08')$$,'P0002',null,'frozen closed date prevents worker summary');
select extensions.ok(private.plannix_p35_summary_day_open(pg_temp.uid(1),'21000000-0000-4000-8000-000000000001','2026-12-02'),'published open date overrides contradictory legacy holiday at every eligibility gate');
select extensions.ok(not private.plannix_p35_summary_day_open(pg_temp.uid(1),'21000000-0000-4000-8000-000000000001','2026-09-08'),'published closed date overrides legacy open calendar');
select extensions.ok(not has_function_privilege('service_role','private.plannix_p35_summary_day_open(uuid,uuid,date)','execute'),'worker cannot call owner-only day helper directly');
-- Current ordinary session/device and consents, entirely rollback-only. No send.
select public.plannix_save_morning_summary_detail_preferences(pg_temp.uid(1),0,true,'07:00','21000000-0000-4000-8000-000000000001',true,true);
insert into private.plannix_auth_browser_bindings(id,marker_hash,expires_at,current_session_id) values(pg_temp.uid(310001),repeat('a',64),clock_timestamp()+interval '60 days',pg_temp.uid(310002));
insert into private.plannix_auth_sessions(id,binding_id,generation,owner_id,kind,secret_hash,access_envelope,refresh_envelope,expires_at) values(pg_temp.uid(310002),pg_temp.uid(310001),nextval('private.plannix_auth_generation_seq'),pg_temp.uid(1),'ordinary',repeat('b',64),'{}','{}',clock_timestamp()+interval '60 days');
insert into private.plannix_push_subscriptions(endpoint_hash,user_id,endpoint,p256dh,auth_key,bound_session_id,detail_disabled) values(repeat('c',64),pg_temp.uid(1),'https://fcm.googleapis.com/fcm/send/p35-synthetic-only',repeat('p',87),repeat('q',22),pg_temp.uid(310002),false);
select public.plannix_push_set_detail_eligibility(pg_temp.uid(310002),repeat('c',64),(select installation_version from private.plannix_push_subscriptions where endpoint_hash=repeat('c',64)),(select detail_policy_version from private.plannix_push_subscriptions where endpoint_hash=repeat('c',64)),pg_temp.uid(1),true);
delete from private.plannix_morning_summary_jobs where user_id=pg_temp.uid(1) and london_date='2026-12-02';
create temp table p35_job_claim as select private.plannix_claim_morning_summary_pilot_jobs_at('2026-12-02 07:00+00',1,pg_temp.uid(1)) claim;
select extensions.is((select jsonb_array_length(claim) from p35_job_claim),1,'pilot claims published open date despite legacy holiday');
select extensions.ok(private.plannix_claim_morning_summary_device_at(pg_temp.uid(1),'2026-12-02',(select (claim#>>'{0,token}')::uuid from p35_job_claim),repeat('c',64),1,'21000000-0000-4000-8000-000000000001','2026-12-02 07:01+00') is not null,'device claim uses effective calendar and preserves bound-session checks');
select extensions.is(private.plannix_morning_summary_dispatch_seconds_at(pg_temp.uid(1),'2026-12-02',(select (claim#>>'{0,token}')::uuid from p35_job_claim),repeat('c',64),(select subscription_version from private.plannix_push_subscriptions where endpoint_hash=repeat('c',64)),1,'21000000-0000-4000-8000-000000000001','2026-12-02 07:02+00'),780,'dispatch uses effective calendar and preserves delivery window');
select extensions.is(public.plannix_authorize_morning_summary_detail_v2(pg_temp.uid(310002),repeat('c',64),(select installation_version from private.plannix_push_subscriptions where endpoint_hash=repeat('c',64)),(select (claim#>>'{0,notificationRef}')::uuid from p35_job_claim),pg_temp.uid(1),(select detail_policy_version from private.plannix_push_subscriptions where endpoint_hash=repeat('c',64)))->>'ownerId',pg_temp.uid(1)::text,'detail authorization uses effective calendar with original owner/session/device/consents');
select extensions.ok(public.plannix_authorize_morning_summary_detail_v2(pg_temp.uid(310002),repeat('c',64),(select installation_version from private.plannix_push_subscriptions where endpoint_hash=repeat('c',64)),(select (claim#>>'{0,notificationRef}')::uuid from p35_job_claim),pg_temp.uid(5),(select detail_policy_version from private.plannix_push_subscriptions where endpoint_hash=repeat('c',64))) is null,'effective calendar does not bypass another-owner detail denial');
select extensions.is(jsonb_array_length(private.plannix_claim_morning_summary_pilot_jobs_at('2026-09-08 07:00+00',1,pg_temp.uid(1))),0,'pilot does not reserve a frozen closed date even when legacy calendar is open');
set local role service_role;
select extensions.is(public.plannix_morning_summary_snapshot('01000000-0000-4000-8000-000000000001','21000000-0000-4000-8000-000000000001','2026-12-02')->>'source','dated','existing worker role can read the scoped daily snapshot');
select extensions.throws_ok($$select public.plannix_morning_summary_snapshot('01000000-0000-4000-8000-000000000005','21000000-0000-4000-8000-000000000001','2026-12-02')$$,'42501',null,'worker role rejects a foreign owner/year combination');
reset role;set local role authenticated;
select extensions.throws_ok($$select public.plannix_morning_summary_snapshot('01000000-0000-4000-8000-000000000001','21000000-0000-4000-8000-000000000001','2026-12-02')$$,'42501',null,'browser role has no worker snapshot execute grant');
reset role;
create function pg_temp.cmd(kind text,oid uuid) returns jsonb language sql as $$select jsonb_build_object('action',kind,'occurrenceId',v.id,'expected',private.plannix_edit_expected(v),'expectedTimelineRevision',t.revision,'expectedSelectionRevision',(select revision from public.plannix_schedule_selection where organisation_id=t.organisation_id and academic_year_id=t.academic_year_id)) from private.plannix_edit_lessons v join public.plannix_schedule_timelines t on t.id=v.timeline_id where v.id=oid$$;
create function pg_temp.edit(c jsonb,k integer) returns jsonb language plpgsql as $$declare p jsonb;r jsonb;begin
 p:=public.plannix_preview_lesson_edit('21000000-0000-4000-8000-000000000001',pg_temp.t(),pg_temp.uid(1000+k),c);
 r:=public.plannix_commit_lesson_edit('21000000-0000-4000-8000-000000000001',pg_temp.uid(1000+k),pg_temp.uid(2000+k),p->>'candidateHash');return r;end$$;

create temp table p35_action_ids as select id,base_date from public.plannix_lesson_occurrences where timeline_id=pg_temp.t() and base_date between '2026-11-30' and '2026-12-04';
select pg_temp.edit(pg_temp.cmd('cancel',(select id from p35_action_ids where base_date='2026-12-01')),501);
select extensions.ok(exists(select 1 from jsonb_array_elements(public.plannix_morning_summary_snapshot(pg_temp.uid(1),'21000000-0000-4000-8000-000000000001','2026-12-01')#>'{lessonWeek,lessons}')l where l->>'date'='2026-12-01' and (l->>'cancelled')::boolean and l->>'notes'='Keep private notes' and l#>>'{resources,0,url}'='https://example.test/kept'),'worker reads cancellation with original notes and active links retained');
select pg_temp.edit(pg_temp.cmd('move',(select id from p35_action_ids where base_date='2026-11-30'))||jsonb_build_object('date','2026-12-03','periodVersionId',(select id from public.plannix_schedule_versions where timeline_id=pg_temp.t() and effective_from='2026-12-02'),'periodId',(select id from public.plannix_schedule_periods where version_id=(select id from public.plannix_schedule_versions where timeline_id=pg_temp.t() and effective_from='2026-12-02') and period_type='teaching' order by sort_order desc limit 1)),502);
select extensions.ok(exists(select 1 from jsonb_array_elements(public.plannix_morning_summary_snapshot(pg_temp.uid(1),'21000000-0000-4000-8000-000000000001','2026-12-03')#>'{lessonWeek,lessons}')l where l->>'date'='2026-12-03' and l->>'id'=(select id::text from p35_action_ids where base_date='2026-11-30') and l->>'roomName'='Old room' and l->>'notes'='Keep private notes' and l#>>'{resources,0,url}'='https://example.test/kept'),'worker move uses resolved date and own frozen room with planning/links');
select pg_temp.edit(pg_temp.cmd('swap',(select id from p35_action_ids where base_date='2026-12-02'))||jsonb_build_object('otherId',(select id from p35_action_ids where base_date='2026-12-04'),'otherExpected',(select private.plannix_edit_expected(v) from private.plannix_edit_lessons v where id=(select id from p35_action_ids where base_date='2026-12-04'))),503);
select extensions.ok(exists(select 1 from jsonb_array_elements(public.plannix_morning_summary_snapshot(pg_temp.uid(1),'21000000-0000-4000-8000-000000000001','2026-12-04')#>'{lessonWeek,lessons}')l where l->>'date'='2026-12-04' and l->>'id'=(select id::text from p35_action_ids where base_date='2026-12-02') and l->>'notes'='Keep private notes' and l#>>'{resources,0,url}'='https://example.test/kept'),'worker swap follows dated identity and preserved planning/links');
-- A scheduled cutover retains the explicit legacy source decision.
alter table public.plannix_schedule_selection disable trigger user;
update public.plannix_schedule_selection set effective_from='2026-12-01' where timeline_id=pg_temp.t();
alter table public.plannix_schedule_selection enable trigger user;
select extensions.is(private.plannix_p35_read_lesson_week(pg_temp.uid(1),'21000000-0000-4000-8000-000000000001','2026-11-30',null)->>'state','scheduled','worker follows the same future-selection source rule');
create temp table p35_empty as select private.plannix_p1_prepare('21000000-0000-4000-8000-000000000001') id;
alter table public.plannix_schedule_selection disable trigger user;
update public.plannix_schedule_selection set timeline_id=(select id from p35_empty),effective_from='2026-11-25' where timeline_id=pg_temp.t();
alter table public.plannix_schedule_selection enable trigger user;
select extensions.throws_ok($$select public.plannix_morning_summary_snapshot(pg_temp.uid(1),'21000000-0000-4000-8000-000000000001','2026-12-02')$$,'55000',null,'incomplete effective worker source fails without consulting legacy');
select extensions.ok(not (select ready from private.plannix_schedule_release_gate where singleton),'summary never opens release gate');
select * from extensions.finish();rollback;
