begin;
-- Calendar coverage and go-live are separate. Only a reviewed, empty first
-- publication can initialize past dates; no historical UPDATE guard is relaxed.
create function private.plannix_p33_date_contract(tid uuid,doc jsonb) returns jsonb language plpgsql stable set search_path='' as $$
declare t public.plannix_schedule_timelines;y public.plannix_academic_years;v public.plannix_schedule_versions;effective date:=(doc->>'effectiveFrom')::date;today date:=private.plannix_schedule_london_date(clock_timestamp());initial boolean;begin
 select * into strict t from public.plannix_schedule_timelines where id=tid;
 select * into strict y from public.plannix_academic_years where id=t.academic_year_id and organisation_id=t.organisation_id;
 if (y.start_date,y.end_date) is distinct from (t.horizon_start,t.horizon_end) then raise exception using errcode='40001',message='P33_YEAR_HORIZON_CHANGED';end if;
 if effective is null or effective not between t.horizon_start and t.horizon_end then raise exception using errcode='22023',message='P33_EFFECTIVE_DATE';end if;
 select * into v from public.plannix_schedule_versions where timeline_id=tid and sealed order by effective_from desc limit 1;initial:=not found;
 if initial then
  if (doc->>'anchorMonday')::date is distinct from y.start_date-(extract(isodow from y.start_date)::int-1) then raise exception using errcode='22023',message='P33_FIRST_CYCLE_ANCHOR';end if;
  if effective<>y.start_date then raise exception using errcode='22023',message='P33_FIRST_START_SETTINGS_REQUIRED';end if;
  if exists(select 1 from public.plannix_schedule_versions where timeline_id=tid) or exists(select 1 from public.plannix_lesson_occurrences where timeline_id=tid) or exists(select 1 from public.plannix_schedule_selection where academic_year_id=t.academic_year_id and organisation_id=t.organisation_id and active) then raise exception using errcode='23514',message='P33_EMPTY_INITIALIZATION_REQUIRED';end if;
 else
  if effective<=today or effective<=v.effective_from then raise exception using errcode='22023',message='P33_FUTURE_APPEND_DATE_REQUIRED';end if;
  if (doc->>'cadence')::int<>v.cadence or (doc->>'anchorMonday')::date<>v.anchor_monday then raise exception using errcode='23514',message='P33_CYCLE_RESET_REQUIRES_REVIEW';end if;
 end if;
 return jsonb_build_object('initial',initial,'effectiveFrom',effective,'academicYearStart',y.start_date,'horizonEnd',y.end_date,'anchorMonday',(doc->>'anchorMonday')::date,'cadence',(doc->>'cadence')::int);
end$$;
create function private.plannix_p33_initial_context(tid uuid) returns boolean language sql stable set search_path='' as $$
 select exists(select 1 from private.plannix_schedule_draft_previews b join public.plannix_schedule_timelines t on t.id=b.timeline_id join public.plannix_academic_years y on y.id=t.academic_year_id join private.plannix_schedule_draft_revisions r on (r.draft_id,r.revision)=(b.draft_id,b.revision)
 where t.id=tid and b.actor_id=auth.uid() and b.context_active and b.context_xid=pg_current_xact_id() and b.reconciliation#>>'{dateContract,initial}'='true'
 and (r.document->>'effectiveFrom')::date=y.start_date and (y.start_date,y.end_date)=(t.horizon_start,t.horizon_end)
 and not exists(select 1 from public.plannix_schedule_versions v where v.timeline_id=tid and (v.sealed or (v.source_draft_id,v.source_draft_revision) is distinct from (b.draft_id,b.revision)))
 and not exists(select 1 from public.plannix_schedule_selection s where s.organisation_id=t.organisation_id and s.academic_year_id=t.academic_year_id and s.active))
$$;
-- A week's phase counts the authoritative calendar on each date. Previous
-- versions own dates before the boundary; the candidate owns later dates.
create function private.plannix_p33_week_code(tid uuid,monday date,effective date,doc jsonb) returns smallint language sql stable set search_path='' as $$
 with t as(select * from public.plannix_schedule_timelines where id=tid),
 weeks as(select w::date monday from generate_series(least((doc->>'anchorMonday')::date,monday)::timestamp,(greatest((doc->>'anchorMonday')::date,monday)-7)::timestamp,interval '7 days')w),
 open_weeks as(select w.monday from weeks w cross join t where exists(select 1 from generate_series(0,4)d where w.monday+d between t.horizon_start and t.horizon_end and
 case when w.monday+d>=effective then not exists(select 1 from jsonb_array_elements(doc->'closures')c where w.monday+d between (c->>'start')::date and (c->>'end')::date)
 else exists(select 1 from public.plannix_schedule_versions v where v.timeline_id=tid and v.sealed and v.effective_from<=w.monday+d and v.id=(select id from public.plannix_schedule_versions where timeline_id=tid and sealed and effective_from<=w.monday+d order by effective_from desc limit 1) and not exists(select 1 from public.plannix_schedule_closures c where c.version_id=v.id and w.monday+d between c.start_date and c.end_date)) end))
 select mod(mod((select count(*)::int from open_weeks)*case when monday<(doc->>'anchorMonday')::date then -1 else 1 end,(doc->>'cadence')::int)+(doc->>'cadence')::int,(doc->>'cadence')::int)::smallint
$$;
create function private.plannix_p33_cutover_valid(tid uuid,cutover date) returns boolean language sql stable set search_path='' as $$
 select coalesce(cutover>=private.plannix_schedule_london_date(clock_timestamp()) and cutover between t.horizon_start and t.horizon_end
 and exists(select 1 from public.plannix_schedule_versions v where v.timeline_id=t.id and v.sealed and v.source_draft_id is not null and v.effective_from<=cutover),false) from public.plannix_schedule_timelines t where t.id=tid
$$;
-- Empty-search-path invoker helpers remain owner-only.
revoke all on function private.plannix_p33_date_contract(uuid,jsonb),private.plannix_p33_initial_context(uuid),private.plannix_p33_week_code(uuid,date,date,jsonb),private.plannix_p33_cutover_valid(uuid,date) from public,anon,authenticated,service_role;

create function private.plannix_p33_preview_week(tid uuid,effective date) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('weekStartDate',effective-(extract(isodow from effective)::int-1),'effectiveFrom',effective,'days',(select jsonb_agg(jsonb_build_object('date',d.local_date,'versionId',v.id,'closed',v.id is null or exists(select 1 from public.plannix_schedule_closures c where c.version_id=v.id and d.local_date between c.start_date and c.end_date),'closureLabel',(select label from public.plannix_schedule_closures c where c.version_id=v.id and d.local_date between c.start_date and c.end_date order by c.id limit 1),'periods',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'type',p.period_type,'label',p.label,'number',p.period_number,'order',p.sort_order,'startTime',p.start_time,'endTime',p.end_time) order by p.sort_order) from public.plannix_schedule_periods p where p.version_id=v.id and p.is_enabled and p.is_visible),'[]')) order by d.local_date) from (select effective-(extract(isodow from effective)::int-1)+n as local_date from generate_series(0,4)n)d left join lateral(select * from public.plannix_schedule_versions where timeline_id=tid and sealed and effective_from<=d.local_date order by effective_from desc limit 1)v on true),'lessons',coalesce(jsonb_agg(jsonb_build_object('id',o.id,'date',o.lesson_date,'classId',o.class_id,'className',l.class_name,'periodId',o.period_id,'periodVersionId',o.period_version,'periodLabel',o.period_label,'startTime',o.start_time,'endTime',o.end_time,'roomName',o.room_name,'cancelled',o.cancelled,'hasPlan',o.plan_exists,'hasResources',jsonb_array_length(o.resources)>0) order by o.lesson_date,o.start_time,o.id),'[]'))
 from private.plannix_edit_lessons o join public.plannix_lesson_occurrences b on b.id=o.id join public.plannix_schedule_lines l on (l.version_id,l.series_id)=(b.version_id,b.series_id)
 where o.timeline_id=tid and not o.superseded and o.lesson_date between effective-(extract(isodow from effective)::int-1) and effective-(extract(isodow from effective)::int-1)+6
$$;
revoke all on function private.plannix_p33_preview_week(uuid,date) from public,anon,authenticated,service_role;

do $patch$declare s text;p text;needle text;begin
 s:=pg_get_functiondef('private.plannix_schedule_guard()'::regprocedure);p:=s;
 p:=replace(p,'or new.effective_from<d then',$txt$or (new.effective_from<d and not private.plannix_p33_initial_context(tid)) then$txt$);
 p:=replace(p,$literal$if exists(select 1 from public.plannix_schedule_versions where timeline_id=tid) and (new.effective_from<=d or extract(isodow from new.effective_from)<>1) then$literal$, $literal$if private.plannix_p3_context(tid) is not null then perform private.plannix_p33_date_contract(tid,private.plannix_p3_context(tid));if new.effective_from is distinct from (private.plannix_p3_context(tid)->>'effectiveFrom')::date then raise exception using errcode='22023',message='P33_EFFECTIVE_DATE';end if;end if; if private.plannix_p3_context(tid) is null and exists(select 1 from public.plannix_schedule_versions where timeline_id=tid) and (new.effective_from<=d or extract(isodow from new.effective_from)<>1) then$literal$);
 p:=replace(p,'if new.base_date<d or not exists',$literal$if (new.base_date<d and not (TG_OP='INSERT' and private.plannix_p33_initial_context(tid))) or not exists$literal$);
 if p=s or position('P33_EFFECTIVE_DATE' in p)=0 or position($literal$TG_OP='INSERT' and private.plannix_p33_initial_context$literal$ in p)=0 then raise exception 'P33 guard patch mismatch';end if;execute p;
 s:=pg_get_functiondef('private.plannix_schedule_week_code(uuid,date)'::regprocedure);
 p:=replace(s,'with v as (select',$txt$with draft as(select v.timeline_id,v.effective_from,r.document from public.plannix_schedule_versions v join private.plannix_schedule_draft_revisions r on (r.draft_id,r.revision)=(v.source_draft_id,v.source_draft_revision) where v.id=target_version), v as (select$txt$);
 p:=replace(p,') select mod(mod(',') select coalesce((select private.plannix_p33_week_code(timeline_id,target_monday,effective_from,document) from draft),mod(mod(');
 p:=replace(p,'v.cadence)::smallint from v','v.cadence)::smallint) from v');
 if p=s or position('from draft' in p)=0 then raise exception 'P33 cycle patch mismatch';end if;execute p;
 -- Both slot review and allocation now start on calendar Monday.
 s:=pg_get_functiondef('private.plannix_p32_slots(uuid,jsonb)'::regprocedure);
 p:=regexp_replace(s,'weeks as \(select w::date monday.*?from codes','weeks as(select w::date monday from t cross join lateral generate_series(((doc->>''effectiveFrom'')::date-(extract(isodow from (doc->>''effectiveFrom'')::date)::int-1))::timestamp,t.horizon_end::timestamp,interval ''7 days'')w), codes as(select monday,private.plannix_p33_week_code(tid,monday,(doc->>''effectiveFrom'')::date,doc) code from weeks) select (l->>''seriesId'')::uuid,(l->>''classId'')::uuid,monday,monday+(l->>''day'')::int,(l->>''periodId'')::uuid from codes','s');
 if p=s or position('private.plannix_p33_week_code' in p)=0 then raise exception 'P33 slots patch mismatch';end if;execute p;
 -- Review date policy and all same-series crossings before trial writes.
 s:=pg_get_functiondef('private.plannix_p32_review(uuid,jsonb,jsonb)'::regprocedure);p:=s;
 p:=replace(p,'fingerprint text;today date:','fingerprint text;contract jsonb;boundary record;today date:');
 p:=replace(p,'begin','begin contract:=private.plannix_p33_date_contract(tid,doc);');
 needle:='items:=to_jsonb(item_rows);';
 p:=replace(p,needle,$txt$for boundary in select o.*,o.nominal_week+(l->>'day')::int proposed from public.plannix_lesson_occurrences o cross join jsonb_array_elements(doc->'lines')l
 where o.timeline_id=tid and o.nominal_week=effective-(extract(isodow from effective)::int-1) and o.series_id=(l->>'seriesId')::uuid and o.class_id=(l->>'classId')::uuid
 and (l->>'week')::int=private.plannix_p33_week_code(tid,o.nominal_week,effective,doc) and ((o.base_date<effective and o.nominal_week+(l->>'day')::int>=effective) or (o.base_date>=effective and o.nominal_week+(l->>'day')::int<effective)) loop
 blocked:=true;
 if exists(select 1 from unnest(item_rows)i where i->>'occurrenceId'=boundary.id::text) then
  select array_agg(case when i->>'occurrenceId'=boundary.id::text then i||jsonb_build_object('conflict','split_week_identity') else i end) into item_rows from unnest(item_rows)i;
 else
  item_rows:=array_append(item_rows,jsonb_build_object('occurrenceId',boundary.id,'reviewToken',private.plannix_p33_review_token(boundary.id),'classId',boundary.class_id,'className',(select class_name from public.plannix_schedule_lines where version_id=boundary.version_id and series_id=boundary.series_id),'seriesId',boundary.series_id,'nominalWeek',boundary.nominal_week,'date',boundary.base_date,'disposition','protected_before_boundary','requiresDecision',false,'conflict','split_week_identity'));
 end if;
 end loop;
 items:=to_jsonb(item_rows);$txt$);
 p:=replace(p,$literal$'contentHash',private.plannix_p33_content_hash(tid)$literal$,$literal$'dateContract',contract,'contentHash',private.plannix_p33_content_hash(tid)$literal$);
 if p=s or position('split_week_identity' in p)=0 or position($literal$'dateContract',contract$literal$ in p)=0 then raise exception 'P33 review patch mismatch';end if;execute p;
 -- Never update a protected earlier occurrence through ON CONFLICT, even if a
 -- future caller misses the review classification. Clashes still defer atomically.
 s:=pg_get_functiondef('private.plannix_p1_allocate(uuid,bigint,date,integer,date,jsonb,jsonb,jsonb)'::regprocedure);
 p:=replace(s,'revision=plannix_lesson_occurrences.revision+1;','revision=plannix_lesson_occurrences.revision+1 where plannix_lesson_occurrences.base_date>=effective;');
 if p=s then raise exception 'P33 allocator patch mismatch';end if;execute p;
 -- Public P3 wrappers still require saved drafts. These owner-only delegates
 -- enforce the new date policy on preview and on commit, after locks.
 s:=pg_get_functiondef('private.plannix_p3_raw_preview(uuid,uuid,uuid,text,bigint,bigint,jsonb)'::regprocedure);
 p:=replace(s,'affected integer:=0;begin','affected integer:=0;week_preview jsonb;begin');
 p:=replace(p,$literal$if (candidate->>'effectiveFrom')::date<=private.plannix_schedule_london_date(clock_timestamp()) or extract(isodow from (candidate->>'effectiveFrom')::date)<>1 then raise exception using errcode='22023',message='P2_FUTURE_MONDAY_REQUIRED';end if;$literal$,'perform private.plannix_p33_date_contract(t.id,candidate);');
 p:=replace(p,$literal$raise exception using errcode='P2099',message='P2_VALIDATION_ROLLBACK';$literal$,$literal$week_preview:=private.plannix_p33_preview_week(t.id,(candidate->>'effectiveFrom')::date); raise exception using errcode='P2099',message='P2_VALIDATION_ROLLBACK';$literal$);
 p:=replace(p,$literal$'conflictCount',0),t.revision$literal$,$literal$'conflictCount',0,'weekPreview',week_preview),t.revision$literal$);
 p:=replace(p,$literal$if (candidate->>'cutoverDate')::date is distinct from (select min(effective_from) from public.plannix_schedule_versions where timeline_id=t.id and sealed) or (candidate->>'cutoverDate')::date<private.plannix_schedule_london_date(clock_timestamp()) or not exists(select 1 from public.plannix_schedule_versions where timeline_id=t.id and sealed) then$literal$, $literal$if not coalesce(candidate->>'cutoverDate' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$',false) or not private.plannix_p33_cutover_valid(t.id,(candidate->>'cutoverDate')::date) then$literal$);
 if p=s or position('P2_FUTURE_MONDAY_REQUIRED' in p)>0 or position('private.plannix_p33_cutover_valid' in p)=0 then raise exception 'P33 raw preview patch mismatch';end if;execute p;
 s:=pg_get_functiondef('private.plannix_p3_raw_commit(uuid,uuid,uuid,text)'::regprocedure);
 p:=replace(s,$literal$if (p.candidate->>'effectiveFrom')::date<=private.plannix_schedule_london_date(clock_timestamp()) or extract(isodow from (p.candidate->>'effectiveFrom')::date)<>1 then raise exception using errcode='22023',message='P2_FUTURE_MONDAY_REQUIRED';end if;$literal$,'perform private.plannix_p33_date_contract(t.id,p.candidate);');
 p:=replace(p,$literal$if (p.candidate->>'cutoverDate')::date is distinct from (select min(effective_from) from public.plannix_schedule_versions where timeline_id=t.id and sealed) or (p.candidate->>'cutoverDate')::date<private.plannix_schedule_london_date(clock_timestamp()) then$literal$, $literal$if not coalesce(p.candidate->>'cutoverDate' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$',false) or not private.plannix_p33_cutover_valid(t.id,(p.candidate->>'cutoverDate')::date) then$literal$);
 if p=s or position('P2_FUTURE_MONDAY_REQUIRED' in p)>0 or position('private.plannix_p33_cutover_valid' in p)=0 then raise exception 'P33 raw commit patch mismatch';end if;execute p;
end$patch$;
commit;
