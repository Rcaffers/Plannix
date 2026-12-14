import test from 'node:test';
import assert from 'node:assert/strict';
import {readEffectiveWeek,validateEffectiveDocument,coherentEffectiveWeeks,datedClasses,datedMonitorRows,datedMorningSummary} from './effectiveSchedule.js';
import {classMonitorExportRows,REPORT_COLUMNS} from './classMonitorWorkbook.js';
const scope={academicYearId:'year',organisationId:'org'},monday='2026-11-30';
function fixture(){
 const period=(id,start='09:00',end='10:00')=>({id,label:id,type:'teaching',order:0,startTime:start,endTime:end});
 const days=Array.from({length:5},(_,i)=>({date:`2026-${i<1?'11-30':'12-0'+i}`,closed:i>=3,closureLabel:i>=3?'INSET':null,periods:[period(i<2?'old':'new',i<2?'09:00':'10:00',i<2?'10:00':'11:00')]}));
 const lessons=days.slice(0,3).map((d,i)=>({id:'lesson'+i,classId:'class',className:i<2?'Old class':'New class',roomName:i<2?'22':'New room',roomId:'room',date:d.date,periodId:d.periods[0].id,periodVersionId:i<2?'old':'new',periodLabel:d.periods[0].label,startTime:d.periods[0].startTime,endTime:d.periods[0].endTime,title:'Saved title '+i,notes:'Saved notes '+i,resources:[{id:'resource'+i,url:'https://example.test/'+i}],expected:{occurrenceRevision:1},cancelled:false}));
 return {contractVersion:3,state:'ready',complete:true,active:true,academicYearId:'year',organisationId:'org',timelineId:'timeline',revision:2,selectionRevision:1,weekStartDate:monday,weekCode:1,cadence:2,days,lessons};
}
test('source selection accepts only explicit scoped inactive or scheduled responses',async()=>{
 for(const state of ['not_activated','scheduled'])assert.equal(validateEffectiveDocument({contractVersion:3,state,active:false,lessons:[],academicYearId:'year',weekStartDate:monday},scope,monday).kind,'legacy');
 for(const patch of [{state:'unknown'},{active:true},{academicYearId:'foreign'},{weekStartDate:'2026-12-07'},{lessons:[{}]}])assert.throws(()=>validateEffectiveDocument({contractVersion:3,state:'not_activated',active:false,lessons:[],academicYearId:'year',weekStartDate:monday,...patch},scope,monday));
 await assert.rejects(readEffectiveWeek({scope,monday,read:async()=>{throw Error('failed')}}),/failed/);
});
test('ready reads fail closed on wrong org, incomplete data, broken days and missing planning',()=>{
 for(const mutate of [w=>w.organisationId='other',w=>w.complete=false,w=>w.days.pop(),w=>w.days[0].date='2026-12-01',w=>delete w.lessons[0].notes]){const w=fixture();mutate(w);assert.throws(()=>validateEffectiveDocument(w,scope,monday));}
});
test('multiweek reads cannot mix sources, timelines or revisions',()=>{
 const s={kind:'dated',week:fixture()};
 for(const other of [{kind:'legacy',week:{}},{kind:'dated',week:{...fixture(),revision:3}},{kind:'dated',week:{...fixture(),timelineId:'other'}}])assert.throws(()=>coherentEffectiveWeeks([s,other]));
 coherentEffectiveWeeks([s,{kind:'dated',week:fixture()}]);
});
test('Monitor and fixed Excel columns use frozen labels/planning across Wednesday and saved closures',()=>{
 const w=fixture(),rows=datedMonitorRows({weeks:[w],classId:'class',from:'2026-11-30',to:'2026-12-04'});
 assert.deepEqual(rows.slice(0,3).map(r=>[r.className,r.startTime,r.roomName,r.notes,r.resources[0].id]),[['Old class','09:00','22','Saved notes 0','resource0'],['Old class','09:00','22','Saved notes 1','resource1'],['New class','10:00','New room','Saved notes 2','resource2']]);
 assert.equal(rows.filter(r=>r.type==='school-unknown').length,1);assert.equal(datedClasses([w]).length,1);
 assert.deepEqual(REPORT_COLUMNS,['Date','Period','Class','Lesson title','Notes','Entry type']);
 assert.equal(classMonitorExportRows(rows,'Current renamed class')[2][2].value,'New class');
});
test('cancelled planning stays in the reader but never enters Monitor or Excel',()=>{
 const w=fixture();w.lessons[1].cancelled=true; const before=structuredClone(w);
 const rows=datedMonitorRows({weeks:[w],classId:'class',from:'2026-11-30',to:'2026-12-04'});
 assert.deepEqual(rows.filter(r=>r.type==='lesson').map(r=>r.sessionId),['lesson0','lesson2']);
 assert.ok(classMonitorExportRows(rows,'class').every(row=>row[3].value!=='Saved title 1'));
 assert.deepEqual(w,before);assert.equal(w.lessons[1].resources[0].id,'resource1');
 assert.equal(datedMorningSummary({week:w,date:'2026-12-01',events:[]}).lessons[0].isPpa,true);
});
test('move and swap follow resolved dates/times with identity and planning intact',()=>{
 const w=fixture();[w.lessons[0].date,w.lessons[1].date]=[w.lessons[1].date,w.lessons[0].date];
 const rows=datedMonitorRows({weeks:[w],classId:'class',from:'2026-11-30',to:'2026-12-04'});
 assert.equal(rows[0].sessionId,'lesson1');assert.equal(rows[0].notes,'Saved notes 1');assert.equal(rows[1].resources[0].id,'resource0');
 assert.equal(datedMorningSummary({week:w,date:'2026-11-30',events:[]}).lessons[0].title,'Saved title 1');
});
test('morning summary preserves format, authoritative A/B phase, closures and per-date periods',()=>{
 const w=fixture();assert.equal(datedMorningSummary({week:w,date:'2026-12-02',events:[]}).week,'B');
 assert.deepEqual(datedMorningSummary({week:w,date:'2026-12-02',events:[]}).lessons,[{period:'P1',startTime:'10:00',endTime:'11:00',className:'New class',title:'Saved title 2',isPpa:false}]);
 assert.deepEqual(datedMorningSummary({week:w,date:'2026-12-03',events:[]}),{eligible:false,reason:'This date is a saved holiday or closure.'});
 assert.throws(()=>datedMorningSummary({week:{...w,weekStartDate:'2026-12-07'},date:'2026-12-02',events:[]}));
});

test('frozen school/public ranges preserve grouping, weekend portions and version boundaries',()=>{
 const w=fixture(),closure={id:'h',label:'Saved holiday',startDate:'2026-12-03',endDate:'2026-12-06',holidayType:'school',closureType:'holiday'};
 w.bundles=[{versionId:'old',effectiveFrom:'2026-09-01',closures:[closure]}];
 let rows=datedMonitorRows({weeks:[w],classId:'none',from:'2026-12-05',to:'2026-12-06'});
 assert.equal(rows.length,1);assert.deepEqual([rows[0].type,rows[0].visibleStart,rows[0].visibleEnd],['school-unknown','2026-12-05','2026-12-06']);
 assert.equal(classMonitorExportRows(rows,'class')[0][5].value,'School holiday or closure');
 closure.holidayType='public';rows=datedMonitorRows({weeks:[w],classId:'none',from:'2026-12-03',to:'2026-12-06'});assert.equal(rows.length,1);assert.equal(classMonitorExportRows(rows,'class')[0][5].value,'Public holiday');
 w.bundles.push({versionId:'new',effectiveFrom:'2026-12-05',closures:[]});rows=datedMonitorRows({weeks:[w],classId:'none',from:'2026-12-03',to:'2026-12-06'});assert.equal(rows[0].visibleEnd,'2026-12-04');
 w.bundles[1].closures=[structuredClone(closure)];rows=datedMonitorRows({weeks:[w],classId:'none',from:'2026-12-03',to:'2026-12-06'});assert.equal(rows.length,1);assert.equal(rows[0].visibleEnd,'2026-12-06');
});

test('manual, school and INSET cancellations before/after a Wednesday change are excluded without mutating retained history', async()=>{
 const {monitorScope,monitorClass,monitorWeek,monitorLessons}=await import('../fixtures/activeMonitor.js');
 const weeks=['2026-11-30','2026-12-07','2026-12-14'].map(monitorWeek),before=structuredClone(weeks);
 for(const week of weeks)assert.equal(validateEffectiveDocument(week,monitorScope,week.weekStartDate).kind,'dated');
 assert.deepEqual(weeks.map(w=>w.weekCode),[0,1,0]);
 const rows=datedMonitorRows({weeks,classId:monitorClass,from:'2026-09-01',to:'2027-08-31'});
 const active=rows.filter(r=>r.type==='lesson');
 assert.deepEqual(active.map(r=>r.sessionId),['past','old-tuesday','new-wednesday','next-monday']);
 assert.deepEqual(active.map(r=>[r.startTime,r.roomName]),[['09:00','22'],['09:00','22'],['10:00','24'],['10:00','24']]);
 assert.equal(classMonitorExportRows(rows,'Year 9 English').filter(r=>r[5].value==='Lesson').length,4);
 // The planned full-year CSV must use this active set without the UI's hide-past filter.
 assert.equal(active[0].date,'2026-11-30');
 assert.deepEqual(active.map(r=>r.resources[0].id),['link-past','link-old-tuesday','link-new-wednesday','link-next-monday']);
 assert.equal(monitorLessons.filter(l=>l.cancelled).length,6);
 for(const lesson of monitorLessons.filter(l=>l.cancelled)){
  assert.ok(lesson.title.startsWith('Retained cancelled'));
  assert.ok(lesson.notes);assert.ok(lesson.resources[0].url);
  assert.ok(!active.some(r=>r.sessionId===lesson.id));
 }
 assert.deepEqual(weeks,before);
 const onlyCancelled=datedMonitorRows({weeks,classId:monitorClass,from:'2026-12-07',to:'2026-12-08'});
 assert.equal(onlyCancelled.filter(r=>r.type==='lesson').length,0);
});


test('filtering cancellations never conceals an incomplete source read',()=>{
 const w=fixture();w.lessons[0].cancelled=true;delete w.lessons[0].notes;
 assert.throws(()=>validateEffectiveDocument(w,scope,monday),/unavailable/);
});
