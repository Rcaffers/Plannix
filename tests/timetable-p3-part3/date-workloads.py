"""Held transactions for the new date protocol; accepts only the runner's SQL callback."""
import json,time,uuid,datetime
from concurrent.futures import ThreadPoolExecutor

def run(sql,repo,out):
 actor="set local request.jwt.claim.sub='01000000-0000-4000-8000-000000000001';"
 year="'21000000-0000-4000-8000-000000000001'"
 def q(s):
  r=sql(s);assert r.returncode==0,r.stderr[:600]
  return r.stdout.strip().splitlines()[-1] if r.stdout.strip() else ''
 def lit(v):return "'"+json.dumps(v).replace("'","''")+"'::jsonb"
 def uid():return str(uuid.uuid4())
 def auth(s):return 'begin;'+actor+'set local role authenticated;'+s+'commit;'
 org=q('select organisation_id from public.plannix_academic_years where id='+year)
 workspace=json.loads(q(auth('select public.plannix_schedule_workspace('+year+');')))
 start=workspace['horizonStart'];anchor=(datetime.date.fromisoformat(start)-datetime.timedelta(days=datetime.date.fromisoformat(start).weekday())).isoformat()
 tid=json.loads(q(auth(f"select public.plannix_prepare_schedule({year},'{uid()}');")))['timelineId'];did=uid();cls=uid();period=uid()
 doc={'effectiveFrom':start,'anchorMonday':anchor,'cadence':2,'classes':[{'id':cls,'name':'Date race class'}],'rooms':[],'closures':[],'periods':[{'id':period,'label':'P1','type':'teaching','number':1,'order':0,'startTime':'09:00','endTime':'10:00','enabled':True,'visible':True}],'lines':[{'seriesId':uid(),'classId':cls,'week':w,'day':d,'periodId':period,'roomId':None}for w in range(2)for d in range(5)]}
 def save(rev):q(auth(f"select public.plannix_save_schedule_draft({year},'{tid}','{did}',{rev if rev is not None else 'null'},'{uid()}',{lit(doc)});"))
 def preview(rev):
  pid=uid();t=q(f"select revision from public.plannix_schedule_timelines where id='{tid}';");s=q(f"select revision from public.plannix_schedule_selection where academic_year_id={year};")or'null'
  r=json.loads(q(auth(f"select public.plannix_preview_schedule({year},'{tid}','{pid}','publish',{t},{s},jsonb_build_object('draftId','{did}','draftRevision',{rev}));")))
  assert r['publishable'];return pid,r['candidateHash']
 def commit(p,op):return auth(f"select public.plannix_commit_schedule({year},'{p[0]}','{op}','{p[1]}');")
 def ready(tag):
  for _ in range(150):
   if q("select exists(select 1 from pg_stat_activity where application_name='"+tag+"' and wait_event='PgSleep');")=='t':return
   time.sleep(.01)
  raise AssertionError('Held date transaction did not reach sleep barrier')
 def held(first,second,tag):
  with ThreadPoolExecutor(max_workers=2)as pool:
   a=pool.submit(sql,"set application_name='"+tag+"';begin;"+first+'select pg_sleep(1.0);commit;');ready(tag)
   b=pool.submit(sql,second);return a.result(),b.result()
 save(None);p=preview(0);q(commit(p,uid()))
 boundary=datetime.date.fromisoformat(q('select p1_fixture.monday()+16;'));doc['effectiveFrom']=boundary.isoformat();save(0);p=preview(1)
 oid=q(f"select id from public.plannix_lesson_occurrences where timeline_id='{tid}' and base_date='{boundary}';")
 op=uid();a,b=held(f"select private.plannix_p2_lock('{org}');insert into public.plannix_lesson_plans(occurrence_id,timeline_id,organisation_id,title,notes)values('{oid}','{tid}','{org}','Concurrent','Kept');",commit(p,op),'p33-date-content')
 assert a.returncode==0 and b.returncode!=0 and 'P33_PLANS_CHANGED' in b.stderr
 assert q(f"select count(*) from private.plannix_schedule_requests where request_id='{op}';")=='0'
 p=preview(1);op=uid()
 with ThreadPoolExecutor(max_workers=2)as pool:
  a=pool.submit(sql,commit(p,op));b=pool.submit(sql,commit(p,op));a,b=a.result(),b.result()
 assert a.returncode==0 and b.returncode==0 and a.stdout.strip().splitlines()[-1]==b.stdout.strip().splitlines()[-1]
 assert q(f"select count(*) from private.plannix_schedule_requests where request_id='{op}';")=='1'
 doc['effectiveFrom']=(boundary+datetime.timedelta(days=7)).isoformat();save(1);pa=preview(2);pb=preview(2)
 with ThreadPoolExecutor(max_workers=2)as pool:
  a=pool.submit(sql,commit(pa,uid()));b=pool.submit(sql,commit(pb,uid()));a,b=a.result(),b.result()
 assert (a.returncode==0)!=(b.returncode==0)
 # A waiting request crossing its future date must reject after the scope lock.
 doc['effectiveFrom']=(boundary+datetime.timedelta(days=14)).isoformat();save(2);p=preview(3);op=uid();old_days=int(q('select days from p1_fixture.clock_offset;'))
 current=datetime.date.fromisoformat(q('select private.plannix_schedule_london_date(clock_timestamp());'));new_days=old_days+(datetime.date.fromisoformat(doc['effectiveFrom'])-current).days
 try:
  a,b=held(f"select private.plannix_p2_lock('{org}');update p1_fixture.clock_offset set days={new_days};",commit(p,op),'p33-date-midnight')
  assert a.returncode==0 and b.returncode!=0 and any(code in b.stderr for code in ['P33_FUTURE_APPEND_DATE_REQUIRED','P32_STALE_RECONCILIATION'])
  assert q(f"select count(*) from private.plannix_schedule_requests where request_id='{op}';")=='0'
 finally:q(f'update p1_fixture.clock_offset set days={old_days};')
 result={'contentFirstInvalidatesWaitingCommit':True,'identicalCommitsOneReceipt':True,'competingWednesdayPublicationsOneWinner':True,'dateRecheckedAfterLockWait':True,'noFailedRequestReceipt':True,'clockRestored':True}
 (out/'date-races.json').write_text(json.dumps(result,indent=2)+'\n');return result
