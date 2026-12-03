#!/usr/bin/env python3
"""Clone only an identified network-isolated synthetic fixture; never accepts a DB URL."""
import argparse,hashlib,json,re,secrets,subprocess
from pathlib import Path
p=argparse.ArgumentParser(description=__doc__);p.add_argument('--source-state',required=True,type=Path);p.add_argument('--output',required=True,type=Path);p.add_argument('--keep-preview',action='store_true');a=p.parse_args();out=a.output.resolve();out.mkdir(parents=True,exist_ok=True)
s=json.loads(a.source_state.read_text());n=s['container'];assert s['syntheticOnly'] and re.fullmatch(r'plannix-timetable-p1-[a-f0-9]+',n)
c=json.loads(subprocess.check_output(['docker','inspect',n]))[0];assert c['Id']==s['sourceContainerId'] and c['HostConfig']['NetworkMode']=='none' and c['Config']['Labels'].get('plannix.timetable.p1')=='true' and not c['HostConfig']['PortBindings']
db='teaching_day_'+secrets.token_hex(5)
def sql(q):
 r=subprocess.run(['docker','exec','-i',n,'psql','-XqAt','-U','postgres','-d',db,'-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'],input=q,text=True,capture_output=True)
 if r.returncode:(out/'synthetic-error.log').write_text(r.stderr);raise RuntimeError('Synthetic SQL failed; see '+str(out/'synthetic-error.log'))
 return r.stdout.strip()
def dump_data():
 tables=json.loads(sql("select jsonb_agg(format('%I.%I',n.nspname,c.relname) order by n.nspname,c.relname) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private','auth') and c.relkind='r'"))
 return {t:json.loads(sql("select jsonb_build_object('count',count(*),'hash',md5(coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text)::text,''))) from "+t+' t')) for t in tables}
base_commit='d8ea314ec383f1a55ad5bd9c1ee414ce7a03231c'
assert subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()==base_commit,'Wrong exact base'
committed=subprocess.check_output(['git','ls-tree','-r','--name-only',base_commit,'supabase/migrations'],text=True).splitlines()
assert len(committed)==56
for file in committed:assert Path(file).read_bytes()==subprocess.check_output(['git','show',base_commit+':'+file]),file
created=False
try:
 subprocess.run(['docker','exec',n,'createdb','-U','postgres','-T',s['database'],db],check=True,capture_output=True);created=True
 state={**s,'database':db};(out/'preview-state.json').write_text(json.dumps(state,indent=2))
 before=dump_data();snapshot=re.search(r'snapshot_sql="""(.*?)"""',Path('scripts/test-timetable-p3-part5-db.py').read_text(),re.S)[1];base=json.loads(sql(snapshot));(out/'base-catalog.json').write_text(json.dumps(base))
 migration=Path('supabase/migrations/20261203120000_add_teaching_day_first_setup.sql');sql(migration.read_text());after=dump_data();assert all(after[t]==v for t,v in before.items()),'Existing rows changed during migration';final=json.loads(sql(snapshot));(out/'final-catalog.json').write_text(json.dumps(final))
 bf={f['signature']:f for f in base['routines']};ff={f['signature']:f for f in final['routines']};changed=[k for k in bf if bf[k]['definition']!=ff[k]['definition']];assert changed==['plannix_save_academic_year(uuid,uuid,text,date,date,jsonb)'],changed
 for k,v in bf.items():assert {x:y for x,y in v.items() if x!='definition'}=={x:y for x,y in ff[k].items() if x!='definition'},k
 expected_new={'plannix_get_teaching_day(uuid)','plannix_save_teaching_day(uuid,bigint,jsonb)','private.plannix_pick_teaching_day(uuid)','private.plannix_require_teaching_day()','private.plannix_teaching_day_authorize(uuid)','private.plannix_teaching_day_from_document(jsonb)','private.plannix_validate_teaching_day(jsonb)'}
 assert set(ff)-set(bf)==expected_new
 for name in expected_new:
  f=ff[name];assert f['owner']==bf[changed[0]]['owner'] and f['config']==['search_path=""']
  assert f['acl']==(['postgres=X/postgres'] if name.startswith('private.') else ['postgres=X/postgres','authenticated=X/postgres'])
 assert set(t['name'] for t in final['tables'])-set(t['name'] for t in base['tables'])=={'private.plannix_teaching_day_templates'}
 assert base['policies']==final['policies'];ft={t['name']:t for t in final['tables']}
 for t in base['tables']:assert t==ft[t['name']],t['name']
 (out/'migration-comparison.json').write_text(json.dumps({'baseCommit':base_commit,'committedMigrationsByteMatched':len(committed),'migrationSha256':hashlib.sha256(migration.read_bytes()).hexdigest(),'existingDataUnchanged':True,'existingTablesCompared':len(before),'existingRoutineSecurityAclUnchanged':True,'existingTableColumnPermissionsAndRlsUnchanged':True,'policiesUnchanged':True,'changedExistingBodies':changed,'newRoutines':sorted(set(ff)-set(bf))},indent=2))
 if Path('tests/teaching-day-first/contracts.sql').is_file():
  result=sql(Path('tests/teaching-day-first/contracts.sql').read_text());(out/'contracts.log').write_text(result);contracts=json.loads(result.splitlines()[-1]);assert contracts['passed'] and contracts['checks']==34;assert dump_data()==after,'Contract rollback changed fixture data';print(json.dumps({'sqlAssertions':contracts['checks'],'passed':True}))
 # Rehearse restoring only the old enforcement, retaining all new storage and metadata.
 sql('begin;'+bf[changed[0]]['definition']+';drop trigger plannix_require_teaching_day on public.plannix_academic_years;select 1 from private.plannix_teaching_day_templates limit 0;rollback;')
 assert json.loads(sql(snapshot))==final and dump_data()==after
 (out/'rollback-rehearsal.json').write_text(json.dumps({'restoreOldYearRoutineAndRemoveInsertGuardTransactionPassed':True,'newTemplateStorageRetained':True,'allExistingRowsAndCatalogRestoredAfterRehearsal':True}))
 (out/'results.json').write_text(json.dumps({'passed':True,'migrationComparisonPassed':True,'syntheticOnly':True,'originalFixturePreserved':True,'previewKept':a.keep_preview},indent=2));print('TEACHING_DAY_STATE='+str(out/'preview-state.json'))
finally:
 if created and not a.keep_preview:
  subprocess.run(['docker','exec',n,'dropdb','-U','postgres',db],check=True,capture_output=True)
  gone=subprocess.check_output(['docker','exec',n,'psql','-XqAt','-U','postgres','-d','postgres','-c',"select not exists(select 1 from pg_database where datname='"+db+"')"],text=True).strip()=='t';assert gone
  (out/'cleanup.json').write_text(json.dumps({'ownDisposableDatabaseRemoved':gone,'sourceDatabasePreserved':True}))
