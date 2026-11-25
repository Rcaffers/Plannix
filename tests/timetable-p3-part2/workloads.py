"""Real held-transaction reconciliation races; synthetic personal fixtures only."""
import json,time
from concurrent.futures import ThreadPoolExecutor

def run(sql,repo,out):
 def q(s):
  r=sql(s);assert r.returncode==0,r.stderr;return r.stdout.strip()
 def uid(n):return 'e8000000-0000-4000-8000-'+str(n).zfill(12)
 actor="set local request.jwt.claim.sub='01000000-0000-4000-8000-000000000001';"
 year="'21000000-0000-4000-8000-000000000001'";org=q('select organisation_id from public.plannix_academic_years where id='+year)
 tid=json.loads(q('begin;'+actor+f"set local role authenticated;select public.plannix_prepare_schedule({year},'{uid(1)}');commit;"))['timelineId'];did=uid(2)
 doc=json.loads(q("select jsonb_build_object('effectiveFrom',p1_fixture.monday()+7,'anchorMonday',p1_fixture.monday(),'cadence',1,'periods',p1_fixture.big_periods(),'lines',p1_fixture.big_lines(),'classes',jsonb_build_array(jsonb_build_object('id','41000000-0000-4000-8000-000000000001','name','Reconciliation race class')),'rooms','[]'::jsonb,'closures','[]'::jsonb);"))
 def auth(s):return 'begin;'+actor+'set local role authenticated;'+s+'commit;'
 def save(rev,n):return f"select public.plannix_save_schedule_draft({year},'{tid}','{did}',{rev},'{uid(n)}','"+json.dumps(doc).replace("'","''")+"'::jsonb);"
 def preview(n,rev):
  tr=q(f"select revision from public.plannix_schedule_timelines where id='{tid}';")
  sr=q(f"select revision from public.plannix_schedule_selection where organisation_id='{org}' and academic_year_id={year};") or 'null'
  return json.loads(q(auth(f"select public.plannix_preview_schedule({year},'{tid}','{uid(n)}','publish',{tr},{sr},jsonb_build_object('draftId','{did}','draftRevision',{rev}));")))
 def commit(p,n):return f"select public.plannix_commit_schedule({year},'{p['previewId']}','{uid(n)}','{p['candidateHash']}');"
 def ready(tag):
  for _ in range(200):
   if q("select exists(select 1 from pg_stat_activity where application_name='"+tag+"' and wait_event='PgSleep');")=='t':return
   time.sleep(.01)
  raise AssertionError('Reconciliation holder did not reach sleep')
 q(auth(save('null',10)));p=preview(11,0);q(auth(commit(p,12)))
 oid=q(f"select id from public.plannix_lesson_occurrences where timeline_id='{tid}' and base_date>=p1_fixture.monday()+14 order by base_date,id limit 1;")
 q("insert into public.plannix_lesson_plans(occurrence_id,timeline_id,organisation_id,title) select id,timeline_id,organisation_id,'Synthetic planned ahead' from public.plannix_lesson_occurrences where id='"+oid+"';")
 doc['effectiveFrom']=q('select p1_fixture.monday()+14;');q(auth(save(0,13)));p=preview(14,1)
 assert p['publishable'] and p['reconciliation']['pendingDecisions']==0
 # Plan first: publication waits for the same scope lock then invalidates its snapshot.
 with ThreadPoolExecutor(max_workers=2) as pool:
  a=pool.submit(sql,"set application_name='p32-content-first';begin;"+actor+"select private.plannix_edit_lock("+year+",'"+tid+"');update public.plannix_lesson_plans set title='Changed while publication waited',revision=revision+1 where occurrence_id='"+oid+"';select pg_sleep(1.1);commit;")
  ready('p32-content-first');b=pool.submit(sql,auth(commit(p,15)));ra,rb=a.result(),b.result()
 assert ra.returncode==0 and rb.returncode!=0 and 'P32_STALE_RECONCILIATION' in rb.stderr
 assert q(f"select count(*) from private.plannix_schedule_requests where request_id='{uid(15)}';")=='0'
 assert q(f"select count(*) from public.plannix_schedule_versions where timeline_id='{tid}';")=='1'
 # Same reviewed request, concurrently submitted, commits one publication/receipt.
 preview_started=time.monotonic();p=preview(16,1);preview_seconds=time.monotonic()-preview_started;statement=commit(p,17)
 started=time.monotonic()
 with ThreadPoolExecutor(max_workers=2) as pool:
  a=pool.submit(sql,"set application_name='p32-duplicate-first';begin;"+actor+'set local role authenticated;'+statement+'select pg_sleep(1.1);commit;')
  ready('p32-duplicate-first');b=pool.submit(sql,auth(statement));ra,rb=a.result(),b.result()
 assert ra.returncode==0 and rb.returncode==0
 assert json.loads(ra.stdout.strip().splitlines()[0])==json.loads(rb.stdout.strip().splitlines()[0])
 assert q(f"select count(*) from public.plannix_schedule_versions where timeline_id='{tid}';")=='2'
 assert q(f"select title from public.plannix_lesson_plans where occurrence_id='{oid}';")=='Changed while publication waited'
 assert q(f"select count(*) from private.plannix_schedule_requests where request_id='{uid(17)}';")=='1'
 assert q('select count(*) from private.plannix_schedule_draft_previews where context_active;')=='0'
 duplicate_seconds=time.monotonic()-started
 doc['effectiveFrom']=q('select p1_fixture.monday()+21;');q(auth(save(1,18)))
 p=preview(19,2);commit_started=time.monotonic();q(auth(commit(p,20)));commit_seconds=time.monotonic()-commit_started
 # A preview timeout has no publication receipt: preserve the saved draft and
 # choices, and request another preview explicitly after contention resolves.
 doc['effectiveFrom']=q('select p1_fixture.monday()+28;');q(auth(save(2,21)))
 tr=q(f"select revision from public.plannix_schedule_timelines where id='{tid}';")
 sr=q(f"select revision from public.plannix_schedule_selection where organisation_id='{org}' and academic_year_id={year};") or 'null'
 timeout_preview=f"select public.plannix_preview_schedule({year},'{tid}','{uid(22)}','publish',{tr},{sr},jsonb_build_object('draftId','{did}','draftRevision',3));"
 with ThreadPoolExecutor(max_workers=2) as pool:
  holder=pool.submit(sql,"set application_name='p32-preview-timeout';begin;select private.plannix_p2_lock('"+org+"');select pg_sleep(3.0);commit;")
  ready('p32-preview-timeout');wait_started=time.monotonic();timed=sql(auth(timeout_preview));preview_timeout_seconds=time.monotonic()-wait_started;assert holder.result().returncode==0
 assert timed.returncode!=0 and 'lock timeout' in timed.stderr
 assert q(f"select count(*) from private.plannix_schedule_previews where id='{uid(22)}';")=='0'
 assert json.loads(q(auth(f"select public.plannix_read_schedule_draft({year},'{did}');")))['document']==doc
 # A duplicate commit times out while the original has a pending receipt. Its
 # absence is not failure: after the holder commits, status alone confirms it.
 p=preview(23,3);statement=commit(p,24)
 with ThreadPoolExecutor(max_workers=2) as pool:
  holder=pool.submit(sql,"set application_name='p32-receipt-timeout';begin;"+actor+'set local role authenticated;'+statement+'select pg_sleep(3.2);commit;')
  ready('p32-receipt-timeout');timed=sql(auth(statement));assert timed.returncode!=0 and 'lock timeout' in timed.stderr
  pending=json.loads(q(auth(f"select public.plannix_schedule_request_status({year},'{uid(24)}');")));assert pending['state']=='not_confirmed'
  committed=holder.result();assert committed.returncode==0
 status=json.loads(q(auth(f"select public.plannix_schedule_request_status({year},'{uid(24)}');")))
 assert status['state']=='committed' and status['result']==json.loads(committed.stdout.strip().splitlines()[0])
 assert q(f"select count(*) from public.plannix_schedule_versions where timeline_id='{tid}';")=='4'
 assert q(f"select count(*) from private.plannix_schedule_requests where request_id='{uid(24)}';")=='1'
 result={'previewLockTimeoutSeconds':round(preview_timeout_seconds,3),'previewTimeoutPreservesSavedDraft':True,'timedOutDuplicateRecoveredByStatusOnly':True,'pendingReceiptAbsenceIsNotFailure':True,'reconciliationPreviewWallSeconds':round(preview_seconds,3),'publicationCommitWallSeconds':round(commit_seconds,3),'plannedOccurrenceCount':int(q(f"select count(*) from public.plannix_lesson_occurrences where timeline_id='{tid}';")),'contentFirstInvalidatesWaitingPublication':True,'concurrentDuplicateOnePublicationAndReceipt':True,'continuingPlanPreserved':True,'duplicateRaceSeconds':round(duplicate_seconds,3)}
 (out/'reconciliation-races.json').write_text(json.dumps(result,indent=2)+'\n');return result
