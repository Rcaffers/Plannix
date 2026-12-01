"""Retained P3.6 SQL gate, reused after the academic-year correction migration."""
import re
from pathlib import Path
from p33_regression_coverage import verify_mapping

def run_regressions(REPO,sql_result,out):
 coverage=verify_mapping(REPO)
 (out/'restored-contract-accounting.json').write_text(__import__('json').dumps(coverage,indent=2))
 report={'suites':{}}
 suites=[('../timetable-p3-part6/contracts.sql',None),('../../supabase/tests/personal_organisation_onboarding.test.sql',40),('../../supabase/tests/academic_year_save.test.sql',None),('../timetable-p3-part5/contracts.sql',None),('../timetable-p3-part4/contracts.sql',None),('foundation.sql',None),('../timetable-p2-part2/contracts.sql',68),('../timetable-p3-part3/restored-drafts.sql',85),('../timetable-p3-part3/restored-reconciliation.sql',65),('../timetable-p3-part3/restored-workspace.sql',22),('../timetable-p3-part3/date-contracts.sql',59),('../timetable-p3-part3/isolation-contracts.sql',18),('cycle-rule-required.sql',9),('resources-metadata.sql',31),('../../supabase/tests/rooms_foundation.test.sql',172),('../../supabase/tests/timetable_session_persistence.test.sql',84),('../../supabase/tests/morning_summary_preferences.test.sql',None),('../../supabase/tests/morning_summary_delivery.test.sql',None),('../../supabase/tests/morning_summary_pilot.test.sql',None),('../../supabase/tests/morning_summary_current_session.test.sql',None),('../../supabase/tests/morning_summary_detail_consent.test.sql',None)]
 suite_failures=[]
 for filename,count in suites:
  source=(REPO/'tests/timetable-p1'/filename).read_text()
  if filename.startswith(('../timetable-p3-part3/','../timetable-p3-part4/','../timetable-p3-part5/')) or filename in ('../timetable-p3-part1/contracts.sql','../timetable-p3-part2/contracts.sql'):
   header=(REPO/'tests/timetable-p1/foundation.sql').read_text().split('insert into p1_state values')[0]
   header=header.replace('select extensions.no_plan();',"select extensions.no_plan();create or replace function private.plannix_schedule_london_date(instant timestamptz) returns date language sql immutable strict set search_path='' as $$select '2026-11-25'::date$$;",1)
   layout_json=(REPO/'tests/timetable-p1/supported-layouts.json').read_text().replace("'","''")
   header+="select set_config('p3.test_layouts','"+layout_json+"',true);"
   source=header+source
   if 'timetable-p3-part1/' in filename:
    source=source.replace("'23514','P1_PLANNED_FUTURE_CONFLICT','commit rechecks planning after draft review'","'40001','P32_STALE_RECONCILIATION','commit rechecks planning after draft review'")
  if filename=='resources-metadata.sql':
   # This probe creates a new partial initial year. It must not rewrite a year
   # that already contains unrelated published fixture timelines. The original
   # two assertions and the account-erasure probe remain byte-for-byte intact.
   old="update public.plannix_academic_years set start_date=pg_temp.monday()+11 where id='21000000-0000-4000-8000-000000000001';"
   new="insert into public.plannix_academic_years(id,organisation_id,name,start_date,end_date) select '21000000-0000-4000-8000-000000000009',organisation_id,'Independent partial initial year',pg_temp.monday()+11,end_date from public.plannix_academic_years where id='21000000-0000-4000-8000-000000000001';insert into public.plannix_classes(id,organisation_id,academic_year_id,name,frequency) select '41000000-0000-4000-8000-000000000009',organisation_id,'21000000-0000-4000-8000-000000000009','Partial initial class',5 from public.plannix_academic_years where id='21000000-0000-4000-8000-000000000009';"
   assert old in source;source=source.replace(old,new)
   source=source.replace("values('partial_year',private.plannix_p1_prepare('21000000-0000-4000-8000-000000000001'))", "values('partial_year',private.plannix_p1_prepare('21000000-0000-4000-8000-000000000009'))")
   source=source.replace("key='partial_year'),0,pg_temp.monday()+11,2,pg_temp.monday()+7,pg_temp.periods(),pg_temp.lines())", "key='partial_year'),0,pg_temp.monday()+11,2,pg_temp.monday()+7,pg_temp.periods(),replace(pg_temp.lines()::text,'41000000-0000-4000-8000-000000000001','41000000-0000-4000-8000-000000000009')::jsonb)")
  if filename=='foundation.sql':
   source=source.replace("12,'all twelve new relations included in privilege tests'","13,'all thirteen new relations included in privilege tests'")
  if filename=='resources-metadata.sql':
   # The old probe moved into an occupied P1 slot. Keep its resource-preservation
   # assertion but select the free P2 using the new typed destination contract.
   source=source.replace('plannix_lesson_exceptions(occurrence_id,timeline_id,organisation_id,date_override) select id,timeline_id,organisation_id,base_date+1 from lesson;', "plannix_lesson_exceptions(occurrence_id,timeline_id,organisation_id,date_override,target_version_id,target_period_id,start_time,end_time,period_label) select id,timeline_id,organisation_id,base_date+1,version_id,'33000000-0000-4000-8000-000000000002','10:00','11:00','P2' from lesson;")
   layout_json=(REPO/'tests/timetable-p1/supported-layouts.json').read_text().replace("'","''")
   source=source.replace('select extensions.no_plan();',"select extensions.no_plan();select set_config('p1.test_layouts','"+layout_json+"',true);",1)
  if 'timetable-p3-part1/' in filename or 'timetable-p3-part2/' in filename:
   source=source.replace("'40001','P32_STALE_RECONCILIATION'","'40001','P33_PLANS_CHANGED'") if 'timetable-p3-part1/' in filename else source.replace("select pg_temp.commit(4,4)$$,'40001','P32_STALE_RECONCILIATION'","select pg_temp.commit(4,4)$$,'40001','P33_PLANS_CHANGED'").replace("select pg_temp.commit(10,10)$$,'40001','P32_STALE_RECONCILIATION'","select pg_temp.commit(10,10)$$,'40001','P33_PLANS_CHANGED'")
  r=sql_result(source);log_name=('p35-'+Path(filename).name if 'timetable-p3-part5/' in filename else 'p34-'+Path(filename).name if 'timetable-p3-part4/' in filename else Path(filename).name if 'timetable-p3-part3/' in filename else 'reconciliation-contracts.sql' if 'timetable-p3-part2/' in filename else 'draft-contracts.sql' if 'timetable-p3-part1/' in filename else ('lesson-edit-'+Path(filename).name if 'timetable-p2-part2/' in filename else Path(filename).name));(out/(log_name+'.log')).write_text(r.stdout+r.stderr)
  oks=len(re.findall(r'^ok \d+',r.stdout,re.M));bad=re.findall(r'^not ok.*|^ERROR:.*|.*Looks like.*',r.stdout+r.stderr,re.M)
  if not (r.returncode==0 and oks>0 and (count is None or oks==count) and not bad):
   suite_failures.append(filename);continue
  assert re.search(r'^1\.\.'+str(oks)+r'$',r.stdout,re.M),'TAP plan mismatch'
  report['suites'][filename]=oks
 assert not suite_failures,'SQL suites failed: '+', '.join(suite_failures)
 return report['suites']
