import test from 'node:test';import assert from 'node:assert/strict';
import {createLessonTitleImport,getLessonTitleImport,clearLessonTitleImportsForOrganisation} from './lessonTitleImport.js';
const scope={userId:'user',organisationId:'org',academicYearId:'year',classId:'class'};
const storage=()=>{const data=new Map();return {data,getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};};
function harness(){const store=storage(),calls=[];let n=0,lose=false,notConfirmed=false,fail=false;let receipt;
 const api=async(s,path,b)=>{calls.push({s,path,b});if(path.endsWith('preview'))return {...b,contractVersion:1,classId:s.classId,timelineId:'timeline',candidateHash:'a'.repeat(64),changes:[{lessonId:'lesson',before:'Old',after:'New'}]};
 if(path.endsWith('commit')){if(fail)throw Object.assign(Error('Stale file. Download again.'),{status:422});receipt={...b,action:'lesson_title_import',classId:s.classId,timelineId:'timeline',downloadId:'download',changedCount:1};if(lose)throw Error('lost reply');return receipt;}
 if(path.includes('status?'))return notConfirmed?{state:'not_confirmed'}:{state:'committed',result:receipt};};
 const create=()=>createLessonTitleImport({scope,storage:store,api,id:()=>String(++n)});return {store,calls,create,setLose:v=>lose=v,setNot:v=>notConfirmed=v,setFail:v=>fail=v};}
const parsed={downloadId:'download',rows:[]};
test('preview does not apply; confirmed application checks exact receipt and clears pending recovery',async()=>{const h=harness(),m=h.create();await m.preview(parsed);assert.equal(h.calls.length,1);assert.ok(m.getSnapshot().review);assert.equal(await m.apply(),true);assert.equal(m.getSnapshot().pending,null);assert.equal(m.getSnapshot().receipt.changedCount,1);});
test('lost reply survives model reload, not-confirmed never allows replay, and original status resolves',async()=>{const h=harness(),m=h.create();await m.preview(parsed);h.setLose(true);await m.apply();const pending=m.getSnapshot().pending;assert.ok(pending);const reload=h.create();assert.deepEqual(reload.getSnapshot().pending,pending);h.setNot(true);await reload.status();assert.equal(await reload.apply(),false);assert.equal(h.calls.filter(c=>c.path.endsWith('commit')).length,1);h.setNot(false);assert.equal(await reload.status(),true);assert.equal(h.calls.filter(c=>c.path.endsWith('commit')).length,1);assert.ok(h.calls.filter(c=>c.path.includes('status?')).every(c=>c.path.includes(pending.requestId)));});
test('double apply is blocked synchronously while processing',async()=>{const h=harness(),m=h.create();await m.preview(parsed);await Promise.all([m.apply(),m.apply()]);assert.equal(h.calls.filter(c=>c.path.endsWith('commit')).length,1);});
test('definitive rejection clears sealed review and preserves a readable error',async()=>{const h=harness(),m=h.create();await m.preview(parsed);h.setFail(true);await m.apply();assert.equal(m.getSnapshot().pending,null);assert.equal(m.getSnapshot().review,null);assert.match(m.getSnapshot().error,/Stale/);});
test('storage failure before applying blocks the write',async()=>{const h=harness(),m=h.create();await m.preview(parsed);h.store.setItem=()=>{throw Error('quota')};await m.apply();assert.equal(h.calls.filter(c=>c.path.endsWith('commit')).length,0);assert.equal(m.getSnapshot().storageError,true);});
test('storage failure after server confirmation retains original pending request for status recovery',async()=>{const h=harness(),m=h.create();await m.preview(parsed);const original=h.store.setItem;let writes=0;h.store.setItem=(...args)=>{if(++writes===2)throw Error('quota');return original(...args)};await m.apply();assert.ok(m.getSnapshot().pending);assert.equal(m.getSnapshot().receipt,null);h.store.setItem=original;m.recoverStorage();assert.equal(await m.status(),true);assert.equal(h.calls.filter(c=>c.path.endsWith('commit')).length,1);});
test('different class/account/year recovery scopes cannot inherit a pending request',async()=>{const h=harness(),m=h.create();await m.preview(parsed);h.setLose(true);await m.apply();for(const patch of [{userId:'other'},{organisationId:'other'},{academicYearId:'other'},{classId:'other'}]){const other=createLessonTitleImport({scope:{...scope,...patch},storage:h.store,api:()=>{throw Error('Unexpected')}});assert.equal(other.getSnapshot().pending,null);}});


test('account erasure retires scoped title previews/receipts and removes only that organisation recovery',async()=>{
 const h=harness();Object.defineProperty(h.store,'length',{get:()=>h.store.data.size});h.store.key=i=>[...h.store.data.keys()][i];h.store.removeItem=k=>h.store.data.delete(k);
 const model=getLessonTitleImport({scope,storage:h.store,api:async(s,p,b)=>({...b,contractVersion:1,classId:s.classId,timelineId:'timeline',candidateHash:'a'.repeat(64),changes:[]}),id:()=>String(Math.random())});await model.preview(parsed);
 const otherKey='plannix-title-import-v1:'+JSON.stringify(['other','other-org','year','class']);h.store.setItem(otherKey,'unchanged');
 clearLessonTitleImportsForOrganisation(scope.organisationId,h.store);assert.equal(model.getSnapshot().review,null);assert.equal(model.getSnapshot().pending,null);assert.equal(h.store.getItem(otherKey),'unchanged');assert.equal(h.store.length,1);assert.equal(await model.apply(),false);
});


test('a new upload retires the earlier review before parsing; pending requests cannot be discarded',async()=>{
 const h=harness(),m=h.create();await m.preview(parsed);assert.ok(m.getSnapshot().review);assert.equal(m.clearReview(),true);assert.equal(m.getSnapshot().review,null);
 await m.preview(parsed);h.setLose(true);await m.apply();assert.equal(m.clearReview(),false);assert.ok(m.getSnapshot().pending);
});
test('definitive rejection with a cleanup-storage failure can recover without replaying the write',async()=>{
 const h=harness(),m=h.create();await m.preview(parsed);h.setFail(true);const original=h.store.setItem;let writes=0;h.store.setItem=(...args)=>{if(++writes===2)throw Error('quota');return original(...args)};
 await m.apply();assert.ok(m.getSnapshot().pending);assert.equal(m.getSnapshot().storageError,true);h.store.setItem=original;assert.equal(m.recoverStorage(),true);assert.equal(m.getSnapshot().pending,null);assert.equal(m.getSnapshot().review,null);assert.match(m.getSnapshot().error,/Stale/);assert.equal(h.calls.filter(c=>c.path.endsWith('commit')).length,1);
});


test('completed or failed requests never leave a busy progress label visible',async()=>{
 const h=harness(),m=h.create();await m.preview(parsed);h.setLose(true);await m.apply();assert.equal(m.getSnapshot().busy,false);assert.equal(m.getSnapshot().message,'');assert.match(m.getSnapshot().error,/unconfirmed/);
});
