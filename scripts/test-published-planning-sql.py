"""Real RPC rehearsal on an isolated synthetic clone; never accepts a DB URL."""
import subprocess,json,secrets,re,argparse
from pathlib import Path
parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--source-container',required=True);parser.add_argument('--output',required=True,type=Path);args=parser.parse_args()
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
 document={'effectiveFrom':'2026-11-30','anchorMonday':'2026-11-30','cadence':1,'classes':[{'id':cls,'name':'Synthetic Monday class'}],'rooms':[{'id':room,'name':'22','active':True}],'periods':[{'id':period,'label':'Period 1','type':'teaching','number':1,'order':0,'startTime':'09:00','endTime':'10:00','enabled':True,'visible':True}],'lines':[{'seriesId':str(uuid.uuid4()),'classId':cls,'week':0,'day':d,'periodId':period,'roomId':room} for d in range(5)],'closures':[]}
 doc=json.dumps(document)
 future={**document,'effectiveFrom':'2026-12-02','classes':[{'id':cls,'name':'Synthetic Wednesday class'}],'rooms':[{'id':room,'name':'24','active':True}],'periods':[{**document['periods'][0],'label':'Later period','startTime':'10:00','endTime':'11:00'}]}
 future_doc=json.dumps(future);tuesday_resource=str(uuid.uuid4())
 q=f"""BEGIN;
 CREATE OR REPLACE FUNCTION private.plannix_schedule_london_date(instant timestamptz) RETURNS date LANGUAGE sql STABLE SET search_path='' AS $$ SELECT '2026-11-29'::date $$;
 CREATE OR REPLACE FUNCTION private.plannix_p2_london_today() RETURNS date LANGUAGE sql STABLE SET search_path='' AS $$ SELECT '2026-11-29'::date $$;
 INSERT INTO public.plannix_academic_years(id,organisation_id,name,start_date,end_date) VALUES('{year}','{org}','Synthetic Sunday planning','2026-11-30','2027-08-31');
 CREATE TEMP TABLE planning_test(k text PRIMARY KEY,v jsonb);GRANT ALL ON planning_test TO authenticated;
 CREATE FUNCTION pg_temp.y() RETURNS uuid LANGUAGE sql AS $$ SELECT '{year}'::uuid $$;
 CREATE FUNCTION pg_temp.t() RETURNS uuid LANGUAGE sql AS $$ SELECT (v->>'timelineId')::uuid FROM planning_test WHERE k='prepare' $$;
 SELECT set_config('request.jwt.claims','{{\"sub\":\"{owner}\",\"role\":\"authenticated\"}}',true);
 SELECT set_config('request.jwt.claim.sub','{owner}',true); SET LOCAL ROLE authenticated;
 INSERT INTO planning_test VALUES('prepare',public.plannix_prepare_schedule(pg_temp.y(),gen_random_uuid()));
 INSERT INTO planning_test VALUES('save',public.plannix_save_schedule_draft(pg_temp.y(),pg_temp.t(),'{draft}',null,gen_random_uuid(),'{doc}'::jsonb));
 INSERT INTO planning_test VALUES('publication_preview',public.plannix_preview_schedule(pg_temp.y(),pg_temp.t(),gen_random_uuid(),'publish',0,null,jsonb_build_object('draftId','{draft}','draftRevision',0)));
 INSERT INTO planning_test SELECT 'publication',public.plannix_commit_schedule(pg_temp.y(),(v->>'previewId')::uuid,gen_random_uuid(),v->>'candidateHash') FROM planning_test WHERE k='publication_preview';
 -- Synthetic activation prerequisite, confined to this rolled-back clone.
 INSERT INTO planning_test VALUES('first_published_week',public.plannix_read_lesson_week(pg_temp.y(),'2026-11-30',pg_temp.t()));
 INSERT INTO planning_test SELECT 'tuesday_before',e FROM planning_test,jsonb_array_elements(v->'lessons')e WHERE k='first_published_week' AND e->>'date'='2026-12-01';
 INSERT INTO planning_test SELECT 'tuesday_preview',public.plannix_preview_lesson_edit(pg_temp.y(),pg_temp.t(),gen_random_uuid(),jsonb_build_object('action','content','occurrenceId',v->>'id','expected',v->'expected','expectedTimelineRevision',(SELECT v->'revision' FROM planning_test WHERE k='first_published_week'),'expectedSelectionRevision',(SELECT v->'selectionRevision' FROM planning_test WHERE k='first_published_week'),'plan',jsonb_build_object('title','Earlier Tuesday','notes','Tuesday notes kept'),'resources',jsonb_build_array(jsonb_build_object('op','add','id','{tuesday_resource}','url','https://example.test/tuesday','label','Tuesday resource','order',0)))) FROM planning_test WHERE k='tuesday_before';
 INSERT INTO planning_test SELECT 'tuesday_commit',public.plannix_commit_lesson_edit(pg_temp.y(),(v->>'previewId')::uuid,gen_random_uuid(),v->>'candidateHash') FROM planning_test WHERE k='tuesday_preview';
 INSERT INTO planning_test VALUES('before_wednesday_publication',public.plannix_read_lesson_week(pg_temp.y(),'2026-11-30',pg_temp.t()));
 INSERT INTO planning_test VALUES('future_save',public.plannix_save_schedule_draft(pg_temp.y(),pg_temp.t(),'{draft}',0,gen_random_uuid(),'{future_doc}'::jsonb));
 INSERT INTO planning_test VALUES('future_preview',public.plannix_preview_schedule(pg_temp.y(),pg_temp.t(),gen_random_uuid(),'publish',1,null,jsonb_build_object('draftId','{draft}','draftRevision',1)));
 INSERT INTO planning_test SELECT 'future_publication',public.plannix_commit_schedule(pg_temp.y(),(v->>'previewId')::uuid,gen_random_uuid(),v->>'candidateHash') FROM planning_test WHERE k='future_preview';
 RESET ROLE;UPDATE private.plannix_schedule_release_gate SET ready=true WHERE singleton;SET LOCAL ROLE authenticated;
 INSERT INTO planning_test VALUES('activation_preview',public.plannix_preview_schedule(pg_temp.y(),pg_temp.t(),gen_random_uuid(),'activate',2,null,'{{\"cutoverDate\":\"2026-11-30\"}}'::jsonb));
 INSERT INTO planning_test SELECT 'activation',public.plannix_commit_schedule(pg_temp.y(),(v->>'previewId')::uuid,gen_random_uuid(),v->>'candidateHash') FROM planning_test WHERE k='activation_preview';
 RESET ROLE;UPDATE private.plannix_schedule_release_gate SET ready=false WHERE singleton;SET LOCAL ROLE authenticated;
 INSERT INTO planning_test VALUES('normal_before',public.plannix_read_lesson_week(pg_temp.y(),'2026-11-30',null)),('published_before',public.plannix_read_lesson_week(pg_temp.y(),'2026-11-30',pg_temp.t()));
 INSERT INTO planning_test SELECT 'lesson_before',e FROM planning_test,jsonb_array_elements(v->'lessons') e WHERE k='published_before' AND e->>'date'='2026-11-30';
 INSERT INTO planning_test SELECT 'content_preview',public.plannix_preview_lesson_edit(pg_temp.y(),pg_temp.t(),gen_random_uuid(),jsonb_build_object('action','content','occurrenceId',v->>'id','expected',v->'expected','expectedTimelineRevision',(SELECT v->'revision' FROM planning_test WHERE k='published_before'),'expectedSelectionRevision',(SELECT v->'selectionRevision' FROM planning_test WHERE k='published_before'),'plan',jsonb_build_object('title','Planned on Sunday','notes','Sunday notes for Monday'),'resources',jsonb_build_array(jsonb_build_object('op','add','id','{resource}','url','https://example.test/monday','label','Monday resource','order',0)))) FROM planning_test WHERE k='lesson_before';
 INSERT INTO planning_test SELECT 'content_commit',public.plannix_commit_lesson_edit(pg_temp.y(),(v->>'previewId')::uuid,gen_random_uuid(),v->>'candidateHash') FROM planning_test WHERE k='content_preview';
 INSERT INTO planning_test SELECT 'request_status',public.plannix_schedule_request_status(pg_temp.y(),(v->>'requestId')::uuid) FROM planning_test WHERE k='content_commit';
 INSERT INTO planning_test VALUES('reopened_sunday',public.plannix_read_lesson_week(pg_temp.y(),'2026-11-30',pg_temp.t()));
 RESET ROLE;
 CREATE OR REPLACE FUNCTION private.plannix_schedule_london_date(instant timestamptz) RETURNS date LANGUAGE sql STABLE SET search_path='' AS $$ SELECT '2026-11-30'::date $$;
 CREATE OR REPLACE FUNCTION private.plannix_p2_london_today() RETURNS date LANGUAGE sql STABLE SET search_path='' AS $$ SELECT '2026-11-30'::date $$;
 SET LOCAL ROLE authenticated;
 INSERT INTO planning_test VALUES('normal_after',public.plannix_read_lesson_week(pg_temp.y(),'2026-11-30',null));
 SELECT jsonb_build_object('normalSundayState',(SELECT v->>'state' FROM planning_test WHERE k='normal_before'),'scheduledStart',(SELECT v->>'cutoverDate' FROM planning_test WHERE k='activation'),'sundayReopenMatchesMonday',(SELECT v->'lessons' FROM planning_test WHERE k='reopened_sunday')=(SELECT v->'lessons' FROM planning_test WHERE k='normal_after'),'normalMondayActive',(SELECT v->'active' FROM planning_test WHERE k='normal_after'),'originalRequestCommitted',(SELECT v->>'state'='committed' FROM planning_test WHERE k='request_status'),'sameOccurrenceAndRoom',(SELECT e->>'id'=(SELECT v->>'id' FROM planning_test WHERE k='lesson_before') AND e->>'roomName'='22' AND e->>'title'='Planned on Sunday' AND e->>'notes'='Sunday notes for Monday' AND e->'resources'->0->>'id'='{resource}' AND e->'resources'->0->>'url'='https://example.test/monday' FROM planning_test,jsonb_array_elements(v->'lessons')e WHERE k='normal_after' AND e->>'date'='2026-11-30'),'placementsPreserved',(SELECT count(*)=10 AND count(DISTINCT version_id)=2 FROM public.plannix_schedule_lines WHERE timeline_id=pg_temp.t()),'tuesdayPreservedAcrossWednesday',(SELECT jsonb_build_array(e->>'id',e->>'className',e->>'startTime',e->>'roomName',e->>'title',e->>'notes',e->'resources') FROM planning_test,jsonb_array_elements(v->'lessons')e WHERE k='before_wednesday_publication' AND e->>'date'='2026-12-01')=(SELECT jsonb_build_array(e->>'id',e->>'className',e->>'startTime',e->>'roomName',e->>'title',e->>'notes',e->'resources') FROM planning_test,jsonb_array_elements(v->'lessons')e WHERE k='normal_after' AND e->>'date'='2026-12-01'),'wednesdayUsesNewFrozenSchedule',(SELECT e->>'roomName'='24' AND e->>'startTime'='10:00:00' AND e->>'className'='Synthetic Wednesday class' FROM planning_test,jsonb_array_elements(v->'lessons')e WHERE k='normal_after' AND e->>'date'='2026-12-02'),'publicationCount',(SELECT count(*) FROM public.plannix_schedule_versions WHERE timeline_id=pg_temp.t() AND sealed)) AS result;
 RESET ROLE;SELECT jsonb_build_object('gateClosed',NOT ready) FROM private.plannix_schedule_release_gate WHERE singleton;
 ROLLBACK;"""
 raw=sql(q);rows=[json.loads(l) for l in raw.splitlines() if l.startswith('{')];r=next(r for r in rows if 'normalSundayState' in r);gate=next(r for r in rows if 'gateClosed' in r)
 assert r['normalSundayState']=='scheduled' and r['scheduledStart']=='2026-11-30' and r['publicationCount']==2
 assert all(r[k] is True for k in ['sundayReopenMatchesMonday','normalMondayActive','originalRequestCommitted','sameOccurrenceAndRoom','placementsPreserved','tuesdayPreservedAcrossWednesday','wednesdayUsesNewFrozenSchedule']) and gate['gateClosed']
 result={'passed':True,'realDisposableSql':True,'syntheticOnly':True,'publicationSchedulingAndContentRpcsUsed':True,'checks':r,'gateClosedAfterSetup':True,'testTransactionRolledBack':True,'productionWrites':0,'existingPreviewRecordsChanged':False}
finally:
 if created:
  subprocess.run(['docker','exec',n,'dropdb','-U','postgres',db],check=True,capture_output=True)
  check=subprocess.run(['docker','exec',n,'psql','-XqAt','-U','postgres','-d','postgres','-c',"SELECT count(*) FROM pg_database WHERE datname='"+db+"';"],capture_output=True,text=True,check=True);assert check.stdout.strip()=='0'
  if 'result' in locals():result['disposableDatabaseDropped']=True;(out/'results.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result,indent=2))
