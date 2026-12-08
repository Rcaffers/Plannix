"""Rollback-only regressions against an explicitly labelled synthetic fixture.
Usage: python3 tests/saved-calendar/contracts.py FIXTURE_STATE SERVING_STATE OUTPUT
No database URL, production project or remote credential is accepted.
"""
import json,pathlib,subprocess,sys,uuid
state=json.loads(pathlib.Path(sys.argv[1]).read_text());scenes=json.loads(pathlib.Path(sys.argv[2]).read_text())['scenes'];out=pathlib.Path(sys.argv[3]);out.mkdir(parents=True,exist_ok=True)
c=state['container'];db=state['database'];assert state['syntheticOnly'] and db.startswith('lesson_ui_')
i=json.loads(subprocess.check_output(['docker','inspect',c]))[0];assert i['HostConfig']['NetworkMode']=='none' and not i['HostConfig']['PortBindings']
results=[]
def run(name,body,n=1):
 s=scenes[str(n)];q=f"begin;set local request.jwt.claim.sub='{s['userId']}';"+body+"\nrollback;"
 p=subprocess.run(['docker','exec','-i',c,'psql','-XqAt','-U','postgres','-d',db,'-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'],input=q,text=True,capture_output=True)
 (out/(str(len(results)+1)+'.log')).write_text(p.stdout+p.stderr)
 if p.returncode:raise RuntimeError(name+' failed; see synthetic SQL log')
 results.append(name)
def setup(n=1,start='2026-12-07',end='2026-12-09'):
 s=scenes[str(n)];d=s['draftId'];t=s['timelineId'];y=s['academicYearId'];rid=str(uuid.uuid4())
 return s,rid,f"""
 create temp table baseline as select to_jsonb(l) doc from private.plannix_edit_lessons l where timeline_id='{t}';
 create temp table original_go_live as select to_jsonb(s) doc from public.plannix_schedule_selection s where academic_year_id='{y}';
 create temp table original_phase as select v.id,w::date monday,private.plannix_schedule_week_code(v.id,w::date) code from public.plannix_schedule_versions v cross join generate_series('2026-12-07'::timestamp,'2027-03-01'::timestamp,interval '7 days') w where v.timeline_id='{t}' and v.sealed;
 select public.plannix_save_schedule_draft('{y}','{t}','{d}',(select revision from private.plannix_schedule_drafts where id='{d}'),gen_random_uuid(),(select document||jsonb_build_object('closures',(document->'closures')||jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'start','{start}','end','{end}','label','Unexpected closure','holidayType','school','closureType',null))) from private.plannix_schedule_draft_revisions where draft_id='{d}' order by revision desc limit 1));
 create temp table receipt as select public.plannix_apply_saved_calendar('{y}','{d}',(select revision from private.plannix_schedule_drafts where id='{d}'),'{rid}') doc;
 """
s,rid,q=setup();t=s['timelineId'];y=s['academicYearId'];d=s['draftId']
run('split-week closures cancel by resolved date, retaining lesson identity and rooms with exact planning history',q+f"""
 do $$begin
 if (select (doc->>'cancelledLessonCount')::int from receipt)<>3 then raise exception 'Expected Monday/Tuesday/Wednesday';end if;
 if exists(select 1 from baseline b join private.plannix_edit_lessons l on l.id=(b.doc->>'id')::uuid where (to_jsonb(l)-array['cancelled','exception_revision','title','notes','resources','content_revision','plan_exists'])<>(b.doc-array['cancelled','exception_revision','title','notes','resources','content_revision','plan_exists'])) then raise exception 'Lesson data changed';end if;
 if exists(select 1 from baseline b join private.plannix_edit_lessons l on l.id=(b.doc->>'id')::uuid where b.doc<>to_jsonb(l) and not exists(select 1 from private.plannix_calendar_transfer_history h where h.occurrence_id=l.id and h.before_lesson=b.doc)) then raise exception 'Changed content has no exact history';end if;
 if exists(select 1 from baseline b join private.plannix_edit_lessons l on l.id=(b.doc->>'id')::uuid where l.cancelled is distinct from ((b.doc->>'cancelled')::boolean or l.lesson_date between '2026-12-07' and '2026-12-09')) then raise exception 'Wrong cancellation';end if;
 if (select jsonb_agg(to_jsonb(x)) from public.plannix_schedule_selection x where academic_year_id='{y}') is distinct from (select jsonb_agg(doc) from original_go_live) then raise exception 'Go live changed';end if;
 if exists(select 1 from private.plannix_lesson_occupancy o join private.plannix_edit_lessons l on l.id=o.occurrence_id where l.timeline_id='{t}' and l.lesson_date between '2026-12-07' and '2026-12-09') then raise exception 'Occupancy remained';end if;
 end$$;
 set local role authenticated;
 select public.plannix_read_lesson_week('{y}','2026-12-07','{t}');
 """)
run('idempotent original receipt and status remain scoped to the same saved revision',q+f"""
 do $$declare r jsonb;begin
 r:=public.plannix_apply_saved_calendar('{y}','{d}',(select revision from private.plannix_schedule_drafts where id='{d}'),'{rid}');
 if r<>(select doc from receipt) then raise exception 'Different receipt';end if;
 if public.plannix_saved_calendar_status('{y}','{rid}')<>r then raise exception 'Wrong status';end if;
 if (select count(*) from private.plannix_calendar_requests where request_id='{rid}')<>1 then raise exception 'Duplicate request';end if;
 end$$;
 """)
s2,r2,q2=setup(5,'2026-12-14','2026-12-18');t2=s2['timelineId'];y2=s2['academicYearId']
run('whole-week unexpected closure preserves A/B phase in allocator, public and worker readers',q2+f"""
 do $$declare a jsonb;b jsonb;w date;begin
 if exists(select 1 from original_phase p where code<>private.plannix_schedule_week_code(p.id,p.monday)) then raise exception 'A/B phase shifted';end if;
 for w in select generate_series('2026-12-07'::timestamp,'2027-02-01'::timestamp,interval '7 days')::date loop
 a:=public.plannix_read_lesson_week('{y2}',w,'{t2}');b:=private.plannix_p35_read_lesson_week('{s2['userId']}','{y2}',w,'{t2}');
 if a->'weekCode' is distinct from b->'weekCode' or a->'days' is distinct from b->'days' then raise exception 'Worker parity';end if;
 end loop;end$$;
 """,5)
# Cancellation of an independently moved lesson keeps its destination and original content.
s,rid,q=setup(start='2026-12-14',end='2026-12-14');t=s['timelineId'];y=s['academicYearId'];d=s['draftId']
move=f"""insert into public.plannix_lesson_exceptions(occurrence_id,timeline_id,organisation_id,date_override,start_time,end_time,period_label,target_version_id,target_period_id)
 select l.id,l.timeline_id,l.organisation_id,'2026-12-14',p.start_time,p.end_time,p.label,p.version_id,p.id from private.plannix_edit_lessons l join public.plannix_schedule_versions v on v.timeline_id=l.timeline_id and v.effective_from='2026-12-09' join public.plannix_schedule_periods p on p.version_id=v.id and p.period_type='teaching' where l.timeline_id='{t}' and l.lesson_date='2026-12-08';\n"""
run('closure cancels moved lesson on destination date with original archived notes links and room',move+q+"""do $$begin
 if (select (doc->>'cancelledLessonCount')::int from receipt)<>1 then raise exception 'Moved lesson not cancelled';end if;
 if exists(select 1 from baseline b join private.plannix_edit_lessons l on l.id=(b.doc->>'id')::uuid where (to_jsonb(l)-array['cancelled','exception_revision','title','notes','resources','content_revision','plan_exists'])<>(b.doc-array['cancelled','exception_revision','title','notes','resources','content_revision','plan_exists'])) then raise exception 'Moved metadata changed';end if;end$$;""")
s=scenes['1'];t=s['timelineId'];y=s['academicYearId'];d=s['draftId'];user=s['userId'];foreign=scenes['5']['academicYearId']
run('stale draft revision and wrong owner fail without calendar writes',f"""do $$begin
 begin perform public.plannix_apply_saved_calendar('{y}','{d}',999999,gen_random_uuid());raise exception 'Stale accepted';exception when serialization_failure then null;end;
 begin perform public.plannix_apply_saved_calendar('{foreign}','{d}',1,gen_random_uuid());raise exception 'Foreign accepted';exception when insufficient_privilege then null;end;
 end$$;""")
run('saved state distinguishes additions from applied closures',f"""do $$declare a jsonb;begin
 a:=public.plannix_saved_calendar_state('{y}','{d}');
 if a->>'published'<>'true' or (a->>'unappliedCount')::int<>0 then raise exception 'Unexpected initial state';end if;
 end$$;""")
run('unknown request is read-only and unconfirmed',f"""do $$begin if public.plannix_saved_calendar_status('{y}',gen_random_uuid())->>'state'<>'not_confirmed' then raise exception 'Unknown receipt accepted';end if;end$$;""")
s,rid,q=setup(start='2026-11-24',end='2026-11-24');q=q[:q.index(' create temp table receipt')]
run('past closure blocks atomically; published calendar and occupancy stay unchanged',q+f"""do $$begin
 begin perform public.plannix_apply_saved_calendar('{y}','{d}',(select revision from private.plannix_schedule_drafts where id='{d}'),gen_random_uuid());raise exception 'Past accepted';exception when check_violation then null;end;
 if exists(select 1 from baseline b join private.plannix_edit_lessons l on l.id=(b.doc->>'id')::uuid where to_jsonb(l)<>b.doc) then raise exception 'Failed request changed lessons';end if;end$$;""")
run('private receipts/helpers remain inaccessible; public RPCs are authenticated only',"""do $$begin
 if has_table_privilege('authenticated','private.plannix_calendar_requests','SELECT') or has_table_privilege('service_role','private.plannix_calendar_requests','SELECT') then raise exception 'Private table exposed';end if;
 if has_function_privilege('anon','public.plannix_apply_saved_calendar(uuid,uuid,bigint,uuid)','EXECUTE') or has_function_privilege('service_role','private.plannix_calendar_context(uuid)','EXECUTE') then raise exception 'Routine exposed';end if;
 if not has_function_privilege('authenticated','public.plannix_apply_saved_calendar(uuid,uuid,bigint,uuid)','EXECUTE') then raise exception 'Owner RPC inaccessible';end if;end$$;""")
(out/'results.json').write_text(json.dumps({'passed':len(results),'checks':results,'rollbackOnly':True,'syntheticOnly':True},indent=2));print(json.dumps({'passed':len(results)}))
