"""Real RPC rehearsal on an isolated synthetic clone; never accepts a DB URL."""
import subprocess,json,secrets,re,argparse,hashlib
from pathlib import Path
parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--retained-sql',action='store_true');parser.add_argument('--prepare-preview',action='store_true');parser.add_argument('--source-container',required=True);parser.add_argument('--output',required=True,type=Path);args=parser.parse_args()
n=args.source_container;assert re.fullmatch(r'plannix-timetable-p1-[a-f0-9]+',n),'Only labelled synthetic fixture containers are accepted'
db='sunday_planning_'+secrets.token_hex(5)
out=args.output.resolve();out.mkdir(parents=True,exist_ok=True)
c=json.loads(subprocess.check_output(['docker','inspect',n]))[0]
assert c['HostConfig']['NetworkMode']=='none' and c['Config']['Labels'].get('plannix.timetable.p1')=='true'
def sql(query):
 r=subprocess.run(['docker','exec','-i',n,'psql','-XqAt','-U','postgres','-d',db,'-v','ON_ERROR_STOP=1'],input=query,text=True,capture_output=True)
 if r.returncode:(out/'local-synthetic-error.log').write_text(r.stderr);raise RuntimeError('Synthetic SQL failed; see local log')
 return r.stdout
created=False
try:
 subprocess.run(['docker','exec',n,'createdb','-U','postgres','-T','template0',db],check=True,capture_output=True);created=True
 sql('DROP SCHEMA public; CREATE EXTENSION btree_gist WITH SCHEMA pg_catalog;')
 dump=subprocess.run(['docker','exec',n,'pg_dump','--no-owner','--schema=public','--schema=private','--schema=auth','--schema=extensions','--schema=p1_fixture','-U','postgres','-d','postgres'],check=True,capture_output=True).stdout
 dump=re.sub(rb'ALTER DEFAULT PRIVILEGES[^;]+;\n',b'',dump)
 r=subprocess.run(['docker','exec','-i',n,'psql','-Xq','-a','-U','postgres','-d',db,'-v','ON_ERROR_STOP=1'],input=dump,capture_output=True);
 if r.returncode:
  (out/'clone-import-error.log').write_bytes(r.stderr);(out/'clone-import-stdout.log').write_bytes(r.stdout);raise RuntimeError('Synthetic clone import failed; local log saved')
 setup=json.loads(sql("select jsonb_build_object('year',t.academic_year_id,'org',t.organisation_id,'timeline',t.id,'owner',p.user_id,'first',(select min(effective_from) from public.plannix_schedule_versions where timeline_id=t.id and sealed),'end',t.horizon_end) from public.plannix_schedule_timelines t join private.plannix_personal_organisations p on p.organisation_id=t.organisation_id where exists(select 1 from public.plannix_schedule_versions where timeline_id=t.id and sealed) limit 1;"))
 import uuid
 year=str(uuid.uuid4());draft=str(uuid.uuid4());period=str(uuid.uuid4());cls=str(uuid.uuid4());room=str(uuid.uuid4());resource=str(uuid.uuid4());owner=setup['owner'];org=setup['org']
 document={'effectiveFrom':'2026-10-01','anchorMonday':'2026-09-28','cadence':2,'classes':[{'id':cls,'name':'Synthetic Monday class'}],'rooms':[{'id':room,'name':'22','active':True}],'periods':[{'id':period,'label':'Period 1','type':'teaching','number':1,'order':0,'startTime':'09:00','endTime':'10:00','enabled':True,'visible':True}],'lines':[{'seriesId':str(uuid.uuid4()),'classId':cls,'week':0,'day':d,'periodId':period,'roomId':room} for d in range(5)],'closures':[{'id':str(uuid.uuid4()),'start':'2026-10-01','end':'2026-10-02','label':'Saved opening INSET','holidayType':'school','closureType':'closure'}]}
 document['lines'] += [{**l,'seriesId':str(uuid.uuid4()),'week':1} for l in document['lines']]
 doc=json.dumps(document)
 future={**document,'effectiveFrom':'2026-12-02','classes':[{'id':cls,'name':'Synthetic Wednesday class'}],'rooms':[{'id':room,'name':'24','active':True}],'periods':[{**document['periods'][0],'label':'Later period','startTime':'10:00','endTime':'11:00'}]}
 future_doc=json.dumps(future);tuesday_resource=str(uuid.uuid4())
 snapshot=re.search(r'snapshot_sql="""(.*?)"""',Path('scripts/test-timetable-p3-part5-db.py').read_text(),re.S)[1]
 before=json.loads(sql(snapshot))
 sql(Path('supabase/migrations/20261130120000_add_academic_year_date_corrections.sql').read_text())
 after=json.loads(sql(snapshot))
 before_f={f['signature']:f for f in before['routines']};after_f={f['signature']:f for f in after['routines']}
 expected={'private.plannix_schedule_week_code(uuid,date)','private.plannix_schedule_guard()','private.plannix_p2_legacy_row()','private.plannix_p33_week_code(uuid,date,date,jsonb)','plannix_read_lesson_week(uuid,date,uuid)','private.plannix_p35_read_lesson_week(uuid,uuid,date,uuid)'}
 changed={k for k in before_f if before_f[k]['definition']!=after_f[k]['definition']};assert changed==expected,changed
 for k,b in before_f.items():assert {p:v for p,v in b.items() if p!='definition'}=={p:v for p,v in after_f[k].items() if p!='definition'},k
 assert before['policies']==after['policies']
 after_t={t['name']:t for t in after['tables']}
 for t in before['tables']:
  a=after_t[t['name']];assert {k:v for k,v in t.items() if k!='columns'}=={k:v for k,v in a.items() if k!='columns'},t['name']
  cols={c['name']:c for c in a['columns'] or []}
  for col in t['columns'] or []:assert col==cols[col['name']],(t['name'],col['name'])
 (out/'catalog-comparison.json').write_text(json.dumps({'existingBodiesChanged':sorted(changed),'existingRoutineSecurityAndAclUnchanged':True,'existingTableAndColumnPermissionsAndRlsUnchanged':True,'policiesUnchanged':True,'newRoutines':sorted(set(after_f)-set(before_f)),'newTable':'private.plannix_year_date_reviews','newColumn':'public.plannix_schedule_timelines.phase_start'},indent=2))
 (out/'before-catalog.json').write_text(json.dumps(before));(out/'after-catalog.json').write_text(json.dumps(after))
 other_owner=json.loads(sql("select to_jsonb(p.user_id) from private.plannix_personal_organisations p join auth.users u on u.id=p.user_id where p.user_id<>'"+owner+"' and u.email_confirmed_at is not null limit 1;"));assert other_owner
 review=str(uuid.uuid4());request=str(uuid.uuid4());prepared=str(uuid.uuid4());pdraft=str(uuid.uuid4())
 pdoc=json.dumps(document).replace(cls,str(uuid.uuid4()))
 q=f"""BEGIN;
 CREATE OR REPLACE FUNCTION private.plannix_schedule_london_date(instant timestamptz) RETURNS date LANGUAGE sql STABLE SET search_path='' AS $$ SELECT '2026-08-31'::date $$;
 CREATE OR REPLACE FUNCTION private.plannix_p2_london_today() RETURNS date LANGUAGE sql STABLE SET search_path='' AS $$ SELECT '2026-08-31'::date $$;
 INSERT INTO public.plannix_academic_years(id,organisation_id,name,start_date,end_date) VALUES('{year}','{org}','2026/2027','2026-10-01','2027-08-31'),('{prepared}','{org}','Prepared only','2026-10-01','2027-08-31');
 CREATE TEMP TABLE planning_test(k text PRIMARY KEY,v jsonb);GRANT ALL ON planning_test TO authenticated;
 CREATE FUNCTION pg_temp.y() RETURNS uuid LANGUAGE sql AS $$ SELECT '{year}'::uuid $$;
 CREATE FUNCTION pg_temp.t() RETURNS uuid LANGUAGE sql AS $$ SELECT (v->>'timelineId')::uuid FROM planning_test WHERE k='prepare' $$;
 SELECT set_config('request.jwt.claims','{{\"sub\":\"{owner}\",\"role\":\"authenticated\"}}',true);
 SELECT set_config('request.jwt.claim.sub','{owner}',true); SET LOCAL ROLE authenticated;
 INSERT INTO planning_test VALUES('prepare',public.plannix_prepare_schedule(pg_temp.y(),gen_random_uuid()));
 INSERT INTO planning_test VALUES('save',public.plannix_save_schedule_draft(pg_temp.y(),pg_temp.t(),'{draft}',null,gen_random_uuid(),'{doc}'::jsonb));
 INSERT INTO planning_test VALUES('publication_preview',public.plannix_preview_schedule(pg_temp.y(),pg_temp.t(),gen_random_uuid(),'publish',0,null,jsonb_build_object('draftId','{draft}','draftRevision',0)));
 INSERT INTO planning_test SELECT 'publication',public.plannix_commit_schedule(pg_temp.y(),(v->>'previewId')::uuid,gen_random_uuid(),v->>'candidateHash') FROM planning_test WHERE k='publication_preview';
 INSERT INTO planning_test VALUES('before',public.plannix_read_lesson_week(pg_temp.y(),'2026-10-05',pg_temp.t()));
 INSERT INTO planning_test SELECT 'lesson',e FROM planning_test,jsonb_array_elements(v->'lessons')e WHERE k='before' AND e->>'date'='2026-10-05';
 INSERT INTO planning_test SELECT 'content_preview',public.plannix_preview_lesson_edit(pg_temp.y(),pg_temp.t(),gen_random_uuid(),jsonb_build_object('action','content','occurrenceId',v->>'id','expected',v->'expected','expectedTimelineRevision',(SELECT v->'revision' FROM planning_test WHERE k='before'),'expectedSelectionRevision',(SELECT v->'selectionRevision' FROM planning_test WHERE k='before'),'plan',jsonb_build_object('title','October plan','notes','Keep October notes'),'resources',jsonb_build_array(jsonb_build_object('op','add','id','{resource}','url','https://example.test/october','label','Keep link','order',0)))) FROM planning_test WHERE k='lesson';
 INSERT INTO planning_test SELECT 'content_commit',public.plannix_commit_lesson_edit(pg_temp.y(),(v->>'previewId')::uuid,gen_random_uuid(),v->>'candidateHash') FROM planning_test WHERE k='content_preview';
 INSERT INTO planning_test VALUES('later_save',public.plannix_save_schedule_draft(pg_temp.y(),pg_temp.t(),'{draft}',0,gen_random_uuid(),'{future_doc}'::jsonb));
 INSERT INTO planning_test VALUES('later_preview',public.plannix_preview_schedule(pg_temp.y(),pg_temp.t(),gen_random_uuid(),'publish',1,null,jsonb_build_object('draftId','{draft}','draftRevision',1)));
 INSERT INTO planning_test SELECT 'later_publication',public.plannix_commit_schedule(pg_temp.y(),(v->>'previewId')::uuid,gen_random_uuid(),v->>'candidateHash') FROM planning_test WHERE k='later_preview';
 RESET ROLE;UPDATE private.plannix_schedule_release_gate SET ready=true WHERE singleton;SET LOCAL ROLE authenticated;
 INSERT INTO planning_test VALUES('activation_preview',public.plannix_preview_schedule(pg_temp.y(),pg_temp.t(),gen_random_uuid(),'activate',2,null,'{{"cutoverDate":"2026-10-05"}}'::jsonb));
 INSERT INTO planning_test SELECT 'activation',public.plannix_commit_schedule(pg_temp.y(),(v->>'previewId')::uuid,gen_random_uuid(),v->>'candidateHash') FROM planning_test WHERE k='activation_preview';
 RESET ROLE;UPDATE private.plannix_schedule_release_gate SET ready=false WHERE singleton;
 INSERT INTO public.plannix_holidays(academic_year_id,name,start_date,end_date,holiday_type) VALUES('{year}','Saved September INSET','2026-09-04','2026-09-04','school'),('{year}','Saved September holiday','2026-09-14','2026-09-18','school');SET LOCAL ROLE authenticated;
 INSERT INTO planning_test SELECT 'selection_before',to_jsonb(s) FROM public.plannix_schedule_selection s WHERE academic_year_id=pg_temp.y();
 INSERT INTO planning_test VALUES('actions_week',public.plannix_read_lesson_week(pg_temp.y(),'2026-10-05',pg_temp.t()));
 INSERT INTO planning_test SELECT 'cancel_preview',public.plannix_preview_lesson_edit(pg_temp.y(),pg_temp.t(),gen_random_uuid(),jsonb_build_object('action','cancel','occurrenceId',e->>'id','expected',e->'expected','expectedTimelineRevision',v->'revision','expectedSelectionRevision',v->'selectionRevision')) FROM planning_test,jsonb_array_elements(v->'lessons')e WHERE k='actions_week' AND e->>'date'='2026-10-06';
 INSERT INTO planning_test SELECT 'cancel',public.plannix_commit_lesson_edit(pg_temp.y(),(v->>'previewId')::uuid,gen_random_uuid(),v->>'candidateHash') FROM planning_test WHERE k='cancel_preview';
 INSERT INTO planning_test VALUES('move_week',public.plannix_read_lesson_week(pg_temp.y(),'2026-10-05',pg_temp.t()));
 INSERT INTO planning_test SELECT 'move_preview',public.plannix_preview_lesson_edit(pg_temp.y(),pg_temp.t(),gen_random_uuid(),jsonb_build_object('action','move','occurrenceId',e->>'id','expected',e->'expected','expectedTimelineRevision',v->'revision','expectedSelectionRevision',v->'selectionRevision','date','2026-10-06','periodVersionId',e->>'periodVersionId','periodId',e->>'periodId')) FROM planning_test,jsonb_array_elements(v->'lessons')e WHERE k='move_week' AND e->>'date'='2026-10-05';
 INSERT INTO planning_test SELECT 'move',public.plannix_commit_lesson_edit(pg_temp.y(),(v->>'previewId')::uuid,gen_random_uuid(),v->>'candidateHash') FROM planning_test WHERE k='move_preview';
 -- Advance the disposable clock after setup: September is historical and
 -- the selected timetable is already effective when correction is requested.
 RESET ROLE;
 CREATE OR REPLACE FUNCTION private.plannix_schedule_london_date(instant timestamptz) RETURNS date LANGUAGE sql STABLE SET search_path='' AS $$ SELECT '2026-12-01'::date $$;
 CREATE OR REPLACE FUNCTION private.plannix_p2_london_today() RETURNS date LANGUAGE sql STABLE SET search_path='' AS $$ SELECT '2026-12-01'::date $$;
 SET LOCAL ROLE authenticated;
 INSERT INTO planning_test VALUES('planned_before',public.plannix_read_lesson_week(pg_temp.y(),'2026-10-05',pg_temp.t()));
 RESET ROLE;INSERT INTO planning_test SELECT 'phase_before',jsonb_agg(jsonb_build_array(w::date,public.plannix_read_lesson_week(pg_temp.y(),w::date,pg_temp.t())->'weekCode') order by w) FROM generate_series('2026-09-28'::timestamp,'2027-08-31'::timestamp,interval '7 days')w;INSERT INTO planning_test SELECT 'all_before',coalesce(jsonb_agg(to_jsonb(o) order by o.id),'[]') FROM private.plannix_edit_lessons o WHERE timeline_id=pg_temp.t();SET LOCAL ROLE authenticated;
 INSERT INTO planning_test VALUES('review',public.plannix_preview_year_dates(pg_temp.y(),'2026-09-01','2027-08-31','{review}'));
 INSERT INTO planning_test VALUES('still_before',public.plannix_read_lesson_week(pg_temp.y(),'2026-10-05',pg_temp.t()));
 INSERT INTO planning_test VALUES('commit',public.plannix_commit_year_dates(pg_temp.y(),'{review}','{request}'));
 INSERT INTO planning_test VALUES('repeat_receipt',public.plannix_commit_year_dates(pg_temp.y(),'{review}','{request}'));
 RESET ROLE;INSERT INTO planning_test SELECT 'phase_after',jsonb_agg(jsonb_build_array(w::date,public.plannix_read_lesson_week(pg_temp.y(),w::date,pg_temp.t())->'weekCode') order by w) FROM generate_series('2026-09-28'::timestamp,'2027-08-31'::timestamp,interval '7 days')w;INSERT INTO planning_test SELECT 'phase_parity',to_jsonb(bool_and((public.plannix_read_lesson_week(pg_temp.y(),w::date,pg_temp.t())->>'weekCode')::int=private.plannix_schedule_week_code((select id from public.plannix_schedule_versions where timeline_id=pg_temp.t() and sealed order by effective_from limit 1),w::date))) FROM generate_series('2026-08-31'::timestamp,'2027-08-31'::timestamp,interval '7 days')w;INSERT INTO planning_test SELECT 'all_after',coalesce(jsonb_agg(to_jsonb(o) order by o.id),'[]') FROM private.plannix_edit_lessons o WHERE timeline_id=pg_temp.t() AND id IN(select (x->>'id')::uuid from planning_test,jsonb_array_elements(v)x where k='all_before');SET LOCAL ROLE authenticated;
 INSERT INTO planning_test VALUES('status',public.plannix_year_dates_status(pg_temp.y(),'{request}'));
 INSERT INTO planning_test VALUES('after',public.plannix_read_lesson_week(pg_temp.y(),'2026-10-05',pg_temp.t()));
 INSERT INTO planning_test VALUES('september',public.plannix_read_lesson_week(pg_temp.y(),'2026-08-31',pg_temp.t()));
 INSERT INTO planning_test VALUES('end_extension',public.plannix_preview_year_dates(pg_temp.y(),'2026-09-01','2027-09-05',gen_random_uuid()));
 INSERT INTO planning_test VALUES('short',public.plannix_preview_year_dates(pg_temp.y(),'2026-09-01','2026-10-10',gen_random_uuid()));
 SELECT jsonb_build_object('allExistingWeekPhasesUnchanged',(select v from planning_test where k='phase_before')=(select v from planning_test where k='phase_after'),'readerAllocatorPhaseParity',(select v from planning_test where k='phase_parity'),'newLessonsBlank',not exists(select 1 from public.plannix_lesson_plans p join public.plannix_lesson_occurrences o on o.id=p.occurrence_id where o.timeline_id=pg_temp.t() and o.base_date<'2026-10-01'),'fullSavedHolidayRespected',not exists(select 1 from public.plannix_lesson_occurrences where timeline_id=pg_temp.t() and base_date between '2026-09-14' and '2026-09-18'),'allExistingLessonsUnchanged',(select v from planning_test where k='all_before')=(select v from planning_test where k='all_after'),'originalReceiptIdempotent',(select v from planning_test where k='repeat_receipt')=(select v from planning_test where k='commit'),'previewOnly',(select v->'lessons' from planning_test where k='planned_before')=(select v->'lessons' from planning_test where k='still_before'),'preservedLessons',(select v->'lessons' from planning_test where k='planned_before')=(select v->'lessons' from planning_test where k='after'),'phaseBefore',(select v->'weekCode' from planning_test where k='planned_before'),'phaseAfter',(select v->'weekCode' from planning_test where k='after'),'movedNotesAndLinksKept',exists(select 1 from planning_test,jsonb_array_elements(v->'lessons')e where k='after' and e->>'date'='2026-10-06' and e->>'notes'='Keep October notes' and e->'resources'->0->>'url'='https://example.test/october'),'goLiveUnchanged',(select v from planning_test where k='selection_before')=(select to_jsonb(s) from public.plannix_schedule_selection s where academic_year_id=pg_temp.y()),'septemberInsetRespected',not exists(select 1 from public.plannix_lesson_occurrences where timeline_id=pg_temp.t() and base_date='2026-09-04'),'newLessonCount',(select v->'addedLessonCount' from planning_test where k='review'),'septemberCount',(select jsonb_array_length(v->'lessons') from planning_test where k='september'),'shortBlocked',(select v->'blocked' from planning_test where k='short'),'shortAffectedDates',(select jsonb_array_length(v->'affectedDates') from planning_test where k='short'),'earlierUsesFirstFrozenRoomAndTime',(select bool_and(e->>'roomName'='22' and e->>'startTime'='09:00:00') from planning_test,jsonb_array_elements(v->'addedLessons')e where k='review'),'laterExtensionUsesLastFrozenRoomAndTime',(select bool_and(e->>'roomName'='24' and e->>'startTime'='10:00:00') from planning_test,jsonb_array_elements(v->'addedLessons')e where k='end_extension'),'endExtensionCount',(select v->'addedLessonCount' from planning_test where k='end_extension'),'receiptMatches',(select v from planning_test where k='commit')=(select v from planning_test where k='status'));
 
 INSERT INTO planning_test VALUES('prepared',public.plannix_prepare_schedule('{prepared}',gen_random_uuid()));
 INSERT INTO planning_test SELECT 'prepared_save',public.plannix_save_schedule_draft('{prepared}',(v->>'timelineId')::uuid,'{pdraft}',null,gen_random_uuid(),'{pdoc}'::jsonb) FROM planning_test WHERE k='prepared';
 INSERT INTO planning_test VALUES('prepared_review',public.plannix_preview_year_dates('{prepared}','2026-09-01','2027-08-31',gen_random_uuid()));
 INSERT INTO planning_test SELECT 'prepared_commit',public.plannix_commit_year_dates('{prepared}',(v->>'reviewId')::uuid,gen_random_uuid()) FROM planning_test WHERE k='prepared_review';
 INSERT INTO planning_test VALUES('prepared_draft',public.plannix_read_schedule_draft('{prepared}','{pdraft}'));
 INSERT INTO planning_test VALUES('prepared_publication_preview',public.plannix_preview_schedule('{prepared}',(select (v->>'timelineId')::uuid from planning_test where k='prepared'),gen_random_uuid(),'publish',1,null,jsonb_build_object('draftId','{pdraft}','draftRevision',1)));
 INSERT INTO planning_test SELECT 'prepared_publication',public.plannix_commit_schedule('{prepared}',(v->>'previewId')::uuid,gen_random_uuid(),v->>'candidateHash') FROM planning_test WHERE k='prepared_publication_preview';
 INSERT INTO planning_test VALUES('stale_review',public.plannix_preview_year_dates(pg_temp.y(),'2026-08-31','2027-08-31',gen_random_uuid()));
 -- An intervening immutable draft revision makes the old review stale.
 INSERT INTO planning_test VALUES('intervening_draft',public.plannix_save_schedule_draft(pg_temp.y(),pg_temp.t(),'{draft}',2,gen_random_uuid(),public.plannix_read_schedule_draft(pg_temp.y(),'{draft}')->'document'));
 RESET ROLE;
 CREATE FUNCTION pg_temp.expect_error(command text, expected text) RETURNS boolean LANGUAGE plpgsql AS $$begin execute command;return false;exception when others then if sqlstate=expected then return true;else raise;end if;end$$;
 GRANT EXECUTE ON FUNCTION pg_temp.expect_error(text,text) TO authenticated;
 SET LOCAL ROLE authenticated;
 INSERT INTO planning_test SELECT 'stale_denied',to_jsonb(pg_temp.expect_error(format('select public.plannix_commit_year_dates(%L,%L,%L)',pg_temp.y(),v->>'reviewId',gen_random_uuid()),'40001')) FROM planning_test WHERE k='stale_review';
 SELECT set_config('request.jwt.claim.sub','{other_owner}',true);
 SELECT set_config('request.jwt.claims','{{"sub":"{other_owner}","role":"authenticated"}}',true);
 INSERT INTO planning_test VALUES('denied',to_jsonb(pg_temp.expect_error('select public.plannix_preview_year_dates(''{year}'',''2026-09-01'',''2027-08-31'',gen_random_uuid())','42501')));
 SELECT jsonb_build_object('preparedDraftRebased',(select v->'document'->>'effectiveFrom'='2026-09-01' and v->'document'->>'anchorMonday'='2026-08-31' and (v->>'revision')::int=1 from planning_test where k='prepared_draft'),'preparedPublicationSaved',(select v is not null from planning_test where k='prepared_publication'),'staleDenied',(select v from planning_test where k='stale_denied'),'otherOwnerDenied',(select v from planning_test where k='denied'));
 RESET ROLE;ROLLBACK;
 """
 if args.prepare_preview:
  prefix=q[:q.index(" INSERT INTO planning_test VALUES('review'")]
  prefix+=f"INSERT INTO planning_test VALUES('prepared',public.plannix_prepare_schedule('{prepared}',gen_random_uuid())); INSERT INTO planning_test SELECT 'prepared_save',public.plannix_save_schedule_draft('{prepared}',(v->>'timelineId')::uuid,'{pdraft}',null,gen_random_uuid(),'{pdoc}'::jsonb) FROM planning_test WHERE k='prepared'; RESET ROLE;COMMIT;"
  sql(prefix)
  state={'container':n,'database':db,'owner':owner,'organisationId':org,'year':year,'preparedYear':prepared,'timeline':json.loads(sql(f"select to_jsonb(id) from public.plannix_schedule_timelines where academic_year_id='{year}';")),'syntheticOnly':True,'sourceContainerId':c['Id']}
  (out/'preview-state.json').write_text(json.dumps(state,indent=2)+'\n');created=False;print('Prepared a separate synthetic correction preview database.');raise SystemExit(0)
 raw=sql(q);rows=[json.loads(l) for l in raw.splitlines() if l.startswith('{')];checks=next(r for r in rows if 'previewOnly' in r);extra=next(r for r in rows if 'preparedDraftRebased' in r);assert all(checks[k] is True for k in ['allExistingWeekPhasesUnchanged','readerAllocatorPhaseParity','newLessonsBlank','fullSavedHolidayRespected','earlierUsesFirstFrozenRoomAndTime','laterExtensionUsesLastFrozenRoomAndTime']) and checks['allExistingLessonsUnchanged'] and checks['originalReceiptIdempotent'] and checks['previewOnly'] and checks['preservedLessons'] and checks['phaseBefore']==checks['phaseAfter']==0 and checks['newLessonCount']==16 and checks['septemberCount']==3 and checks['movedNotesAndLinksKept'] and checks['goLiveUnchanged'] and checks['septemberInsetRespected'] and checks['shortBlocked'] and checks['shortAffectedDates']>0 and checks['receiptMatches'] and checks['endExtensionCount']==3;assert all(v is True for v in extra.values());result={'passed':True,'checks':checks|extra,'transactionRolledBack':True,'productionAccess':False};
 if args.retained_sql:
  from year_date_regressions import run_regressions
  def sql_result(source):return subprocess.run(['docker','exec','-i',n,'psql','-XqAt','-U','postgres','-d',db,'-v','ON_ERROR_STOP=1'],input=source,text=True,capture_output=True)
  # Rebuild only this disposable clone from committed migrations. The source
  # database is never a target, and its existing synthetic records stay intact.
  assert db.startswith('sunday_planning_') and db!='postgres'
  sql('DROP SCHEMA public CASCADE;DROP SCHEMA private CASCADE;DROP SCHEMA auth CASCADE;DROP EXTENSION IF EXISTS btree_gist CASCADE;CREATE EXTENSION btree_gist WITH SCHEMA extensions;CREATE SCHEMA public;GRANT USAGE ON SCHEMA public TO PUBLIC;')
  auth_schema=subprocess.check_output(['docker','exec',n,'pg_dump','--no-owner','--schema-only','--schema=auth','-U','postgres','-d','postgres']).decode()
  auth_schema=re.sub(r'CREATE TRIGGER[^;]+;', '', auth_schema) # Application triggers are installed by the pinned migrations.
  auth_schema=re.sub(r'ALTER DEFAULT PRIVILEGES[^;]+;', '', auth_schema)
  sql(auth_schema)
  base='62f78bbec0c38cb6fde0407c86425b8c489ef09c'
  assert subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()==base
  committed=subprocess.check_output(['git','ls-tree','-r','--name-only',base,'supabase/migrations'],text=True).splitlines();assert len(committed)==55
  for path in committed:
   data=Path(path).read_bytes();assert data==subprocess.check_output(['git','show',base+':'+path]);sql('BEGIN;'+data.decode()+'\nCOMMIT;')
  sql(Path('supabase/migrations/20261130120000_add_academic_year_date_corrections.sql').read_text())
  suites=run_regressions(Path.cwd(),sql_result,out)
  result['retainedSqlAssertions']=sum(suites.values())
  (out/'retained-sql-results.json').write_text(json.dumps({'passed':True,'suites':suites,'total':sum(suites.values())},indent=2))

finally:
 if created:
  subprocess.run(['docker','exec',n,'dropdb','-U','postgres',db],check=True,capture_output=True)
  assert subprocess.check_output(['docker','exec',n,'psql','-XqAt','-U','postgres','-d','postgres','-c',"select count(*) from pg_database where datname='"+db+"';"],text=True).strip()=='0'

result['disposableDatabaseDropped']=True
(out/'results.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result,indent=2))
