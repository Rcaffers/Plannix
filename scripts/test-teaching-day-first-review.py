#!/usr/bin/env python3
"""Run local teaching-day checks on an isolated synthetic clone; no production target accepted."""
import argparse,glob,hashlib,json,os,subprocess,time
from pathlib import Path
p=argparse.ArgumentParser(description=__doc__);p.add_argument('--source-state',required=True);p.add_argument('--output',required=True);a=p.parse_args()
out=Path(a.output).resolve();out.mkdir(parents=True,exist_ok=False)
def manifest():
 files=sorted(set(subprocess.check_output(['git','ls-files','-co','--exclude-standard','-z']).decode().strip('\0').split('\0')))
 values={f:hashlib.sha256(Path(f).read_bytes()).hexdigest() for f in files if f and Path(f).is_file() and not f.startswith(('docs/','dist/'))}
 encoded=json.dumps(values,sort_keys=True,separators=(',',':')).encode();return {'sha256':hashlib.sha256(encoded).hexdigest(),'count':len(values),'inputs':values}
def run(cmd,name,env=None):
 with (out/(name+'.log')).open('w') as log:r=subprocess.run(cmd,stdout=log,stderr=subprocess.STDOUT,env=env)
 commands.append({'command':cmd,'exitCode':r.returncode});assert r.returncode==0,name+' failed; see own log'
commands=[];before=manifest();(out/'inputs-before.json').write_text(json.dumps(before,indent=2));server=None;state=None;passed=False
try:
 run(['python3','scripts/test-teaching-day-first-db.py','--source-state',a.source_state,'--output',str(out/'database'),'--keep-preview'],'database')
 state=json.loads((out/'database/preview-state.json').read_text());env={**os.environ,'PLANNIX_TEACHING_DAY_STATE':str(out/'database/preview-state.json')}
 log=(out/'preview.log').open('w');server=subprocess.Popen(['node','scripts/serve-teaching-day-first-preview.js'],env=env,stdout=log,stderr=subprocess.STDOUT)
 meta=out/'database/teaching-day-preview.json'
 for _ in range(150):
  assert server.poll() is None,'Preview exited'
  if meta.is_file():break
  time.sleep(.2)
 assert meta.is_file(),'Preview startup timed out'
 url=json.loads(meta.read_text())['url'];env.update(PLANNIX_TEACHING_DAY_PREVIEW=url,PLANNIX_TEACHING_DAY_OUTPUT=str(out/'browser'))
 run(['node','scripts/test-teaching-day-first-browser.js'],'browser',env)
 run(['node','--test',*sorted(glob.glob('src/utils/*.test.js')),'server/routes/academic-year-routes.test.js','server/routes/timetable-layout-routes.test.js','server/routes/teaching-day-routes.test.js'],'client-and-routes')
 run(['node','scripts/test-server-auth-bundle.js'],'bundle-audits')
 run(['git','diff','--check'],'whitespace')
 passed=True
finally:
 if server:
  server.terminate()
  try:server.wait(timeout=15)
  except subprocess.TimeoutExpired:server.kill();server.wait()
 if state:
  assert state['syntheticOnly'] and state['database'].startswith('teaching_day_')
  container=json.loads(subprocess.check_output(['docker','inspect',state['container']]))[0]
  assert container['Id']==state['sourceContainerId'] and container['HostConfig']['NetworkMode']=='none'
  subprocess.run(['docker','exec',state['container'],'dropdb','-U','postgres',state['database']],check=True,capture_output=True)
  removed=subprocess.check_output(['docker','exec',state['container'],'psql','-XqAt','-U','postgres','-d','postgres','-c',"select not exists(select 1 from pg_database where datname='"+state['database']+"')"],text=True).strip()=='t';assert removed
  (out/'cleanup.json').write_text(json.dumps({'ownPreviewStopped':True,'ownDisposableDatabaseRemoved':removed,'sourceFixtureAndExistingPreviewsPreserved':True}))
 after=manifest();(out/'inputs-after.json').write_text(json.dumps(after,indent=2));(out/'commands.json').write_text(json.dumps(commands,indent=2));assert before==after,'Execution input changed'
 (out/'exact-input-verification.json').write_text(json.dumps({'passed':passed,'baseCommit':'d8ea314ec383f1a55ad5bd9c1ee414ce7a03231c','inputCount':before['count'],'sha256':before['sha256'],'unchangedInputs':True,'syntheticOnly':True},indent=2))
print(json.dumps({'passed':passed,'evidence':str(out),'inputCount':before['count'],'sha256':before['sha256']}))
