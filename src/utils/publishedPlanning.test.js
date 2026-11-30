import test from 'node:test';
import assert from 'node:assert/strict';
import {publishedPlanningTargets,automaticPublishedTimeline,validateLessonWeek} from './datedTimetable.js';
const scope={userId:'owner',organisationId:'org',academicYearId:'year'};
const workspace={organisationId:'org',academicYearId:'year',selection:{state:'scheduled',timelineId:'selected',cutoverDate:'2026-11-30'},timelines:[{id:'other',firstEffective:'2026-10-01'},{id:'selected',firstEffective:'2026-10-01'},{id:'empty',firstEffective:null}]};
test('scheduled planning opens only the selected published timeline without changing selection',()=>{
 const before=JSON.stringify(workspace);
 assert.deepEqual(publishedPlanningTargets(workspace,scope,{state:'scheduled',cutoverDate:'2026-11-30'}).map(t=>t.id),['selected']);assert.equal(JSON.stringify(workspace),before);
});
test('unselected publications are reachable; empty drafts never become a planning timetable',()=>{assert.deepEqual(publishedPlanningTargets({...workspace,selection:null},scope,{state:'not_activated'}).map(t=>t.id),['other','selected']);});
test('wrong scope, missing scheduled publication and inconsistent dates cannot expose another timeline',()=>{
 for(const change of [{academicYearId:'foreign'},{organisationId:'foreign'},{timelines:[]},{selection:null},{selection:{...workspace.selection,cutoverDate:'2026-12-07'}}])assert.throws(()=>publishedPlanningTargets({...workspace,...change},scope,{state:'scheduled',cutoverDate:'2026-11-30'}));
});
test('explicit dated planning rejects a different published timeline',()=>{
 const doc={contractVersion:3,academicYearId:'year',organisationId:'org',weekStartDate:'2026-11-30',state:'ready',complete:true,active:false,timelineId:'other',days:Array.from({length:5},()=>({periods:[]})),weekCode:0,cadence:1,lessons:[]};
 assert.throws(()=>validateLessonWeek(doc,{...scope,previewTimeline:true,timelineId:'selected'},'2026-11-30'),/published timetable changed/);
 assert.equal(validateLessonWeek({...doc,timelineId:'selected'},{...scope,previewTimeline:true,timelineId:'selected'},'2026-11-30').timelineId,'selected');
});

test('first publication displays automatically without scheduling or changing its saved start',()=>{
 const w={...workspace,selection:null,timelines:[workspace.timelines[1],workspace.timelines[2]]};const before=JSON.stringify(w);
 assert.equal(automaticPublishedTimeline(w,scope,{state:'not_activated'}).id,'selected');assert.equal(JSON.stringify(w),before);
 assert.equal(automaticPublishedTimeline({...w,timelines:[workspace.timelines[2]]},scope,{state:'not_activated'}),null);
});
test('automatic display never guesses between competing unselected publications',()=>{
 assert.throws(()=>automaticPublishedTimeline({...workspace,selection:null},scope,{state:'not_activated'}),/More than one/);
 assert.equal(automaticPublishedTimeline(workspace,scope,{state:'scheduled',cutoverDate:'2026-11-30'}).id,'selected');
 assert.equal(automaticPublishedTimeline(workspace,scope,{state:'ready'}),null);
});

test('incomplete publication or selection discovery cannot silently select legacy data',()=>{
 for(const change of [{timelines:[{id:'missing-date'}]},{timelines:[{id:'bad-date',firstEffective:'unknown'}]},{selection:{timelineId:'selected',state:'unknown'}}])assert.throws(()=>automaticPublishedTimeline({...workspace,...change},scope,{state:'not_activated'}));
 const absent={...workspace};delete absent.selection;assert.throws(()=>automaticPublishedTimeline(absent,scope,{state:'not_activated'}));
});
