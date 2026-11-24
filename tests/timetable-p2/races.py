"""Real concurrent SQL sessions on the runner's isolated network-none database."""
import json,time
from concurrent.futures import ThreadPoolExecutor

def run(sql,repo,out):
 def query(s):
  r=sql(s)
  assert r.returncode==0,'P2 SQL failed: '+r.stderr[:350]
  return r.stdout.strip().splitlines()[-1] if r.stdout.strip() else ''
 actor="set local request.jwt.claim.sub='01000000-0000-4000-8000-000000000001';"
 year="'21000000-0000-4000-8000-000000000001'"
 org=query('select organisation_id from public.plannix_academic_years where id='+year)
 def uid(n):return 'a2000000-0000-4000-8000-'+str(n).zfill(12)
 query('begin;'+actor+"create schema p2_fixture;create table p2_fixture.state(k text primary key,doc jsonb);insert into p2_fixture.state values('prepare',public.plannix_prepare_schedule("+year+",'"+uid(1)+"'));commit;")
 tid=query("select doc->>'timelineId' from p2_fixture.state where k='prepare'")
 def candidate(weeks=7):return "jsonb_build_object('effectiveFrom',p1_fixture.monday()+"+str(weeks)+",'cadence',1,'anchorMonday',p1_fixture.monday(),'periods',p1_fixture.periods(),'lines',p1_fixture.lines(),'closures','[]'::jsonb)"
 def preview(n,action,rev,c,selection=0):
  c="'"+query('select ('+c+')::text;').replace("'","''")+"'::jsonb"
  query('begin;'+actor+f"set local role authenticated;select public.plannix_preview_schedule({year},'{tid}','{uid(n)}','{action}',{rev},{selection},{c});commit;")
 def commit(n,req):
  h=query("select payload_hash from private.plannix_schedule_previews where id='"+uid(n)+"'")
  return f"select public.plannix_commit_schedule({year},'{uid(n)}','{uid(req)}','{h}');"
 # Publication while inactive leaves legacy test planner/default and preview selector alone.
 preview(10,'publish',0,candidate());query('begin;'+actor+'set local role authenticated;'+commit(10,11)+'commit;')
 preview(20,'activate',1,"jsonb_build_object('cutoverDate',p1_fixture.monday()+7)")
 save=f"select * from public.plannix_save_classes('{org}',{year},(select classes_revision from public.plannix_academic_years where id={year}),(select jsonb_agg(jsonb_build_object('id',id,'name',name||' fixture revision','frequency',frequency)) from public.plannix_classes where academic_year_id={year}));"
 # Readiness failure does not leave an operation receipt or fence. A real legacy RPC still works.
 r=sql('begin;'+actor+'set local role authenticated;'+commit(20,21)+'commit;')
 assert r.returncode!=0 and 'P2_RELEASE_NOT_READY' in r.stderr
 query('begin;'+actor+'set local role authenticated;'+save+'commit;')
 preview(22,'activate',1,"jsonb_build_object('cutoverDate',p1_fixture.monday()+7)")
 query('update private.plannix_schedule_release_gate set ready=true;')
 def ready(name):
  for _ in range(100):
   if query("select exists(select 1 from pg_stat_activity where application_name='"+name+"' and wait_event='PgSleep');")=='t':return
   time.sleep(.02)
  raise AssertionError('Holder did not reach lock point')
 def pair(holder,waiter,tag,competitor=None,holder_actor=None):
  with ThreadPoolExecutor(max_workers=3) as pool:
   a=pool.submit(sql,"set application_name='"+tag+"';begin;"+(holder_actor or actor)+holder+'select pg_sleep(1.1);commit;')
   ready(tag)
   b=pool.submit(sql,'begin;'+actor+waiter+'commit;')
   c=pool.submit(sql,'begin;'+actor+competitor+'commit;') if competitor else None
   ra,rb=a.result(),b.result()
   if c:
    rc=c.result();assert rc.returncode!=0 and 'P2_STALE_PREVIEW' in rc.stderr,'Competing activation was not rejected'
   return ra,rb
 # A non-owner Organisation Admin retains legacy rights but cannot publish the new
 # personal timeline. Its legacy entry lock must still precede row locks.
 query("insert into public.plannix_organisation_user_access_roles(organisation_user_id,access_role_id) select u.id,r.id from public.plannix_organisation_users u cross join public.plannix_access_roles r where u.user_id='01000000-0000-4000-8000-000000000002' and u.organisation_id='"+org+"' and r.name='Organisation Admin';")
 # Required ordering 1: real legacy save holds the common lock; activation must wait,
 # then detect the dependent source epoch changed instead of enabling fences.
 a,b=pair('set local role authenticated;'+save,'set local role authenticated;'+commit(22,23),'p2-legacy-first',holder_actor=actor.replace('000000000001','000000000002'))
 assert a.returncode==0 and b.returncode!=0 and 'P2_STALE_PREVIEW' in b.stderr,'legacy-first handover failed'
 assert query('select count(*) from public.plannix_schedule_selection where active;')=='0'
 preview(24,'activate',1,"jsonb_build_object('cutoverDate',p1_fixture.monday()+7)")
 # A second sealed candidate competes for the same selector revision.
 other_tid=json.loads(query('begin;'+actor+f"select public.plannix_prepare_schedule({year},'{uid(26)}');commit;"))['timelineId']
 cand="'"+query('select ('+candidate()+')::text;').replace("'","''")+"'::jsonb"
 query('begin;'+actor+f"select public.plannix_preview_schedule({year},'{other_tid}','{uid(60)}','publish',0,0,{cand});commit;")
 query('begin;'+actor+commit(60,61)+'commit;')
 query('begin;'+actor+f"select public.plannix_preview_schedule({year},'{other_tid}','{uid(27)}','activate',1,0,jsonb_build_object('cutoverDate',p1_fixture.monday()+7));commit;")
 # A future activation wins the lock, but the waiting legacy save still succeeds until cutoff.
 a,b=pair('set local role authenticated;'+commit(24,25),'set local role authenticated;'+save,'p2-activation-first','set local role authenticated;'+commit(27,28))
 assert a.returncode==0 and b.returncode==0,'future activation blocked ordinary legacy save'
 assert query('select count(*) from public.plannix_schedule_selection where active;')=='1'
 # Prepare two distinct previews at the same source revision. Exactly one publisher wins.
 preview(30,'publish',1,candidate(14),1);preview(32,'publish',1,candidate(14),1)
 a,b=pair('set local role authenticated;'+commit(30,31),'set local role authenticated;'+commit(32,33),'p2-publication-first')
 assert a.returncode==0 and b.returncode!=0 and 'P2_STALE_PREVIEW' in b.stderr
 assert query(f"select count(*) from public.plannix_schedule_versions where timeline_id='{tid}';")=='2'
 # Concurrent exact duplicate requests return the same durable receipt, not a new version.
 preview(40,'publish',2,candidate(21),1)
 a,b=pair('set local role authenticated;'+commit(40,41),'set local role authenticated;'+commit(40,41),'p2-identical')
 assert a.returncode==0 and b.returncode==0
 assert query(f"select count(*) from public.plannix_schedule_versions where timeline_id='{tid}';")=='3'
 # An operation ID cannot be used with changed content.
 r=sql('begin;'+actor+'set local role authenticated;'+commit(30,41)+'commit;')
 assert r.returncode!=0 and 'P2_REQUEST_ID_REUSED' in r.stderr
 # Date predicate switches fences without any job or write to selection.
 cutoff=query(f"select effective_from from public.plannix_schedule_selection where timeline_id='{tid}';")
 query("update p1_fixture.clock_offset set days=('"+cutoff+"'::date-(clock_timestamp() at time zone 'Europe/London')::date);")
 r=sql('begin;'+actor+'set local role authenticated;'+save+'commit;')
 assert r.returncode!=0 and 'PLANNER_LEGACY_SAVE_BLOCKED' in r.stderr,'cutover did not fence legacy save'
 query('update p1_fixture.clock_offset set days=0;')
 # Bound contention; rollback removes both receipt and partial versions.
 preview(50,'publish',3,candidate(28),1)
 a,b=pair("select private.plannix_p2_lock('"+org+"');select pg_sleep(1.5);",'set local role authenticated;'+commit(50,51),'p2-timeout')
 assert a.returncode==0 and b.returncode!=0 and 'lock timeout' in b.stderr
 assert query(f"select revision from public.plannix_schedule_timelines where id='{tid}';")=='3'
 assert query(f"select count(*) from private.plannix_schedule_requests where request_id='{uid(51)}';")=='0'
 # Real clock boundary after a common-lock wait; London Monday becomes today, so reject.
 effective=query('select p1_fixture.monday()+28;')
 with ThreadPoolExecutor(max_workers=2) as pool:
  a=pool.submit(sql,"set application_name='p2-midnight';begin;select private.plannix_p2_lock('"+org+"');select pg_sleep(1.3);commit;")
  ready('p2-midnight')
  b=pool.submit(sql,"set application_name='p2-boundary-waiter';begin;"+actor+'set local role authenticated;'+commit(50,52)+'commit;')
  for _ in range(100):
   if query("select exists(select 1 from pg_stat_activity where application_name='p2-boundary-waiter' and wait_event_type='Lock');")=='t':break
   time.sleep(.01)
  else:raise AssertionError('Boundary waiter did not lock')
  query("update p1_fixture.clock_offset set days=('"+effective+"'::date-(clock_timestamp() at time zone 'Europe/London')::date);")
  rb=b.result();assert a.result().returncode==0 and rb.returncode!=0 and 'P2_FUTURE_MONDAY_REQUIRED' in rb.stderr
 query('update p1_fixture.clock_offset set days=0;')
 # An ordinary legacy save waiting over London cutover must recheck after the lock.
 before_revision=query('select classes_revision from public.plannix_academic_years where id='+year)
 with ThreadPoolExecutor(max_workers=2) as pool:
  holder=pool.submit(sql,"set application_name='p2-cutover-holder';begin;select private.plannix_p2_lock('"+org+"');select pg_sleep(1.3);commit;")
  ready('p2-cutover-holder')
  waiter=pool.submit(sql,"set application_name='p2-cutover-save';begin;"+actor+'set local role authenticated;'+save+'commit;')
  for _ in range(100):
   if query("select exists(select 1 from pg_stat_activity where application_name='p2-cutover-save' and wait_event_type='Lock');")=='t':break
   time.sleep(.01)
  else:raise AssertionError('Legacy cutover waiter did not block')
  query("update p1_fixture.clock_offset set days=('"+cutoff+"'::date-(clock_timestamp() at time zone 'Europe/London')::date);")
  rejected=waiter.result();assert holder.result().returncode==0 and rejected.returncode!=0 and 'PLANNER_LEGACY_SAVE_BLOCKED' in rejected.stderr
 assert query('select classes_revision from public.plannix_academic_years where id='+year)==before_revision
 query('update p1_fixture.clock_offset set days=0;')
 # Direct SECURITY DEFINER RPC must reauthorize after waiting, not trust its old role check.
 with ThreadPoolExecutor(max_workers=2) as pool:
  holder=pool.submit(sql,"set application_name='p2-revoke-holder';begin;select private.plannix_p2_lock('"+org+"');select pg_sleep(1.3);commit;")
  ready('p2-revoke-holder')
  waiter=pool.submit(sql,"set application_name='p2-revoke-waiter';begin;"+actor+f"set local role authenticated;select public.plannix_prepare_schedule({year},'{uid(80)}');commit;")
  for _ in range(100):
   if query("select exists(select 1 from pg_stat_activity where application_name='p2-revoke-waiter' and wait_event_type='Lock');")=='t':break
   time.sleep(.01)
  else:raise AssertionError('Revocation waiter did not lock')
  query("delete from public.plannix_organisation_user_access_roles a using public.plannix_organisation_users u,public.plannix_access_roles r where a.organisation_user_id=u.id and a.access_role_id=r.id and u.user_id='01000000-0000-4000-8000-000000000001' and u.organisation_id='"+org+"' and r.name='Organisation Admin';")
  denied=waiter.result();assert holder.result().returncode==0 and denied.returncode!=0 and 'P2_PERSONAL_ADMIN_REQUIRED' in denied.stderr
 query("insert into public.plannix_organisation_user_access_roles(organisation_user_id,access_role_id) select u.id,r.id from public.plannix_organisation_users u cross join public.plannix_access_roles r where u.user_id='01000000-0000-4000-8000-000000000001' and u.organisation_id='"+org+"' and r.name='Organisation Admin';")
 assert query(f"select count(*) from private.plannix_schedule_requests where request_id='{uid(80)}';")=='0'
 result={'authorizationRecheckedAfterLock':True,'legacyCutoverRecheckedAfterLock':True,'failedActivationLeavesLegacyRpcUsable':True,'legacyFirstInvalidatesPreview':True,'legacyNonOwnerAdminSerialized':True,'futureActivationAllowsLegacySave':True,'effectiveDateFencesLegacyRpcWithoutJob':True,'competingActivationOneSelector':True,'competingPublicationOneWinner':True,'concurrentDuplicateOneVersion':True,'changedRequestIdRejected':True,'lockTimeoutNoPartialWrites':True,'LondonBoundaryRecheckedAfterWait':True}
 (out/'p2-races.json').write_text(json.dumps(result,indent=2)+'\n')
 return result
