"""Held-session races against the isolated database, using the real user-scoped edit RPCs."""
import json,time
from concurrent.futures import ThreadPoolExecutor

def run(sql,repo,out):
 actor="set local request.jwt.claim.sub='01000000-0000-4000-8000-000000000001';"
 year="'21000000-0000-4000-8000-000000000001'"
 def query(q):
  r=sql(q);assert r.returncode==0,'Part2 SQL failed: '+r.stderr[:450]
  return r.stdout.strip().splitlines()[-1] if r.stdout.strip() else ''
 def uid(n):return 'a3000000-0000-4000-8000-'+str(n).zfill(12)
 org=query('select organisation_id from public.plannix_academic_years where id='+year)
 tid=json.loads(query('begin;'+actor+f"select public.plannix_prepare_schedule({year},'{uid(1)}');commit;"))['timelineId']
 query('begin;'+actor+f"select private.plannix_p1_allocate('{tid}',0,p1_fixture.today(),1,p1_fixture.monday(),p1_fixture.big_periods(),p1_fixture.big_lines());commit;")
 ids=json.loads(query(f"select jsonb_agg(id order by base_date,period_id) from public.plannix_lesson_occurrences where timeline_id='{tid}';"))
 def literal(v):return "'"+json.dumps(v).replace("'","''")+"'::jsonb"
 def cmd(action,index=0,**extra):
  v=json.loads(query(f"select jsonb_build_object('expected',private.plannix_edit_expected(v),'expectedTimelineRevision',t.revision,'expectedSelectionRevision',(select revision from public.plannix_schedule_selection where organisation_id=t.organisation_id and academic_year_id=t.academic_year_id)) from private.plannix_edit_lessons v join public.plannix_schedule_timelines t on t.id=v.timeline_id where v.id='{ids[index]}';"))
  return {**v,'action':action,'occurrenceId':ids[index],**extra}
 def preview(n,c):
  query('begin;'+actor+f"set local role authenticated;select public.plannix_preview_lesson_edit({year},'{tid}','{uid(n)}',{literal(c)});commit;")
 def commit(n,op):
  h=query(f"select candidate_hash from private.plannix_lesson_edit_previews where id='{uid(n)}';")
  return f"select public.plannix_commit_lesson_edit({year},'{uid(n)}','{uid(op)}','{h}');"
 def apply(n,c):
  preview(n,c);return json.loads(query('begin;'+actor+'set local role authenticated;'+commit(n,n+1000)+'commit;'))
 def ready(name):
  for _ in range(100):
   if query("select exists(select 1 from pg_stat_activity where application_name='"+name+"' and wait_event='PgSleep');")=='t':return
   time.sleep(.02)
  raise AssertionError('Part2 holder not ready')
 def race(holder,waiter,name):
  with ThreadPoolExecutor(max_workers=2) as pool:
   a=pool.submit(sql,"set application_name='"+name+"';begin;"+actor+holder+'select pg_sleep(1.1);commit;')
   ready(name);b=pool.submit(sql,'begin;'+actor+waiter+'commit;');return a.result(),b.result()
 preview(10,cmd('content',plan={'title':'Winner','notes':'Synthetic notes'}));preview(11,cmd('content',plan={'title':'Loser','notes':''}))
 a,b=race('set local role authenticated;'+commit(10,101),'set local role authenticated;'+commit(11,102),'edit-planning-race')
 assert a.returncode==0 and b.returncode!=0 and 'P2E_LESSON_CHANGED' in b.stderr
 assert query(f"select title from public.plannix_lesson_plans where occurrence_id='{ids[0]}';")=='Winner'
 resource=uid(5000)
 preview(20,cmd('content',1,resources=[{'op':'add','id':resource,'url':'https://example.test/concurrent','label':'Synthetic link','order':0}]))
 a,b=race('set local role authenticated;'+commit(20,201),'set local role authenticated;'+commit(20,201),'edit-duplicate-race')
 assert a.returncode==0 and b.returncode==0
 assert query(f"select count(*) from public.plannix_lesson_resources where id='{resource}';")=='1'
 # Cancel an occurrence to open a typed teaching slot; two independent sources compete.
 target=json.loads(query(f"select jsonb_build_object('date',lesson_date,'periodVersionId',period_version,'periodId',period_id) from private.plannix_edit_lessons where id='{ids[2]}';"))
 apply(30,cmd('cancel',2));preview(31,cmd('move',0,**target));preview(32,cmd('move',1,**target))
 a,b=race('set local role authenticated;'+commit(31,301),'set local role authenticated;'+commit(32,302),'edit-slot-race')
 assert a.returncode==0 and b.returncode!=0 and 'P2E_DESTINATION_OCCUPIED' in b.stderr
 # The actual database exclusion constraint also works without the preview builder.
 apply(40,cmd('cancel',3));apply(41,cmd('cancel',4))
 span="tsrange((p1_fixture.monday()+5)::timestamp+interval '9 hours',(p1_fixture.monday()+5)::timestamp+interval '10 hours','[)')"
 raw=lambda index:f"insert into private.plannix_lesson_occupancy values('{ids[index]}','{tid}','{org}',{span});set constraints private.plannix_lesson_occupancy_no_overlap immediate;"
 a,b=race(raw(3),raw(4),'edit-exclusion-race')
 assert a.returncode==0 and b.returncode!=0 and 'conflicting key value violates exclusion constraint' in b.stderr
 query(f"delete from private.plannix_lesson_occupancy where occurrence_id='{ids[3]}';")
 # A URL added to an intervening blank changes the whole bulk preview, not just the pivot token.
 preview(50,cmd('push'))
 dest=query(f"select q.id from private.plannix_edit_lessons q join private.plannix_edit_lessons p on p.id='{ids[0]}' where q.timeline_id='{tid}' and not q.cancelled and not q.superseded and (q.lesson_date,q.start_time,q.id)>(p.lesson_date,p.start_time,p.id) order by q.lesson_date,q.start_time,q.id limit 1;")
 index=ids.index(dest);apply(51,cmd('content',index,resources=[{'op':'add','id':uid(5001),'url':'https://example.test/intervening','label':'Intervening','order':0}]))
 rejected=sql('begin;'+actor+'set local role authenticated;'+commit(50,501)+'commit;')
 assert rejected.returncode!=0 and 'P2E_PREVIEW_CHANGED' in rejected.stderr
 assert query(f"select title from public.plannix_lesson_plans where occurrence_id='{ids[0]}';")=='Winner'
 # Fail after earlier rows have changed: all plans, resources, counters and receipt roll back.
 apply(60,cmd('content',resources=[{'op':'add','id':uid(5002),'url':'https://example.test/rollback','label':'Synthetic injected failure','order':0}]))
 preview(61,cmd('push'))
 digest=lambda:query(f"select md5(jsonb_agg(to_jsonb(v) order by id)::text) from private.plannix_edit_lessons v where timeline_id='{tid}';")
 before=digest()
 query("create function private.edit_fixture_failure() returns trigger language plpgsql as $$begin if new.label='Synthetic injected failure' then raise exception 'Synthetic injected failure';end if;return new;end$$;create trigger edit_fixture_failure before insert on public.plannix_lesson_resources for each row execute function private.edit_fixture_failure();")
 failed=sql('begin;'+actor+'set local role authenticated;'+commit(61,601)+'commit;')
 assert failed.returncode!=0 and 'Synthetic injected failure' in failed.stderr and digest()==before
 assert query(f"select count(*) from private.plannix_schedule_requests where request_id='{uid(601)}';")=='0'
 query('drop trigger edit_fixture_failure on public.plannix_lesson_resources;drop function private.edit_fixture_failure();')
 # A pull must also roll back after writing a destination and then failing on a URL.
 apply(62,cmd('content',index,resources=[{'op':'add','id':uid(5003),'url':'https://example.test/pull-rollback','label':'Synthetic pull failure','order':1}]))
 preview(63,cmd('pull'));before_pull=digest()
 query("create function private.edit_fixture_failure() returns trigger language plpgsql as $$begin if new.label='Synthetic pull failure' then raise exception 'Synthetic pull failure';end if;return new;end$$;create trigger edit_fixture_failure before insert on public.plannix_lesson_resources for each row execute function private.edit_fixture_failure();")
 failed=sql('begin;'+actor+'set local role authenticated;'+commit(63,631)+'commit;')
 assert failed.returncode!=0 and 'Synthetic pull failure' in failed.stderr and digest()==before_pull
 assert query(f"select count(*) from private.plannix_schedule_requests where request_id='{uid(631)}';")=='0'
 query('drop trigger edit_fixture_failure on public.plannix_lesson_resources;drop function private.edit_fixture_failure();')
 # Archive after preview: no new archived-room assignment can slip through.
 preview(70,cmd('room',roomId='91000000-0000-4000-8000-000000000001'))
 query("begin;"+actor+"update public.plannix_rooms set is_active=false where id='91000000-0000-4000-8000-000000000001';commit;")
 archived=sql('begin;'+actor+'set local role authenticated;'+commit(70,701)+'commit;')
 assert archived.returncode!=0 and 'P2E_ACTIVE_ROOM_REQUIRED' in archived.stderr
 query("begin;"+actor+"update public.plannix_rooms set is_active=true where id='91000000-0000-4000-8000-000000000001';commit;")
 # Move a second lesson ahead before its nominal date completes.
 future_target=json.loads(query(f"select jsonb_build_object('date',lesson_date,'periodVersionId',period_version,'periodId',period_id) from private.plannix_edit_lessons where id='{ids[30]}';"))
 apply(75,cmd('cancel',30));apply(76,cmd('move',1,**future_target))
 # Advance only the disposable clock while a bulk request waits; yesterday cannot be changed.
 preview(80,cmd('push'))
 with ThreadPoolExecutor(max_workers=2) as pool:
  a=pool.submit(sql,"set application_name='edit-midnight-holder';begin;select private.plannix_p2_lock('"+org+"');select pg_sleep(1.3);commit;")
  ready('edit-midnight-holder')
  b=pool.submit(sql,"set application_name='edit-midnight-waiter';begin;"+actor+'set local role authenticated;'+commit(80,801)+'commit;')
  for _ in range(100):
   if query("select exists(select 1 from pg_stat_activity where application_name='edit-midnight-waiter' and wait_event_type='Lock');")=='t':break
   time.sleep(.01)
  else:raise AssertionError('Bulk waiter did not block')
  query('update p1_fixture.clock_offset set days=1;')
  failed=b.result();assert a.result().returncode==0 and failed.returncode!=0 and 'P2E_COMPLETED_OR_CANCELLED' in failed.stderr
 assert query(f"select count(*) from private.plannix_schedule_requests where request_id='{uid(801)}';")=='0'
 # The moved lesson still occurs in the future despite its old nominal date.
 # Explicit changes must leave the now-completed original day empty and unchanged.
 old_week=query('select p1_fixture.monday();')
 old_day=query(f"select base_date from public.plannix_lesson_occurrences where id='{ids[1]}';")
 original_day=lambda:query(f"select md5(coalesce(jsonb_agg(to_jsonb(v) order by id),'[]')::text) from private.plannix_edit_lessons v where timeline_id='{tid}' and lesson_date='{old_day}';")
 old_display=original_day()
 apply(77,cmd('room',1,roomId='91000000-0000-4000-8000-000000000001'))
 assert original_day()==old_display
 apply(78,cmd('push',1))
 assert original_day()==old_display
 apply(79,cmd('cancel',1))
 assert original_day()==old_display
 # Own past planning is still a content operation; no scheduling correction capability is added.
 schedule_before=query(f"select jsonb_build_array(lesson_date,period_id,room_id) from private.plannix_edit_lessons where id='{ids[0]}';")
 apply(90,cmd('content',plan={'title':'Own past notes','notes':'https://example.test/preserved'}))
 assert query(f"select jsonb_build_array(lesson_date,period_id,room_id) from private.plannix_edit_lessons where id='{ids[0]}';")==schedule_before
 query('update p1_fixture.clock_offset set days=0;')
 result={'competingPlanOneWinner':True,'concurrentDuplicateOneResource':True,'competingMovesOneWinner':True,'independentExclusionRace':True,'interveningResourceInvalidatesBulk':True,'bulkFailureFullRollback':True,'pullFailureFullRollback':True,'archivingRejectsNewAssignment':True,'LondonMidnightAfterLockRejectsBulk':True,'ownPastNotesLeaveScheduleIntact':True,'futureRescheduleLeavesCompletedOriginalDateIntact':True,'occurrences':len(ids)}
 (out/'lesson-edit-races.json').write_text(json.dumps(result,indent=2)+'\n');return result
