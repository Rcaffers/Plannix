import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setupCompletion, setupGuideKey } from './setupProgress.js';

const saved = { yearSaved:true, layoutSaved:true, classesLoaded:true,
  savedClasses:[{ id:'class-a' }], recurringReady:true,
  recurring:[{ sessions:[{ classId:'class-a' }] }], timetableUnsaved:false };

test('partly configured accounts get progress from saved records', () => {
  assert.deepEqual(setupCompletion({ ...saved, layoutSaved:false, savedClasses:[], recurring:[] }),
    { year:true, layout:false, classes:false, placements:false });
  assert.deepEqual(setupCompletion(saved),
    { year:true, layout:true, classes:true, placements:true });
});

test('visits, drafts, failed loads and optimistic timetable edits do not complete setup', () => {
  assert.equal(setupCompletion({ ...saved, yearSaved:false }).year,false);
  assert.equal(setupCompletion({ ...saved, classesLoaded:false }).classes,false);
  assert.equal(setupCompletion({ ...saved, recurringReady:false }).placements,false);
  assert.equal(setupCompletion({ ...saved, timetableUnsaved:true }).placements,false);
  assert.equal(setupCompletion({ ...saved, recurring:[{ sessions:[{ classId:null }] }] }).placements,false);
  assert.deepEqual(setupCompletion({ ...saved, yearSelected:false }),
    { year:true, layout:true, classes:false, placements:false });
});

test('hidden guide preferences are scoped to account and step', () => {
  assert.notEqual(setupGuideKey('account-a','classes'),setupGuideKey('account-b','classes'));
  assert.notEqual(setupGuideKey('account-a','classes'),setupGuideKey('account-a','year'));
});

test('Events page help is separate from the checklist and repeating placement help names the real controls',async()=>{
 const {SETUP_STEPS,PAGE_GUIDES}=await import('./setupProgress.js');
 assert.equal(SETUP_STEPS.some(s=>s.id==='events'),false);
 const event=PAGE_GUIDES.find(s=>s.id==='events');
 for(const label of ['Add event','Save event','Edit event','Delete event','Cancel','Export events','Show weekend events in timetable'])assert.ok(event.save.includes(label),label);
 const placement=SETUP_STEPS.find(s=>s.id==='placements');
 assert.ok(placement.save.indexOf('Edit classes')<placement.save.indexOf('Finish editing'));
 assert.match(placement.save,/Select a class from the palette/);
});

test('saved teaching day completes the first step before any year exists',async()=>{
 const {SETUP_STEPS}=await import('./setupProgress.js');assert.equal(SETUP_STEPS[0].title,'Teaching day');assert.equal(SETUP_STEPS[0].next,'/settings/academic-year');assert.equal(SETUP_STEPS[1].id,'year');
 assert.deepEqual(setupCompletion({...saved,yearSaved:false,yearSelected:false}),{year:false,layout:true,classes:false,placements:false});
});
