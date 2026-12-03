import test from 'node:test';
import assert from 'node:assert/strict';
import {teachingDaySeed} from './teachingDaySetup.js';
import {layoutMatchesDraft} from './personalDraftAdapters.js';
import {createDefaultLayoutDraft} from './timetableLayoutPersistence.js';
const layout={...createDefaultLayoutDraft(),name:'Saved day',periodsPerDay:1,schoolStartTime:'09:00',periodLengthMinutes:60,breaks:[],lunch:{startTime:'12:00',lengthMinutes:0},periods:[{id:'saved-period',type:'teaching',number:1,label:'Saved label',order:0,startTime:'09:00',endTime:'10:00',enabled:true,visible:true}]};
const saved={isLoading:false,error:'',loadedAcademicYearId:'year',isPersisted:true,authoritativeLayout:layout};
test('first draft preparation refuses loading, failed and wrong-year reads instead of defaults',()=>{
 for(const change of [{isLoading:true},{error:'Unavailable'},{loadedAcademicYearId:'other'}])assert.throws(()=>teachingDaySeed({...saved,...change},'year'),/Load the saved/);
});
test('confirmed absent legacy layout may use existing defaults, incomplete saved layout cannot',()=>{
 assert.equal(teachingDaySeed({...saved,isPersisted:false,authoritativeLayout:null},'year'),undefined);
 assert.throws(()=>teachingDaySeed({...saved,authoritativeLayout:null},'year'),/incomplete/);
});
test('seed keeps concrete saved period identities and labels independently of later local edits',()=>{
 const seed=teachingDaySeed(saved,'year');assert.deepEqual(seed.periods,layout.periods);assert.equal(seed.editor.layout.name,'Saved day');assert.equal(layoutMatchesDraft(seed),true);seed.periods[0].label='Local edit';assert.equal(layout.periods[0].label,'Saved label');
});
test('irregular saved periods remain exact and existing form guard blocks reinterpretation',()=>{
 const irregular={...layout,periods:[{...layout.periods[0],endTime:'09:45'}]};const seed=teachingDaySeed({...saved,authoritativeLayout:irregular},'year');assert.deepEqual(seed.periods,irregular.periods);assert.equal(layoutMatchesDraft(seed),false);
});

test('inactive legacy registration and zero-length lunch placeholders do not block a normal first draft',()=>{
 const source={...layout,periods:[...layout.periods,{id:'off-registration',type:'registration',number:null,label:'Registration',order:1,startTime:'08:40',endTime:'08:55',enabled:false,visible:false},{id:'off-lunch',type:'lunch',number:null,label:'Lunch',order:2,startTime:'12:00',endTime:'12:00',enabled:false,visible:false}]};
 const seed=teachingDaySeed({...saved,authoritativeLayout:source},'year');assert.equal(seed.periods.length,1);assert.equal(seed.periods[0].id,'saved-period');assert.equal(seed.editor.layout.registration.enabled,false);assert.equal(seed.editor.layout.lunch.lengthMinutes,0);assert.equal(layoutMatchesDraft(seed),true);assert.equal(source.periods.length,3);
});
