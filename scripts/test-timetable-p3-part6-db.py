#!/usr/bin/env python3
"""Disposable-only characterisation/catalog runner. No database URL or existing target accepted."""
import argparse,hashlib,json,os,platform,re,secrets,shutil,socket,subprocess,tempfile,time
from pathlib import Path
from p33_regression_coverage import verify_mapping
REPO=Path(__file__).resolve().parents[1]
p=argparse.ArgumentParser(description=__doc__);p.add_argument('--output',required=True,type=Path);p.add_argument('--consumers-only',action='store_true',help='Focused consumer browser development run, not full gate');p.add_argument('--p35-sql-only',action='store_true',help='Focused development SQL only; not a full gate');p.add_argument('--date-backend',action='store_true',help='Run date-boundary SQL and races before date controls');p.add_argument('--browser-only',action='store_true',help='Development browser run; not a full validation gate');p.add_argument('--serve-preview',action='store_true',help='Keep a local-only disposable preview open until Ctrl-C; never opens the release gate');p.add_argument('--cycle-acceptance',action='store_true',help='Run the confirmed teaching-week acceptance gate only');p.add_argument('--dated-browser-only',action='store_true',help='Focused development run, not the full gate');p.add_argument('--preview-only',action='store_true',help='Fresh local synthetic preview only; not test evidence. Requires --serve-preview.');p.add_argument('--card-browser-only',action='store_true',help='Presentation-focused browser/editor/action/sizing checks; SQL assertions and HTTP suites are not rerun.');p.add_argument('--setup-only',action='store_true',help='Focused P3.6 integration development run');args=p.parse_args();args.consumers_only=args.consumers_only or args.setup_only;args.dated_browser_only=args.dated_browser_only or args.card_browser_only;args.browser_only=args.browser_only or args.dated_browser_only or args.preview_only or args.consumers_only
assert not args.preview_only or args.serve_preview,'--preview-only requires --serve-preview'
out=args.output.resolve();out.mkdir(parents=True,exist_ok=True)
coverage=verify_mapping(REPO)
(out/'restored-contract-accounting.json').write_text(json.dumps(coverage,indent=2)+'\n')
cli=REPO/'node_modules/.bin/supabase'
env={k:v for k,v in os.environ.items() if k in ['PATH','HOME','USER','LOGNAME','TMPDIR','LANG','SHELL']}
env['DOTENV_CONFIG_PATH']='/dev/null'
# Use only the locally installed platform binary; the version gate below remains mandatory.
cli_arch={'x86_64':'x64','aarch64':'arm64'}.get(platform.machine(),platform.machine())
cli_binary=REPO/f'node_modules/@supabase/cli-{platform.system().lower()}-{cli_arch}/bin/supabase'
if cli_binary.is_file(): env['SUPABASE_CLI_BINARY_OVERRIDE']=str(cli_binary.resolve())
def run(a,cwd=REPO,stdin=None):
 return subprocess.run([str(x) for x in a],cwd=cwd,env=env,input=stdin,text=True,capture_output=True,timeout=240)
def checked(a,cwd=REPO):
 r=run(a,cwd)
 if r.returncode!=0 and Path(str(a[0])).name=='supabase':
  (out/'local-cli-failure.log').write_text(r.stdout+r.stderr);(out/'local-cli-failure.log').chmod(0o600)
 assert r.returncode==0,'Local disposable command failed (raw output withheld)';return r.stdout
assert checked([cli,'--version']).strip()=='2.114.0','Requires repository-pinned Supabase CLI 2.114.0'
root=Path(tempfile.mkdtemp(prefix='plannix-timetable-p1-'));project=root.name
baseline='supabase_db_'+project;name='plannix-timetable-p1-'+secrets.token_hex(5);volume=None;container_id=None
cleanup_ok=False;report={'kind':'P3-Part6-personal-setup','base':checked(['git','rev-parse','HEAD']).strip(),'suites':{},'regressionCoverage':coverage}
def inspect(n):
 r=run(['docker','container','inspect',n]);return json.loads(r.stdout)[0] if r.returncode==0 else None
def sql(source):
 c=inspect(name);assert c and c['Id']==container_id and c['HostConfig']['NetworkMode']=='none' and c['Config']['Labels'].get('plannix.timetable.p1')=='true'
 return run(['docker','exec','-i',name,'psql','-X','-qAt','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'],stdin=source)
try:
 # Reserve-check a contiguous unused range; CLI startup failure is fatal, never stop other processes.
 for start in range(59621,60000,20):
  held=[]
  try:
   for port in range(start,start+9):
    s=socket.socket();held.append(s);s.bind(('127.0.0.1',port))
   break
  except OSError:continue
  finally:
   for s in held:s.close()
 else:raise AssertionError('No unused local port range')
 checked([cli,'init'],root);config=root/'supabase/config.toml';s=config.read_text();s=re.sub(r'project_id = "[^"]+"','project_id = "'+project+'"',s)
 for i in range(9):s=s.replace(str(54321+i),str(start+i))
 config.write_text(s)
 checked([cli,'start','-x','gotrue,storage-api,postgrest,kong,studio,imgproxy,edge-runtime,logflare,vector,realtime,postgres-meta,mailpit,supavisor'],root)
 c=inspect(baseline);assert c and c['Name']=='/'+baseline
 volume=next(x['Name'] for x in c['Mounts'] if x['Destination']=='/var/lib/postgresql/data');assert volume=='supabase_db_'+project
 checked(['docker','rm','-f',baseline])
 # Fresh empty CLI database, now isolated from all networks and ports. Never load .env.
 a=['docker','run','-d','--name',name,'--network','none','--label','plannix.timetable.p1=true','--mount','type=volume,source='+volume+',target=/var/lib/postgresql/data']
 for k in ['POSTGRES_PASSWORD','PGPASSWORD','JWT_SECRET']:a+=['--env',k+'='+secrets.token_urlsafe(48)]
 a+=['--env','JWT_EXP=3600','--entrypoint',c['Config']['Entrypoint'][0],c['Config']['Image']]+c['Config']['Cmd']
 container_id=checked(a).strip()
 for _ in range(120):
  if run(['docker','exec',name,'pg_isready','-U','postgres']).returncode==0:break
  time.sleep(.25)
 else:raise AssertionError('Disposable DB not ready')
 migrations=sorted((REPO/'supabase/migrations').glob('*.sql'));assert len(migrations)==55,'Re-review the fixture base before changing migration count'
 manifest=json.loads((REPO/'tests/timetable-p3-part6/migration-review-manifest.json').read_text())
 assert report['base']==manifest['base'],'Checkout is not the exact P3.5 base'
 assert run(['git','merge-base','--is-ancestor',manifest['base'],'HEAD']).returncode==0,'Checkout does not descend from the exact P3.5 base'
 committed=checked(['git','ls-tree','-r','--name-only',manifest['base'],'supabase/migrations']).splitlines()
 for path in committed:
  content=subprocess.check_output(['git','show',manifest['base']+':'+path],cwd=REPO,env=env)
  assert (REPO/path).read_bytes()==content,'Committed migration changed: '+path
 assert len(committed)==55 and len(migrations)==len(committed)
 verified_hashes={f.name:hashlib.sha256(f.read_bytes()).hexdigest() for f in migrations if f.name in manifest['migrations']}
 assert verified_hashes==manifest['migrations'],'Unexpected migration outside the exact P3.5 base'
 report['migrationVerification']={'base':manifest['base'],'checkoutHead':report['base'],'committedMigrationsByteMatched':len(committed),'hashes':verified_hashes,'comparisonResult':'pending catalog comparison'}

 snapshot_sql="""select jsonb_build_object('routines',(select jsonb_agg(jsonb_build_object('signature',p.oid::regprocedure::text,'volatility',p.provolatile,'parallel',p.proparallel,'strict',p.proisstrict,'leakproof',p.proleakproof,'language',p.prolang,'acl',p.proacl,'owner',p.proowner,'definer',p.prosecdef,'config',p.proconfig,'definition',pg_get_functiondef(p.oid)) order by p.oid::regprocedure::text) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.prokind='f'),'policies',(select jsonb_agg(to_jsonb(p) order by schemaname,tablename,policyname) from pg_policies p),'tables',(select jsonb_agg(jsonb_build_object('name',n.nspname||'.'||c.relname,'acl',c.relacl,'owner',c.relowner,'rls',c.relrowsecurity,'force',c.relforcerowsecurity,'columns',(select jsonb_agg(jsonb_build_object('name',a.attname,'acl',a.attacl,'effective',(select jsonb_agg(jsonb_build_array(r.rolname,v.priv,has_column_privilege(r.oid,c.oid,a.attnum,v.priv)) order by r.rolname,v.priv) from pg_roles r cross join unnest(array['SELECT','INSERT','UPDATE','REFERENCES'])v(priv))) order by a.attnum) from pg_attribute a where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped),'effective',(select jsonb_agg(jsonb_build_array(r.rolname,v.priv,has_table_privilege(r.oid,c.oid,v.priv)) order by r.rolname,v.priv) from pg_roles r cross join unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'])v(priv))) order by n.nspname,c.relname) from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind in ('r','p') and n.nspname not like 'pg_%' and n.nspname<>'information_schema'));"""
 base_catalog=None
 for f in migrations:
  if f.name in manifest['migrations']:
   r=sql(snapshot_sql);assert r.returncode==0;base_catalog=json.loads(r.stdout)
  s=f.read_text()
  if not re.search(r'^begin;',s,re.I|re.M):s='BEGIN;\n'+s+'\nCOMMIT;'
  r=sql(s)
  if r.returncode!=0:(out/'migration-failure.log').write_text(r.stdout+r.stderr)
  assert r.returncode==0,'Migration failed: '+f.name
 report['migrationsApplied']=len(migrations)
 r=sql(snapshot_sql);assert r.returncode==0;after=json.loads(r.stdout)
 # All 55 replayed files byte-match the exact committed base; no later SQL exists.
 if base_catalog is None: base_catalog=after
 after_f={f['signature']:f for f in after['routines']}
 changed_defs=[]
 for f in base_catalog['routines']:
  other=after_f.get(f['signature']);assert other is not None,'Existing routine removed'
  assert {k:v for k,v in f.items() if k!='definition'}=={k:v for k,v in other.items() if k!='definition'},'Existing routine ACL/security changed'
  if f['definition']!=other['definition']:changed_defs.append(f['signature'])
 assert set(changed_defs)==set(manifest['changedExistingSignatures']),'Reviewed function inventory mismatch'
 report['migrationVerification'].update(comparisonResult='verified',changedDistinctExistingSignatures=sorted(changed_defs),existingSignaturesOwnersSecuritySearchPathsAndAclsUnchanged=True,baseCatalog='base-permissions.json',finalCatalog='final-permissions.json')
 (out/'exact-base-comparison.json').write_text(json.dumps(report['migrationVerification'],indent=2)+'\n')
 added=set(after_f)-{v['signature'] for v in base_catalog['routines']}
 assert added==set(manifest['newPrivateSignatures']),'Unexpected added routine'
 for signature in added:
  f=after_f[signature]
  assert f['owner']==after_f['plannix_morning_summary_snapshot(uuid,uuid,date)']['owner'],'New helper owner mismatch'
  assert f['definer']==signature.startswith('private.plannix_p35_legacy_summary_snapshot('),'New helper security mode mismatch'
  assert any(c.startswith('search_path=') and c[12:] in ['', '""'] for c in f['config'] or []),'Unsafe new helper search path'
  assert not any(a.split('=')[0] in ('','anon','authenticated','service_role') and 'X' in a.split('=')[1].split('/')[0] for a in f.get('acl') or []),'New helper exposed'
 report['changedExistingDefinitions']=changed_defs
 before_p={x['schemaname']+'.'+x['tablename']+'.'+x['policyname']:x for x in base_catalog['policies']};after_p={x['schemaname']+'.'+x['tablename']+'.'+x['policyname']:x for x in after['policies']}
 assert all(after_p.get(k)==v for k,v in before_p.items()) and len(after_p)==len(before_p),'Unexpected policy change'
 after_t={x['name']:x for x in after['tables']}
 assert set(after_t)=={x['name'] for x in base_catalog['tables']},'Unexpected added or removed table'
 for x in base_catalog['tables']:
  y=after_t.get(x['name']);assert y is not None
  assert {k:v for k,v in x.items() if k!='columns'}=={k:v for k,v in y.items() if k!='columns'},'P2 changed existing table grants/RLS/owners'
  ac={c['name']:c for c in y['columns'] or []}
  assert all(c==ac.get(c['name']) for c in x['columns'] or []),'P2 changed existing column privileges'
 report['addedColumns']=[t['name']+'.'+c['name'] for t in after['tables'] if t['name'] in {x['name'] for x in base_catalog['tables']} for c in t['columns'] or [] if c['name'] not in {bc['name'] for bt in base_catalog['tables'] if bt['name']==t['name'] for bc in bt['columns'] or []}]
 assert set(report['addedColumns'])==set()
 report['permissions']={'policiesAdded':0,'policiesChanged':0,'policiesRemoved':0,'existingTableGrantsUnchanged':len(base_catalog['tables'])}
 (out/'base-permissions.json').write_text(json.dumps(base_catalog,sort_keys=True)+'\n')
 (out/'final-permissions.json').write_text(json.dumps(after,sort_keys=True)+'\n')
 (out/'permission-comparison.json').write_text(json.dumps(report['permissions'],indent=2)+'\n')
 r=sql((REPO/'tests/timetable-p3-part3/catalog.sql').read_text());assert r.returncode==0,'P2 catalog failed'
 p2_catalog=json.loads(r.stdout);(out/'p2-catalog.json').write_text(json.dumps(p2_catalog,indent=2)+'\n')
 assert all(not privilege[2] for table in p2_catalog['tables'] for privilege in table['appPrivileges']),'P2 private table effective grant found'
 assert all(table['rls'] for table in p2_catalog['tables']),'P2 private RLS missing'
 report['permissions']['rolesCompared']=len(p2_catalog['roles'])
 for f in p2_catalog['functions']:
  routine_name=f['signature'].split('(')[0].removeprefix('public.')
  if f['signature'].startswith(('private.plannix_edit_','private.plannix_p3_','private.plannix_p32_','private.plannix_p33_')):
   assert not any(f['appExecute'].values()),'An internal edit helper is exposed'
  if routine_name in ['plannix_schedule_workspace','plannix_save_schedule_draft','plannix_read_schedule_draft','plannix_preview_lesson_edit','plannix_commit_lesson_edit','plannix_read_lesson_week','plannix_lesson_destination_periods']:
   assert f['appExecute']=={'anon':False,'authenticated':True,'service_role':False},'Unexpected lesson RPC grant'
   assert f['definer']==(routine_name!='plannix_read_lesson_week'),'Unexpected lesson RPC security mode'
   assert any(c.startswith('search_path=') and c[12:] in ['', '""'] for c in f['config'] or []),'Unsafe lesson RPC search path'
 r=sql((REPO/'tests/timetable-p1/catalog.sql').read_text());assert r.returncode==0,'Catalog read failed'
 (out/'catalog.json').write_text(json.dumps(json.loads(r.stdout),indent=2,sort_keys=True)+'\n')
 r=sql((REPO/'tests/timetable-p1/schema-catalog.sql').read_text());assert r.returncode==0,'Detailed catalog read failed'
 (out/'schema-catalog.json').write_text(json.dumps(json.loads(r.stdout),indent=2)+'\n')
 suites=[('../timetable-p3-part6/contracts.sql',None),('../../supabase/tests/personal_organisation_onboarding.test.sql',40),('../../supabase/tests/academic_year_save.test.sql',None),('../timetable-p3-part5/contracts.sql',None),('../timetable-p3-part4/contracts.sql',None),('foundation.sql',None),('../timetable-p2-part2/contracts.sql',68),('../timetable-p3-part3/restored-drafts.sql',85),('../timetable-p3-part3/restored-reconciliation.sql',65),('../timetable-p3-part3/restored-workspace.sql',22),('../timetable-p3-part3/date-contracts.sql',59),('../timetable-p3-part3/isolation-contracts.sql',18),('cycle-rule-required.sql',9),('resources-metadata.sql',31),('../../supabase/tests/rooms_foundation.test.sql',172),('../../supabase/tests/timetable_session_persistence.test.sql',84),('../../supabase/tests/morning_summary_preferences.test.sql',None),('../../supabase/tests/morning_summary_delivery.test.sql',None),('../../supabase/tests/morning_summary_pilot.test.sql',None),('../../supabase/tests/morning_summary_current_session.test.sql',None),('../../supabase/tests/morning_summary_detail_consent.test.sql',None)]
 if not args.browser_only:
  scheduled={str((REPO/'tests/timetable-p1'/name).resolve().relative_to(REPO)) for name,_ in suites}
  assert set(coverage['targetSuites'])<=scheduled,'Restored suites missing from standard runner'
 if args.p35_sql_only:suites=suites[:1]
 if args.browser_only:suites=[]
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
  r=sql(source);log_name=('p35-'+Path(filename).name if 'timetable-p3-part5/' in filename else 'p34-'+Path(filename).name if 'timetable-p3-part4/' in filename else Path(filename).name if 'timetable-p3-part3/' in filename else 'reconciliation-contracts.sql' if 'timetable-p3-part2/' in filename else 'draft-contracts.sql' if 'timetable-p3-part1/' in filename else ('lesson-edit-'+Path(filename).name if 'timetable-p2-part2/' in filename else Path(filename).name));(out/(log_name+'.log')).write_text(r.stdout+r.stderr)
  oks=len(re.findall(r'^ok \d+',r.stdout,re.M));bad=re.findall(r'^not ok.*|^ERROR:.*|.*Looks like.*',r.stdout+r.stderr,re.M)
  if not (r.returncode==0 and oks>0 and (count is None or oks==count) and not bad):
   suite_failures.append(filename);continue
  assert re.search(r'^1\.\.'+str(oks)+r'$',r.stdout,re.M),'TAP plan mismatch'
  report['suites'][filename]=oks
 assert not suite_failures,'SQL suites failed: '+', '.join(suite_failures)
 if not args.cycle_acceptance and not args.p35_sql_only:
  import importlib.util
  spec=importlib.util.spec_from_file_location('p1_workloads',REPO/'tests/timetable-p1/workloads.py');module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
  report['workloads']=module.run_workloads(sql,REPO,out)
  if args.preview_only:
   browser_env={**env,'PLANNIX_P2_TEST_CONTAINER':name}
   preview_child=subprocess.Popen(['node','scripts/serve-personal-setup-preview.js'],cwd=REPO,env=browser_env)
   try:preview_child.wait()
   finally:
    if preview_child.poll() is None:preview_child.terminate();preview_child.wait(timeout=15)
  else:
   if not args.card_browser_only and not args.consumers_only:
    spec=importlib.util.spec_from_file_location('p33_date_races',REPO/'tests/timetable-p3-part3/date-workloads.py');module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
    report['dateRaces']=module.run(sql,REPO,out)
    http_env={**env,'PLANNIX_P2_TEST_CONTAINER':name}
    r=subprocess.run(['node','--test','server/routes/schedule-dates-routes.database.test.js'],cwd=REPO,env=http_env,text=True,capture_output=True,timeout=360)
    (out/'date-http.log').write_text(r.stdout+r.stderr);assert r.returncode==0,'Date HTTP/auth/receipt checks failed'
    r=subprocess.run(['node','--test','server/routes/dated-lesson-routes.database.test.js'],cwd=REPO,env=http_env,text=True,capture_output=True,timeout=360)
    (out/'dated-http.log').write_text(r.stdout+r.stderr);assert r.returncode==0,'Dated lesson HTTP/auth/receipt checks failed'
    report['datedHttpPassed']=True
    report['httpPassed']=True
   if not args.date_backend and not args.consumers_only:
    browser_env={**env,'PLANNIX_P2_TEST_CONTAINER':name,'PLANNIX_P33_BROWSER_OUTPUT':str(out/'browser')}
    if not args.dated_browser_only:
     r=subprocess.run(['node','scripts/test-planner-workspace-browser.js'],cwd=REPO,env=browser_env,text=True,capture_output=True,timeout=300)
     (out/'browser.log').write_text(r.stdout+r.stderr);assert r.returncode==0,'P3.3 disposable browser tests failed'
     report['browser']=json.loads((out/'browser/browser-results.json').read_text())
     route_env={**browser_env,'PLANNIX_P33_BROWSER_OUTPUT':str(out/'routes')}
     r=subprocess.run(['node','scripts/test-planner-preview-routes.js'],cwd=REPO,env=route_env,text=True,capture_output=True,timeout=180)
     (out/'routes.log').write_text(r.stdout+r.stderr);assert r.returncode==0,'Local Settings route regressions failed'
     report['previewRoutes']=json.loads((out/'routes/route-results.json').read_text())
    dated_env={**browser_env,'PLANNIX_P34_BROWSER_OUTPUT':str(out/'dated-browser')}
    r=subprocess.run(['node','scripts/test-dated-timetable-browser.js'],cwd=REPO,env=dated_env,text=True,capture_output=True,timeout=600)
    (out/'dated-browser.log').write_text(r.stdout+r.stderr);assert r.returncode==0,'P3.4 dated browser checks failed'
    report['datedBrowser']=json.loads((out/'dated-browser/browser-results.json').read_text())
    action_env={**browser_env,'PLANNIX_P34_ACTION_OUTPUT':str(out/'actions-browser')}
    r=subprocess.run(['node','scripts/test-dated-lesson-actions-browser.js'],cwd=REPO,env=action_env,text=True,capture_output=True,timeout=600)
    (out/'actions-browser.log').write_text(r.stdout+r.stderr);assert r.returncode==0,'P3.4 dated action browser checks failed'
    report['actionsBrowser']=json.loads((out/'actions-browser/browser-results.json').read_text())
    sizing_env={**env,'PLANNIX_P34_SIZING_OUTPUT':str(out/'sizing')}
    r=subprocess.run(['node','scripts/test-timetable-sizing-browser.js'],cwd=REPO,env=sizing_env,text=True,capture_output=True,timeout=300)
    (out/'sizing.log').write_text(r.stdout+r.stderr);assert r.returncode==0,'Timetable sizing comparison failed'
    report['sizing']=json.loads((out/'sizing/sizing-results.json').read_text())
    if args.serve_preview:
     preview_child=subprocess.Popen(['node','scripts/serve-personal-setup-preview.js'],cwd=REPO,env=browser_env)
     try:preview_child.wait()
     finally:
      if preview_child.poll() is None:preview_child.terminate();preview_child.wait(timeout=15)
  if not args.setup_only and (args.consumers_only or (not args.preview_only and not args.date_backend)):
   consumer_env={**env,'PLANNIX_P2_TEST_CONTAINER':name,'PLANNIX_P35_BROWSER_OUTPUT':str(out/'consumers-browser')}
   r=subprocess.run(['node','scripts/test-effective-consumers-browser.js'],cwd=REPO,env=consumer_env,text=True,capture_output=True,timeout=600)
   (out/'consumers-browser.log').write_text(r.stdout+r.stderr);assert r.returncode==0,'P3.5 effective consumer checks failed'
   report['consumersBrowser']=json.loads((out/'consumers-browser/browser-results.json').read_text())
  if not args.preview_only and not args.date_backend and not args.p35_sql_only:
   setup_env={**env,'PLANNIX_P2_TEST_CONTAINER':name,'PLANNIX_P36_BROWSER_OUTPUT':str(out/'setup-browser')}
   r=subprocess.run(['node','scripts/test-personal-setup-browser.js'],cwd=REPO,env=setup_env,text=True,capture_output=True,timeout=900)
   (out/'setup-browser.log').write_text(r.stdout+r.stderr);assert r.returncode==0,'P3.6 personal setup checks failed'
   report['setupBrowser']=json.loads((out/'setup-browser/browser-results.json').read_text())
   help_env={**env,'PLANNIX_P2_TEST_CONTAINER':name,'PLANNIX_P36_HELP_OUTPUT':str(out/'guidance-browser')}
   r=subprocess.run(['node','scripts/test-personal-guidance-browser.js'],cwd=REPO,env=help_env,text=True,capture_output=True,timeout=600)
   (out/'guidance-browser.log').write_text(r.stdout+r.stderr);assert r.returncode==0,'P3.6 direct/tab guidance checks failed'
   report['guidanceBrowser']=json.loads((out/'guidance-browser/browser-results.json').read_text())
  r=sql("delete from auth.users where id='01000000-0000-4000-8000-000000000005';select count(*) from private.plannix_schedule_drafts where academic_year_id='21000000-0000-4000-8000-000000000002';select count(*) from private.plannix_schedule_draft_previews where actor_id='01000000-0000-4000-8000-000000000005';")
  assert r.returncode==0 and r.stdout.strip().splitlines()==['0','0'],'P3 erasure failed';report['accountErasurePassed']=True
 report['regressionCoverage']['sqlAssertionsExecuted']=not args.browser_only
 report['browserOnly']=args.browser_only
 report['totalSqlAssertions']=sum(report['suites'].values())
 report['passed']=True
finally:
 # Unique project only. Never enumerate/remove unrelated local databases.
 c=inspect(name)
 if c:
  assert c['Id']==container_id and c['Config']['Labels'].get('plannix.timetable.p1')=='true'
  checked(['docker','rm','-f',name])
 c=inspect(baseline)
 if c:
  assert c['Name']=='/'+baseline and c['Config']['Labels'].get('com.supabase.cli.project')==project
  checked(['docker','rm','-f',baseline])
 for v in ['supabase_db_'+project,'supabase_config_'+project]:
  if run(['docker','volume','inspect',v]).returncode==0:checked(['docker','volume','rm',v])
 n='supabase_network_'+project
 if run(['docker','network','inspect',n]).returncode==0:checked(['docker','network','rm',n])
 assert root.name==project and root.name.startswith('plannix-timetable-p1-') and root.parent.resolve()==Path(tempfile.gettempdir()).resolve()
 shutil.rmtree(root);report['cleanupVerified']=inspect(name) is None and inspect(baseline) is None
 (out/'results.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps({k:v for k,v in report.items() if k not in ['sizing','browser','datedBrowser','actionsBrowser','previewRoutes']}))
