begin;
create table private.plannix_teaching_day_templates (
 organisation_id uuid primary key references public.plannix_organisations(id) on delete cascade,
 revision bigint not null check(revision between 1 and 9007199254740991),
 layout jsonb not null check(jsonb_typeof(layout)='object' and octet_length(layout::text)<=65536),
 saved_at timestamptz not null default clock_timestamp()
);
alter table private.plannix_teaching_day_templates enable row level security;
revoke all on private.plannix_teaching_day_templates from public,anon,authenticated,service_role;

create function private.plannix_validate_teaching_day(doc jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$
declare p jsonb; a jsonb; b jsonb; numbers integer[]:='{}'; n integer; kind text; counts jsonb:='{}'; st time; en time;
begin
 if jsonb_typeof(doc) is distinct from 'object' or octet_length(doc::text)>65536
 or not(doc ?& array['name','cadence','schoolStartTime','teachingPeriodMinutes','periods'])
 or exists(select 1 from jsonb_object_keys(doc) k where k not in ('name','cadence','schoolStartTime','teachingPeriodMinutes','periods'))
 or jsonb_typeof(doc->'name') is distinct from 'string' or length(btrim(doc->>'name')) not between 1 and 200
 or jsonb_typeof(doc->'cadence') is distinct from 'string' or doc->>'cadence' not in ('one-week','two-week')
 or jsonb_typeof(doc->'schoolStartTime') is distinct from 'string' or doc->>'schoolStartTime' !~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9](\.[0-9]+)?)?$'
 or jsonb_typeof(doc->'teachingPeriodMinutes') is distinct from 'number' or doc->>'teachingPeriodMinutes' !~ '^[0-9]+$'
 or jsonb_typeof(doc->'periods') is distinct from 'array' then raise exception using errcode='22023',message='TEACHING_DAY_INVALID';end if;
 if (doc->>'teachingPeriodMinutes')::numeric not between 20 and 120 or jsonb_array_length(doc->'periods') not between 1 and 20 then raise exception using errcode='22023',message='TEACHING_DAY_INVALID';end if;
 for p in select value from jsonb_array_elements(doc->'periods') loop
  if jsonb_typeof(p) is distinct from 'object' or not(p ?& array['type','label','startTime','endTime','enabled','visible'])
  or exists(select 1 from jsonb_object_keys(p) k where k not in ('type','label','startTime','endTime','enabled','visible','periodNumber'))
  or jsonb_typeof(p->'type') is distinct from 'string' or p->>'type' not in ('teaching','registration','break','lunch')
  or jsonb_typeof(p->'label') is distinct from 'string' or length(btrim(p->>'label')) not between 1 and 100
  or jsonb_typeof(p->'enabled') is distinct from 'boolean' or jsonb_typeof(p->'visible') is distinct from 'boolean'
  or jsonb_typeof(p->'startTime') is distinct from 'string' or jsonb_typeof(p->'endTime') is distinct from 'string'
  or p->>'startTime' !~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9](\.[0-9]+)?)?$'
  or p->>'endTime' !~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9](\.[0-9]+)?)?$' then raise exception using errcode='22023',message='TEACHING_DAY_INVALID';end if;
  kind:=p->>'type';st:=(p->>'startTime')::time;en:=(p->>'endTime')::time;
  if ((p->>'enabled')::boolean and en<=st) or en<st then raise exception using errcode='22023',message='TEACHING_DAY_INVALID';end if;
  counts:=jsonb_set(counts,array[kind],to_jsonb(coalesce((counts->>kind)::integer,0)+1));
  if kind='teaching' then
   if jsonb_typeof(p->'periodNumber') is distinct from 'number' or p->>'periodNumber' !~ '^[0-9]+$' or (p->>'periodNumber')::numeric not between 1 and 12 or p->>'enabled'<>'true' or p->>'visible'<>'true' then raise exception using errcode='22023',message='TEACHING_DAY_INVALID';end if;
   n:=(p->>'periodNumber')::integer;if n=any(numbers) then raise exception using errcode='22023',message='TEACHING_DAY_INVALID';end if;numbers:=array_append(numbers,n);
  elsif p ? 'periodNumber' and p->'periodNumber'<>'null'::jsonb then raise exception using errcode='22023',message='TEACHING_DAY_INVALID';end if;
 end loop;
 if cardinality(numbers) not between 1 and 12 or coalesce((counts->>'registration')::integer,0)>1 or coalesce((counts->>'lunch')::integer,0)>1 or coalesce((counts->>'break')::integer,0)>6 then raise exception using errcode='22023',message='TEACHING_DAY_INVALID';end if;
 for a in select value from jsonb_array_elements(doc->'periods') where value->>'type'='teaching' loop
  for b in select value from jsonb_array_elements(doc->'periods') where (value->>'enabled')::boolean loop
   if a is distinct from b and (a->>'startTime')::time<(b->>'endTime')::time and (b->>'startTime')::time<(a->>'endTime')::time then raise exception using errcode='22023',message='TEACHING_DAY_INVALID';end if;
  end loop;
 end loop;
 return doc;
end$$;

create function private.plannix_teaching_day_authorize(org uuid) returns boolean
language plpgsql stable security definer set search_path='' as $$begin
 if auth.uid() is null or not private.plannix_is_confirmed_user() or not private.plannix_is_organisation_admin(org) then raise exception using errcode='42501',message='TEACHING_DAY_SCOPE';end if;
 if exists(select 1 from private.plannix_personal_organisations where organisation_id=org) then
  if not exists(select 1 from private.plannix_personal_organisations where organisation_id=org and user_id=auth.uid()) then raise exception using errcode='42501',message='TEACHING_DAY_SCOPE';end if;return true;
 end if;return false;
end$$;

-- Only canonical period structure is copied. No identity, occupancy, content or closure is copied.
create function private.plannix_teaching_day_from_document(d jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$declare ps jsonb; first_p jsonb;begin
 select coalesce(jsonb_agg(jsonb_build_object('type',coalesce(p->>'type','teaching'),'label',p->>'label','startTime',p->>'startTime','endTime',p->>'endTime','enabled',coalesce(p->'enabled','true'::jsonb),'visible',coalesce(p->'visible','true'::jsonb),'periodNumber',p->'number') order by coalesce((p->>'order')::integer,0)),'[]') into ps from jsonb_array_elements(d->'periods')p;
 select p into first_p from jsonb_array_elements(ps)p where p->>'type'='teaching' order by (p->>'startTime')::time limit 1;
 return private.plannix_validate_teaching_day(jsonb_build_object('name',coalesce(d#>>'{editor,layout,name}','My timetable'),'cadence',case when d->>'cadence'='2' then 'two-week' else 'one-week' end,'schoolStartTime',coalesce(d#>>'{editor,layout,schoolStartTime}',first_p->>'startTime'),'teachingPeriodMinutes',coalesce((d#>>'{editor,layout,periodLengthMinutes}')::integer,(extract(epoch from ((first_p->>'endTime')::time-(first_p->>'startTime')::time))/60)::integer),'periods',ps));
end$$;

create function private.plannix_pick_teaching_day(org uuid) returns jsonb
language plpgsql stable set search_path='' as $$declare candidate record; checked jsonb;begin
 -- Most recently saved valid structure wins; stable ID order breaks ties. No backfill.
 for candidate in
  select 'template'::text source,layout doc,saved_at stamp,organisation_id::text tie from private.plannix_teaching_day_templates where organisation_id=org
  union all
  select 'legacy',jsonb_build_object('name',t.name,'cadence',t.cadence,'schoolStartTime',t.school_start_time,'teachingPeriodMinutes',t.teaching_period_minutes,'periods',(select coalesce(jsonb_agg(jsonb_build_object('type',p.period_type,'label',p.label,'startTime',p.start_time,'endTime',p.end_time,'enabled',p.is_enabled,'visible',p.is_visible,'periodNumber',p.period_number) order by p.sort_order),'[]') from public.plannix_timetable_periods p where p.timetable_id=t.id)),t.updated_at,t.id::text from public.plannix_timetables t where t.organisation_id=org
  union all
  select 'draft',r.document,r.saved_at,d.id::text from private.plannix_schedule_drafts d join private.plannix_schedule_draft_revisions r on r.draft_id=d.id and r.revision=d.revision where d.organisation_id=org
  union all
  select 'published',jsonb_build_object('cadence',v.cadence,'periods',(select coalesce(jsonb_agg(jsonb_build_object('type',p.period_type,'number',p.period_number,'label',p.label,'startTime',p.start_time,'endTime',p.end_time,'enabled',p.is_enabled,'visible',p.is_visible,'order',p.sort_order) order by p.sort_order),'[]') from public.plannix_schedule_periods p where p.version_id=v.id)),v.created_at,v.id::text from public.plannix_schedule_versions v where v.organisation_id=org and v.sealed
  order by stamp desc,tie
 loop
  begin
   checked:=case when candidate.source in ('draft','published') then private.plannix_teaching_day_from_document(candidate.doc) else private.plannix_validate_teaching_day(candidate.doc) end;
   return jsonb_build_object('source',candidate.source,'layout',checked);
  exception when invalid_parameter_value or invalid_text_representation or numeric_value_out_of_range or datetime_field_overflow then continue;end;
 end loop;return null;
end$$;

create function public.plannix_get_teaching_day(target_organisation_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$declare personal boolean; picked jsonb;rev bigint;begin
 personal:=private.plannix_teaching_day_authorize(target_organisation_id);
 if personal then picked:=private.plannix_pick_teaching_day(target_organisation_id);end if;
 select revision into rev from private.plannix_teaching_day_templates where organisation_id=target_organisation_id;
 return jsonb_build_object('organisationId',target_organisation_id,'applicable',personal,'valid',picked is not null,'revision',coalesce(rev,0),'source',picked->>'source','layout',picked->'layout');
end$$;
create function public.plannix_save_teaching_day(target_organisation_id uuid,expected_revision bigint,target_layout jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$declare rev bigint;begin
 if not private.plannix_teaching_day_authorize(target_organisation_id) then raise exception using errcode='42501',message='TEACHING_DAY_PERSONAL_ONLY';end if;
 perform private.plannix_p2_lock(target_organisation_id);
 perform private.plannix_validate_teaching_day(target_layout);
 if expected_revision is null or expected_revision<0 or expected_revision>=9007199254740991 then raise exception using errcode='22023',message='TEACHING_DAY_REVISION';end if;
 select revision into rev from private.plannix_teaching_day_templates where organisation_id=target_organisation_id for update;rev:=coalesce(rev,0);
 if rev<>expected_revision then raise exception using errcode='40001',message='TEACHING_DAY_CHANGED';end if;
 insert into private.plannix_teaching_day_templates values(target_organisation_id,rev+1,target_layout,clock_timestamp()) on conflict(organisation_id) do update set revision=excluded.revision,layout=excluded.layout,saved_at=excluded.saved_at;
 return public.plannix_get_teaching_day(target_organisation_id);
end$$;
revoke all on function public.plannix_get_teaching_day(uuid),public.plannix_save_teaching_day(uuid,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.plannix_get_teaching_day(uuid),public.plannix_save_teaching_day(uuid,bigint,jsonb) to authenticated;

create function private.plannix_require_teaching_day() returns trigger language plpgsql security definer set search_path='' as $$begin
 -- Owner maintenance/restore is unchanged. Authenticated Data API inserts cannot bypass setup.
 if current_setting('role',true)='authenticated' and exists(select 1 from private.plannix_personal_organisations where organisation_id=new.organisation_id) then
  perform private.plannix_teaching_day_authorize(new.organisation_id);perform private.plannix_p2_lock(new.organisation_id);
  if private.plannix_pick_teaching_day(new.organisation_id) is null then raise exception using errcode='22023',message='TEACHING_DAY_REQUIRED';end if;
 end if;return new;
end$$;
create trigger plannix_require_teaching_day before insert on public.plannix_academic_years for each row execute function private.plannix_require_teaching_day();
revoke all on function private.plannix_validate_teaching_day(jsonb),private.plannix_teaching_day_authorize(uuid),private.plannix_teaching_day_from_document(jsonb),private.plannix_pick_teaching_day(uuid),private.plannix_require_teaching_day() from public,anon,authenticated,service_role;

do $patch$ declare source text;patched text;begin
 source:=pg_get_functiondef('public.plannix_save_academic_year(uuid,uuid,text,date,date,jsonb)'::regprocedure);
 patched:=replace(source,'  caller_user_id uuid;','  caller_user_id uuid;'||chr(10)||'  teaching_day jsonb;');
 patched:=replace(patched,E'  if target_academic_year_id is null then\n    insert into public.plannix_academic_years (',E'  if target_academic_year_id is null then\n    teaching_day := public.plannix_get_teaching_day(target_organisation_id);\n    if (teaching_day->>''applicable'')::boolean and not (teaching_day->>''valid'')::boolean then raise exception using errcode=''22023'',message=''TEACHING_DAY_REQUIRED'';end if;\n    insert into public.plannix_academic_years (');
 patched:=replace(patched,'  return saved_academic_year_id;',E'  if target_academic_year_id is null and (teaching_day->>''applicable'')::boolean then\n    perform public.plannix_save_timetable_layout(target_organisation_id,saved_academic_year_id,null,0,teaching_day->''layout'');\n  end if;\n  return saved_academic_year_id;');
 if patched=source or position('teaching_day jsonb' in patched)=0 or position('TEACHING_DAY_REQUIRED' in patched)=0 or position('teaching_day->''layout''' in patched)=0 then raise exception 'Teaching day year RPC patch mismatch';end if;execute patched;
end $patch$;
commit;
