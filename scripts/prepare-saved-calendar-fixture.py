"""Clone an explicitly synthetic, isolated fixture; apply only the new local migration.
Existing databases and records are never dropped or reset. No remote URL accepted.
"""
import subprocess,json,secrets,pathlib,argparse,re
p=argparse.ArgumentParser(description=__doc__);p.add_argument('--source-state',required=True,type=pathlib.Path);p.add_argument('--output',required=True,type=pathlib.Path);a=p.parse_args();out=a.output;out.mkdir(parents=True,exist_ok=False)
root=pathlib.Path(__file__).resolve().parent.parent;s=json.loads(a.source_state.read_text());assert s['syntheticOnly'];c=s['container'];source=s['database'];assert re.fullmatch('plannix-timetable-p1-[a-f0-9]+',c) and re.fullmatch('lesson_ui_[a-f0-9]{10}',source)
i=json.loads(subprocess.check_output(['docker','inspect',c]))[0];assert i['HostConfig']['NetworkMode']=='none' and not i['HostConfig']['PortBindings'] and i['Config']['Labels']['plannix.timetable.p1']=='true'
db='lesson_ui_'+secrets.token_hex(5);subprocess.run(['docker','exec',c,'createdb','-U','postgres','-T','template0',db],check=True,capture_output=True)
dump=subprocess.run(['docker','exec',c,'pg_dump','-U','postgres','-d',source],check=True,capture_output=True)
def sql(q):
 p=subprocess.run(['docker','exec','-i',c,'psql','-XqAt','-U','postgres','-d',db,'-v','ON_ERROR_STOP=1'],input=q,text=True,capture_output=True)
 if p.returncode:(out/'sql-error.log').write_text(p.stdout+p.stderr);raise RuntimeError('Synthetic SQL failed; evidence retained')
 return p.stdout
sql(dump.stdout.decode())
snapshot=re.search(r'snapshot_sql="""(.*?)"""',(root/'scripts/test-timetable-p3-part5-db.py').read_text(),re.S)[1]
(out/'base-catalog.json').write_text(sql(snapshot))
state={'container':c,'database':db,'syntheticOnly':True,'sourceUnmodified':True,'network':'none','portsPublished':False};(out/'fixture-state.json').write_text(json.dumps(state,indent=2))
sql((root/'supabase/migrations/20261208120000_add_saved_calendar_closures.sql').read_text())
print(json.dumps({'database':db,'migrationPassed':True,'state':str(out/'fixture-state.json')}))
