begin;
create table private.plannix_schedule_drafts(
 id uuid primary key,organisation_id uuid not null,academic_year_id uuid not null,timeline_id uuid not null,
 revision bigint not null default 0 check(revision>=0),created_at timestamptz not null default clock_timestamp(),
 foreign key(timeline_id,organisation_id,academic_year_id) references public.plannix_schedule_timelines(id,organisation_id,academic_year_id) on delete cascade,
 unique(id,timeline_id,organisation_id));
create table private.plannix_schedule_draft_identities(
 id uuid primary key,organisation_id uuid not null references public.plannix_organisations(id) on delete cascade,
 academic_year_id uuid,kind text not null check(kind in ('class','room')),
 check((kind='class' and academic_year_id is not null) or (kind='room' and academic_year_id is null)),
 foreign key(academic_year_id,organisation_id) references public.plannix_academic_years(id,organisation_id) on delete cascade);
create table private.plannix_schedule_draft_revisions(
 draft_id uuid not null,timeline_id uuid not null,organisation_id uuid not null,revision bigint not null check(revision>=0),
 document jsonb not null,document_hash text not null,actor_id uuid not null,saved_at timestamptz not null default clock_timestamp(),
 primary key(draft_id,revision),unique(draft_id,revision,timeline_id,organisation_id),
 foreign key(draft_id,timeline_id,organisation_id) references private.plannix_schedule_drafts(id,timeline_id,organisation_id) on delete cascade);
create table private.plannix_schedule_draft_previews(
 preview_id uuid primary key references private.plannix_schedule_previews(id) on delete cascade deferrable initially deferred,
 draft_id uuid not null,revision bigint not null,timeline_id uuid not null,organisation_id uuid not null,actor_id uuid not null,
 document_hash text not null,comparison jsonb not null,context_xid xid8 not null,context_active boolean not null default false,
 foreign key(draft_id,revision,timeline_id,organisation_id) references private.plannix_schedule_draft_revisions(draft_id,revision,timeline_id,organisation_id) on delete cascade);
create unique index schedule_draft_active_context on private.plannix_schedule_draft_previews(timeline_id,context_xid) where context_active;
create index schedule_draft_preview_revision on private.plannix_schedule_draft_previews(draft_id,revision);
create index schedule_draft_timeline on private.plannix_schedule_drafts(timeline_id);
create index schedule_draft_identity_org on private.plannix_schedule_draft_identities(organisation_id);
alter table public.plannix_schedule_versions add column source_draft_id uuid,add column source_draft_revision bigint,
 add constraint schedule_version_draft_pair check((source_draft_id is null)=(source_draft_revision is null)),
 add constraint schedule_version_draft_scope foreign key(source_draft_id,source_draft_revision,timeline_id,organisation_id) references private.plannix_schedule_draft_revisions(draft_id,revision,timeline_id,organisation_id) on delete cascade;
create index schedule_version_draft_origin on public.plannix_schedule_versions(source_draft_id,source_draft_revision) where source_draft_id is not null;
alter table private.plannix_schedule_requests drop constraint plannix_schedule_requests_action_check;
alter table private.plannix_schedule_requests add constraint plannix_schedule_requests_action_check check(action in ('prepare','activate','publish','lesson_edit','draft_save'));
create function private.plannix_p3_draft_guard() returns trigger language plpgsql set search_path='' as $$begin
 if TG_OP='TRUNCATE' then raise exception using errcode='23514',message='P3_DRAFT_TRUNCATE_DISABLED';end if;
 if TG_OP='DELETE' then
  if not exists(select 1 from public.plannix_organisations where id=old.organisation_id) then return old;end if;
  raise exception using errcode='23514',message='P3_DRAFT_DELETE_REQUIRES_ERASURE';
 end if;
 if TG_OP='UPDATE' then
  if TG_TABLE_NAME<>'plannix_schedule_drafts' then raise exception using errcode='23514',message='P3_DRAFT_REVISION_IMMUTABLE';end if;
  if (to_jsonb(new)-'revision') is distinct from (to_jsonb(old)-'revision') or new.revision<>old.revision+1 then raise exception using errcode='40001',message='P3_DRAFT_IMMUTABLE_OR_REVISION';end if;
 end if;
 return new;
end$$;
do $$declare n text;begin foreach n in array array['plannix_schedule_drafts','plannix_schedule_draft_identities','plannix_schedule_draft_revisions','plannix_schedule_draft_previews'] loop
 execute format('alter table private.%I enable row level security',n);
 execute format('revoke all on private.%I from public,anon,authenticated,service_role',n);
 if n<>'plannix_schedule_draft_previews' then execute format('create trigger draft_guard before update or delete on private.%I for each row execute function private.plannix_p3_draft_guard()',n);end if;
 execute format('create trigger draft_no_truncate before truncate on private.%I for each statement execute function private.plannix_p3_draft_guard()',n);
 end loop;end$$;
create function private.plannix_p3_validate(tid uuid,doc jsonb) returns void language plpgsql set search_path='' as $$
declare t public.plannix_schedule_timelines;e jsonb;i uuid;k text;kind text;ident private.plannix_schedule_draft_identities;begin
 select * into strict t from public.plannix_schedule_timelines where id=tid;
 if not private.plannix_edit_keys(doc,array['effectiveFrom','cadence','anchorMonday','periods','lines','closures','classes','rooms']) or not(doc ?& array['effectiveFrom','cadence','anchorMonday','periods','lines','closures','classes','rooms'])
 or octet_length(doc::text)>524288 or doc->>'cadence' not in ('1','2') or jsonb_typeof(doc->'cadence')<>'number' then raise exception using errcode='22023',message='P3_DRAFT_DOCUMENT';end if;
 foreach k in array array['periods','lines','closures','classes','rooms'] loop
  if jsonb_typeof(doc->k)<>'array' or jsonb_array_length(doc->k)>(case k when 'periods' then 30 when 'lines' then 120 when 'classes' then 120 else 200 end) then raise exception using errcode='22023',message='P3_DRAFT_ARRAY';end if;
  if exists(select 1 from jsonb_array_elements(doc->k)it(value) where jsonb_typeof(it.value)<>'object') then raise exception using errcode='22023',message='P3_DRAFT_ITEM';end if;
  if exists(select 1 from jsonb_array_elements(doc->k)it(value) group by (it.value->>(case k when 'lines' then 'seriesId' else 'id' end))::uuid having count(*)>1) then raise exception using errcode='22023',message='P3_DRAFT_DUPLICATE_ID';end if;
 end loop;
 if doc->>'effectiveFrom' is not null and (jsonb_typeof(doc->'effectiveFrom')<>'string' or doc->>'effectiveFrom' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') then raise exception using errcode='22023',message='P3_DRAFT_ISO_DATE_REQUIRED';end if;
 if doc->>'anchorMonday' is not null and (jsonb_typeof(doc->'anchorMonday')<>'string' or doc->>'anchorMonday' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') then raise exception using errcode='22023',message='P3_DRAFT_ISO_DATE_REQUIRED';end if;
 if doc->>'effectiveFrom' is not null and (doc->>'effectiveFrom')::date not between t.horizon_start and t.horizon_end then raise exception using errcode='23514',message='P3_DRAFT_DATE';end if;
 if doc->>'anchorMonday' is not null and (extract(isodow from (doc->>'anchorMonday')::date)<>1 or (doc->>'anchorMonday')::date<t.horizon_start-(extract(isodow from t.horizon_start)::int-1) or (doc->>'anchorMonday')::date>t.horizon_end) then raise exception using errcode='23514',message='P3_DRAFT_ANCHOR';end if;
 foreach kind in array array['class','room'] loop
  for e in select value from jsonb_array_elements(doc->case kind when 'class' then 'classes' else 'rooms' end) loop
   if not private.plannix_edit_keys(e,case kind when 'class' then array['id','name'] else array['id','name','active'] end) or not(e ?& array['id','name']) or (e->>'id')::uuid is null or jsonb_typeof(e->'name')<>'string' or length(btrim(e->>'name')) not between 1 and 200 or (kind='room' and (not(e?'active') or jsonb_typeof(e->'active')<>'boolean')) then raise exception using errcode='22023',message='P3_DRAFT_CATALOGUE';end if;
   i:=(e->>'id')::uuid;
   if exists(select 1 from public.plannix_classes c where c.id=i and (kind<>'class' or c.organisation_id<>t.organisation_id or c.academic_year_id<>t.academic_year_id))
    or exists(select 1 from public.plannix_rooms r where r.id=i and (kind<>'room' or r.organisation_id<>t.organisation_id))
    or exists(select 1 from public.plannix_schedule_lines sl where sl.room_id=i and (kind<>'room' or sl.organisation_id<>t.organisation_id))
    or exists(select 1 from public.plannix_lesson_exceptions ex where ex.room_id=i and (kind<>'room' or ex.organisation_id<>t.organisation_id))
    or exists(select 1 from public.plannix_schedule_series s where s.class_id=i and (kind<>'class' or s.organisation_id<>t.organisation_id or s.timeline_id in(select id from public.plannix_schedule_timelines where academic_year_id<>t.academic_year_id))) then raise exception using errcode='23514',message='P3_DRAFT_CATALOGUE_SCOPE';end if;
   insert into private.plannix_schedule_draft_identities(id,organisation_id,academic_year_id,kind) values(i,t.organisation_id,case when kind='class' then t.academic_year_id end,kind) on conflict do nothing;
   select * into ident from private.plannix_schedule_draft_identities where id=i;
   if ident.organisation_id<>t.organisation_id or ident.kind<>kind or (kind='class' and ident.academic_year_id<>t.academic_year_id) then raise exception using errcode='23514',message='P3_DRAFT_CATALOGUE_SCOPE';end if;
  end loop;
 end loop;
 for e in select value from jsonb_array_elements(doc->'closures') loop
  if not private.plannix_edit_keys(e,array['id','start','end','label','holidayType','closureType']) or not(e ?& array['id','start','end','label','holidayType','closureType']) or (e->>'id')::uuid is null or jsonb_typeof(e->'holidayType')<>'string' or e->>'holidayType' not in ('school','public') or jsonb_typeof(e->'start')<>'string' or jsonb_typeof(e->'end')<>'string' or e->>'start' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or e->>'end' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or jsonb_typeof(e->'label')<>'string' or length(btrim(e->>'label')) not between 1 and 200 or (e->>'start')::date is null or (e->>'end')::date is null or (e->>'start')::date<t.horizon_start or (e->>'end')::date>t.horizon_end or (e->>'end')::date<(e->>'start')::date or (e->>'closureType' is not null and e->>'closureType' not in ('holiday','closure')) then raise exception using errcode='22023',message='P3_DRAFT_CLOSURE';end if;
 end loop;
 for e in select value from jsonb_array_elements(doc->'periods') loop
  if not private.plannix_edit_keys(e,array['id','label','order','startTime','endTime','type','number','enabled','visible']) or not(e ?& array['id','label','order','startTime','endTime']) or (e->>'id')::uuid is null then raise exception using errcode='22023',message='P3_DRAFT_PERIOD';end if;
  if (e?'type' and (jsonb_typeof(e->'type')<>'string' or e->>'type' not in ('teaching','registration','break','lunch')))
   or (e?'enabled' and jsonb_typeof(e->'enabled')<>'boolean')
   or (e?'visible' and jsonb_typeof(e->'visible')<>'boolean')
   or (e?'number' and e->'number'<>'null'::jsonb and (jsonb_typeof(e->'number')<>'number' or e->>'number' !~ '^[0-9]+$'))
  then raise exception using errcode='22023',message='P3_DRAFT_PERIOD_OPTION';end if;
  foreach k in array array['startTime','endTime'] loop
   if e->>k is not null and (jsonb_typeof(e->k)<>'string' or e->>k !~ '^(([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9]([.][0-9]{1,6})?)?|24:00(:00([.]0{1,6})?)?)$') then raise exception using errcode='22023',message='P3_DRAFT_LOCAL_TIME_REQUIRED';end if;
  end loop;
 end loop;
 for e in select value from jsonb_array_elements(doc->'lines') loop
  if not private.plannix_edit_keys(e,array['seriesId','classId','week','day','periodId','roomId']) or not(e ?& array['seriesId','classId','week','day','periodId','roomId']) or (e->>'seriesId')::uuid is null
  or not exists(select 1 from jsonb_array_elements(doc->'classes')c where (c->>'id')::uuid=(e->>'classId')::uuid)
  or not exists(select 1 from jsonb_array_elements(doc->'periods')p where (p->>'id')::uuid=(e->>'periodId')::uuid)
  or (e->>'roomId' is not null and not exists(select 1 from jsonb_array_elements(doc->'rooms')r where (r->>'id')::uuid=(e->>'roomId')::uuid)) then raise exception using errcode='23514',message='P3_DRAFT_LINE_REFERENCE';end if;
 end loop;
end$$;
create function public.plannix_save_schedule_draft(target_year uuid,target_timeline uuid,draft_id uuid,expected_revision bigint,request_id uuid,document jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare org uuid;d private.plannix_schedule_drafts;q private.plannix_schedule_requests;h text;rev bigint;r jsonb;begin
 org:=private.plannix_edit_lock(target_year,target_timeline);
 if draft_id is null or request_id is null then raise exception using errcode='22023',message='P3_DRAFT_ID';end if;
 h:=encode(sha256(convert_to(jsonb_build_array(target_year,target_timeline,draft_id,expected_revision,document)::text,'UTF8')),'hex');
 select * into q from private.plannix_schedule_requests x where x.organisation_id=org and x.actor_id=auth.uid() and x.request_id=plannix_save_schedule_draft.request_id;
 if found then if q.action<>'draft_save' or q.payload_hash<>h or q.academic_year_id<>target_year then raise exception using errcode='22023',message='P2_REQUEST_ID_REUSED';end if;return q.result;end if;
 select * into d from private.plannix_schedule_drafts where id=draft_id for update;
 if found then
  if d.organisation_id<>org or d.timeline_id<>target_timeline or d.academic_year_id<>target_year then raise exception using errcode='42501',message='P3_DRAFT_SCOPE';end if;
  if expected_revision is null or d.revision<>expected_revision then raise exception using errcode='40001',message='P3_STALE_DRAFT';end if;rev:=d.revision+1;
 else
  if expected_revision is not null then raise exception using errcode='40001',message='P3_STALE_DRAFT';end if;
  insert into private.plannix_schedule_drafts values(draft_id,org,target_year,target_timeline,0,clock_timestamp());rev:=0;
 end if;
 org:=private.plannix_p2_authorize(target_year);
 perform private.plannix_p3_validate(target_timeline,document);
 insert into private.plannix_schedule_draft_revisions(draft_id,timeline_id,organisation_id,revision,document,document_hash,actor_id) values(draft_id,target_timeline,org,rev,document,encode(sha256(convert_to(document::text,'UTF8')),'hex'),auth.uid());
 if rev>0 then update private.plannix_schedule_drafts set revision=rev where id=draft_id;end if;
 r:=jsonb_build_object('action','draft_save','requestId',request_id,'timelineId',target_timeline,'draftId',draft_id,'revision',rev,'documentHash',encode(sha256(convert_to(document::text,'UTF8')),'hex'));
 insert into private.plannix_schedule_requests(organisation_id,actor_id,request_id,academic_year_id,timeline_id,action,payload_hash,result) values(org,auth.uid(),request_id,target_year,target_timeline,'draft_save',h,r);return r;
end$$;
create function public.plannix_read_schedule_draft(target_year uuid,draft_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$declare org uuid;r jsonb;begin
 org:=private.plannix_p2_authorize(target_year);
 select jsonb_build_object('draftId',d.id,'timelineId',d.timeline_id,'academicYearId',d.academic_year_id,'revision',d.revision,'document',v.document,'documentHash',v.document_hash) into r
 from private.plannix_schedule_drafts d join private.plannix_schedule_draft_revisions v on v.draft_id=d.id and v.revision=d.revision where d.id=plannix_read_schedule_draft.draft_id and d.organisation_id=org and d.academic_year_id=target_year;
 if r is null then raise exception using errcode='42501',message='P3_DRAFT_SCOPE';end if;return r;
end$$;
create function private.plannix_p3_context(tid uuid) returns jsonb language sql stable set search_path='' as $$
 select v.document from private.plannix_schedule_draft_previews b join private.plannix_schedule_draft_revisions v on (v.draft_id,v.revision,v.timeline_id,v.organisation_id)=(b.draft_id,b.revision,b.timeline_id,b.organisation_id)
 where b.timeline_id=tid and b.actor_id=auth.uid() and b.context_active and b.context_xid=pg_current_xact_id() limit 1
$$;
create function private.plannix_p3_label(tid uuid,kind text,item uuid) returns text language sql stable set search_path='' as $$
 select case when private.plannix_p3_context(tid) is not null then (select e->>'name' from jsonb_array_elements(private.plannix_p3_context(tid)->case kind when 'class' then 'classes' else 'rooms' end)e where (e->>'id')::uuid=item)
 when kind='class' then (select name from public.plannix_classes where id=item) else (select name from public.plannix_rooms where id=item) end
$$;
-- The review digest includes catalogue metadata and exact revision identity, not only slots/calendar.
create function private.plannix_p3_candidate(target_draft uuid,target_revision bigint) returns jsonb language sql stable set search_path='' as $$
 select r.document||jsonb_build_object('_reviewedDraft',jsonb_build_object('id',r.draft_id,'revision',r.revision,'hash',r.document_hash))
 from private.plannix_schedule_draft_revisions r where r.draft_id=target_draft and r.revision=target_revision
$$;
create function private.plannix_p3_class_allowed(tid uuid,item uuid) returns boolean language plpgsql set search_path='' as $$declare t public.plannix_schedule_timelines;doc jsonb;begin
 select * into t from public.plannix_schedule_timelines where id=tid;doc:=private.plannix_p3_context(tid);
 if doc is null then return exists(select 1 from public.plannix_classes where id=item and organisation_id=t.organisation_id and academic_year_id=t.academic_year_id for share);end if;
 return exists(select 1 from jsonb_array_elements(doc->'classes')e join private.plannix_schedule_draft_identities i on i.id=(e->>'id')::uuid where i.id=item and i.kind='class' and i.organisation_id=t.organisation_id and i.academic_year_id=t.academic_year_id);
end$$;
create function private.plannix_p3_room_allowed(tid uuid,sid uuid,item uuid) returns boolean language plpgsql set search_path='' as $$declare t public.plannix_schedule_timelines;doc jsonb;retained uuid;begin
 select * into t from public.plannix_schedule_timelines where id=tid;doc:=private.plannix_p3_context(tid);
 select prior.room_id into retained from public.plannix_schedule_lines prior join public.plannix_schedule_versions pv on pv.id=prior.version_id where prior.timeline_id=tid and prior.series_id=sid and pv.id=(select id from public.plannix_schedule_versions where timeline_id=tid and sealed order by effective_from desc limit 1);
 if doc is null then return exists(select 1 from public.plannix_rooms where id=item and organisation_id=t.organisation_id and (is_active or id=retained) for share);end if;
 return exists(select 1 from jsonb_array_elements(doc->'rooms')e join private.plannix_schedule_draft_identities i on i.id=(e->>'id')::uuid where i.id=item and i.kind='room' and i.organisation_id=t.organisation_id and ((e->>'active')::boolean or item=retained));
end$$;
-- Only a private transaction-bound context can supply draft catalogue names/identities.
do $$declare s text;p text;begin
 s:=pg_get_functiondef('private.plannix_p1_allocate(uuid,bigint,date,integer,date,jsonb,jsonb,jsonb)'::regprocedure);p:=s;
 p:=replace(p,'not exists(select 1 from public.plannix_classes c where c.id=cls and c.organisation_id=t.organisation_id and c.academic_year_id=t.academic_year_id for share)','not private.plannix_p3_class_allowed(t.id,cls)');
 p:=replace(p,'not exists(select 1 from public.plannix_rooms r where r.id=(e->>''roomId'')::uuid and r.organisation_id=t.organisation_id and (r.is_active or r.id=(select prior.room_id from public.plannix_schedule_lines prior join public.plannix_schedule_versions pv on pv.id=prior.version_id where prior.timeline_id=t.id and prior.series_id=sid and pv.id=(select id from public.plannix_schedule_versions where timeline_id=t.id and sealed order by effective_from desc limit 1))) for share)','not private.plannix_p3_room_allowed(t.id,sid,(e->>''roomId'')::uuid)');
 p:=replace(p,'(select name from public.plannix_classes where id=cls)','private.plannix_p3_label(t.id,''class'',cls)');
 p:=replace(p,'(select name from public.plannix_rooms where id=(e->>''roomId'')::uuid)','private.plannix_p3_label(t.id,''room'',(e->>''roomId'')::uuid)');
 p:=replace(p,'effective_from,cadence,anchor_monday,actor_id) values(t.id,t.organisation_id,effective,cadence,anchor,auth.uid())','effective_from,cadence,anchor_monday,actor_id,source_draft_id,source_draft_revision) values(t.id,t.organisation_id,effective,cadence,anchor,auth.uid(),(select draft_id from private.plannix_schedule_draft_previews where timeline_id=t.id and actor_id=auth.uid() and context_active and context_xid=pg_current_xact_id() limit 1),(select revision from private.plannix_schedule_draft_previews where timeline_id=t.id and actor_id=auth.uid() and context_active and context_xid=pg_current_xact_id() limit 1))');
 if p=s or position('private.plannix_p3_class_allowed' in p)=0 or position('private.plannix_p3_room_allowed' in p)=0 or position('source_draft_id,source_draft_revision) values' in p)=0 then raise exception 'P3 allocator patch mismatch';end if;execute p;
end$$;
-- Retain reviewed P2 implementations privately. There is no authenticated raw-publish bypass.
do $$declare s text;begin
 s:=pg_get_functiondef('public.plannix_preview_schedule(uuid,uuid,uuid,text,bigint,bigint,jsonb)'::regprocedure);
 s:=replace(s,'public.plannix_preview_schedule(','private.plannix_p3_raw_preview(');execute s;
 s:=pg_get_functiondef('public.plannix_commit_schedule(uuid,uuid,uuid,text)'::regprocedure);
 s:=replace(replace(s,'public.plannix_commit_schedule(','private.plannix_p3_raw_commit('),'plannix_commit_schedule.request_id','plannix_p3_raw_commit.request_id');execute s;
end$$;
create function private.plannix_p3_array_diff(old_items jsonb,new_items jsonb,key text default 'id') returns jsonb language sql immutable set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',coalesce(a.e->>key,b.e->>key),'old',a.e,'new',b.e) order by coalesce(a.e->>key,b.e->>key)),'[]'::jsonb)
 from jsonb_array_elements(coalesce(old_items,'[]'))a(e) full join jsonb_array_elements(coalesce(new_items,'[]'))b(e) on a.e->>key=b.e->>key where a.e is distinct from b.e
$$;
create or replace function public.plannix_preview_schedule(target_year uuid,target_timeline uuid,preview_id uuid,action text,expected_revision bigint,expected_selection_revision bigint,candidate jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare org uuid;d private.plannix_schedule_drafts;v private.plannix_schedule_draft_revisions;b private.plannix_schedule_draft_previews;doc jsonb;base jsonb:='{}';c jsonb;diff jsonb;r jsonb;begin
 org:=private.plannix_edit_lock(target_year,target_timeline);
 if exists(select 1 from private.plannix_schedule_previews p where p.id=preview_id and p.organisation_id=org and p.timeline_id=target_timeline and p.actor_id=auth.uid() and (p.expires_at<=clock_timestamp() or p.consumed_by is not null)) then raise exception using errcode='40001',message='P2_STALE_PREVIEW';end if;
 if action='activate' then
  if exists(select 1 from public.plannix_schedule_versions where timeline_id=target_timeline and sealed and source_draft_id is null) then raise exception using errcode='23514',message='P3_UNBOUND_PROTOTYPE_REVIEW_REQUIRED';end if;
  if not private.plannix_edit_keys(candidate,array['cutoverDate']) or not(candidate?'cutoverDate') then raise exception using errcode='22023',message='P3_ACTIVATION_CANDIDATE';end if;
  return private.plannix_p3_raw_preview(target_year,target_timeline,preview_id,action,expected_revision,expected_selection_revision,candidate);
 end if;
 if action is distinct from 'publish' or not private.plannix_edit_keys(candidate,array['draftId','draftRevision']) or not(candidate ?& array['draftId','draftRevision']) or (candidate->>'draftId')::uuid is null or jsonb_typeof(candidate->'draftRevision')<>'number' or (candidate->>'draftRevision') !~ '^[0-9]+$' then raise exception using errcode='22023',message='P3_REVIEWED_DRAFT_REQUIRED';end if;
 select * into d from private.plannix_schedule_drafts where id=(candidate->>'draftId')::uuid and organisation_id=org and academic_year_id=target_year and timeline_id=target_timeline for update;
 if not found then raise exception using errcode='42501',message='P3_DRAFT_SCOPE';end if;
 if d.revision is distinct from (candidate->>'draftRevision')::bigint then raise exception using errcode='40001',message='P3_STALE_DRAFT';end if;
 org:=private.plannix_p2_authorize(target_year);
 if exists(select 1 from public.plannix_schedule_versions where timeline_id=target_timeline and sealed and source_draft_id is null) then raise exception using errcode='23514',message='P3_UNBOUND_PROTOTYPE_REVIEW_REQUIRED';end if;
 select * into strict v from private.plannix_schedule_draft_revisions where draft_id=d.id and revision=d.revision;doc:=v.document;
 if doc->>'effectiveFrom' is null or doc->>'anchorMonday' is null or jsonb_array_length(doc->'periods')=0
  or exists(select 1 from jsonb_array_elements(doc->'periods')e where jsonb_typeof(e->'label')<>'string' or jsonb_typeof(e->'order')<>'number' or jsonb_typeof(e->'startTime')<>'string' or jsonb_typeof(e->'endTime')<>'string')
  or exists(select 1 from jsonb_array_elements(doc->'lines')e where jsonb_typeof(e->'week')<>'number' or jsonb_typeof(e->'day')<>'number') then raise exception using errcode='22023',message='P3_INCOMPLETE_DRAFT';end if;
 c:=private.plannix_p3_candidate(d.id,d.revision);
 select x.document into base from public.plannix_schedule_versions sv join private.plannix_schedule_draft_revisions x on (x.draft_id,x.revision)=(sv.source_draft_id,sv.source_draft_revision) where sv.timeline_id=target_timeline and sv.sealed order by sv.effective_from desc limit 1;
 diff:=jsonb_build_object('closures',private.plannix_p3_array_diff(base->'closures',doc->'closures'),'classes',private.plannix_p3_array_diff(base->'classes',doc->'classes'),'rooms',private.plannix_p3_array_diff(base->'rooms',doc->'rooms'),'periods',private.plannix_p3_array_diff(base->'periods',doc->'periods'),'placements',private.plannix_p3_array_diff(base->'lines',doc->'lines','seriesId'),
 'savedClosureEdits',(select coalesce(jsonb_agg(jsonb_build_object('revision',revision,'changes',private.plannix_p3_array_diff(prior,document->'closures')) order by revision),'[]'::jsonb) from (select revision,document,lag(document->'closures') over(order by revision) prior from private.plannix_schedule_draft_revisions where draft_id=d.id and revision<=d.revision)edits));
 select * into b from private.plannix_schedule_draft_previews dp where dp.preview_id=plannix_preview_schedule.preview_id;
 if found then if b.draft_id<>d.id or b.revision<>d.revision or b.document_hash<>v.document_hash or b.actor_id<>auth.uid() then raise exception using errcode='40001',message='P3_STALE_DRAFT';end if;
  update private.plannix_schedule_draft_previews dp set context_active=true,context_xid=pg_current_xact_id() where dp.preview_id=b.preview_id;
 else
  insert into private.plannix_schedule_draft_previews values(preview_id,d.id,d.revision,target_timeline,org,auth.uid(),v.document_hash,diff,pg_current_xact_id(),true);
 end if;
 r:=private.plannix_p3_raw_preview(target_year,target_timeline,preview_id,action,expected_revision,expected_selection_revision,c);
 update private.plannix_schedule_draft_previews dp set context_active=false where dp.preview_id=plannix_preview_schedule.preview_id;
 return r||jsonb_build_object('draftId',d.id,'draftRevision',d.revision,'documentHash',v.document_hash,'comparison',diff);
end$$;
create or replace function public.plannix_commit_schedule(target_year uuid,preview_id uuid,request_id uuid,candidate_hash text) returns jsonb language plpgsql security definer set search_path='' as $$
declare org uuid;p private.plannix_schedule_previews;b private.plannix_schedule_draft_previews;d private.plannix_schedule_drafts;r jsonb;begin
 org:=private.plannix_p2_authorize(target_year);perform private.plannix_p2_lock(org);org:=private.plannix_p2_authorize(target_year);
 if exists(select 1 from private.plannix_schedule_requests q where q.organisation_id=org and q.actor_id=auth.uid() and q.request_id=plannix_commit_schedule.request_id) then return private.plannix_p3_raw_commit(target_year,preview_id,request_id,candidate_hash);end if;
 select * into p from private.plannix_schedule_previews where id=preview_id and academic_year_id=target_year and organisation_id=org and actor_id=auth.uid();
 if p.action='activate' and exists(select 1 from public.plannix_schedule_versions where timeline_id=p.timeline_id and sealed and source_draft_id is null) then raise exception using errcode='23514',message='P3_UNBOUND_PROTOTYPE_REVIEW_REQUIRED';end if;
 if p.action='publish' then
  perform private.plannix_edit_lock(target_year,p.timeline_id);
  select * into b from private.plannix_schedule_draft_previews dp where dp.preview_id=plannix_commit_schedule.preview_id and actor_id=auth.uid() and organisation_id=org;
  if not found then raise exception using errcode='22023',message='P3_REVIEWED_DRAFT_REQUIRED';end if;
  select * into d from private.plannix_schedule_drafts where id=b.draft_id for update;
  org:=private.plannix_p2_authorize(target_year);
  if d.revision<>b.revision or p.candidate is distinct from private.plannix_p3_candidate(d.id,d.revision) then raise exception using errcode='40001',message='P3_STALE_DRAFT';end if;
  update private.plannix_schedule_draft_previews dp set context_active=true,context_xid=pg_current_xact_id() where dp.preview_id=b.preview_id;
 end if;
 r:=private.plannix_p3_raw_commit(target_year,preview_id,request_id,candidate_hash);
 if p.action='publish' then
  r:=r||jsonb_build_object('draftId',b.draft_id,'draftRevision',b.revision,'documentHash',b.document_hash);
  update private.plannix_schedule_requests q set result=r where q.organisation_id=org and q.actor_id=auth.uid() and q.request_id=plannix_commit_schedule.request_id;
  update private.plannix_schedule_draft_previews dp set context_active=false where dp.preview_id=b.preview_id;
 end if;
 return r;
end$$;
do $$declare f record;begin
 for f in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname like 'plannix_p3_%' loop execute format('revoke all on function %s from public,anon,authenticated,service_role',f.oid::regprocedure);end loop;
 revoke all on function public.plannix_save_schedule_draft(uuid,uuid,uuid,bigint,uuid,jsonb),public.plannix_read_schedule_draft(uuid,uuid) from public,anon,authenticated,service_role;
 grant execute on function public.plannix_save_schedule_draft(uuid,uuid,uuid,bigint,uuid,jsonb),public.plannix_read_schedule_draft(uuid,uuid) to authenticated;
end$$;
commit;
