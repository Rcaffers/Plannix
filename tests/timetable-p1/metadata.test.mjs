import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import supported from './supported-layouts.json';
import {validateTimetableLayoutBody} from '../../server/routes/timetable-layout-routes.js';
import {buildRowSegments} from '../../src/utils/timetableLayout.js';
import {holidayReportKind} from '../../src/utils/classMonitor.js';
const scope={organisationId:'11000000-0000-4000-8000-000000000001',academicYearId:'21000000-0000-4000-8000-000000000001',expectedRevision:0};
const fixtures=[];
test('supported overlapping fixed blocks, hidden rows and disabled zero-duration lunch survive as frozen inputs',async()=>{
 for(const visible of [false,true]){
  const layout={name:'Synthetic compatible layout',cycle:'two-week',periodsPerDay:2,periodLengthMinutes:40,schoolStartTime:'08:40',registration:{enabled:true,startTime:'08:30',lengthMinutes:15},breaks:[{startTime:'08:40',lengthMinutes:15}],lunch:{startTime:'12:30',lengthMinutes:0},showBreaksInTimetable:visible,showLunchInTimetable:visible};
  const result=validateTimetableLayoutBody({...scope,layout});
  const periods=result.rpcLayout.periods.map((p,n)=>({...p,id:`33000000-0000-4000-8000-${String(n+1).padStart(12,'0')}`,number:p.periodNumber,order:n}));
  const teaching=periods.filter(p=>p.type==='teaching');
  const rows=buildRowSegments(layout).filter(p=>p.kind==='lesson');
  assert.equal(teaching.length,2);assert.equal(teaching[0].startTime,'08:55');
  assert.deepEqual(teaching.map(p=>p.startTime),rows.map(p=>`${String(Math.floor(p.startM/60)).padStart(2,'0')}:${String(p.startM%60).padStart(2,'0')}`));
  assert.ok(periods.some(p=>p.type==='lunch'&&!p.enabled&&p.startTime===p.endTime));
  assert.equal(periods.find(p=>p.type==='break').visible,visible);
  assert.ok(periods.find(p=>p.type==='registration').endTime>periods.find(p=>p.type==='break').startTime);
  fixtures.push({visible,periods});
 }
 if(!process.env.PLANNIX_P1_METADATA_FIXTURE_PATH)assert.deepEqual(supported,fixtures);
 if(process.env.PLANNIX_P1_METADATA_FIXTURE_PATH)await writeFile(process.env.PLANNIX_P1_METADATA_FIXTURE_PATH,JSON.stringify(fixtures));
});
test('monitor classification preserves school/public and explicit closure type without inferring INSET from label',()=>{
 assert.equal(holidayReportKind({label:'INSET',holidayType:'school'}),'school-unknown');
 assert.equal(holidayReportKind({label:'INSET',holidayType:'school',closureType:'closure'}),'closure');
 assert.equal(holidayReportKind({label:'Bank holiday',holidayType:'public'}),'holiday');
 assert.equal(holidayReportKind({holidayType:'school',closureType:'holiday'}),'holiday');
});
