#!/usr/bin/env python3
"""Disposable-only characterisation/catalog runner. No database URL or existing target accepted."""
import argparse,json,os,re,secrets,shutil,socket,subprocess,tempfile,time
from pathlib import Path
REPO=Path(__file__).resolve().parents[1]
p=argparse.ArgumentParser(description=__doc__);p.add_argument('--output',required=True,type=Path);p.add_argument('--cycle-acceptance',action='store_true',help='Run the confirmed teaching-week acceptance gate only');args=p.parse_args()
out=args.output.resolve();out.mkdir(parents=True,exist_ok=True)
cli=REPO/'node_modules/.bin/supabase'
env={k:v for k,v in os.environ.items() if k in ['PATH','HOME','USER','LOGNAME','TMPDIR','LANG','SHELL']}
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
cleanup_ok=False;report={'kind':'P1-preview-not-live-protection','base':checked(['git','rev-parse','HEAD']).strip(),'suites':{}}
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
 migrations=sorted((REPO/'supabase/migrations').glob('*.sql'));assert len(migrations)==46,'Re-review the fixture base before changing migration count'
 for f in migrations:
  s=f.read_text()
  if not re.search(r'^begin;',s,re.I|re.M):s='BEGIN;\n'+s+'\nCOMMIT;'
  r=sql(s);assert r.returncode==0,'Migration failed: '+f.name
 report['migrationsApplied']=len(migrations)
 r=sql((REPO/'tests/timetable-p1/catalog.sql').read_text());assert r.returncode==0,'Catalog read failed'
 (out/'catalog.json').write_text(json.dumps(json.loads(r.stdout),indent=2,sort_keys=True)+'\n')
 r=sql((REPO/'tests/timetable-p1/schema-catalog.sql').read_text());assert r.returncode==0,'Detailed catalog read failed'
 (out/'schema-catalog.json').write_text(json.dumps(json.loads(r.stdout),indent=2)+'\n')
 suites=[('cycle-rule-required.sql',9)] if args.cycle_acceptance else [('foundation.sql',None),('cycle-rule-required.sql',9),('resources-metadata.sql',None),('../../supabase/tests/rooms_foundation.test.sql',172),('../../supabase/tests/timetable_session_persistence.test.sql',84)]
 for filename,count in suites:
  source=(REPO/'tests/timetable-p1'/filename).read_text()
  if filename=='resources-metadata.sql':
   layout_json=(REPO/'tests/timetable-p1/supported-layouts.json').read_text().replace("'","''")
   source=source.replace('select extensions.no_plan();',"select extensions.no_plan();select set_config('p1.test_layouts','"+layout_json+"',true);",1)
  r=sql(source);(out/(Path(filename).name+'.log')).write_text(r.stdout+r.stderr)
  oks=len(re.findall(r'^ok \d+',r.stdout,re.M));bad=re.findall(r'^not ok.*|^ERROR:.*|.*Looks like.*',r.stdout+r.stderr,re.M)
  assert r.returncode==0 and oks>0 and (count is None or oks==count) and not bad,'P1 fixture failed: '+filename
  assert re.search(r'^1\.\.'+str(oks)+r'$',r.stdout,re.M),'TAP plan mismatch'
  report['suites'][filename]=oks
 if not args.cycle_acceptance:
  import importlib.util
  spec=importlib.util.spec_from_file_location('p1_workloads',REPO/'tests/timetable-p1/workloads.py');module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
  report['workloads']=module.run_workloads(sql,REPO,out)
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
print(json.dumps(report))
