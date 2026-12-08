"""Compare a synthetic clone's catalog to its unchanged synthetic source."""
import sys,json,pathlib,re,subprocess,hashlib
state=json.loads(pathlib.Path(sys.argv[1]).read_text());base=sys.argv[2];out=pathlib.Path(sys.argv[3]);out.mkdir(parents=True,exist_ok=True)
assert state['syntheticOnly'] and re.fullmatch('lesson_ui_[a-f0-9]{10}',state['database'])
snapshot=re.search(r'snapshot_sql="""(.*?)"""',pathlib.Path('scripts/test-timetable-p3-part5-db.py').read_text(),re.S)[1]
def read(db):return json.loads(subprocess.run(['docker','exec','-i',state['container'],'psql','-XqAt','-U','postgres','-d',db,'-v','ON_ERROR_STOP=1'],input=snapshot,text=True,check=True,capture_output=True).stdout)
before=json.loads(pathlib.Path(base).read_text());after=read(state['database']);bf={x['signature']:x for x in before['routines']};af={x['signature']:x for x in after['routines']}
changed={k for k in bf if bf[k]['definition']!=af[k]['definition']}
expected={'private.plannix_schedule_guard()','private.plannix_schedule_week_code(uuid,date)','private.plannix_p33_week_code(uuid,date,date,jsonb)','plannix_read_lesson_week(uuid,date,uuid)','private.plannix_p35_read_lesson_week(uuid,uuid,date,uuid)'}
assert changed==expected,changed
for k,b in bf.items():assert {p:v for p,v in b.items() if p!='definition'}=={p:v for p,v in af[k].items() if p!='definition'},k
assert before['policies']==after['policies']
at={t['name']:t for t in after['tables']}
for t in before['tables']:
 a=at[t['name']];assert {k:v for k,v in t.items() if k!='columns'}=={k:v for k,v in a.items() if k!='columns'},t['name']
 cols={c['name']:c for c in a['columns'] or []}
 for col in t['columns'] or []:assert col==cols[col['name']],(t['name'],col['name'])
new=sorted(set(af)-set(bf));assert len(new)==8,new
for x in new:
 # Application ACL bounds are also exercised through has_function_privilege in contracts.py.
 assert 'plannix_calendar_' in x or 'plannix_saved_calendar_' in x or 'plannix_apply_saved_calendar' in x or 'plannix_closure_plan_history' in x,x
report={'existingBodiesChanged':sorted(changed),'newRoutines':new,'existingRoutineSecurityAndAclsUnchanged':True,'existingTableAndColumnPermissionsAndRlsUnchanged':True,'policiesUnchanged':True,'existingTableCount':len(before['tables']),'newTables':['private.plannix_calendar_requests','private.plannix_calendar_transfer_history'],'newColumns':['public.plannix_schedule_versions.phase_closures','public.plannix_lesson_exceptions.closure_transfer_request_id','public.plannix_lesson_exceptions.closure_transfer_content_revision'],'migrationSha256':hashlib.sha256(pathlib.Path('supabase/migrations/20261208120000_add_saved_calendar_closures.sql').read_bytes()).hexdigest()}
for name,data in [('catalog-comparison.json',report),('base-catalog.json',before),('final-catalog.json',after)]: (out/name).write_text(json.dumps(data,indent=2)+'\n')
print(json.dumps(report))
