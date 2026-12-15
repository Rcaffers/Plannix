begin;
-- An export is a scoped, immutable baseline, not a writable timetable copy.
create table private.plannix_title_files (
 id uuid primary key, organisation_id uuid not null references public.plannix_organisations(id) on delete cascade,
 academic_year_id uuid not null, actor_id uuid not null, class_id uuid not null,
 snapshot jsonb not null, expires_at timestamptz not null default clock_timestamp()+interval '30 days', consumed_by uuid,
 foreign key(academic_year_id,organisation_id) references public.plannix_academic_years(id,organisation_id) on delete cascade
);
create table private.plannix_title_imports (
 id uuid primary key, file_id uuid not null references private.plannix_title_files(id) on delete cascade,
 organisation_id uuid not null, academic_year_id uuid not null, actor_id uuid not null,
 request_id uuid not null, candidate_hash text not null, changes jsonb not null, review jsonb not null,
 expires_at timestamptz not null default clock_timestamp()+interval '15 minutes', result jsonb,
 unique(organisation_id,actor_id,request_id)
);
alter table private.plannix_title_files enable row level security;
alter table private.plannix_title_imports enable row level security;
revoke all on private.plannix_title_files,private.plannix_title_imports from public,anon,authenticated,service_role;

create function private.plannix_title_snapshot(yr uuid,cid uuid) returns jsonb
 language plpgsql set search_path='' as $$
declare org uuid;y public.plannix_academic_years;m date;doc jsonb;first_doc jsonb;l jsonb;d jsonb;idx integer;out_rows jsonb:='[]';begin
 org:=private.plannix_p2_authorize(yr);
 select * into strict y from public.plannix_academic_years where id=yr and organisation_id=org;
 if cid is null or y.end_date-y.start_date>413 then raise exception using errcode='22023',message='TITLE_CSV_YEAR_OR_CLASS';end if;
 m:=y.start_date-(extract(isodow from y.start_date)::integer-1);
 first_doc:=public.plannix_read_lesson_week(yr,m);
 if first_doc->>'state' is distinct from 'ready' or first_doc->>'complete' is distinct from 'true' or first_doc->>'organisationId' is distinct from org::text then
  raise exception using errcode='23514',message='TITLE_CSV_DATED_REQUIRED';end if;
 perform private.plannix_edit_lock(yr,(first_doc->>'timelineId')::uuid);
 while m<=y.end_date loop
  doc:=public.plannix_read_lesson_week(yr,m);
  if doc->>'state' is distinct from 'ready' or doc->>'complete' is distinct from 'true'
   or doc->>'academicYearId' is distinct from yr::text or doc->>'organisationId' is distinct from org::text
   or doc->>'weekStartDate' is distinct from m::text
   or doc->'timelineId' is distinct from first_doc->'timelineId' or doc->'revision' is distinct from first_doc->'revision'
   or doc->'selectionRevision' is distinct from first_doc->'selectionRevision' then
   raise exception using errcode='40001',message='TITLE_CSV_SOURCE_CHANGED';end if;
  for l in select value from jsonb_array_elements(doc->'lessons') loop
   if l->>'classId'=cid::text and l->>'cancelled'='false' and (l->>'date')::date between y.start_date and y.end_date then
    select value into d from jsonb_array_elements(doc->'days') where value->>'date'=l->>'date';
    if d is null or d->>'closed' is distinct from 'false' or jsonb_typeof(l->'expected') is distinct from 'object'
     or jsonb_typeof(l->'title') is distinct from 'string' or jsonb_typeof(l->'notes') is distinct from 'string' or jsonb_typeof(l->'resources') is distinct from 'array' then
     raise exception using errcode='55000',message='TITLE_CSV_INCOMPLETE';end if;
    select n into idx from (select p->>'id' id,row_number() over(order by (p->>'order')::integer,p->>'id')::integer n
      from jsonb_array_elements(d->'periods') p where p->>'type'='teaching') ordered where id=l->>'periodId';
    if idx is null then raise exception using errcode='55000',message='TITLE_CSV_INCOMPLETE_PERIOD';end if;
    out_rows:=out_rows||jsonb_build_array(jsonb_build_object('lessonId',l->'id','raw',l,'cells',jsonb_build_array(
      to_char((l->>'date')::date,'DD/MM/YYYY'),'Period '||idx,l->>'className',l->>'title',l->>'notes','Lesson')));
   end if;
  end loop;
  if jsonb_array_length(out_rows)>2000 or octet_length(out_rows::text)>8388608 then raise exception using errcode='22023',message='TITLE_CSV_TOO_LARGE';end if;
  m:=m+7;
 end loop;
 if jsonb_array_length(out_rows)=0 then raise exception using errcode='23514',message='TITLE_CSV_NO_ACTIVE_LESSONS';end if;
 select jsonb_agg(r order by r#>>'{raw,date}',r#>>'{raw,startTime}',r->>'lessonId') into out_rows from jsonb_array_elements(out_rows)r;
 return jsonb_build_object('academicYearId',yr,'classId',cid,'timelineId',first_doc->'timelineId',
  'timelineRevision',first_doc->'revision','selectionRevision',first_doc->'selectionRevision',
  'startDate',y.start_date,'endDate',y.end_date,'rows',out_rows);
end$$;
revoke all on function private.plannix_title_snapshot(uuid,uuid) from public,anon,authenticated,service_role;

create function public.plannix_download_lesson_titles(target_year uuid,target_class uuid,download_id uuid) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare org uuid;f private.plannix_title_files;s jsonb;begin
 org:=private.plannix_p2_authorize(target_year);perform private.plannix_p2_lock(org);
 if download_id is null or target_class is null then raise exception using errcode='22023',message='TITLE_CSV_ID_REQUIRED';end if;
 select * into f from private.plannix_title_files where id=download_id;
 if found then
  if f.actor_id<>auth.uid() or f.organisation_id<>org or f.academic_year_id<>target_year or f.class_id<>target_class or f.expires_at<clock_timestamp() or f.consumed_by is not null then
   raise exception using errcode='42501',message='TITLE_CSV_FILE_SCOPE';end if;
 else
  s:=private.plannix_title_snapshot(target_year,target_class);
  insert into private.plannix_title_files(id,organisation_id,academic_year_id,actor_id,class_id,snapshot)
   values(download_id,org,target_year,auth.uid(),target_class,s) returning * into f;
 end if;
 return jsonb_build_object('contractVersion',1,'downloadId',f.id,'academicYearId',f.academic_year_id,'classId',f.class_id,
  'timelineId',f.snapshot->'timelineId','startDate',f.snapshot->'startDate','endDate',f.snapshot->'endDate',
  'expiresAt',f.expires_at,'rows',(select jsonb_agg(jsonb_build_object('lessonId',r->'lessonId','downloadId',f.id,'cells',r->'cells') order by n)
   from jsonb_array_elements(f.snapshot->'rows') with ordinality x(r,n)));
end$$;

create function public.plannix_preview_lesson_titles(target_year uuid,download_id uuid,preview_id uuid,request_id uuid,uploaded_rows jsonb) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare org uuid;f private.plannix_title_files;p private.plannix_title_imports;r jsonb;b jsonb;t text;changes jsonb:='[]';review jsonb;h text;blanks integer:=0;begin
 org:=private.plannix_p2_authorize(target_year);perform private.plannix_p2_lock(org);
 select * into f from private.plannix_title_files where id=download_id and organisation_id=org and academic_year_id=target_year and actor_id=auth.uid() for update;
 if not found then raise exception using errcode='42501',message='TITLE_CSV_FILE_SCOPE';end if;
 if f.expires_at<clock_timestamp() or f.consumed_by is not null then raise exception using errcode='40001',message='TITLE_CSV_FILE_EXPIRED_OR_USED';end if;
 if preview_id is null or request_id is null or jsonb_typeof(uploaded_rows) is distinct from 'array'
  or jsonb_array_length(uploaded_rows)<>jsonb_array_length(f.snapshot->'rows') or octet_length(uploaded_rows::text)>12582912 then
  raise exception using errcode='22023',message='TITLE_CSV_ROWS';end if;
 if (select count(distinct value->>'lessonId') from jsonb_array_elements(uploaded_rows))<>jsonb_array_length(uploaded_rows) then
  raise exception using errcode='22023',message='TITLE_CSV_DUPLICATE_OR_MISSING';end if;
 for r in select value from jsonb_array_elements(uploaded_rows) loop
  if not private.plannix_edit_keys(r,array['lessonId','downloadId','cells']) or r->>'downloadId' is distinct from download_id::text
   or jsonb_typeof(r->'cells') is distinct from 'array' or jsonb_array_length(r->'cells')<>6
   or exists(select 1 from jsonb_array_elements(r->'cells')c where jsonb_typeof(c)<>'string') then
   raise exception using errcode='22023',message='TITLE_CSV_ROW_FIELDS';end if;
  select value into b from jsonb_array_elements(f.snapshot->'rows') where value->>'lessonId'=r->>'lessonId';
  if b is null or (r->'cells')-3 is distinct from (b->'cells')-3 then raise exception using errcode='22023',message='TITLE_CSV_IDENTITY_CHANGED';end if;
  t:=r#>>'{cells,3}';
  if char_length(t)>200 then raise exception using errcode='22023',message='TITLE_CSV_TITLE_TOO_LONG';end if;
  if not private.plannix_edit_text_populated(t) then blanks:=blanks+1;t:=b#>>'{cells,3}';end if;
  if t is distinct from b#>>'{cells,3}' then changes:=changes||jsonb_build_array(jsonb_build_object('lessonId',r->'lessonId','title',t));end if;
 end loop;
 -- Compare the whole exported class, not just changed rows: moves, cancellation,
 -- new publications and planning/link edits all require a new download.
 if private.plannix_title_snapshot(target_year,f.class_id) is distinct from f.snapshot then raise exception using errcode='40001',message='TITLE_CSV_STALE_DOWNLOAD';end if;
 select coalesce(jsonb_agg(c order by baseline#>>'{raw,date}',baseline#>>'{raw,startTime}',c->>'lessonId'),'[]') into changes
  from jsonb_array_elements(changes)c join jsonb_array_elements(f.snapshot->'rows')baseline on c->>'lessonId'=baseline->>'lessonId';
 h:=encode(sha256(convert_to(jsonb_build_array(download_id,preview_id,request_id,changes,f.snapshot)::text,'UTF8')),'hex');
 review:=jsonb_build_object('contractVersion',1,'previewId',preview_id,'requestId',request_id,'candidateHash',h,'downloadId',download_id,
  'academicYearId',target_year,'classId',f.class_id,'timelineId',f.snapshot->'timelineId','unchangedCount',jsonb_array_length(uploaded_rows)-jsonb_array_length(changes),'blankPreservedCount',blanks,
  'changes',(select coalesce(jsonb_agg(jsonb_build_object('lessonId',c->'lessonId','date',baseline#>>'{raw,date}','className',baseline#>>'{raw,className}',
    'before',baseline#>>'{cells,3}','after',c->>'title') order by n),'[]') from jsonb_array_elements(changes) with ordinality x(c,n)
    join jsonb_array_elements(f.snapshot->'rows')baseline on baseline->>'lessonId'=c->>'lessonId'));
 select * into p from private.plannix_title_imports where id=preview_id;
 if found then
  if p.actor_id<>auth.uid() or p.organisation_id<>org or p.candidate_hash<>h or p.result is not null or p.expires_at<clock_timestamp() then raise exception using errcode='40001',message='TITLE_CSV_PREVIEW_CHANGED';end if;
 else
  insert into private.plannix_title_imports(id,file_id,organisation_id,academic_year_id,actor_id,request_id,candidate_hash,changes,review)
   values(preview_id,download_id,org,target_year,auth.uid(),request_id,h,changes,review);
 end if;
 return review;
end$$;

create function public.plannix_commit_lesson_titles(target_year uuid,preview_id uuid,request_id uuid,candidate_hash text) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare org uuid;p private.plannix_title_imports;f private.plannix_title_files;c jsonb;b jsonb;v jsonb;pid uuid;receipt jsonb;begin
 org:=private.plannix_p2_authorize(target_year);perform private.plannix_p2_lock(org);
 select * into p from private.plannix_title_imports where id=preview_id and organisation_id=org and academic_year_id=target_year and actor_id=auth.uid() for update;
 if not found then raise exception using errcode='42501',message='TITLE_CSV_PREVIEW_SCOPE';end if;
 if p.request_id is distinct from request_id or p.candidate_hash is distinct from candidate_hash then raise exception using errcode='22023',message='TITLE_CSV_REQUEST_CHANGED';end if;
 if p.result is not null then return p.result;end if;
 select * into strict f from private.plannix_title_files where id=p.file_id for update;
 if p.expires_at<clock_timestamp() or f.expires_at<clock_timestamp() or f.consumed_by is not null then raise exception using errcode='40001',message='TITLE_CSV_PREVIEW_EXPIRED_OR_USED';end if;
 if private.plannix_title_snapshot(target_year,f.class_id) is distinct from f.snapshot then raise exception using errcode='40001',message='TITLE_CSV_STALE_DOWNLOAD';end if;
 for c in select value from jsonb_array_elements(p.changes) loop
  select value into strict b from jsonb_array_elements(f.snapshot->'rows') where value->>'lessonId'=c->>'lessonId';
  pid:=gen_random_uuid();
  v:=public.plannix_preview_lesson_edit(target_year,(f.snapshot->>'timelineId')::uuid,pid,jsonb_build_object(
   'action','content','occurrenceId',c->'lessonId','expected',b#>'{raw,expected}',
   'expectedTimelineRevision',f.snapshot->'timelineRevision','expectedSelectionRevision',f.snapshot->'selectionRevision',
   'plan',jsonb_build_object('title',c->>'title','notes',b#>>'{raw,notes}')));
  perform public.plannix_commit_lesson_edit(target_year,pid,gen_random_uuid(),v->>'candidateHash');
 end loop;
 receipt:=jsonb_build_object('requestId',request_id,'previewId',preview_id,'candidateHash',candidate_hash,'action','lesson_title_import',
  'downloadId',f.id,'academicYearId',target_year,'classId',f.class_id,'timelineId',f.snapshot->'timelineId','changedCount',jsonb_array_length(p.changes));
 update private.plannix_title_imports set result=receipt where id=p.id;
 update private.plannix_title_files set consumed_by=request_id where id=f.id;
 return receipt;
end$$;

create function public.plannix_lesson_titles_status(target_year uuid,preview_id uuid,request_id uuid,candidate_hash text) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare org uuid;p private.plannix_title_imports;begin
 org:=private.plannix_p2_authorize(target_year);
 select * into p from private.plannix_title_imports where id=preview_id and organisation_id=org and academic_year_id=target_year and actor_id=auth.uid();
 if not found then raise exception using errcode='42501',message='TITLE_CSV_PREVIEW_SCOPE';end if;
 if p.request_id is distinct from request_id or p.candidate_hash is distinct from candidate_hash then raise exception using errcode='22023',message='TITLE_CSV_REQUEST_CHANGED';end if;
 return case when p.result is null then jsonb_build_object('state','not_confirmed') else jsonb_build_object('state','committed','result',p.result) end;
end$$;
revoke all on function public.plannix_download_lesson_titles(uuid,uuid,uuid),public.plannix_preview_lesson_titles(uuid,uuid,uuid,uuid,jsonb),
 public.plannix_commit_lesson_titles(uuid,uuid,uuid,text),public.plannix_lesson_titles_status(uuid,uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.plannix_download_lesson_titles(uuid,uuid,uuid),public.plannix_preview_lesson_titles(uuid,uuid,uuid,uuid,jsonb),
 public.plannix_commit_lesson_titles(uuid,uuid,uuid,text),public.plannix_lesson_titles_status(uuid,uuid,uuid,text) to authenticated;
commit;
