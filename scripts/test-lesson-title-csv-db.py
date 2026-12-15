#!/usr/bin/env python3
"""Fresh isolated Supabase database only; never accepts an existing database target."""
import argparse,hashlib,json,os,platform,re,secrets,shutil,socket,subprocess,tempfile,time
from pathlib import Path
REPO=Path(__file__).resolve().parents[1]
p=argparse.ArgumentParser();p.add_argument('--output',required=True,type=Path);args=p.parse_args();out=args.output.resolve();out.mkdir(parents=True,exist_ok=True)
env={k:v for k,v in os.environ.items() if k in ['PATH','HOME','USER','LOGNAME','TMPDIR','LANG','SHELL']};env['DOTENV_CONFIG_PATH']='/dev/null'
cli=REPO/'node_modules/.bin/supabase';arch={'x86_64':'x64','aarch64':'arm64'}.get(platform.machine(),platform.machine());binary=REPO/f'node_modules/@supabase/cli-{platform.system().lower()}-{arch}/bin/supabase'
if binary.is_file():env['SUPABASE_CLI_BINARY_OVERRIDE']=str(binary.resolve())
def run(a,cwd=REPO,stdin=None):return subprocess.run([str(x) for x in a],cwd=cwd,env=env,input=stdin,text=True,capture_output=True,timeout=600)
def checked(a,cwd=REPO):
 r=run(a,cwd)
 if r.returncode:(out/'startup.private.log').write_text(r.stdout+r.stderr);(out/'startup.private.log').chmod(0o600)
 assert r.returncode==0,'Local disposable command failed; private log retained';return r.stdout
root=Path(tempfile.mkdtemp(prefix='plannix-title-csv-'))
assert checked([cli,'--version'],root).strip()=='2.115.0'
project=root.name;baseline='supabase_db_'+project;name=project+'-isolated';container_id=None;report={'base':'83927e088a6bfbcc74986fde951e5838f6834d4c','passed':False}
def inspect(n):
 r=run(['docker','container','inspect',n]);return json.loads(r.stdout)[0] if r.returncode==0 else None
def sql(source):
 c=inspect(name);assert c and c['Id']==container_id and c['HostConfig']['NetworkMode']=='none' and not c['HostConfig']['PortBindings'] and c['Config']['Labels'].get('plannix.title-csv')==project
 return run(['docker','exec','-i',name,'psql','-XqAt','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'],stdin=source)
def query(source):
 r=sql(source);assert r.returncode==0,r.stderr;return r.stdout
try:
 for start in range(59621,60000,20):
  held=[]
  try:
   for port in range(start,start+9):s=socket.socket();held.append(s);s.bind(('127.0.0.1',port))
   break
  except OSError:continue
  finally:
   for s in held:s.close()
 else:raise AssertionError('No unused local port range')
 checked([cli,'init'],root);config=root/'supabase/config.toml';text=re.sub(r'project_id = "[^"]+"','project_id = "'+project+'"',config.read_text())
 for i in range(9):text=text.replace(str(54321+i),str(start+i))
 config.write_text(text);checked([cli,'start','-x','gotrue,storage-api,postgrest,kong,studio,imgproxy,edge-runtime,logflare,vector,realtime,postgres-meta,mailpit,supavisor'],root)
 c=inspect(baseline);assert c and c['Name']=='/'+baseline;volume=next(x['Name'] for x in c['Mounts'] if x['Destination']=='/var/lib/postgresql/data');assert volume=='supabase_db_'+project
 checked(['docker','rm','-f',baseline]);a=['docker','run','-d','--name',name,'--network','none','--label','plannix.title-csv='+project,'--mount','type=volume,source='+volume+',target=/var/lib/postgresql/data']
 for k in ['POSTGRES_PASSWORD','PGPASSWORD','JWT_SECRET']:a+=['--env',k+'='+secrets.token_urlsafe(48)]
 a+=['--env','JWT_EXP=3600','--entrypoint',c['Config']['Entrypoint'][0],c['Config']['Image']]+c['Config']['Cmd'];container_id=checked(a).strip()
 for _ in range(120):
  if run(['docker','exec',name,'pg_isready','-U','postgres']).returncode==0:break
  time.sleep(.25)
 else:raise AssertionError('Disposable DB not ready')
 assert checked(['git','rev-parse','HEAD']).strip()==report['base']
 committed=checked(['git','ls-tree','-r','--name-only',report['base'],'supabase/migrations']).splitlines();assert len(committed)==58
 for filename in committed:
  path=REPO/filename;assert path.read_bytes()==subprocess.check_output(['git','show',report['base']+':'+filename],cwd=REPO)
  source=path.read_text();source=source if re.search(r'^begin;',source,re.I|re.M) else 'begin;\n'+source+'\ncommit;'
  r=sql(source);(out/'migration.private.log').write_text(r.stdout+r.stderr)
  assert r.returncode==0,'Base migration failed: '+path.name
 snapshot=re.search(r'snapshot_sql="""(.*?)"""',(REPO/'scripts/test-timetable-p3-part5-db.py').read_text(),re.S)[1]
 before=json.loads(query(snapshot));(out/'base-catalog.json').write_text(json.dumps(before,indent=2))
 migration=REPO/'supabase/migrations/20261214120000_add_lesson_title_csv.sql';r=sql(migration.read_text());(out/'migration.private.log').write_text(r.stdout+r.stderr);assert r.returncode==0,'Additive CSV migration failed'
 after=json.loads(query(snapshot));(out/'final-catalog.json').write_text(json.dumps(after,indent=2))
 bf={f['signature']:f for f in before['routines']};ff={f['signature']:f for f in after['routines']}
 assert all(ff[k]==v for k,v in bf.items()),'Existing routine changed'
 assert before['policies']==after['policies'],'Existing policies changed'
 tables={t['name']:t for t in after['tables']};assert all(tables[t['name']]==t for t in before['tables']),'Existing table permissions/RLS changed'
 added=set(ff)-set(bf);assert len(added)==5,added
 for key in added:
  acl=ff[key]['acl'];assert acl==(['postgres=X/postgres'] if key.startswith('private.') else ['postgres=X/postgres','authenticated=X/postgres']),(key,acl)
 new_tables=set(tables)-{t['name'] for t in before['tables']};assert len(new_tables)==2
 for key in new_tables:
  t=tables[key];assert t['rls'] and not t['force']
  assert not any(priv[0] in ['anon','authenticated','service_role'] and priv[2] for priv in t['effective']),key
 report['migration']={'committedFilesUnchanged':58,'newMigrationSha256':hashlib.sha256(migration.read_bytes()).hexdigest(),'existingRoutinesUnchanged':True,'existingTablePermissionsRlsUnchanged':True,'existingTablesCompared':len(before['tables']),'newRoutines':sorted(added),'newPrivateTables':sorted(set(tables)-{t['name'] for t in before['tables']}),'policiesUnchanged':True}
 r=sql((REPO/'tests/lesson-title-csv/contracts.sql').read_text());(out/'contracts.log').write_text(r.stdout+r.stderr)
 assert r.returncode==0,'CSV SQL contracts failed; see synthetic contracts.log'
 data=json.loads(r.stdout.strip().splitlines()[-1]);assert data['passed'];report['contracts']=data;report['passed']=True
finally:
 c=inspect(name)
 if c:assert c['Id']==container_id and c['Config']['Labels'].get('plannix.title-csv')==project;checked(['docker','rm','-f',name])
 c=inspect(baseline)
 if c:assert c['Name']=='/'+baseline and c['Config']['Labels'].get('com.supabase.cli.project')==project;checked(['docker','rm','-f',baseline])
 for v in ['supabase_db_'+project,'supabase_config_'+project]:
  if run(['docker','volume','inspect',v]).returncode==0:checked(['docker','volume','rm',v])
 network='supabase_network_'+project
 if run(['docker','network','inspect',network]).returncode==0:checked(['docker','network','rm',network])
 assert root.name==project and root.name.startswith('plannix-title-csv-');shutil.rmtree(root);report['cleanupVerified']=inspect(name) is None and inspect(baseline) is None;(out/'results.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps(report))
