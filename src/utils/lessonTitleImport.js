import {plannerApi} from './plannerApi.js';
const models=new Map();
export function createLessonTitleImport({scope,api=plannerApi,storage=globalThis.sessionStorage,id=()=>crypto.randomUUID()}){
 const key='plannix-title-import-v1:'+JSON.stringify([scope.userId,scope.organisationId,scope.academicYearId,scope.classId]);
 let retired=false,definitiveFailure=null;
 let state={busy:false,error:'',message:'',review:null,pending:null,storageError:false,receipt:null};const listeners=new Set();
 const emit=patch=>{if(retired)return;state={...state,...patch};for(const f of listeners)f();};
 try{const saved=JSON.parse(storage.getItem(key)||'null');if(saved){if(saved.scope!==key)throw Error('scope');state={...state,review:saved.review,pending:saved.pending};}}catch{state.storageError=true;state.error='Local import recovery is unavailable. Restore browser storage before applying titles.';}
 const persist=patch=>{if(retired)return false;const next={...state,...patch};try{storage.setItem(key,JSON.stringify({scope:key,review:next.review,pending:next.pending}));emit({...patch,storageError:false});return true;}catch{emit({storageError:true,error:'Local import recovery could not be saved. Your original request is kept; restore browser storage before continuing.'});return false;}};
 const path='/api/planner/lesson-titles/';
 const binding=review=>({academicYearId:scope.academicYearId,previewId:review.previewId,requestId:review.requestId,candidateHash:review.candidateHash});
 const confirmed=(receipt,p)=>receipt?.action==='lesson_title_import'&&receipt.academicYearId===scope.academicYearId&&receipt.classId===scope.classId&&receipt.requestId===p.requestId&&receipt.previewId===p.previewId&&receipt.candidateHash===p.candidateHash&&receipt.downloadId===p.downloadId&&receipt.timelineId===p.timelineId&&receipt.changedCount===p.changedCount;
 const finish=(receipt,p)=>{if(!confirmed(receipt,p))throw Error('The original import receipt could not be verified.');return persist({pending:null,review:null,receipt,message:`Imported ${receipt.changedCount} lesson titles. Notes and resource links were preserved.`,error:''});};
 const run=async(fn,label)=>{if(retired||state.busy)return false;emit({busy:true,error:'',message:label});try{return await fn();}catch(e){emit({error:e.message||'The import could not be confirmed.'});return false;}finally{emit({busy:false,...(state.message===label?{message:''}:{})});}};
 return {retire(){definitiveFailure=null;emit({review:null,pending:null,receipt:null,error:'This account was removed.'});retired=true;listeners.clear();},key,getSnapshot:()=>state,subscribe:f=>{listeners.add(f);return()=>listeners.delete(f);},
  clearReview:()=>!state.busy&&!state.pending&&!state.storageError&&persist({review:null,error:'',message:''}),
  download:()=>run(async()=>{if(state.pending||state.storageError)throw Error('Check the original import status before another download.');return api(scope,path+'download',{academicYearId:scope.academicYearId,classId:scope.classId,downloadId:id()});},'Preparing full-year download…'),
  preview:parsed=>run(async()=>{if(state.pending||state.storageError)throw Error('Check the original import status before reviewing another file.');
   // Retire an older sealed review before starting a replacement preview.
   if(!persist({review:null}))return false;
   const ids={previewId:id(),requestId:id()};
   const review=await api(scope,path+'preview',{academicYearId:scope.academicYearId,downloadId:parsed.downloadId,...ids,rows:parsed.rows});
   if(review?.contractVersion!==1||review.previewId!==ids.previewId||review.requestId!==ids.requestId||review.downloadId!==parsed.downloadId||review.academicYearId!==scope.academicYearId||review.classId!==scope.classId||!review.timelineId||!/^[a-f0-9]{64}$/.test(review.candidateHash||'')||!Array.isArray(review.changes))throw Error('The title preview could not be verified.');
   return persist({review,message:'Review the title changes before applying.'});},'Checking downloaded lesson identities and saved planning…'),
  apply:()=>run(async()=>{if(state.pending||state.storageError||!state.review?.changes.length)return false;
   const r=state.review,p={...binding(r),downloadId:r.downloadId,timelineId:r.timelineId,changedCount:r.changes.length};
   if(!persist({pending:p}))return false;
   try{const receipt=await api(scope,path+'commit',binding(r));return finish(receipt,p);}
   catch(e){if([400,422].includes(e.status)){definitiveFailure=e.message;if(persist({pending:null,review:null,error:e.message,message:''}))definitiveFailure=null;return false;}
    emit({error:'The import outcome is unconfirmed. Check the original import status before any further action.'});return false;}
  },'Applying lesson titles…'),
  status:()=>run(async()=>{const p=state.pending;if(!p)return false;const {academicYearId,previewId,requestId,candidateHash}=p;
   const r=await api(scope,path+'status?'+new URLSearchParams({academicYearId,previewId,requestId,candidateHash}));
   if(r?.state==='committed')return finish(r.result,p);
   if(r?.state!=='not_confirmed')throw Error('The original import status could not be verified.');
   emit({message:'The original import is not confirmed yet. Check its status again; do not apply another request.'});return false;
  },'Checking original import status…'),
  recoverStorage:()=>{if(definitiveFailure){if(persist({pending:null,review:null,error:definitiveFailure,message:''})){definitiveFailure=null;return true;}return false;}return persist({error:'',message:state.pending?'Check the original import status.':''});},
 };
}
export function getLessonTitleImport(options){const key=JSON.stringify(options.scope);if(!models.has(key))models.set(key,createLessonTitleImport(options));return models.get(key);}

export function clearLessonTitleImportsForOrganisation(organisationId,storage){
 if(!organisationId)return;
 for(const [key,model] of models)if(JSON.parse(key).organisationId===organisationId){model.retire();models.delete(key);}
 if(!storage)return;
 for(let i=storage.length-1;i>=0;i--){const key=storage.key(i);if(!key?.startsWith('plannix-title-import-v1:'))continue;try{if(JSON.parse(key.slice('plannix-title-import-v1:'.length))[1]===organisationId)storage.removeItem(key);}catch{/* Unrelated local key. */}}
}
