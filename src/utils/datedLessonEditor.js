import {contentCommand,lessonDraft,validateLessonWeek} from './datedTimetable.js';
const recoveryModels=new WeakMap();
const recoveryRegistries=new Set();
const recoveryKey=scope=>'plannix-dated-lessons-v1:'+JSON.stringify([scope.userId,scope.organisationId,scope.academicYearId,scope.timelineId]);
// Keep one in-flight operation and in-memory edits across SPA navigation, even
// if browser storage fails. Account/year/timeline keys never share state.
export function getDatedLessonEditor(options){
 let models=recoveryModels.get(options.storage);
 if(!models){models=new Map();recoveryModels.set(options.storage,models);recoveryRegistries.add(models);
  if(typeof window!=='undefined')window.addEventListener('beforeunload',event=>{if([...models.values()].some(m=>Object.keys(m.getSnapshot().drafts).length||m.getSnapshot().pending)){event.preventDefault();event.returnValue='';}});
 }
 const key=recoveryKey(options.scope);if(!models.has(key))models.set(key,createDatedLessonEditor(options));return models.get(key);
}
export function createDatedLessonEditor({scope,api,storage,uuid=()=>crypto.randomUUID()}) {
 const key=recoveryKey(scope);
 let recovered={},readError='';try{recovered=JSON.parse(storage.getItem(key)||'{}');}catch{readError='Local lesson recovery is unavailable. Restore browser storage before saving.';}
 let state={drafts:recovered.drafts||{},pending:recovered.pending||null,busy:false,error:readError,message:'',storageError:!!readError};
 let retired=false;
 const listeners=new Set();const emit=patch=>{if(retired)return;state={...state,...patch};for(const l of listeners)l();};
 const persist=(patch,keepCurrentOnFailure=false)=>{if(retired)return false;const next={...state,...patch};try{storage.setItem(key,JSON.stringify({drafts:next.drafts,pending:next.pending}));emit({...patch,storageError:false});return true;}catch{emit({...(keepCurrentOnFailure?{}:patch),pending:state.pending,error:'Your lesson edits could not be kept in local recovery. Restore browser storage before saving or leaving.',storageError:true});return false;}};
 const read=async monday=>validateLessonWeek(await api(scope,'/api/planner/lessons/week?'+new URLSearchParams({academicYearId:scope.academicYearId,weekStartDate:monday,...(scope.previewTimeline?{timelineId:scope.timelineId}:{})})),scope,monday);
 const confirm=async result=>{
  const p=state.pending;if(!p||result?.requestId!==p.requestId||result?.action!=='lesson_edit'||result.timelineId!==scope.timelineId||!result.lessons?.some(l=>l.id===p.occurrenceId))throw Error('The original lesson save is not confirmed. Check its status again.');
  const drafts={...state.drafts};if(JSON.stringify(drafts[p.occurrenceId]?.value)===JSON.stringify(p.sent))delete drafts[p.occurrenceId];
  if(!persist({drafts,pending:null,error:'',message:'Saved'},true))throw Error('The save was confirmed, but local recovery could not be updated. Restore browser storage and check status again.');
 };
 return {
  retire(){emit({drafts:{},pending:null,busy:false,error:'This account was removed.'});retired=true;listeners.clear();},
  restoreStorage(){try{const stored=readError?JSON.parse(storage.getItem(key)||'{}'):{};const ok=persist({drafts:{...(stored.drafts||{}),...state.drafts},pending:state.pending||stored.pending||null,error:''});if(ok)readError='';return ok;}catch{emit({error:'Local lesson recovery is still unavailable. Keep this page open.',storageError:true});return false;}},
  subscribe:l=>{listeners.add(l);return()=>listeners.delete(l);},getSnapshot:()=>state,
  draft:lesson=>state.drafts[lesson.id]?.value||lessonDraft(lesson),
  edit(lesson,value){persist({drafts:{...state.drafts,[lesson.id]:{value,expected:state.drafts[lesson.id]?.expected||lesson.expected}},message:''});},
  async save(week,lesson){
   if(retired||state.busy||state.pending||state.storageError)return false;
   emit({busy:true,error:'',message:''});let committing=false;
   try {
    if(!persist({}))return false;
    const fresh=await read(week.weekStartDate);const current=fresh.lessons.find(l=>l.id===lesson.id);
    const expected=state.drafts[lesson.id]?.expected||lesson.expected;
    if(fresh.timelineId!==scope.timelineId||!current||JSON.stringify(current.expected)!==JSON.stringify(expected))throw Error('This lesson changed elsewhere. Your edits are kept. Review the current lesson before saving.');
    if(retired)return false;
    const sent=JSON.parse(JSON.stringify(state.drafts[lesson.id]?.value||lessonDraft(lesson)));
    const command=contentCommand(fresh,current,sent);
    if(!command){const drafts={...state.drafts};delete drafts[lesson.id];return persist({drafts,message:'No changes to save.'},true);}
    const previewId=uuid();const preview=await api(scope,'/api/planner/lessons/preview',{academicYearId:scope.academicYearId,timelineId:scope.timelineId,previewId,command});
    if(preview.previewId!==previewId||!/^[a-f0-9]{64}$/.test(preview.candidateHash||''))throw Error('The lesson preview was not confirmed. Your edits are kept. Try saving again.');
    const pending={academicYearId:scope.academicYearId,previewId,requestId:uuid(),candidateHash:preview.candidateHash,occurrenceId:lesson.id,sent};
    if(!persist({pending}))return false;
    committing=true;const result=await api(scope,'/api/planner/lessons/commit',{academicYearId:pending.academicYearId,previewId,requestId:pending.requestId,candidateHash:pending.candidateHash});
    await confirm(result);return true;
   }catch(e){
    // A definitive validation rejection rolls back. Any lost/unknown commit
    // keeps the original request; status is the only permitted next operation.
    if(committing && [400,422].includes(e.status))persist({pending:null});
    emit({error:state.pending?'We couldn’t confirm whether your lesson was saved. Check saving status before trying again.':(e.message||'Could not save. Your edits are kept.')});return false;
   }finally{emit({busy:false});}
  },
  async status(){if(retired||state.busy||!state.pending)return false;emit({busy:true,error:''});try{
   const p=state.pending;const s=await api(scope,'/api/planner/requests/'+p.requestId+'?'+new URLSearchParams({academicYearId:scope.academicYearId}));
   if(s.state!=='committed'){emit({error:'Saving status is not confirmed yet. Check again before trying to save.'});return false;}
   await confirm(s.result);return true;
  }catch(e){emit({error:e.message||'Could not check the original save. Try checking status again.'});return false;}finally{emit({busy:false});}},
  // Explicit acknowledgement after displaying fresh saved content. Never
  // silently rebase someone else's saved notes onto an old local edit.
  reviewCurrent(lesson){const entry=state.drafts[lesson.id];if(entry)persist({drafts:{...state.drafts,[lesson.id]:{...entry,expected:lesson.expected}},error:'',message:'Current saved lesson reviewed. Your local edits are still here.'});},
 };
}
export function clearDatedLessonsForOrganisation(organisationId,storage){
 if(!organisationId)return;
 for(const models of recoveryRegistries)for(const k of models.keys())if(JSON.parse(k.slice('plannix-dated-lessons-v1:'.length))[1]===organisationId){models.get(k).retire();models.delete(k);}
 if(!storage)return;
 for(let i=storage.length-1;i>=0;i--){const k=storage.key(i);if(!k?.startsWith('plannix-dated-lessons-v1:'))continue;try{if(JSON.parse(k.slice('plannix-dated-lessons-v1:'.length))[1]===organisationId)storage.removeItem(k);}catch{/* Unrelated or invalid local key. */}}
}
