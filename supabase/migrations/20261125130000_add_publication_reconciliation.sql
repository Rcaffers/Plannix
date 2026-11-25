begin;
-- Owner-only review state lives on the already scoped/transaction-bound P3 binding.
alter table private.plannix_schedule_draft_previews add column reconciliation jsonb not null default '{}';

-- Compute exactly the allocator's prospective series/week keys, using school-open
-- weeks (never a teacher's own lesson count) for A/B phase.
create function private.plannix_p32_slots(tid uuid,doc jsonb)
returns table(series_id uuid,class_id uuid,nominal_week date,base_date date,period_id uuid)
language sql stable set search_path='' as $$
 with t as (select * from public.plannix_schedule_timelines where id=tid),
 weeks as (select w::date monday from t cross join lateral generate_series((doc->>'effectiveFrom')::date::timestamp,t.horizon_end::timestamp,interval '7 days')w),
 codes as (select monday,mod(mod((select count(*)::int from t cross join lateral generate_series(least((doc->>'anchorMonday')::date,monday)::timestamp,(greatest((doc->>'anchorMonday')::date,monday)-7)::timestamp,interval '7 days')w
 where exists(select 1 from generate_series(0,4)d where w::date+d between t.horizon_start and t.horizon_end and not exists(select 1 from jsonb_array_elements(doc->'closures')c where w::date+d between (c->>'start')::date and (c->>'end')::date))) * case when monday<(doc->>'anchorMonday')::date then -1 else 1 end,(doc->>'cadence')::int)+(doc->>'cadence')::int,(doc->>'cadence')::int) code from weeks)
 select (l->>'seriesId')::uuid,(l->>'classId')::uuid,monday,monday+(l->>'day')::int,(l->>'periodId')::uuid
 from codes cross join t cross join jsonb_array_elements(doc->'lines')l
 where (l->>'week')::int=code and monday+(l->>'day')::int between (doc->>'effectiveFrom')::date and t.horizon_end
 and not exists(select 1 from jsonb_array_elements(doc->'closures')c where monday+(l->>'day')::int between (c->>'start')::date and (c->>'end')::date)
$$;

create function private.plannix_p32_review(tid uuid,doc jsonb,decisions jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare lesson record;decision jsonb;items jsonb;item_rows jsonb[]:='{}';reason text;continuing boolean;populated boolean;needed boolean;blocked boolean:=false;pending int:=0;fingerprint text;today date:=private.plannix_schedule_london_date(clock_timestamp());effective date:=(doc->>'effectiveFrom')::date;
begin
 if decisions is null or jsonb_typeof(decisions)<>'array' or jsonb_array_length(decisions)>2048 then raise exception using errcode='22023',message='P32_INVALID_DECISIONS';end if;
 for decision in select value from jsonb_array_elements(decisions) loop
  if not private.plannix_edit_keys(decision,array['occurrenceId','choice']) or not(decision ?& array['occurrenceId','choice']) or (decision->>'occurrenceId')::uuid is null or decision->>'choice' is distinct from 'retain_cancelled' then raise exception using errcode='22023',message='P32_INVALID_DECISIONS';end if;
 end loop;
 if exists(select 1 from jsonb_array_elements(decisions)e group by (e->>'occurrenceId')::uuid having count(*)>1) then raise exception using errcode='22023',message='P32_INVALID_DECISIONS';end if;
 -- Covers insertions as well as every revision, removal, room/placement and URL
 -- membership change; content is hashed privately and never returned in a review.
 select encode(sha256(convert_to(coalesce(jsonb_agg(jsonb_build_array(to_jsonb(o),to_jsonb(x),to_jsonb(p),to_jsonb(cr),
 (select jsonb_agg(to_jsonb(r) order by r.id) from public.plannix_lesson_resources r where r.occurrence_id=o.id)) order by o.id),'[]')::text,'UTF8')),'hex') into fingerprint
 from public.plannix_lesson_occurrences o left join public.plannix_lesson_exceptions x on x.occurrence_id=o.id left join public.plannix_lesson_plans p on p.occurrence_id=o.id left join public.plannix_lesson_content_revisions cr on cr.occurrence_id=o.id where o.timeline_id=tid;
 for lesson in with desired as materialized(select * from private.plannix_p32_slots(tid,doc)) select o.*,s.series_id desired_series,s.class_id desired_class,x.occurrence_id exception_id,x.date_override,x.target_version_id,x.target_period_id,x.start_time,x.end_time,x.period_label,x.cancelled,
 coalesce(x.date_override,o.base_date) actual_date,p.occurrence_id is not null has_plan,exists(select 1 from public.plannix_lesson_resources rr where rr.occurrence_id=o.id and not rr.removed) has_resources,
 (private.plannix_edit_text_populated(p.title) or private.plannix_edit_text_populated(p.notes) or exists(select 1 from public.plannix_lesson_resources r where r.occurrence_id=o.id and not r.removed)) populated
 from public.plannix_lesson_occurrences o left join desired s on (s.series_id,s.nominal_week)=(o.series_id,o.nominal_week) left join public.plannix_lesson_exceptions x on x.occurrence_id=o.id left join public.plannix_lesson_plans p on p.occurrence_id=o.id
 where o.timeline_id=tid and (o.base_date>=effective or coalesce(x.date_override,o.base_date)>=effective) order by o.id loop
  continuing:=lesson.desired_series is not null and lesson.desired_class=lesson.class_id;
  reason:=null;
  if lesson.desired_series is not null and lesson.desired_class<>lesson.class_id then reason:='lineage_class_changed';end if;
  if lesson.base_date>=effective and lesson.actual_date<effective then reason:='exception_crosses_effective_boundary';end if;
  if (lesson.base_date<=today or lesson.actual_date<=today) and lesson.base_date>=effective then reason:='protected_lesson';end if;
  if lesson.superseded and (lesson.populated or lesson.exception_id is not null) and continuing then reason:='superseded_identity_needs_review';end if;
  -- Earlier baseline lessons keep their baseline/version. Only their future
  -- typed destination may need rebinding to the new effective bundle.
  if lesson.base_date<effective then
   continuing:=exists(select 1 from jsonb_array_elements(doc->'lines')l where (l->>'seriesId')::uuid=lesson.series_id and (l->>'classId')::uuid=lesson.class_id);
   if exists(select 1 from jsonb_array_elements(doc->'lines')l where (l->>'seriesId')::uuid=lesson.series_id and (l->>'classId')::uuid<>lesson.class_id) then reason:='lineage_class_changed';end if;
  end if;
  if not lesson.superseded and lesson.exception_id is not null and lesson.target_version_id is null and (lesson.date_override is not null or lesson.start_time is not null) then reason:=coalesce(reason,'untyped_destination');end if;
  if continuing and not lesson.superseded and lesson.exception_id is not null then
   if lesson.target_version_id is not null and lesson.actual_date>=effective and not coalesce(lesson.cancelled,false) then
    if not exists(select 1 from jsonb_array_elements(doc->'periods')p where (p->>'id')::uuid=lesson.target_period_id and coalesce(p->>'type','teaching')='teaching' and coalesce((p->>'enabled')::boolean,true) and coalesce((p->>'visible')::boolean,true) and (p->>'startTime')::time=lesson.start_time and (p->>'endTime')::time=lesson.end_time and p->>'label'=lesson.period_label)
     or extract(isodow from lesson.actual_date)>5 or exists(select 1 from jsonb_array_elements(doc->'closures')c where lesson.actual_date between (c->>'start')::date and (c->>'end')::date)
    then reason:='exception_destination_changed';end if;
   end if;
  end if;
  needed:=not continuing and not lesson.superseded and (lesson.populated or lesson.exception_id is not null);
  if reason is not null then blocked:=true;end if;
  if needed and not exists(select 1 from jsonb_array_elements(decisions)e where (e->>'occurrenceId')::uuid=lesson.id) then pending:=pending+1;end if;
  item_rows:=array_append(item_rows,jsonb_build_object('occurrenceId',lesson.id,'classId',lesson.class_id,'seriesId',lesson.series_id,'nominalWeek',lesson.nominal_week,'date',lesson.actual_date,'disposition',case when lesson.superseded then 'superseded' when continuing then 'continuing' when needed then 'decision_required' else 'removed_empty' end,'hasContent',lesson.populated,'hasPlan',lesson.has_plan,'hasResources',lesson.has_resources,'hasException',lesson.exception_id is not null,'requiresDecision',needed,'conflict',reason));
 end loop;
 items:=to_jsonb(item_rows);
 if exists(select 1 from jsonb_array_elements(decisions)d where not exists(select 1 from jsonb_array_elements(items)i where (i->>'occurrenceId')::uuid=(d->>'occurrenceId')::uuid and (i->>'requiresDecision')::boolean)) then raise exception using errcode='22023',message='P32_INVALID_DECISIONS';end if;
 return jsonb_build_object('items',items,'decisions',decisions,'pendingDecisions',pending,'blocked',blocked,'stateHash',fingerprint,'londonDate',today);
end$$;

-- Called only by the allocator's trusted context; standalone fixtures retain the
-- conservative P1 behaviour. Removed content is cancelled, never deleted/rebound.
create function private.plannix_p32_apply(tid uuid,vid uuid,effective date) returns void language plpgsql set search_path='' as $$
declare b private.plannix_schedule_draft_previews;item jsonb;oid uuid;
begin
 select * into strict b from private.plannix_schedule_draft_previews where timeline_id=tid and actor_id=auth.uid() and context_active and context_xid=pg_current_xact_id();
 for item in select value from jsonb_array_elements(b.reconciliation->'items') loop
  oid:=(item->>'occurrenceId')::uuid;
  if item->>'disposition'='decision_required' then
   if exists(select 1 from public.plannix_lesson_exceptions where occurrence_id=oid) then
    -- Preserve actual placement and archived-room metadata in place. An INSERT
    -- upsert would run BEFORE INSERT guards against a transient empty placement.
    update public.plannix_lesson_exceptions set cancelled=true,revision=revision+1 where occurrence_id=oid and not cancelled;
   else
    insert into public.plannix_lesson_exceptions(occurrence_id,timeline_id,organisation_id,cancelled) values(oid,tid,b.organisation_id,true);
   end if;
  end if;
 end loop;
 update public.plannix_lesson_occurrences o set superseded=true,revision=o.revision+1
 where o.timeline_id=tid and o.base_date>=effective and not o.superseded
 and not exists(select 1 from jsonb_array_elements(b.reconciliation->'items')i where (i->>'occurrenceId')::uuid=o.id and i->>'disposition'='decision_required');
end$$;
create function private.plannix_p32_rebind(tid uuid,vid uuid,effective date) returns void language plpgsql set search_path='' as $$begin
 update public.plannix_lesson_exceptions x set target_version_id=vid,revision=x.revision+1
 from public.plannix_lesson_occurrences o where o.id=x.occurrence_id and o.timeline_id=tid and not o.superseded and not x.cancelled
 and x.target_version_id is not null and x.date_override>=effective;
end$$;

-- Patch only checked, exact sites in reviewed bodies; preserve routine identity,
-- owner, execution ACL and SECURITY/search_path configuration.
do $patch$declare s text;p text;needle text;begin
 s:=pg_get_functiondef('private.plannix_p1_allocate(uuid,bigint,date,integer,date,jsonb,jsonb,jsonb)'::regprocedure);p:=s;
 p:=replace(p,'perform set_config(''lock_timeout'',''2s'',true);','perform set_config(''lock_timeout'',''2s'',true); set constraints private.plannix_lesson_occupancy_no_overlap deferred;');
 p:=replace(p,'if exists(select 1 from public.plannix_lesson_occurrences o left join public.plannix_lesson_plans p','if private.plannix_p3_context(t.id) is null and exists(select 1 from public.plannix_lesson_occurrences o left join public.plannix_lesson_plans p');
 needle:='update public.plannix_lesson_occurrences set superseded=true,revision=revision+1 where timeline_id=t.id and base_date>=effective;';
 if position(needle in p)=0 then raise exception 'P32 supersede patch mismatch';end if;
 p:=replace(p,needle,'if private.plannix_p3_context(t.id) is null then '||needle||' else perform private.plannix_p32_apply(t.id,v,effective);end if;');
 -- Retained cancelled occurrences must never be revived by a new generation key.
 -- They have no corresponding candidate series/week; continuing keys still upsert.
 p:=replace(p,'update public.plannix_schedule_versions set sealed=true where id=v;','update public.plannix_schedule_versions set sealed=true where id=v; if private.plannix_p3_context(t.id) is not null then perform private.plannix_p32_rebind(t.id,v,effective);end if;');
 if p=s or position('private.plannix_p3_context(t.id) is null and exists' in p)=0 then raise exception 'P32 allocation patch mismatch';end if;execute p;

 s:=pg_get_functiondef('public.plannix_preview_schedule(uuid,uuid,uuid,text,bigint,bigint,jsonb)'::regprocedure);p:=s;
 p:=replace(p,'diff jsonb;r jsonb;','diff jsonb;r jsonb;recon jsonb;');
 p:=replace(p,$txt$private.plannix_edit_keys(candidate,array['draftId','draftRevision'])$txt$,$txt$private.plannix_edit_keys(candidate,array['draftId','draftRevision','decisions'])$txt$);
 p:=replace(p,'c:=private.plannix_p3_candidate(d.id,d.revision);',$txt$recon:=private.plannix_p32_review(target_timeline,doc,coalesce(candidate->'decisions','[]'::jsonb)); c:=private.plannix_p3_candidate(d.id,d.revision)||jsonb_build_object('_reconciliation',recon);$txt$);
 p:=replace(p,$txt$update private.plannix_schedule_draft_previews dp set context_active=true,context_xid=pg_current_xact_id() where dp.preview_id=b.preview_id;$txt$,$txt$if b.reconciliation is distinct from recon then raise exception using errcode='40001',message='P32_STALE_RECONCILIATION';end if; update private.plannix_schedule_draft_previews dp set context_active=true,context_xid=pg_current_xact_id() where dp.preview_id=b.preview_id;$txt$);
 p:=replace(p,'insert into private.plannix_schedule_draft_previews values(preview_id,d.id,d.revision,target_timeline,org,auth.uid(),v.document_hash,diff,pg_current_xact_id(),true);','insert into private.plannix_schedule_draft_previews values(preview_id,d.id,d.revision,target_timeline,org,auth.uid(),v.document_hash,diff,pg_current_xact_id(),true,recon);');
 p:=replace(p,$txt$'comparison',diff)$txt$,$txt$'comparison',diff,'reconciliation',recon-'stateHash','publishable',not (recon->>'blocked')::boolean and (recon->>'pendingDecisions')::int=0,'summary',(r->'summary')||jsonb_build_object('conflictCount',(select count(*) from jsonb_array_elements(recon->'items')i where i->>'conflict' is not null),'pendingDecisionCount',(recon->>'pendingDecisions')::int,'allocationValidated',not (recon->>'blocked')::boolean))$txt$);
 if p=s or position('recon jsonb' in p)=0 or position($txt$'_reconciliation',recon$txt$ in p)=0 then raise exception 'P32 preview patch mismatch';end if;execute p;

 s:=pg_get_functiondef('public.plannix_commit_schedule(uuid,uuid,uuid,text)'::regprocedure);p:=s;
 p:=replace(p,'p.candidate is distinct from private.plannix_p3_candidate(d.id,d.revision)',$txt$p.candidate is distinct from (private.plannix_p3_candidate(d.id,d.revision)||jsonb_build_object('_reconciliation',b.reconciliation))$txt$);
 needle:='update private.plannix_schedule_draft_previews dp set context_active=true,context_xid=pg_current_xact_id() where dp.preview_id=b.preview_id;';
 p:=replace(p,needle,$txt$if b.reconciliation is distinct from private.plannix_p32_review(p.timeline_id,private.plannix_p3_context_document(b.draft_id,b.revision),b.reconciliation->'decisions') then raise exception using errcode='40001',message='P32_STALE_RECONCILIATION';end if;
 if (b.reconciliation->>'blocked')::boolean or (b.reconciliation->>'pendingDecisions')::int>0 then raise exception using errcode='23514',message='P32_RECONCILIATION_REQUIRED';end if; $txt$||needle);
 p:=replace(p,$txt$'documentHash',b.document_hash)$txt$,$txt$'documentHash',b.document_hash,'reconciliation',jsonb_build_object('retainedCancelled',b.reconciliation->'decisions','reviewedStateHash',b.reconciliation->>'stateHash'))$txt$);
 if p=s or position('P32_STALE_RECONCILIATION' in p)=0 then raise exception 'P32 commit patch mismatch';end if;execute p;

 -- A blocked review is returned for explicit draft revision; never allocated.
 s:=pg_get_functiondef('private.plannix_p3_raw_preview(uuid,uuid,uuid,text,bigint,bigint,jsonb)'::regprocedure);p:=s;
 p:=replace(p,'begin
   vid:=private.plannix_p1_allocate',$txt$if not coalesce((candidate#>>'{_reconciliation,blocked}')::boolean,false) then begin
   vid:=private.plannix_p1_allocate$txt$);
 p:=replace(p,'select count(*) into allocated from public.plannix_lesson_occurrences where version_id=vid and not superseded;','set constraints private.plannix_lesson_occupancy_no_overlap immediate;set constraints private.plannix_lesson_occupancy_no_overlap deferred; select count(*) into allocated from public.plannix_lesson_occurrences where version_id=vid and not superseded;');
 p:=replace(p,$txt$exception when sqlstate 'P2099' then null;
  end;$txt$,$txt$exception when sqlstate 'P2099' then null;
  end;end if;$txt$);
 if p=s or position('end;end if;' in p)=0 then raise exception 'P32 raw preview patch mismatch';end if;execute p;
end$patch$;
create function private.plannix_p3_context_document(did uuid,rev bigint) returns jsonb language sql stable set search_path='' as $$select document from private.plannix_schedule_draft_revisions where draft_id=did and revision=rev$$;
do $$declare f record;begin for f in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and (p.proname like 'plannix_p32_%' or p.proname='plannix_p3_context_document') loop execute format('revoke all on function %s from public,anon,authenticated,service_role',f.oid::regprocedure);end loop;end$$;
commit;
