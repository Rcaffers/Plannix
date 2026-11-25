"""Disposable held-transaction draft/publication races; no existing database accepted."""
import json,time
from concurrent.futures import ThreadPoolExecutor

def run(sql,repo,out):
 actor="set local request.jwt.claim.sub='01000000-0000-4000-8000-000000000001';"
 year="'21000000-0000-4000-8000-000000000001'"
 def query(q):
  r=sql(q);assert r.returncode==0,'Draft fixture SQL failed: '+r.stderr[:450]
  return r.stdout.strip().splitlines()[-1] if r.stdout.strip() else ''
 def uid(n):return 'a6000000-0000-4000-8000-'+str(n).zfill(12)
 def literal(v):return "'"+json.dumps(v).replace("'","''")+"'::jsonb"
 org=query('select organisation_id from public.plannix_academic_years where id='+year)
 tid=json.loads(query('begin;'+actor+f"set local role authenticated;select public.plannix_prepare_schedule({year},'{uid(1)}');commit;"))['timelineId'];did=uid(2)
 doc=json.loads(query("select jsonb_build_object('effectiveFrom',p1_fixture.monday()+7,'anchorMonday',p1_fixture.monday(),'cadence',1,'periods',p1_fixture.big_periods(),'lines',p1_fixture.big_lines(),'classes',jsonb_build_array(jsonb_build_object('id','41000000-0000-4000-8000-000000000001','name','Race draft class')),'rooms','[]'::jsonb,'closures','[]'::jsonb);"))
 def save(expected,n,payload=None):return f"select public.plannix_save_schedule_draft({year},'{tid}','{did}',{str(expected) if expected is not None else 'null'},'{uid(n)}',{literal(payload or doc)});"
 def prepare(n,revision):
  trev=query(f"select revision from public.plannix_schedule_timelines where id='{tid}';")
  srev=query(f"select revision from public.plannix_schedule_selection where organisation_id='{org}' and academic_year_id={year};") or 'null'
  query('begin;'+actor+f"set local role authenticated;select public.plannix_preview_schedule({year},'{tid}','{uid(n)}','publish',{trev},{srev},jsonb_build_object('draftId','{did}','draftRevision',{revision}));commit;")
 def commit(n,op):
  h=query(f"select payload_hash from private.plannix_schedule_previews where id='{uid(n)}';")
  return f"select public.plannix_commit_schedule({year},'{uid(n)}','{uid(op)}','{h}');"
 def ready(tag,event='PgSleep'):
  for _ in range(120):
   if query("select exists(select 1 from pg_stat_activity where application_name='"+tag+"' and "+("wait_event_type='Lock'" if event=='Lock' else "wait_event='PgSleep'")+');')=='t':return
   time.sleep(.01)
  raise AssertionError('Draft holder/waiter did not reach expected state')
 def race(a,b,tag):
  with ThreadPoolExecutor(max_workers=2) as pool:
   x=pool.submit(sql,"set application_name='"+tag+"';begin;"+actor+'set local role authenticated;'+a+'select pg_sleep(1.1);commit;');ready(tag)
   y=pool.submit(sql,'begin;'+actor+'set local role authenticated;'+b+'commit;');return x.result(),y.result()
 query('begin;'+actor+'set local role authenticated;'+save(None,10)+'commit;')
 a,b=race(save(0,11),save(0,12),'p3-competing-save');assert a.returncode==0 and b.returncode!=0 and 'P3_STALE_DRAFT' in b.stderr
 a,b=race(save(1,13),save(1,13),'p3-identical-save');assert a.returncode==0 and b.returncode==0
 assert query(f"select count(*) from private.plannix_schedule_draft_revisions where draft_id='{did}';")=='3'
 prepare(20,2);prepare(21,2)
 a,b=race(commit(20,120),commit(21,121),'p3-competing-publication');assert a.returncode==0 and b.returncode!=0 and 'P2_STALE_PREVIEW' in b.stderr
 assert query(f"select count(*) from public.plannix_schedule_versions where timeline_id='{tid}';")=='1'
 assert query(f"select count(*) from private.plannix_schedule_requests where request_id='{uid(121)}';")=='0'
 # Future publication after a saved label/closure change is tied to the reviewed revision.
 doc['effectiveFrom']=query('select p1_fixture.monday()+14;')
 query('begin;'+actor+'set local role authenticated;'+save(2,30)+'commit;');prepare(31,3)
 changed={**doc,'closures':[{'id':uid(90),'start':doc['effectiveFrom'],'end':doc['effectiveFrom'],'label':'Intervening saved INSET','holidayType':'school','closureType':'closure'}]}
 query('begin;'+actor+'set local role authenticated;'+save(3,32,changed)+'commit;')
 r=sql('begin;'+actor+'set local role authenticated;'+commit(31,131)+'commit;');assert r.returncode!=0 and 'P3_STALE_DRAFT' in r.stderr
 assert query(f"select count(*) from public.plannix_schedule_versions where timeline_id='{tid}';")=='1'
 # The clock is checked after the shared lock; crossing the effective date rejects.
 prepare(40,4)
 with ThreadPoolExecutor(max_workers=2) as pool:
  x=pool.submit(sql,"set application_name='p3-midnight-holder';begin;select private.plannix_p2_lock('"+org+"');select pg_sleep(1.3);commit;");ready('p3-midnight-holder')
  c=commit(40,140)
  y=pool.submit(sql,"set application_name='p3-midnight-waiter';begin;"+actor+'set local role authenticated;'+c+'commit;');ready('p3-midnight-waiter','Lock')
  query('update p1_fixture.clock_offset set days=21;');r=y.result();assert x.result().returncode==0 and r.returncode!=0 and 'P2_FUTURE_MONDAY_REQUIRED' in r.stderr
 query('update p1_fixture.clock_offset set days=0;')
 assert query(f"select count(*) from private.plannix_schedule_requests where request_id='{uid(140)}';")=='0'
 # Authorisation revoked during an advisory-lock wait cannot save a draft.
 with ThreadPoolExecutor(max_workers=2) as pool:
  x=pool.submit(sql,"set application_name='p3-revoke-holder';begin;select private.plannix_p2_lock('"+org+"');select pg_sleep(1.3);commit;");ready('p3-revoke-holder')
  y=pool.submit(sql,"set application_name='p3-revoke-waiter';begin;"+actor+'set local role authenticated;'+save(4,50,changed)+'commit;');ready('p3-revoke-waiter','Lock')
  query("delete from public.plannix_organisation_user_access_roles a using public.plannix_organisation_users u,public.plannix_access_roles r where a.organisation_user_id=u.id and a.access_role_id=r.id and u.user_id='01000000-0000-4000-8000-000000000001' and u.organisation_id='"+org+"' and r.name='Organisation Admin';")
  r=y.result();assert x.result().returncode==0 and r.returncode!=0 and 'P2_PERSONAL_ADMIN_REQUIRED' in r.stderr
 query("insert into public.plannix_organisation_user_access_roles(organisation_user_id,access_role_id) select u.id,r.id from public.plannix_organisation_users u cross join public.plannix_access_roles r where u.user_id='01000000-0000-4000-8000-000000000001' and u.organisation_id='"+org+"' and r.name='Organisation Admin';")
 assert query(f"select count(*) from private.plannix_schedule_requests where request_id='{uid(50)}';")=='0'
 assert query('select count(*) from private.plannix_schedule_draft_previews where context_active;')=='0'
 assert query('select ready from private.plannix_schedule_release_gate where singleton;')=='f'
 result={'competingDraftSavesOneWinner':True,'identicalSavesOneRevision':True,'competingPublicationsOneWinner':True,'draftEditInvalidatesPreview':True,'LondonDateRecheckedAfterLock':True,'authorizationRecheckedAfterLock':True,'noFailedRequestReceipt':True,'noLeakedContext':True,'releaseGateClosed':True}
 (out/'draft-races.json').write_text(json.dumps(result,indent=2)+'\n');return result
