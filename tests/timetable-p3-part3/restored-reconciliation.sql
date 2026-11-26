do $freeze$begin execute format('create or replace function pg_temp.monday() returns date language sql immutable as %L','select '||quote_literal(pg_temp.monday())||'::date');end$freeze$;
-- Restored regression copy. The reviewed original fixture is unchanged.
-- Year starts at the fixture first publication; no production date-rule bypass.
update public.plannix_academic_years set start_date=pg_temp.monday()+7 where id='21000000-0000-4000-8000-000000000001';
-- Runner supplies fresh P1 identity/catalog fixtures and a fixed London clock.
insert into p1_state values('timeline',private.plannix_p1_prepare('21000000-0000-4000-8000-000000000001'));
create function pg_temp.did() returns uuid language sql as $$select pg_temp.uid(170000)$$;
create function pg_temp.doc() returns jsonb language sql as $$select jsonb_build_object('effectiveFrom',pg_temp.monday()+7,'anchorMonday',pg_temp.monday()+7,'cadence',1,'periods',pg_temp.periods(),'lines',jsonb_build_array(jsonb_build_object('seriesId',pg_temp.uid(171001),'classId','41000000-0000-4000-8000-000000000001','week',0,'day',0,'periodId','33000000-0000-4000-8000-000000000001','roomId',null),jsonb_build_object('seriesId',pg_temp.uid(171002),'classId','41000000-0000-4000-8000-000000000001','week',0,'day',1,'periodId','33000000-0000-4000-8000-000000000001','roomId',null)),'classes',jsonb_build_array(jsonb_build_object('id','41000000-0000-4000-8000-000000000001','name','Frozen class')),'rooms','[]'::jsonb,'closures','[]'::jsonb)$$;
create function pg_temp.save(rev bigint,doc jsonb,n int) returns jsonb language sql as $$select public.plannix_save_schedule_draft('21000000-0000-4000-8000-000000000001',pg_temp.t(),pg_temp.did(),rev,pg_temp.uid(172000+n),doc)$$;
create function pg_temp.preview(rev bigint,n int,decisions jsonb default '[]') returns jsonb language sql as $$select public.plannix_preview_schedule('21000000-0000-4000-8000-000000000001',pg_temp.t(),pg_temp.uid(173000+n),'publish',(select revision from public.plannix_schedule_timelines where id=pg_temp.t()),null,jsonb_build_object('draftId',pg_temp.did(),'draftRevision',rev,'decisions',decisions))$$;
create function pg_temp.commit(n int,op int) returns jsonb language sql as $$select public.plannix_commit_schedule('21000000-0000-4000-8000-000000000001',pg_temp.uid(173000+n),pg_temp.uid(174000+op),(select payload_hash from private.plannix_schedule_previews where id=pg_temp.uid(173000+n)))$$;
create temp table rs(k text primary key,v jsonb);
select pg_temp.save(null,pg_temp.doc(),1);select pg_temp.preview(0,1);select pg_temp.commit(1,1);
create temp table sample as select o.*,case when series_id=pg_temp.uid(171001) then 'continuing' else 'removed' end kind from public.plannix_lesson_occurrences o where timeline_id=pg_temp.t() and nominal_week=pg_temp.monday()+21;
insert into public.plannix_lesson_plans(occurrence_id,timeline_id,organisation_id,title,notes) select id,timeline_id,organisation_id,'Synthetic prepared title','https://example.test/notes' from sample where kind='continuing';
insert into public.plannix_lesson_resources(id,occurrence_id,timeline_id,organisation_id,url,label) select pg_temp.uid(175000+case kind when 'continuing' then 1 else 2 end),id,timeline_id,organisation_id,'https://example.test/resource','Synthetic link' from sample;
-- A separate blank row alone must never require destructive cleanup.
insert into public.plannix_lesson_plans(occurrence_id,timeline_id,organisation_id) select id,timeline_id,organisation_id from public.plannix_lesson_occurrences where timeline_id=pg_temp.t() and series_id=pg_temp.uid(171002) and nominal_week=pg_temp.monday()+28;
update public.plannix_lesson_plans set notes=U&'\00A0\FEFF',revision=revision+1 where timeline_id=pg_temp.t() and title='' and notes='';
-- Continuing typed exception keeps the same date/period/times, rebinding only its bundle.
insert into public.plannix_lesson_exceptions(occurrence_id,timeline_id,organisation_id,date_override,target_version_id,target_period_id,start_time,end_time,period_label)
select id,timeline_id,organisation_id,nominal_week+3,version_id,'33000000-0000-4000-8000-000000000002','10:00','11:00','P2' from sample where kind='continuing';
insert into public.plannix_lesson_exceptions(occurrence_id,timeline_id,organisation_id,cancelled) select id,timeline_id,organisation_id,true from public.plannix_lesson_occurrences where timeline_id=pg_temp.t() and series_id=pg_temp.uid(171001) and nominal_week=pg_temp.monday()+28;
insert into rs values('before',to_jsonb((select count(*) from public.plannix_schedule_versions))),('earlier',(select jsonb_agg(to_jsonb(o) order by id) from public.plannix_lesson_occurrences o where timeline_id=pg_temp.t() and base_date<pg_temp.monday()+21));
create function pg_temp.nextdoc() returns jsonb language sql as $$select jsonb_set(jsonb_set(pg_temp.doc(),'{effectiveFrom}',to_jsonb(pg_temp.monday()+21)),'{lines}',jsonb_build_array(jsonb_set(jsonb_set(pg_temp.doc()->'lines'->0,'{day}','2'),'{periodId}','"33000000-0000-4000-8000-000000000002"'),jsonb_set(jsonb_set(pg_temp.doc()->'lines'->1,'{seriesId}',to_jsonb(pg_temp.uid(171003))),'{classId}','"41000000-0000-4000-8000-000000000002"'))) || jsonb_build_object('classes',pg_temp.doc()->'classes'||jsonb_build_array(jsonb_build_object('id','41000000-0000-4000-8000-000000000002','name','Replacement class')))$$;
select pg_temp.save(0,pg_temp.nextdoc(),2);
insert into rs values('pending',pg_temp.preview(1,2));
select extensions.is((select (v#>>'{reconciliation,pendingDecisions}')::int from rs where k='pending'),1,'resource-only removed lesson requires one explicit decision; blank plan does not');
select extensions.is((select v->>'publishable' from rs where k='pending'),'false','pending decisions cannot publish');
select extensions.throws_ok($$select pg_temp.commit(2,2)$$,'23514','P32_RECONCILIATION_REQUIRED','no implicit discard/cancel of removed planned lesson');
select extensions.is((select count(*) from public.plannix_schedule_versions),1::bigint,'rejected pending publication leaves no version');
create function pg_temp.choices() returns jsonb language sql as $$select jsonb_build_array(jsonb_build_object('occurrenceId',id,'choice','retain_cancelled')) from sample where kind='removed'$$;
select extensions.throws_ok($$select pg_temp.preview(1,3,'[{"occurrenceId":"01000000-0000-4000-8000-000000999999","choice":"retain_cancelled"}]')$$,'22023','P32_INVALID_DECISIONS','foreign/unaffected decisions reject');
insert into rs values('reviewed',pg_temp.preview(1,4,pg_temp.choices()));
select extensions.is((select v->>'publishable' from rs where k='reviewed'),'true','explicit cancelled retention allows publication');
select extensions.isnt((select v->>'candidateHash' from rs where k='reviewed'),(select v->>'candidateHash' from rs where k='pending'),'decisions belong to the reviewed hash');
-- Intervening planning is checked even when still safely continuing.
update public.plannix_lesson_plans set title='New committed planning',revision=revision+1 where occurrence_id=(select id from sample where kind='continuing');
select extensions.throws_ok($$select pg_temp.preview(1,4,pg_temp.choices())$$,'40001','P32_STALE_RECONCILIATION','reusing a preview after planning changes reports stale reconciliation, not a changed draft');
select extensions.throws_ok($$select pg_temp.commit(4,4)$$,'40001','P33_PLANS_CHANGED','intervening content invalidates reviewed decisions');
select extensions.ok(not exists(select 1 from private.plannix_schedule_requests where request_id=pg_temp.uid(174004)),'stale publication creates no receipt');
select pg_temp.preview(1,10,pg_temp.choices());
update public.plannix_lesson_resources set label='Changed after review',revision=revision+1 where id=pg_temp.uid(175001);
select extensions.throws_ok($$select pg_temp.commit(10,10)$$,'40001','P33_PLANS_CHANGED','intervening URL edit invalidates decisions without losing links');
-- Failure after cancellations but before final seal must roll back everything.
select pg_temp.preview(1,5,pg_temp.choices());
create function pg_temp.model_digest() returns text language plpgsql as $$declare v text;parts text:='';t record;begin for t in select n.nspname,c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind='r' and ((n.nspname='public' and (c.relname like 'plannix_lesson_%' or c.relname like 'plannix_schedule_%')) or (n.nspname='private' and (c.relname like 'plannix_lesson_%' or c.relname like 'plannix_schedule_%'))) order by n.nspname,c.relname loop execute format('select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text),''[]'')::text from %I.%I x',t.nspname,t.relname) into v;parts:=parts||v;end loop;return md5(parts);end$$;
insert into rs values('rollbackDigest',to_jsonb(pg_temp.model_digest()));
create function pg_temp.inject_failure() returns trigger language plpgsql as $$begin if new.sealed then raise exception 'synthetic seal failure';end if;return new;end$$;
create trigger z_fail before update on public.plannix_schedule_versions for each row execute function pg_temp.inject_failure();
select extensions.throws_ok($$select pg_temp.commit(5,5)$$,'P0001','synthetic seal failure','mid-publication failure rolls back the complete publication');
drop trigger z_fail on public.plannix_schedule_versions;
select extensions.is(to_jsonb(pg_temp.model_digest()),(select v from rs where k='rollbackDigest'),'failed multi-row publication preserves all model, ledger, resource and preview rows byte for byte');
select extensions.ok(not exists(select 1 from public.plannix_lesson_exceptions where occurrence_id=(select id from sample where kind='removed')),'failed seal leaves removed resource-only lesson uncancelled');
select extensions.is((select count(*) from public.plannix_schedule_versions),1::bigint,'failed seal retains only original version');
select extensions.is((select count(*) from private.plannix_schedule_draft_previews where context_active),0::bigint,'no context leaks on failure');
insert into rs values('result',pg_temp.commit(5,5));
select extensions.is(pg_temp.commit(5,5),(select v from rs where k='result'),'lost response recovers original immutable receipt without another publication');
select extensions.is(public.plannix_schedule_request_status('21000000-0000-4000-8000-000000000001',pg_temp.uid(174005))->'result',(select v from rs where k='result'),'separate request status confirms committed reconciliation');
select extensions.is((select count(*) from public.plannix_schedule_versions),2::bigint,'recovery creates no duplicate version');
select extensions.is((select v#>'{reconciliation,retainedCancelled}' from rs where k='result'),pg_temp.choices(),'original receipt records the exact confirmed retention choices');
select extensions.throws_ok($$select pg_temp.commit(2,5)$$,'22023','P2_REQUEST_ID_REUSED','committed ID cannot be reused for different decisions or preview');
select extensions.ok(exists(select 1 from public.plannix_lesson_occurrences o join public.plannix_lesson_plans p on p.occurrence_id=o.id where o.timeline_id=pg_temp.t() and o.series_id=pg_temp.uid(171002) and o.nominal_week=pg_temp.monday()+28 and o.superseded and p.title='' and not private.plannix_edit_text_populated(p.notes)),'blank removed plan is retained without requiring deletion or a choice');
select extensions.ok(exists(select 1 from public.plannix_lesson_occurrences o join public.plannix_lesson_exceptions x on x.occurrence_id=o.id where o.timeline_id=pg_temp.t() and o.series_id=pg_temp.uid(171001) and o.nominal_week=pg_temp.monday()+28 and not o.superseded and x.cancelled),'continuing cancellation survives repeating publication');
select extensions.is((select jsonb_agg(to_jsonb(o) order by id) from public.plannix_lesson_occurrences o where timeline_id=pg_temp.t() and base_date<pg_temp.monday()+21),(select v from rs where k='earlier'),'earlier lessons retain their exact identities and scheduling');
select extensions.ok(exists(select 1 from sample s join public.plannix_lesson_occurrences o on o.id=s.id where kind='continuing' and o.base_date=o.nominal_week+2 and not o.superseded),'continuing series/class keeps lesson ID across baseline slot change');
select extensions.is((select title from public.plannix_lesson_plans where occurrence_id=(select id from sample where kind='continuing')),'New committed planning','continuing lesson keeps latest plan text');
select extensions.is((select count(*) from public.plannix_lesson_resources where id in (pg_temp.uid(175001),pg_temp.uid(175002)) and not removed),2::bigint,'continuing and retained URL associations keep their IDs');
select extensions.ok(exists(select 1 from sample s join public.plannix_lesson_exceptions x on x.occurrence_id=s.id join public.plannix_lesson_occurrences o on o.id=s.id where kind='removed' and x.cancelled and not o.superseded),'removed lesson is retained as cancelled, content intact');
select extensions.ok(not exists(select 1 from public.plannix_lesson_occurrences o join public.plannix_lesson_plans p on p.occurrence_id=o.id where o.timeline_id=pg_temp.t() and o.series_id=pg_temp.uid(171003)),'replacement line has new IDs and blank planning');
select extensions.ok(not exists(select 1 from public.plannix_lesson_occurrences o join public.plannix_lesson_resources r on r.occurrence_id=o.id where o.timeline_id=pg_temp.t() and o.series_id=pg_temp.uid(171003)),'replacement never inherits URLs by coincident slot');
select extensions.ok(exists(select 1 from sample s join public.plannix_lesson_exceptions x on x.occurrence_id=s.id join public.plannix_schedule_versions v on v.id=x.target_version_id where kind='continuing' and x.date_override=s.nominal_week+3 and v.effective_from=pg_temp.monday()+21),'compatible typed exception keeps actual date and binds new frozen version');
select extensions.is((select count(*) from private.plannix_lesson_occupancy where occurrence_id=(select id from sample where kind='removed')),0::bigint,'retained cancelled lesson releases occupancy');
select extensions.is((select count(*) from private.plannix_schedule_release_gate where ready),0::bigint,'release gate stays closed');
select extensions.ok(not has_function_privilege('authenticated','private.plannix_p32_apply(uuid,uuid,date)','EXECUTE'),'direct RPC cannot invoke privileged reconciliation helper');
select extensions.ok(not has_column_privilege('authenticated','private.plannix_schedule_draft_previews','reconciliation','UPDATE'),'app cannot forge stored reconciliation snapshot');
-- Later publication must include preserved exceptions in its clash validation.
insert into public.plannix_lesson_exceptions(occurrence_id,timeline_id,organisation_id,date_override,target_version_id,target_period_id,start_time,end_time,period_label)
select id,timeline_id,organisation_id,nominal_week+3,version_id,'33000000-0000-4000-8000-000000000002','10:00','11:00','P2' from public.plannix_lesson_occurrences where timeline_id=pg_temp.t() and series_id=pg_temp.uid(171001) and nominal_week=pg_temp.monday()+35;
create function pg_temp.clashdoc() returns jsonb language sql as $$select jsonb_set(jsonb_set(pg_temp.nextdoc(),'{effectiveFrom}',to_jsonb(pg_temp.monday()+28)),'{lines}',pg_temp.nextdoc()->'lines'||jsonb_build_array(jsonb_set(jsonb_set(jsonb_set(pg_temp.nextdoc()->'lines'->0,'{seriesId}',to_jsonb(pg_temp.uid(171004))),'{day}','3'),'{periodId}','"33000000-0000-4000-8000-000000000002"')))$$;
select pg_temp.save(1,pg_temp.clashdoc(),3);
insert into rs values('clashDigest',to_jsonb(pg_temp.model_digest()));
select extensions.throws_ok($$select pg_temp.preview(2,6)$$,'23P01',null,'preview rejects clash between carried exception and newly published lesson');
select extensions.is((select count(*) from public.plannix_schedule_versions),2::bigint,'clashing preview leaves no partial versions');
select extensions.is(to_jsonb(pg_temp.model_digest()),(select v from rs where k='clashDigest'),'clashing preview preserves every affected model and receipt row');
select extensions.is((select count(*) from private.plannix_schedule_draft_previews where preview_id=pg_temp.uid(173006)),0::bigint,'clashing preview rolls back review binding');
-- A changed destination period is flagged, not silently reinterpreted.
select pg_temp.save(2,jsonb_set(jsonb_set(pg_temp.nextdoc(),'{effectiveFrom}',to_jsonb(pg_temp.monday()+28)),'{periods,1,label}','"Changed target label"'),4);
insert into rs values('exceptionConflict',pg_temp.preview(3,7));
select extensions.is((select v->>'publishable' from rs where k='exceptionConflict'),'false','incompatible exception returns a nonpublishable review');
select extensions.ok(exists(select 1 from jsonb_array_elements((select v#>'{reconciliation,items}' from rs where k='exceptionConflict'))e where e->>'conflict'='exception_destination_changed'),'changed exception destination is identifiable for review');
select extensions.throws_ok($$select pg_temp.commit(7,7)$$,'23514','P32_RECONCILIATION_REQUIRED','exception conflict cannot commit by accepting hash');
-- A same-series different class is never automatically treated as continuing.
select pg_temp.save(3,jsonb_set(jsonb_set(pg_temp.nextdoc(),'{effectiveFrom}',to_jsonb(pg_temp.monday()+28)),'{lines,0,classId}','"41000000-0000-4000-8000-000000000002"'),5);
insert into rs values('ambiguous',pg_temp.preview(4,8));
select extensions.ok(exists(select 1 from jsonb_array_elements((select v#>'{reconciliation,items}' from rs where k='ambiguous'))e where e->>'conflict'='lineage_class_changed'),'same series with changed class requires draft revision, never slot matching');
select extensions.throws_ok($$select pg_temp.commit(8,8)$$,'23514','P32_RECONCILIATION_REQUIRED','ambiguous class identity blocks publication');
-- A future-anchored lesson already moved to today is protected from publication.
-- Advance the disposable clock to an in-year Wednesday; preserve the fixed offset origin.
do $clock$begin execute format('create or replace function private.plannix_schedule_london_date(instant timestamptz) returns date language sql immutable strict set search_path='''' as %L','select '||quote_literal(pg_temp.monday()+9)||'::date');end$clock$;

insert into public.plannix_lesson_exceptions(occurrence_id,timeline_id,organisation_id,date_override) select id,timeline_id,organisation_id,pg_temp.monday()+9 from public.plannix_lesson_occurrences where timeline_id=pg_temp.t() and series_id=pg_temp.uid(171001) and nominal_week=pg_temp.monday()+42;
select pg_temp.save(4,jsonb_set(pg_temp.nextdoc(),'{effectiveFrom}',to_jsonb(pg_temp.monday()+28)),6);
insert into rs values('protected',pg_temp.preview(5,9));
select extensions.is((select v->>'publishable' from rs where k='protected'),'false','future baseline moved into completed/current date cannot be overwritten');
select extensions.throws_ok($$select pg_temp.commit(9,9)$$,'23514','P32_RECONCILIATION_REQUIRED','protected history has no decision override');
select extensions.is((select count(*) from public.plannix_schedule_versions),2::bigint,'all later invalid publications leave last committed history intact');
select extensions.ok(not exists(select 1 from private.plannix_schedule_draft_previews where context_active),'all rejected operations leave no active allocation context');

-- An exception moved earlier than the proposed boundary must not acquire new labels.
insert into public.plannix_lesson_exceptions(occurrence_id,timeline_id,organisation_id,date_override,target_version_id,target_period_id,start_time,end_time,period_label)
select id,timeline_id,organisation_id,pg_temp.monday()+23,version_id,'33000000-0000-4000-8000-000000000002','10:00','11:00','P2' from public.plannix_lesson_occurrences where timeline_id=pg_temp.t() and series_id=pg_temp.uid(171001) and nominal_week=pg_temp.monday()+49;
insert into rs values('crossing',pg_temp.preview(5,11));
select extensions.ok(exists(select 1 from jsonb_array_elements((select v#>'{reconciliation,items}' from rs where k='crossing'))e where e->>'conflict'='exception_crosses_effective_boundary'),'earlier resolved dates cannot silently adopt post-boundary catalogue labels');
select extensions.throws_ok($$select pg_temp.commit(11,11)$$,'23514','P32_RECONCILIATION_REQUIRED','cross-boundary exception requires review rather than mutation');
create or replace function private.plannix_schedule_london_date(instant timestamptz) returns date language sql immutable strict set search_path='' as $$select '2026-11-25'::date$$;
-- Independent review scenario: older baselines moved beyond the new boundary.
create temp table earlier_review(key text primary key,value jsonb);
create function pg_temp.earlier_setup() returns jsonb language plpgsql as $$
declare tid uuid;did uuid:=gen_random_uuid();doc jsonb;p jsonb;oid uuid;sid uuid;old_version uuid;ids jsonb:='{}';j int;m date:=pg_temp.monday();begin
 tid:=private.plannix_p1_prepare('21000000-0000-4000-8000-000000000001');
 doc:=jsonb_build_object('effectiveFrom',m+7,'anchorMonday',m+7,'cadence',1,'periods',pg_temp.periods(),'closures','[]'::jsonb,'classes',jsonb_build_array(jsonb_build_object('id','41000000-0000-4000-8000-000000000001','name','Original class')),'rooms','[]'::jsonb,'lines','[]'::jsonb);
 for j in 0..1 loop doc:=jsonb_set(doc,'{lines}',doc->'lines'||jsonb_build_array(jsonb_build_object('seriesId',pg_temp.uid(181000+j),'classId','41000000-0000-4000-8000-000000000001','week',0,'day',j,'periodId','33000000-0000-4000-8000-000000000001','roomId',null)));end loop;
 perform public.plannix_save_schedule_draft('21000000-0000-4000-8000-000000000001',tid,did,null,gen_random_uuid(),doc);
 p:=public.plannix_preview_schedule('21000000-0000-4000-8000-000000000001',tid,gen_random_uuid(),'publish',0,null,jsonb_build_object('draftId',did,'draftRevision',0));
 perform public.plannix_commit_schedule('21000000-0000-4000-8000-000000000001',(p->>'previewId')::uuid,gen_random_uuid(),p->>'candidateHash');
 for j in 0..1 loop
  select id,version_id into oid,old_version from public.plannix_lesson_occurrences where timeline_id=tid and series_id=pg_temp.uid(181000+j) and nominal_week=m+7;
  ids:=ids||jsonb_build_object(case when j=0 then 'continuingId' else 'removedId' end,oid);
  insert into public.plannix_lesson_exceptions(occurrence_id,timeline_id,organisation_id,date_override,target_version_id,target_period_id,start_time,end_time,period_label)
  select oid,tid,organisation_id,m+39,old_version,case when j=0 then '33000000-0000-4000-8000-000000000001'::uuid else '33000000-0000-4000-8000-000000000002'::uuid end,case when j=0 then '09:00'::time else '10:00'::time end,case when j=0 then '10:00'::time else '11:00'::time end,case when j=0 then 'P1' else 'P2' end from public.plannix_schedule_timelines where id=tid;
  if j=1 then update public.plannix_lesson_exceptions set room_overridden=true,room_id='91000000-0000-4000-8000-000000000001',room_name=(select name from public.plannix_rooms where id='91000000-0000-4000-8000-000000000001'),revision=revision+1 where occurrence_id=oid;end if;
  insert into public.plannix_lesson_plans(occurrence_id,timeline_id,organisation_id,title,notes) select oid,tid,organisation_id,'Synthetic earlier plan','https://example.test/earlier-notes' from public.plannix_schedule_timelines where id=tid;
  insert into public.plannix_lesson_resources(id,occurrence_id,timeline_id,organisation_id,url) select pg_temp.uid(182000+j),oid,tid,organisation_id,'https://example.test/earlier-resource' from public.plannix_schedule_timelines where id=tid;
 end loop;
 update public.plannix_rooms set is_active=false where id='91000000-0000-4000-8000-000000000001';
 doc:=jsonb_set(jsonb_set(jsonb_set(doc,'{effectiveFrom}',to_jsonb(m+21)),'{lines}',jsonb_build_array(doc->'lines'->0)),'{classes,0,name}','"Future class"');
 perform public.plannix_save_schedule_draft('21000000-0000-4000-8000-000000000001',tid,did,0,gen_random_uuid(),doc);
 return ids||jsonb_build_object('timelineId',tid,'draftId',did,'oldVersion',old_version,'nextDocument',doc,'choices',jsonb_build_array(jsonb_build_object('occurrenceId',ids->>'removedId','choice','retain_cancelled')));
end$$;
insert into earlier_review values('state',pg_temp.earlier_setup());
create function pg_temp.earlier_preview(choose boolean) returns jsonb language sql as $$select public.plannix_preview_schedule('21000000-0000-4000-8000-000000000001',(value->>'timelineId')::uuid,gen_random_uuid(),'publish',1,null,jsonb_build_object('draftId',value->>'draftId','draftRevision',1,'decisions',case when choose then value->'choices' else '[]' end)) from earlier_review where key='state'$$;
insert into earlier_review values('pending',pg_temp.earlier_preview(false));
select extensions.is((select (value#>>'{reconciliation,pendingDecisions}')::int from earlier_review where key='pending'),1,'removed earlier-baseline lesson moved after boundary requires explicit retention');
select extensions.is((select value->>'publishable' from earlier_review where key='pending'),'false','an earlier baseline cannot bypass removed-series review');
create function pg_temp.earlier_past_baseline_trial() returns boolean language plpgsql as $$declare p jsonb;begin
 begin
  execute format('create or replace function private.plannix_schedule_london_date(instant timestamptz) returns date language sql immutable strict set search_path='''' as %L','select '||quote_literal(pg_temp.monday()+14)||'::date');
  p:=pg_temp.earlier_preview(true);
  perform public.plannix_commit_schedule('21000000-0000-4000-8000-000000000001',(p->>'previewId')::uuid,gen_random_uuid(),p->>'candidateHash');
  raise exception using errcode='P2099',message='rollback successful review trial';
 exception when sqlstate 'P2099' then return true;end;
end$$;
select extensions.lives_ok('select pg_temp.earlier_past_baseline_trial()','retention of a future moved lesson still works after its nominal baseline has passed');
insert into earlier_review values('ready',pg_temp.earlier_preview(true));
insert into earlier_review select 'receipt',public.plannix_commit_schedule('21000000-0000-4000-8000-000000000001',(value->>'previewId')::uuid,pg_temp.uid(183000),value->>'candidateHash') from earlier_review where key='ready';
select extensions.ok(exists(select 1 from public.plannix_lesson_exceptions x,earlier_review s where s.key='state' and x.occurrence_id=(s.value->>'removedId')::uuid and x.cancelled),'explicit retention cancels removed earlier-baseline lesson without deleting it');
select extensions.is((select count(*) from public.plannix_lesson_plans p,earlier_review s where s.key='state' and p.occurrence_id in ((s.value->>'removedId')::uuid,(s.value->>'continuingId')::uuid) and p.title='Synthetic earlier plan' and p.notes='https://example.test/earlier-notes'),2::bigint,'both earlier-baseline plans and notes remain intact');
select extensions.is((select count(*) from public.plannix_lesson_resources where id in (pg_temp.uid(182000),pg_temp.uid(182001)) and not removed),2::bigint,'earlier-baseline resources retain original IDs and associations');
select extensions.ok(exists(select 1 from public.plannix_lesson_occurrences o join public.plannix_lesson_exceptions x on x.occurrence_id=o.id,earlier_review s where s.key='state' and o.id=(s.value->>'continuingId')::uuid and o.version_id=(s.value->>'oldVersion')::uuid and x.target_version_id<>(s.value->>'oldVersion')::uuid and x.date_override=pg_temp.monday()+39 and not x.cancelled),'continuing earlier baseline stays frozen while its compatible future destination rebinds');
select extensions.is(public.plannix_schedule_request_status('21000000-0000-4000-8000-000000000001',pg_temp.uid(183000))->'result',(select value from earlier_review where key='receipt'),'original receipt confirms cross-boundary reconciliation without replay');
select extensions.ok(exists(select 1 from earlier_review s cross join lateral jsonb_array_elements(public.plannix_read_lesson_week('21000000-0000-4000-8000-000000000001',pg_temp.monday()+35,(s.value->>'timelineId')::uuid)->'lessons')e where s.key='state' and e->>'id'=s.value->>'continuingId' and e->>'className'='Original class' and (e->>'date')::date=pg_temp.monday()+39 and (e->>'startTime')::time='09:00' and e->>'title'='Synthetic earlier plan'),'canonical read retains earlier lesson labels, actual placement and plan after version rebind');
select extensions.ok(exists(select 1 from earlier_review s cross join lateral jsonb_array_elements(public.plannix_read_lesson_week('21000000-0000-4000-8000-000000000001',pg_temp.monday()+35,(s.value->>'timelineId')::uuid)->'lessons')e where s.key='state' and e->>'id'=s.value->>'removedId' and e->>'className'='Original class' and e->>'roomName'='Synthetic room' and (e->>'cancelled')::boolean and jsonb_array_length(e->'resources')=1),'canonical read preserves cancelled lesson content and archived room label');


select extensions.ok(exists(select 1 from public.plannix_lesson_exceptions x,earlier_review s where s.key='state' and x.occurrence_id=(s.value->>'removedId')::uuid and x.room_overridden and x.room_id='91000000-0000-4000-8000-000000000001' and x.room_name='Synthetic room'),'retention preserves the archived room override without revalidating it as a new assignment');
-- A later publication may review an already cancelled retained record again;
-- it must preserve its old pinned target and avoid an invalid no-op rewrite.
insert into earlier_review select 'cancelRevision',to_jsonb(x.revision) from public.plannix_lesson_exceptions x,earlier_review s where s.key='state' and x.occurrence_id=(s.value->>'removedId')::uuid;
select public.plannix_save_schedule_draft('21000000-0000-4000-8000-000000000001',(value->>'timelineId')::uuid,(value->>'draftId')::uuid,1,gen_random_uuid(),jsonb_set(jsonb_set(value->'nextDocument','{effectiveFrom}',to_jsonb(pg_temp.monday()+28)),'{lines}','[]')) from earlier_review where key='state';
insert into earlier_review select 'thirdPreview',public.plannix_preview_schedule('21000000-0000-4000-8000-000000000001',(value->>'timelineId')::uuid,gen_random_uuid(),'publish',2,null,jsonb_build_object('draftId',value->>'draftId','draftRevision',2,'decisions',value->'choices'||jsonb_build_array(jsonb_build_object('occurrenceId',value->>'continuingId','choice','retain_cancelled')))) from earlier_review where key='state';
insert into earlier_review select 'thirdReceipt',public.plannix_commit_schedule('21000000-0000-4000-8000-000000000001',(value->>'previewId')::uuid,gen_random_uuid(),value->>'candidateHash') from earlier_review where key='thirdPreview';
select extensions.is((select to_jsonb(x.revision) from public.plannix_lesson_exceptions x,earlier_review s where s.key='state' and x.occurrence_id=(s.value->>'removedId')::uuid),(select value from earlier_review where key='cancelRevision'),'already cancelled retention does not rewrite a pinned old-version exception');
select extensions.is((select count(*) from public.plannix_lesson_resources where id in (pg_temp.uid(182000),pg_temp.uid(182001)) and not removed),2::bigint,'later removal still preserves both original resource records');
-- Removed prototype exceptions must not become unreadable cancelled rows.
insert into public.plannix_lesson_exceptions(occurrence_id,timeline_id,organisation_id,date_override) select o.id,o.timeline_id,o.organisation_id,pg_temp.monday()+46 from public.plannix_lesson_occurrences o,earlier_review s where s.key='state' and o.timeline_id=(s.value->>'timelineId')::uuid and o.series_id=pg_temp.uid(181000) and o.nominal_week=pg_temp.monday()+14;
select public.plannix_save_schedule_draft('21000000-0000-4000-8000-000000000001',(value->>'timelineId')::uuid,(value->>'draftId')::uuid,2,gen_random_uuid(),jsonb_set(jsonb_set(value->'nextDocument','{effectiveFrom}',to_jsonb(pg_temp.monday()+35)),'{lines}','[]')) from earlier_review where key='state';
insert into earlier_review select 'untyped',public.plannix_preview_schedule('21000000-0000-4000-8000-000000000001',(value->>'timelineId')::uuid,gen_random_uuid(),'publish',3,null,jsonb_build_object('draftId',value->>'draftId','draftRevision',3)) from earlier_review where key='state';
select extensions.ok(exists(select 1 from jsonb_array_elements((select value#>'{reconciliation,items}' from earlier_review where key='untyped'))e where e->>'conflict'='untyped_destination'),'removed untyped exception requires prototype review instead of cancelled-retention bypass');
select extensions.is((select value->>'publishable' from earlier_review where key='untyped'),'false','untyped earlier-baseline prototype cannot be published as a cancelled substitute');
select * from extensions.finish();rollback;
