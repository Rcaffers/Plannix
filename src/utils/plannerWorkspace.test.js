import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlannerWorkspace, preservePlannerChoices, emptyPlannerDraft } from './plannerWorkspace.js';
const scope={userId:'owner',organisationId:'org',academicYearId:'year'};
const store=()=>{const m=new Map();return {getItem:k=>m.get(k),setItem:(k,v)=>m.set(k,v)};};
const hash=c=>c.repeat(64);
function setup(storage=store()) {
 let revision=0, mutations=0, outcome='ok', statusReads=0, tokens={a:hash('a'),b:hash('b')}, receipt, slow, lastDecisions;
 const document={...emptyPlannerDraft(),effectiveFrom:'2027-01-04'};
 const workspace=()=>({academicYearId:scope.academicYearId,organisationId:scope.organisationId,today:'2026-11-25',savedCalendar:[],selection:null,timelines:[{id:'timeline',revision,firstEffective:'2026-11-30',drafts:[{draftId:'draft',revision:0,document}]}]});
 const api=async (s,path,body)=>{
  assert.equal(s,scope);
  if(path.includes('/workspace?'))return workspace();
  if(path.endsWith('/preview')) {
   if(slow)await slow;
   if(outcome==='previewfail')throw new Error('synthetic network error');
   lastDecisions=body.candidate.decisions;
   return {previewId:body.previewId,action:body.action,draftId:'draft',draftRevision:0,candidateHash:hash('c'),publishable:lastDecisions?.length===2,reconciliation:{items:Object.entries(tokens).map(([occurrenceId,reviewToken])=>({occurrenceId,reviewToken,requiresDecision:true})),decisions:lastDecisions?.map(d=>({choice:d.choice,occurrenceId:d.occurrenceId}))}};
  }
  if(path.endsWith('/commit')){mutations++;receipt={requestId:body.requestId,action:'publish',timelineId:'timeline',revision:++revision};if(outcome==='lost')throw new Error('lost committed reply');if(outcome==='stale')throw Object.assign(new Error('changed'),{status:422,code:'PLANS_CHANGED'});return receipt;}
  if(path.includes('/requests/')) {statusReads++;return outcome==='pending'?{state:'not_confirmed'}:{state:'committed',result:receipt};}
  throw new Error('unexpected request '+path);
 };
 const model=createPlannerWorkspace({scope,api,storage});
 return {model,api,storage,get mutations(){return mutations;},get statusReads(){return statusReads;},tokens,setOutcome:x=>outcome=x,setSlow:x=>slow=x};
}
test('refresh keeps unchanged choices but requires review of changed lesson; replacement inherits none',()=>{
 assert.deepEqual(preservePlannerChoices({a:{choice:'retain_cancelled',token:'1',confirmed:true},b:{choice:'retain_cancelled',token:'2',confirmed:true}},[{occurrenceId:'a',requiresDecision:true,reviewToken:'1'},{occurrenceId:'b',requiresDecision:true,reviewToken:'3'},{occurrenceId:'replacement',requiresDecision:true,reviewToken:'1'}]),{a:{choice:'retain_cancelled',token:'1',confirmed:true},b:{choice:'retain_cancelled',token:'3',confirmed:false}});
});
test('missing decisions disable publishing; reversed user choice order remains publishable after review',async()=>{
 const {model}=setup();await model.load();await model.preview();assert.equal(model.canPublish(),false);model.choose('b');model.choose('a');await model.preview(true);assert.equal(model.canPublish(),true);model.choose('a',false);assert.equal(model.canPublish(),false);
});
test('failed preview keeps choices, draft and unsaved edits across navigation/reload',async()=>{
 const t=setup();await t.model.load();await t.model.preview();t.model.choose('a');t.setOutcome('previewfail');await t.model.preview(true);assert.equal(t.model.getSnapshot().choices.a.confirmed,true);assert.match(t.model.getSnapshot().error,/draft and choices/);
 t.model.edit({...t.model.getSnapshot().document,classes:[{id:'local',name:'Unsaved Year 9'}]});t.model.dispose();const next=createPlannerWorkspace({scope,api:t.api,storage:t.storage});await next.load();assert.equal(next.getSnapshot().document.classes[0].name,'Unsaved Year 9');assert.equal(next.dirty(),true);assert.equal(next.getSnapshot().choices.a.confirmed,true);
});
test('a preview can run longer than two seconds without a client deadline or duplicate request',async()=>{
 const t=setup();await t.model.load();let release;t.setSlow(new Promise(r=>release=r));const waiting=t.model.preview();await new Promise(r=>setTimeout(r,2150));assert.equal(t.model.getSnapshot().busy,'preview');assert.equal(t.mutations,0);release();await waiting;assert.ok(t.model.getSnapshot().preview);
});
test('lost commit uses original receipt after reload; unconfirmed is not failure and write is never replayed',async()=>{
 const t=setup();await t.model.load();await t.model.preview();t.model.choose('a');t.model.choose('b');await t.model.preview(true);t.setOutcome('lost');await t.model.publish();const request=t.model.getSnapshot().pending.body.requestId;assert.equal(t.mutations,1);t.model.dispose();
 const next=createPlannerWorkspace({scope,api:t.api,storage:t.storage});await next.load();t.setOutcome('pending');await next.status();assert.equal(next.getSnapshot().pending.body.requestId,request);assert.equal(t.mutations,1);t.setOutcome('ok');await next.status();assert.equal(next.getSnapshot().pending,null);assert.equal(t.mutations,1);assert.equal(t.statusReads,2);
});
test('account and year switches isolate local drafts and late responses',async()=>{
 const t=setup();await t.model.load();t.model.edit({...t.model.getSnapshot().document,classes:[{name:'Private local edit'}]});let release;t.setSlow(new Promise(r=>release=r));t.model.dispose();
 const next=createPlannerWorkspace({scope:{...scope,userId:'other',academicYearId:'other-year'},api:async()=>({academicYearId:'other-year',organisationId:'org',timelines:[],savedCalendar:[]}),storage:t.storage});await next.load();assert.equal(next.getSnapshot().document,null);assert.equal(next.getSnapshot().choices.a,undefined);assert.equal(next.getSnapshot().pending,null);
});
test('focus invalidates review; changed plan refuses commit without clearing choices',async()=>{
 const t=setup();await t.model.load();await t.model.preview();t.model.choose('a');t.model.choose('b');await t.model.preview(true);t.model.focus();assert.equal(t.model.canPublish(),false);await t.model.preview(true);t.setOutcome('stale');await t.model.publish();assert.equal(t.model.getSnapshot().preview,null);assert.equal(t.model.getSnapshot().choices.a.confirmed,true);assert.match(t.model.getSnapshot().error,/lesson plan changed/);
});
test('StrictMode cleanup/replay restarts reads without accepting a late old response',async()=>{
 const t=setup();const first=t.model.load();t.model.dispose();t.model.resume();await t.model.load();await first;assert.equal(t.model.getSnapshot().loaded,true);assert.equal(t.model.getSnapshot().busy,'');
});
test('multiple local drafts keep their unsaved work when switching and loading saved versions',async()=>{
 const storage=store();const document=emptyPlannerDraft();const api=async()=>({academicYearId:'year',organisationId:'org',selection:null,savedCalendar:[],timelines:[{id:'t',revision:0,drafts:['one','two'].map(draftId=>({draftId,revision:0,document}))}]});
 const m=createPlannerWorkspace({scope,api,storage});await m.load();m.edit({...m.getSnapshot().document,classes:[{name:'Unsaved one'}]});m.select('two');m.edit({...m.getSnapshot().document,classes:[{name:'Unsaved two'}]});m.select('one');assert.equal(m.getSnapshot().document.classes[0].name,'Unsaved one');m.select('two');assert.equal(m.getSnapshot().document.classes[0].name,'Unsaved two');m.select('two',true);assert.equal(m.getSnapshot().document.classes.length,0);m.restore('two');assert.equal(m.getSnapshot().document.classes[0].name,'Unsaved two');
});
test('unavailable browser storage blocks mutation rather than losing its recovery ID',async()=>{
 let mutations=0;const m=createPlannerWorkspace({scope,storage:{getItem(){return null;},setItem(){throw new Error('quota');}},api:async(_s,path)=>{if(path.includes('workspace'))return {academicYearId:'year',organisationId:'org',timelines:[],savedCalendar:[]};mutations++;}});await m.load();await m.prepare();assert.equal(mutations,0);assert.equal(m.getSnapshot().storageError,true);
});
test('initial loading and an unselected workspace render Draft without a selection',async()=>{
 const {plannerStateLabel}=await import('./plannerWorkspace.js');assert.equal(plannerStateLabel(null,undefined)[0],'Draft');assert.equal(plannerStateLabel({selection:null},undefined)[0],'Draft');
});
test('deliberate erasure removes only that organisation draft caches',async()=>{
 const {clearPlannerDraftsForOrganisation}=await import('./plannerWorkspace.js');const m=new Map([['plannix-planner-draft-v1:u:own:y','x'],['plannix-planner-draft-v1:u:other:y','y'],['security-record','z']]);const storage={get length(){return m.size;},key:i=>[...m.keys()][i],removeItem:k=>m.delete(k)};clearPlannerDraftsForOrganisation('own',storage);assert.equal(m.has('plannix-planner-draft-v1:u:own:y'),false);assert.equal(m.has('plannix-planner-draft-v1:u:other:y'),true);assert.equal(m.has('security-record'),true);
});
test('local recovery can be retried after storage becomes available without losing edits',async()=>{
 let blocked=true,value=null;const storage={getItem:()=>value,setItem:(_k,v)=>{if(blocked)throw new Error('quota');value=v;}};const t=setup(storage);await t.model.load();t.model.edit({...t.model.getSnapshot().document,classes:[{name:'Recover this edit'}]});assert.equal(t.model.getSnapshot().storageError,true);blocked=false;t.model.retryStorage();assert.equal(t.model.getSnapshot().storageError,false);assert.equal(JSON.parse(value).document.classes[0].name,'Recover this edit');
});
test('typing in familiar Settings during a draft save retains newer local work',async()=>{
 const storage=store();let release;const waiting=new Promise(r=>release=r);const original=emptyPlannerDraft();
 const workspace={academicYearId:scope.academicYearId,organisationId:scope.organisationId,selection:null,timelines:[{id:'timeline',drafts:[{draftId:'draft',revision:0,document:original}]}]};
 const api=async(s,path,body)=>{if(path.includes('/workspace?'))return workspace;if(path==='/api/planner/drafts/save'){await waiting;return {requestId:body.requestId,action:'draft_save',timelineId:'timeline',draftId:'draft',revision:1};}throw Error(path);};
 const model=createPlannerWorkspace({scope,api,storage});await model.load();model.edit({...original,classes:[{id:'a',name:'Submitted'}]});const saving=model.save();model.edit({...original,classes:[{id:'a',name:'Typed while saving'}]});release();await saving;assert.equal(model.getSnapshot().document.classes[0].name,'Typed while saving');assert.equal(model.getSnapshot().savedDocument.classes[0].name,'Submitted');assert.equal(model.dirty(),true);
});
test('lost first prepare retains the saved teaching-day seed across reload and original receipt recovery',async()=>{
 const storage=store();let request,prepares=0;
 const workspace={academicYearId:'year',organisationId:'org',horizonStart:'2026-09-01',horizonEnd:'2027-08-31',savedCalendar:[],selection:null,timelines:[]};
 const api=async(_scope,path,body)=>{if(path.includes('/workspace?'))return workspace;if(path==='/api/planner/prepare'){prepares++;request=body;throw Error('Lost prepare reply');}if(path.includes('/requests/'))return {state:'committed',result:{action:'prepare',requestId:request.requestId,timelineId:'new-timeline',revision:0}};throw Error(path);};
 const seed={...emptyPlannerDraft(),cadence:2,periods:[{id:'saved-period',type:'teaching',number:1,startTime:'08:30',endTime:'09:20',enabled:true,visible:true}],editor:{name:'Saved teaching day'}};
 const first=createPlannerWorkspace({scope,storage,api});await first.load();await first.prepare(seed);assert.equal(prepares,1);assert.equal('seedDocument' in request,false);first.dispose();
 const recovered=createPlannerWorkspace({scope,storage,api});await recovered.load();await recovered.status();assert.equal(prepares,1);assert.equal(recovered.getSnapshot().document.periods[0].startTime,'08:30');assert.equal(recovered.getSnapshot().document.cadence,2);assert.equal(recovered.getSnapshot().document.editor.name,'Saved teaching day');assert.equal(recovered.getSnapshot().document.effectiveFrom,'2026-09-01');assert.equal(recovered.getSnapshot().pending,null);
});
