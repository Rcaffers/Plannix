begin;
-- Editor preferences are revisioned with the draft. Publication still derives
-- concrete periods/lines/closures from that same document, not live catalogues.
create function private.plannix_p33_validate_editor(doc jsonb) returns void language plpgsql set search_path='' as $$
declare e jsonb:=doc->'editor';p jsonb;l jsonb;k text;begin
 if not(doc?'editor') then return;end if;
 if jsonb_typeof(e)<>'object' or not private.plannix_edit_keys(e,array['layout','classes']) or not(e ?& array['layout','classes']) or octet_length(e::text)>65536 then raise exception using errcode='22023',message='P33_EDITOR_PREFERENCES';end if;
 l:=e->'layout';
 if jsonb_typeof(l)<>'object' or not private.plannix_edit_keys(l,array['name','cycle','periodsPerDay','periodLengthMinutes','schoolStartTime','registration','breaks','lunch','showBreaksInTimetable','showLunchInTimetable']) or not(l ?& array['name','cycle','periodsPerDay','periodLengthMinutes','schoolStartTime','registration','breaks','lunch','showBreaksInTimetable','showLunchInTimetable']) or jsonb_typeof(l->'name')<>'string' or length(btrim(l->>'name')) not between 1 and 200 or l->>'cycle' not in ('one-week','two-week') or ((l->>'cycle'='two-week') is distinct from ((doc->>'cadence')::int=2)) then raise exception using errcode='22023',message='P33_EDITOR_LAYOUT';end if;
 foreach k in array array['periodsPerDay','periodLengthMinutes'] loop
  if jsonb_typeof(l->k)<>'number' or l->>k !~ '^[0-9]+$' then raise exception using errcode='22023',message='P33_EDITOR_LAYOUT';end if;
 end loop;
 if (l->>'periodsPerDay')::int not between 1 and 12 or (l->>'periodLengthMinutes')::int not between 20 and 120 or jsonb_typeof(l->'schoolStartTime')<>'string' or l->>'schoolStartTime' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or jsonb_typeof(l->'showBreaksInTimetable')<>'boolean' or jsonb_typeof(l->'showLunchInTimetable')<>'boolean' or jsonb_typeof(l->'breaks')<>'array' or jsonb_array_length(l->'breaks')>6 then raise exception using errcode='22023',message='P33_EDITOR_LAYOUT';end if;
 for p in select value from jsonb_array_elements(l->'breaks') union all select l->'registration' union all select l->'lunch' loop
  if jsonb_typeof(p)<>'object' or not private.plannix_edit_keys(p,array['enabled','startTime','lengthMinutes']) or not(p ?& array['startTime','lengthMinutes']) or jsonb_typeof(p->'startTime')<>'string' or p->>'startTime' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or jsonb_typeof(p->'lengthMinutes')<>'number' or p->>'lengthMinutes' !~ '^[0-9]+$' or (p->>'lengthMinutes')::int not between 0 and 180 or (p?'enabled' and jsonb_typeof(p->'enabled')<>'boolean') then raise exception using errcode='22023',message='P33_EDITOR_BLOCK';end if;
 end loop;
 if jsonb_typeof(e->'classes')<>'array' or jsonb_array_length(e->'classes')>120 then raise exception using errcode='22023',message='P33_EDITOR_CLASSES';end if;
 if exists(select 1 from jsonb_array_elements(e->'classes') c group by (c->>'id')::uuid having count(*)>1) then raise exception using errcode='22023',message='P33_EDITOR_CLASSES';end if;
 for p in select value from jsonb_array_elements(e->'classes') loop
  if not private.plannix_edit_keys(p,array['id','frequency','defaultRoomId']) or not(p ?& array['id','frequency','defaultRoomId']) or not exists(select 1 from jsonb_array_elements(doc->'classes') c where (c->>'id')::uuid=(p->>'id')::uuid) or jsonb_typeof(p->'frequency')<>'number' or p->>'frequency' !~ '^[0-9]+$' or (p->>'frequency')::int not between 1 and 50 or (p->>'defaultRoomId' is not null and not exists(select 1 from jsonb_array_elements(doc->'rooms') r where (r->>'id')::uuid=(p->>'defaultRoomId')::uuid)) then raise exception using errcode='22023',message='P33_EDITOR_CLASSES';end if;
 end loop;
end$$;
revoke all on function private.plannix_p33_validate_editor(jsonb) from public,anon,authenticated,service_role;
do $patch$declare s text;p text;begin
 s:=pg_get_functiondef('private.plannix_p3_validate(uuid,jsonb)'::regprocedure);
 p:=replace(s,$old$if not private.plannix_edit_keys(doc,array['effectiveFrom','cadence','anchorMonday','periods','lines','closures','classes','rooms'])$old$,$new$perform private.plannix_p33_validate_editor(doc); if not private.plannix_edit_keys(doc,array['effectiveFrom','cadence','anchorMonday','periods','lines','closures','classes','rooms','editor'])$new$);
 if p=s then raise exception 'P33 editor validation patch mismatch';end if;execute p;
end$patch$;
commit;
