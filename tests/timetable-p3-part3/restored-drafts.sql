-- Restored regression copy. The reviewed original fixture is unchanged.
-- Year starts at the fixture first publication; no production date-rule bypass.
update public.plannix_academic_years set start_date=pg_temp.monday()+7 where id='21000000-0000-4000-8000-000000000001';
-- The runner prepends the rolled-back P1 fixture setup, with a fixed London Wednesday.
insert into p1_state values('timeline',private.plannix_p1_prepare('21000000-0000-4000-8000-000000000001'));
create function pg_temp.did() returns uuid language sql as $$select 'a4000000-0000-4000-8000-000000000001'::uuid$$;
create function pg_temp.document() returns jsonb language sql as $$select jsonb_build_object('effectiveFrom',pg_temp.monday()+7,'anchorMonday',pg_temp.monday()+7,'cadence',2,'periods',pg_temp.periods(),'lines',
 (select jsonb_agg(jsonb_build_object('seriesId',pg_temp.uid(71000+w*5+d),'classId','41000000-0000-4000-8000-000000000001','week',w,'day',d,'periodId','33000000-0000-4000-8000-000000000001','roomId','91000000-0000-4000-8000-000000000001')) from generate_series(0,1)w cross join generate_series(0,4)d),
 'classes',jsonb_build_array(jsonb_build_object('id','41000000-0000-4000-8000-000000000001','name','Draft maths')),
 'rooms',jsonb_build_array(jsonb_build_object('id','91000000-0000-4000-8000-000000000001','name','Draft laboratory','active',true)),
 'closures',jsonb_build_array(jsonb_build_object('id',pg_temp.uid(72001),'label','Saved school INSET','start',pg_temp.monday()+8,'end',pg_temp.monday()+8,'holidayType','school','closureType','closure'),jsonb_build_object('id',pg_temp.uid(72002),'label','Full half term','start',pg_temp.monday()+14,'end',pg_temp.monday()+18,'holidayType','school','closureType','holiday')))$$;
create function pg_temp.save(rev bigint,doc jsonb,n integer) returns jsonb language sql as $$select public.plannix_save_schedule_draft('21000000-0000-4000-8000-000000000001',pg_temp.t(),pg_temp.did(),rev,pg_temp.uid(73000+n),doc)$$;
create function pg_temp.preview(rev bigint,n integer) returns jsonb language sql as $$select public.plannix_preview_schedule('21000000-0000-4000-8000-000000000001',pg_temp.t(),pg_temp.uid(74000+n),'publish',(select revision from public.plannix_schedule_timelines where id=pg_temp.t()),null,jsonb_build_object('draftId',pg_temp.did(),'draftRevision',rev))$$;
create function pg_temp.commit(n integer,op integer) returns jsonb language sql as $$select public.plannix_commit_schedule('21000000-0000-4000-8000-000000000001',pg_temp.uid(74000+n),pg_temp.uid(75000+op),(select payload_hash from private.plannix_schedule_previews where id=pg_temp.uid(74000+n)))$$;
create function pg_temp.legacy_digest() returns text language sql as $$select md5(jsonb_build_array((select jsonb_agg(to_jsonb(v)order by id) from public.plannix_classes v),(select jsonb_agg(to_jsonb(v)order by id) from public.plannix_rooms v),(select jsonb_agg(to_jsonb(v)order by id) from public.plannix_academic_years v),(select jsonb_agg(to_jsonb(v)order by id) from public.plannix_timetables v),(select jsonb_agg(to_jsonb(v)order by id) from public.plannix_timetable_sessions v))::text)$$;
create temp table draft_results(key text primary key,doc jsonb);
insert into public.plannix_timetable_weeks(id,timetable_id,code,name,sort_order) values('32000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001','A','Current A',0);
insert into public.plannix_timetable_periods(id,timetable_id,period_number,label,start_time,end_time,period_type,sort_order) values('34000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',1,'Current P1','09:00','10:00','teaching',0);
select public.plannix_save_dated_timetable_sessions((select organisation_id from public.plannix_schedule_timelines where id=pg_temp.t()),'21000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',pg_temp.monday()+7,0,'[{"day":2,"periodId":"34000000-0000-4000-8000-000000000001","classId":"41000000-0000-4000-8000-000000000001","roomId":"91000000-0000-4000-8000-000000000001","title":"Synthetic current lesson","notes":"https://example.test/current-plan"}]');
create function pg_temp.current_response() returns jsonb language sql as $$select jsonb_build_object('dated',(select to_jsonb(x) from public.plannix_get_dated_timetable_sessions((select organisation_id from public.plannix_schedule_timelines where id=pg_temp.t()),'21000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',pg_temp.monday()+7)x),'className',(select name from public.plannix_classes where id='41000000-0000-4000-8000-000000000001'),'roomName',(select name from public.plannix_rooms where id='91000000-0000-4000-8000-000000000001'))$$;
insert into draft_results values('currentResponse',pg_temp.current_response());
insert into draft_results values('legacy',to_jsonb(pg_temp.legacy_digest()));
select extensions.is((pg_temp.save(null,pg_temp.document(),1)->>'revision')::int,0,'saved initial draft starts at revision zero');
select extensions.is(pg_temp.save(null,pg_temp.document(),1),public.plannix_schedule_request_status('21000000-0000-4000-8000-000000000001',pg_temp.uid(73001))->'result','same save ID returns original confirmed receipt without another revision');
select extensions.is(public.plannix_read_schedule_draft('21000000-0000-4000-8000-000000000001',pg_temp.did())->'document',pg_temp.document(),'INSET and all settings survive saved draft reload');
select extensions.is(to_jsonb(pg_temp.legacy_digest()),(select doc from draft_results where key='legacy'),'saving draft class/room renames leaves legacy current data byte-equivalent');
select extensions.is((select count(*) from public.plannix_schedule_versions),0::bigint,'saving draft allocates no versions or occurrences');
select extensions.throws_ok($$select public.plannix_preview_schedule('21000000-0000-4000-8000-000000000001',pg_temp.t(),pg_temp.uid(79999),'publish',0,null,pg_temp.document()-'classes'-'rooms')$$,'22023','P3_REVIEWED_DRAFT_REQUIRED','raw publication cannot silently omit the saved INSET');
select extensions.throws_ok($$select public.plannix_preview_schedule('21000000-0000-4000-8000-000000000001',pg_temp.t(),pg_temp.uid(79998),'publish',0,null,jsonb_build_object('draftId',pg_temp.did(),'draftRevision',0,'closures','[]'::jsonb))$$,'22023','P3_REVIEWED_DRAFT_REQUIRED','draft publication rejects closure overrides');
select extensions.throws_ok($$select pg_temp.save(0,pg_temp.document()-'closures',2)$$,'22023','P3_DRAFT_DOCUMENT','save rejects an omitted closure collection');
insert into draft_results values('preview',pg_temp.preview(0,1));
select extensions.is((select count(*) from public.plannix_lesson_occurrences),0::bigint,'draft preview validation is rolled back, not materialised');
select extensions.is(to_jsonb(pg_temp.legacy_digest()),(select doc from draft_results where key='legacy'),'preview does not rename the current timetable');
insert into draft_results values('published',pg_temp.commit(1,1));
select extensions.is((select count(*) from public.plannix_lesson_occurrences where timeline_id=pg_temp.t() and base_date=pg_temp.monday()+8),0::bigint,'published school INSET excludes lessons on that date');
select extensions.is((select count(*) from public.plannix_lesson_occurrences where timeline_id=pg_temp.t() and base_date=pg_temp.monday()+9),1::bigint,'partial closure leaves next teaching day open');
select extensions.ok(exists(select 1 from public.plannix_schedule_closures where timeline_id=pg_temp.t() and label='Saved school INSET' and holiday_type='school' and closure_type='closure'),'saved school/closure INSET metadata is frozen');
select extensions.is(private.plannix_schedule_week_code((select id from public.plannix_schedule_versions where timeline_id=pg_temp.t()),pg_temp.monday()+21),1::smallint,'full would-be Week B half term does not consume B; teaching resumes B');
select extensions.is(private.plannix_schedule_week_code((select id from public.plannix_schedule_versions where timeline_id=pg_temp.t()),pg_temp.monday()+28),0::smallint,'teaching week after resumed B is A');
select extensions.is((select count(*) from public.plannix_lesson_occurrences where timeline_id=pg_temp.t() and base_date between pg_temp.monday()+14 and pg_temp.monday()+18),0::bigint,'full closure allocates no lessons');
select extensions.ok(exists(select 1 from public.plannix_schedule_lines where timeline_id=pg_temp.t() and class_name='Draft maths' and room_name='Draft laboratory'),'published future bundle uses saved draft labels');
select extensions.ok(exists(select 1 from public.plannix_schedule_versions where timeline_id=pg_temp.t() and source_draft_id=pg_temp.did() and source_draft_revision=0),'published version pins exact draft provenance through scoped FK');
select extensions.is(to_jsonb(pg_temp.legacy_digest()),(select doc from draft_results where key='legacy'),'future publication does not change the teacher current planner');
select extensions.is(pg_temp.current_response(),(select doc from draft_results where key='currentResponse'),'actual legacy dated read and display labels remain unchanged before future effectiveness');
select extensions.is((select doc->>'draftId' from draft_results where key='published'),pg_temp.did()::text,'publication receipt identifies reviewed draft');
select extensions.is((select (doc->>'draftRevision')::int from draft_results where key='published'),0,'publication receipt pins reviewed draft revision');
select extensions.is((select count(*) from public.plannix_schedule_selection),0::bigint,'prepare/save/preview/publish do not select or activate timeline');
select extensions.throws_ok($$select public.plannix_read_lesson_week('21000000-0000-4000-8000-000000000001',pg_temp.monday(),pg_temp.t())$$,'22023','P1_OUTSIDE_ALLOCATED_HORIZON','before the saved year start is outside the horizon, never a legacy fallback');
select extensions.is(public.plannix_read_lesson_week('21000000-0000-4000-8000-000000000001',pg_temp.monday()+7,pg_temp.t())->>'state','ready','on-boundary new timetable resolves');
select extensions.is(pg_temp.commit(1,1),(select doc from draft_results where key='published'),'repeated publication returns original receipt');
-- A deliberate closure removal is a revisioned edit, visible even before the first publication of another draft.
select extensions.throws_ok($$select pg_temp.save(null,pg_temp.document(),3)$$,'40001','P3_STALE_DRAFT','missing expected revision cannot overwrite existing draft');
select pg_temp.save(0,jsonb_set(jsonb_set(pg_temp.document(),'{effectiveFrom}',to_jsonb(pg_temp.monday()+28)),'{closures}','[]'),4);
select extensions.throws_ok($$select pg_temp.save(1,jsonb_set(pg_temp.document(),'{closures,0,start}','"today"'),90)$$,'22023','P3_DRAFT_CLOSURE','relative closure dates cannot drift after save');
select extensions.throws_ok($$select pg_temp.save(1,jsonb_set(pg_temp.document(),'{effectiveFrom}','"tomorrow"'),91)$$,'22023','P3_DRAFT_ISO_DATE_REQUIRED','relative publication dates are rejected');
select extensions.throws_ok($$select pg_temp.save(1,jsonb_set(pg_temp.document(),'{periods,0,startTime}','"now"'),92)$$,'22023','P3_DRAFT_LOCAL_TIME_REQUIRED','relative period times cannot change between preview and commit');
select extensions.throws_ok($$select pg_temp.preview(0,2)$$,'40001','P3_STALE_DRAFT','stale saved draft revision is rejected');
insert into draft_results values('removedPreview',pg_temp.preview(1,2));
select extensions.ok(exists(select 1 from jsonb_array_elements((select doc->'comparison'->'closures' from draft_results where key='removedPreview'))e where e->'new'='null'::jsonb and e->'old'->>'label'='Saved school INSET'),'deliberately removed INSET appears in publication comparison');
select extensions.ok(exists(select 1 from jsonb_array_elements((select doc->'comparison'->'savedClosureEdits' from draft_results where key='removedPreview'))r cross join jsonb_array_elements(r->'changes')e where (r->>'revision')::int=1 and e->'new'='null'::jsonb),'revision history retains explicit removal evidence');
select pg_temp.save(1,jsonb_set(jsonb_set(jsonb_set(pg_temp.document(),'{effectiveFrom}',to_jsonb(pg_temp.monday()+28)),'{classes,0,name}','"Later maths"'),'{rooms,0,name}','"Later laboratory"'),5);
select extensions.throws_ok($$select pg_temp.commit(2,2)$$,'40001','P3_STALE_DRAFT','draft edit after preview prevents stale publication');
select extensions.is((select count(*) from public.plannix_schedule_versions where timeline_id=pg_temp.t()),1::bigint,'stale commit leaves no partial version');
select pg_temp.preview(2,3);select pg_temp.commit(3,3);
select extensions.ok(exists(select 1 from public.plannix_schedule_lines l join public.plannix_schedule_versions v on v.id=l.version_id where l.timeline_id=pg_temp.t() and v.effective_from=pg_temp.monday()+7 and l.class_name='Draft maths' and l.room_name='Draft laboratory'),'later renames preserve earlier frozen class/room labels');
select extensions.ok(exists(select 1 from public.plannix_schedule_lines l join public.plannix_schedule_versions v on v.id=l.version_id where l.timeline_id=pg_temp.t() and v.effective_from=pg_temp.monday()+28 and l.class_name='Later maths' and l.room_name='Later laboratory'),'renames appear only in the later effective bundle');
select extensions.is(to_jsonb(pg_temp.legacy_digest()),(select doc from draft_results where key='legacy'),'later saved/published renames never leak into the legacy planner');
select extensions.ok(not exists(select 1 from jsonb_array_elements(public.plannix_read_lesson_week('21000000-0000-4000-8000-000000000001',pg_temp.monday()+21,pg_temp.t())->'lessons')e where e->>'className'<>'Draft maths' or e->>'roomName'<>'Draft laboratory'),'actual resolved timetable before later effective date retains earlier labels');
select extensions.ok(exists(select 1 from jsonb_array_elements(public.plannix_read_lesson_week('21000000-0000-4000-8000-000000000001',pg_temp.monday()+28,pg_temp.t())->'lessons')e where e->>'className'='Later maths' and e->>'roomName'='Later laboratory'),'actual resolved timetable on later effective date uses reviewed renamed labels');

select extensions.is((select count(*) from private.plannix_schedule_draft_previews where context_active),0::bigint,'publication contexts are not left active');
select extensions.ok(not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname like 'plannix_p3_%' and (has_function_privilege('authenticated',p.oid,'EXECUTE') or has_function_privilege('service_role',p.oid,'EXECUTE'))),'raw publication delegates and contexts are not executable by app roles');
select extensions.ok(not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='private' and c.relname like 'plannix_schedule_draft%' and (has_table_privilege('authenticated',c.oid,'TRUNCATE') or has_table_privilege('authenticated',c.oid,'SELECT') or has_table_privilege('service_role',c.oid,'INSERT'))),'all new private tables deny app reads/writes/truncate');
select extensions.throws_ok($$select pg_temp.run_role(5,format('select public.plannix_read_schedule_draft(%L,%L)','21000000-0000-4000-8000-000000000002',pg_temp.did()))$$,'42501','P3_DRAFT_SCOPE','another organisation cannot read the draft');
select extensions.throws_ok($$select pg_temp.run_role(2,format('select public.plannix_read_schedule_draft(%L,%L)','21000000-0000-4000-8000-000000000001',pg_temp.did()))$$,'42501','P2_PERSONAL_ADMIN_REQUIRED','Staff gains no draft read/write authority');
select extensions.ok(not has_function_privilege('anon','public.plannix_save_schedule_draft(uuid,uuid,uuid,bigint,uuid,jsonb)','EXECUTE') and not has_function_privilege('service_role','public.plannix_save_schedule_draft(uuid,uuid,uuid,bigint,uuid,jsonb)','EXECUTE'),'anon and service role cannot save drafts');
-- Draft-only catalogues never require mutations to the existing live catalogues.
select pg_temp.save(2,jsonb_set(jsonb_set(jsonb_set(jsonb_set(pg_temp.document(),'{effectiveFrom}',to_jsonb(pg_temp.monday()+35)),'{classes}', '[{"id":"81000000-0000-4000-8000-000000000001","name":"New draft-only class"}]'),'{rooms}', '[{"id":"82000000-0000-4000-8000-000000000001","name":"New draft-only room","active":true}]'),'{lines}',(select jsonb_agg(e||jsonb_build_object('classId','81000000-0000-4000-8000-000000000001','roomId','82000000-0000-4000-8000-000000000001','seriesId',pg_temp.uid(88000+(e->>'day')::int+5*(e->>'week')::int))) from jsonb_array_elements(pg_temp.document()->'lines')e)),6);
select extensions.ok(not exists(select 1 from public.plannix_classes where id='81000000-0000-4000-8000-000000000001') and not exists(select 1 from public.plannix_rooms where id='82000000-0000-4000-8000-000000000001'),'draft-only class/room IDs are not inserted into legacy catalogues');
select pg_temp.preview(3,4);select pg_temp.commit(4,4);
select extensions.ok(exists(select 1 from public.plannix_schedule_lines where timeline_id=pg_temp.t() and class_id='81000000-0000-4000-8000-000000000001' and class_name='New draft-only class' and room_name='New draft-only room'),'new identities publish with frozen draft labels and same-org scoped registry');
select extensions.is(to_jsonb(pg_temp.legacy_digest()),(select doc from draft_results where key='legacy'),'new draft-only catalogue publication leaves current legacy timetable intact');
-- Incomplete saved drafts are permitted, but publication is not.
select pg_temp.save(3,jsonb_set(jsonb_set(pg_temp.document(),'{periods}','[]'),'{lines}','[]'),7);
select extensions.throws_ok($$select pg_temp.preview(4,5)$$,'22023','P3_INCOMPLETE_DRAFT','incomplete saved draft cannot publish');
select extensions.is((select count(*) from public.plannix_schedule_versions where timeline_id=pg_temp.t()),3::bigint,'incomplete preview leaves no partial publication');
select extensions.throws_ok($$select pg_temp.save(4,jsonb_set(pg_temp.document(),'{classes,0,id}','"41000000-0000-4000-8000-000000000003"'),8)$$,'23514','P3_DRAFT_CATALOGUE_SCOPE','foreign catalogue UUID cannot be relabelled as a local draft identity');
select extensions.throws_ok($$truncate private.plannix_schedule_draft_identities$$,'23514','P3_DRAFT_TRUNCATE_DISABLED','normal owner TRUNCATE is also guarded');
select extensions.throws_ok($$update private.plannix_schedule_draft_revisions set document='{}' where draft_id=pg_temp.did()$$,'23514','P3_DRAFT_REVISION_IMMUTABLE','saved revision payloads cannot be edited in place');
select extensions.is((select ready from private.plannix_schedule_release_gate where singleton),false,'release gate remains closed');
-- Preparing future drafts does not fence an ordinary current legacy save.
select extensions.lives_ok($$select public.plannix_save_dated_timetable_sessions((select organisation_id from public.plannix_schedule_timelines where id=pg_temp.t()),'21000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001',pg_temp.monday()+7,1,pg_temp.current_response()->'dated'->'sessions')$$,'current legacy planner remains saveable while new timeline is inactive');
-- Old prototype versions cannot be silently adopted by the draft/activation contract.
create function pg_temp.prototype_preview(activation boolean) returns void language plpgsql as $$declare t uuid;v uuid;d uuid:=pg_temp.uid(79001);begin
 t:=private.plannix_p1_prepare('21000000-0000-4000-8000-000000000001');v:=private.plannix_p1_allocate(t,0,pg_temp.monday()+7,1,pg_temp.monday()+7,pg_temp.periods(),pg_temp.lines());
 perform public.plannix_save_schedule_draft('21000000-0000-4000-8000-000000000001',t,d,null,pg_temp.uid(79002),pg_temp.document());
 perform public.plannix_preview_schedule('21000000-0000-4000-8000-000000000001',t,pg_temp.uid(79003),case when activation then 'activate' else 'publish' end,1,null,case when activation then jsonb_build_object('cutoverDate',pg_temp.monday()+7) else jsonb_build_object('draftId',d,'draftRevision',0) end);
end$$;
select extensions.throws_ok($$select pg_temp.prototype_preview(false)$$,'23514','P3_UNBOUND_PROTOTYPE_REVIEW_REQUIRED','unbound prototype publication requires separate review instead of silent adoption');
select extensions.throws_ok($$select pg_temp.prototype_preview(true)$$,'23514','P3_UNBOUND_PROTOTYPE_REVIEW_REQUIRED','unbound prototype activation cannot bypass reviewed draft provenance');
-- Focused review: bind review digests to all metadata, not only placements/calendar.
create temp table review_points(key text primary key,doc jsonb);
create function pg_temp.review_save(rev bigint,doc jsonb,n int) returns jsonb language sql as $$select public.plannix_save_schedule_draft('21000000-0000-4000-8000-000000000001',(select (doc->>'timelineId')::uuid from review_points where key='scope'),pg_temp.uid(91001),rev,pg_temp.uid(92000+n),doc)$$;
create function pg_temp.review_preview(rev bigint,n int) returns jsonb language sql as $$select public.plannix_preview_schedule('21000000-0000-4000-8000-000000000001',(select (doc->>'timelineId')::uuid from review_points where key='scope'),pg_temp.uid(93000+n),'publish',0,null,jsonb_build_object('draftId',pg_temp.uid(91001),'draftRevision',rev))$$;
insert into review_points values('scope',jsonb_build_object('timelineId',private.plannix_p1_prepare('21000000-0000-4000-8000-000000000001')));
select pg_temp.review_save(null,pg_temp.document(),1);insert into review_points values('beforeLabels',pg_temp.review_preview(0,1));
select pg_temp.review_save(0,jsonb_set(jsonb_set(pg_temp.document(),'{classes,0,name}','"Reviewed changed class"'),'{rooms,0,name}','"Reviewed changed room"'),2);
insert into review_points values('afterLabels',pg_temp.review_preview(1,2));
select extensions.isnt((select doc->>'candidateHash' from review_points where key='beforeLabels'),(select doc->>'candidateHash' from review_points where key='afterLabels'),'candidate digest changes for a label-only draft revision');
create function pg_temp.wrong_review_hash() returns void language plpgsql as $$begin
 perform public.plannix_commit_schedule('21000000-0000-4000-8000-000000000001',pg_temp.uid(93002),pg_temp.uid(94001),(select doc->>'candidateHash' from review_points where key='beforeLabels'));
 raise exception using errcode='P2098',message='OLD_REVIEW_HASH_ACCEPTED';
end$$;
select extensions.throws_ok($$select pg_temp.wrong_review_hash()$$,'40001','P2_STALE_PREVIEW','new preview cannot commit using an earlier label review digest');
-- A stale preview must not be returned as reviewable merely because the draft is unchanged.
update private.plannix_schedule_previews set expires_at=clock_timestamp()-interval '1 second' where id=pg_temp.uid(93002);
select extensions.throws_ok($$select pg_temp.review_preview(1,2)$$,'40001','P2_STALE_PREVIEW','repeating an expired preview ID rejects rather than returning it');
-- Options may be omitted for documented defaults, but explicit null/string values are not booleans/types.
create function pg_temp.bad_period_option(field text,value jsonb,n int) returns void language plpgsql as $$begin
 perform pg_temp.review_save(1,jsonb_set(pg_temp.document(),array['periods','0',field],value),n);
 perform pg_temp.review_preview(2,n);
 raise exception using errcode='P2098',message='INCOMPLETE_PERIOD_OPTION_ACCEPTED';
end$$;
select extensions.throws_ok($$select pg_temp.bad_period_option('enabled','null',10)$$,'22023','P3_DRAFT_PERIOD_OPTION','null enabled cannot silently default to an enabled published period');
select extensions.throws_ok($$select pg_temp.bad_period_option('visible','null',11)$$,'22023','P3_DRAFT_PERIOD_OPTION','null visible cannot silently default to a visible period');
select extensions.throws_ok($$select pg_temp.bad_period_option('type','null',12)$$,'22023','P3_DRAFT_PERIOD_OPTION','null type cannot silently default to teaching');
select extensions.throws_ok($$select pg_temp.bad_period_option('enabled','"true"',13)$$,'22023','P3_DRAFT_PERIOD_OPTION','string boolean is not accepted as reviewed typed metadata');
create function pg_temp.review_supported_layout(n int) returns boolean language plpgsql as $$declare ps jsonb;ls jsonb;begin
 select jsonb_agg(e-'periodNumber') into ps from jsonb_array_elements(current_setting('p3.test_layouts')::jsonb->n->'periods')e;
 select jsonb_agg(jsonb_set(e,'{periodId}','"33000000-0000-4000-8000-000000000003"')) into ls from jsonb_array_elements(pg_temp.document()->'lines')e;
 begin
  perform pg_temp.review_save(1,jsonb_set(jsonb_set(pg_temp.document(),'{periods}',ps),'{lines}',ls),100+n);
  perform pg_temp.review_preview(2,100+n);
  raise exception using errcode='P2097',message='SUPPORTED_LAYOUT_ROLLBACK';
 exception when sqlstate 'P2097' then return true;
 end;
end$$;
select extensions.ok(pg_temp.review_supported_layout(0),'saved draft supports overlapping fixed blocks, hidden break and disabled zero-duration lunch');
select extensions.ok(pg_temp.review_supported_layout(1),'saved draft supports visible disabled lunch and explicit null nonteaching period numbers');

-- Simulate a retained P2 raw preview, without granting any ordinary caller the private delegate.
create function pg_temp.old_raw_preview() returns jsonb language plpgsql as $$declare t uuid;r jsonb;begin
 t:=private.plannix_p1_prepare('21000000-0000-4000-8000-000000000001');
 r:=private.plannix_p3_raw_preview('21000000-0000-4000-8000-000000000001',t,pg_temp.uid(95001),'publish',0,null,pg_temp.document()-'classes'-'rooms');return r;
end$$;
insert into review_points values('oldRaw',pg_temp.old_raw_preview());
select extensions.throws_ok($$select public.plannix_commit_schedule('21000000-0000-4000-8000-000000000001',pg_temp.uid(95001),pg_temp.uid(95002),(select doc->>'candidateHash' from review_points where key='oldRaw'))$$,'22023','P3_REVIEWED_DRAFT_REQUIRED','old unbound raw preview cannot commit through the public RPC');
select extensions.ok(not exists(select 1 from private.plannix_schedule_requests where request_id=pg_temp.uid(95002)),'failed old preview produces no receipt');
select extensions.throws_ok($$select pg_temp.run_role(1,'select private.plannix_p3_context(null)')$$,'42501',null,'authenticated RPC caller cannot read or forge allocation context');
select extensions.throws_ok($$select pg_temp.run_role(1,'select private.plannix_p3_raw_commit(null,null,null,null)')$$,'42501',null,'authenticated caller cannot invoke private raw commit delegate');
-- Fail AFTER creating the trusted context and partial allocation rows.
create function pg_temp.inactive_review_setup() returns jsonb language plpgsql as $$declare t uuid;begin
 t:=private.plannix_p1_prepare('21000000-0000-4000-8000-000000000001');perform public.plannix_save_schedule_draft('21000000-0000-4000-8000-000000000001',t,pg_temp.uid(96001),null,pg_temp.uid(96002),jsonb_set(pg_temp.document(),'{rooms,0,active}','false'));return jsonb_build_object('timelineId',t);
end$$;
insert into review_points values('inactive',pg_temp.inactive_review_setup());
select extensions.throws_ok($$select public.plannix_preview_schedule('21000000-0000-4000-8000-000000000001',(select (doc->>'timelineId')::uuid from review_points where key='inactive'),pg_temp.uid(96003),'publish',0,null,jsonb_build_object('draftId',pg_temp.uid(96001),'draftRevision',0))$$,'23514','P1_ACTIVE_ROOM_SCOPE','allocation failure propagates out of real draft validation');
select extensions.is((select count(*) from private.plannix_schedule_draft_previews where preview_id=pg_temp.uid(96003)),0::bigint,'failed validation rolls back the trusted binding/context');
select extensions.is((select count(*) from public.plannix_schedule_versions where timeline_id=(select (doc->>'timelineId')::uuid from review_points where key='inactive')),0::bigint,'failed validation leaves no partial version');
-- New planning after review still blocks publication, and must roll back its activated context/receipt.
select pg_temp.save(4,jsonb_set(pg_temp.document(),'{effectiveFrom}',to_jsonb(pg_temp.monday()+42)),100);
select pg_temp.preview(5,100);
insert into public.plannix_lesson_plans(occurrence_id,timeline_id,organisation_id,title,notes)
 select id,timeline_id,organisation_id,'Planning added after review','https://example.test/review-preserved' from public.plannix_lesson_occurrences where timeline_id=pg_temp.t() and not superseded and base_date>=pg_temp.monday()+42 order by base_date,id limit 1;
select extensions.throws_ok($$select pg_temp.commit(100,100)$$,'40001','P33_PLANS_CHANGED','commit rechecks planning after draft review');
select extensions.ok(exists(select 1 from public.plannix_lesson_plans where timeline_id=pg_temp.t() and title='Planning added after review' and notes='https://example.test/review-preserved'),'failed publication preserves intervening planning and links');
select extensions.ok(not exists(select 1 from private.plannix_schedule_requests where request_id=pg_temp.uid(75100)),'failed commit rolls back pending durable receipt');
select extensions.is((select count(*) from private.plannix_schedule_draft_previews where context_active),0::bigint,'failure after context activation leaves no trusted context active');

-- Recovery is confirmation of the original commit, even after later edits/expiry; no new allocation.
update private.plannix_schedule_previews set expires_at=clock_timestamp()-interval '1 second' where id=pg_temp.uid(74001);
select extensions.is(pg_temp.commit(1,1),(select doc from draft_results where key='published'),'committed receipt survives preview expiry and later saved draft revisions');
select extensions.is((select count(*) from public.plannix_schedule_versions where timeline_id=pg_temp.t()),3::bigint,'expired committed receipt recovery does not republish or allocate lessons');

-- Deliberate account erasure is allowed to remove immutable draft/version history.
select set_config('request.jwt.claim.sub',pg_temp.uid(1)::text,true);
delete from auth.users where id=pg_temp.uid(1);
select extensions.is((select count(*) from private.plannix_schedule_drafts),0::bigint,'account erasure removes scoped draft headers');
select extensions.is((select count(*) from private.plannix_schedule_draft_revisions),0::bigint,'account erasure removes immutable draft revisions');
select extensions.is((select count(*) from private.plannix_schedule_draft_previews),0::bigint,'account erasure removes binding/context records');
select extensions.is((select count(*) from private.plannix_schedule_draft_identities),0::bigint,'account erasure removes draft-only identities');
select extensions.is((select count(*) from public.plannix_schedule_versions),0::bigint,'provenance FKs do not block authorised erasure');
select * from extensions.finish();rollback;
