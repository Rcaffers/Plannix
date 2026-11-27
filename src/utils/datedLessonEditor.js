import {datedActionCommand,planningTransfer,noOpMessages} from './datedLessonActions.js';
import {contentCommand,lessonDraft,validateLessonWeek,addDays,mondayOf} from './datedTimetable.js';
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
 let state={drafts:recovered.drafts||{},pending:recovered.pending||null,operation:recovered.operation||null,busy:false,error:readError,message:'',storageError:!!readError};
 let retired=false,definitiveCleanup=null;
 const listeners=new Set();const emit=patch=>{if(retired)return;state={...state,...patch};for(const l of listeners)l();};
 const persist=(patch,keepCurrentOnFailure=false)=>{if(retired)return false;const next={...state,...patch};try{storage.setItem(key,JSON.stringify({drafts:next.drafts,pending:next.pending,operation:next.operation}));emit({...patch,storageError:false});return true;}catch{emit({...(keepCurrentOnFailure?{}:patch),pending:state.pending,error:'Your lesson edits could not be kept in local recovery. Restore browser storage before saving or leaving.',storageError:true});return false;}};
 const rejectKnown=patch=>{if(!persist(patch,true))definitiveCleanup=patch;};
 const read=async monday=>validateLessonWeek(await api(scope,'/api/planner/lessons/week?'+new URLSearchParams({academicYearId:scope.academicYearId,weekStartDate:monday,...(scope.previewTimeline?{timelineId:scope.timelineId}:{})})),scope,monday);
 const confirm=async result=>{
  const p=state.pending;if(!p||result?.requestId!==p.requestId||result?.action!=='lesson_edit'||result.timelineId!==scope.timelineId||!result.lessons?.some(l=>l.id===p.occurrenceId))throw Error('The original lesson save is not confirmed. Check its status again.');
  if(p.kind&&result.kind!==p.kind)throw Error('The original lesson action is not confirmed. Check its status again.');
  const drafts={...state.drafts};if(!p.kind&&JSON.stringify(drafts[p.occurrenceId]?.value)===JSON.stringify(p.sent))delete drafts[p.occurrenceId];
  if(!persist({drafts,pending:null,operation:null,lastConfirmed:{occurrenceId:p.occurrenceId,destinationDate:p.destinationDate},error:'',message:p.kind==='move'&&p.destinationDate?'Lesson moved to '+p.destinationDate.slice(8,10)+'/'+p.destinationDate.slice(5,7)+'/'+p.destinationDate.slice(0,4)+'. Use the date or week chooser to view it.':'Saved'},true))throw Error('The save was confirmed, but local recovery could not be updated. Restore browser storage and check status again.');
 };
 return {
  retire(){emit({drafts:{},pending:null,operation:null,lastConfirmed:null,busy:false,progress:'',error:'This account was removed.'});definitiveCleanup=null;retired=true;listeners.clear();},
  restoreStorage(){try{const stored=readError?JSON.parse(storage.getItem(key)||'{}'):{};const ok=persist({drafts:{...(stored.drafts||{}),...state.drafts},pending:state.pending||stored.pending||null,operation:state.operation||stored.operation||null,error:'',...(definitiveCleanup||{})});if(ok){readError='';definitiveCleanup=null;}return ok;}catch{emit({error:'Local lesson recovery is still unavailable. Keep this page open.',storageError:true});return false;}},
  subscribe:l=>{listeners.add(l);return()=>listeners.delete(l);},getSnapshot:()=>state,
  draft:lesson=>state.drafts[lesson.id]?.value||lessonDraft(lesson),
  edit(lesson,value){persist({drafts:{...state.drafts,[lesson.id]:{value,expected:state.drafts[lesson.id]?.expected||lesson.expected}},operation:state.operation?{...state.operation,preview:null}:null,message:''});},
  setOperation(value){if(!state.busy&&!state.pending)persist({operation:value,error:'',message:''});},
  async destinations(date){
   const doc=await api(scope,'/api/planner/lessons/periods?'+new URLSearchParams({academicYearId:scope.academicYearId,timelineId:scope.timelineId,date}));
   if(doc.timelineId!==scope.timelineId||doc.date!==date||!Array.isArray(doc.periods)||doc.periods.some(p=>p.versionId!==doc.versionId||!p.id||!p.label||!p.startTime||!p.endTime))throw Error('Complete destination periods are unavailable.');return doc;
  },
  async swapWeek(date){const doc=await read(mondayOf(date));if(doc.timelineId!==scope.timelineId)throw Error('The timetable changed. Reload before choosing a lesson.');return doc;},
  async previewOperation(week,lesson,action,params={}){
   if(retired||state.busy||state.pending||state.storageError)return false;
   emit({busy:true,error:'',message:'',progress:'Preparing lesson change…'});
   try{
    if(Object.keys(state.drafts).length)throw Error('Save your unsaved lesson edits before changing lessons or transferring planning. Your edits are kept.');
    if(!persist({operation:{occurrenceId:lesson.id,action,params,preview:null}}))return false;
    const weeks=[await read(week.weekStartDate)];const current=weeks[0].lessons.find(l=>l.id===lesson.id);
    if(weeks[0].timelineId!==scope.timelineId||!current||JSON.stringify(current.expected)!==JSON.stringify(lesson.expected))throw Error('This lesson changed elsewhere. Review the current lesson and preview again.');
    if(current.cancelled||current.date<weeks[0].today)throw Error('Only lessons dated today or later that are not cancelled can be changed.');
    if(['push','pull'].includes(action)){const future=Array.from({length:7},(_,i)=>addDays(mondayOf(current.date),(i+1)*7)).filter(d=>!week.horizonEnd||d<=week.horizonEnd);weeks.push(...await Promise.all(future.map(read)));}
    if(action==='swap'&&!params.otherDate)throw Error('Choose the other dated lesson.');
    if(action==='swap'&&mondayOf(params.otherDate)!==week.weekStartDate)weeks.push(await read(mondayOf(params.otherDate)));
    if(weeks.some(w=>w.timelineId!==scope.timelineId||w.revision!==weeks[0].revision||w.selectionRevision!==weeks[0].selectionRevision))throw Error('The timetable changed. Reload before previewing.');
    const all=[...new Map(weeks.flatMap(w=>w.lessons).map(l=>[l.id,l])).values()];
    const command=datedActionCommand(weeks[0],current,action,params);
    let changes=['push','pull'].includes(action)?planningTransfer(action,all,current,weeks[0].today):[{lesson:current,before:lessonDraft(current),after:lessonDraft(current)}];
    if(action==='swap'){const other=all.find(l=>l.id===params.otherId);if(!other||JSON.stringify(other.expected)!==JSON.stringify(params.otherExpected))throw Error('The other lesson changed. Choose it again.');changes.push({lesson:other,before:lessonDraft(other),after:lessonDraft(other)});}
    const previewId=uuid();const preview=await api(scope,'/api/planner/lessons/preview',{academicYearId:scope.academicYearId,timelineId:scope.timelineId,previewId,command});
    if(preview.previewId!==previewId||preview.action!==action||!/^[a-f0-9]{64}$/.test(preview.candidateHash||'')||!Array.isArray(preview.affectedOccurrences))throw Error('The lesson action preview was not confirmed. Preview again.');
    // The P2.2 preview seals committed state. Verify the displayed readback did
    // not change while that snapshot was built, including every bulk-chain row.
    const afters=await Promise.all(weeks.map(w=>read(w.weekStartDate)));
    if(afters.some((after,i)=>JSON.stringify(after)!==JSON.stringify(weeks[i])))throw Error('Lesson planning changed while previewing. Review a fresh preview; nothing was applied.');
    const expectedIds=changes.map(c=>c.lesson.id).sort();
    if(!preview.noOpReason&&JSON.stringify([...preview.affectedOccurrences].sort())!==JSON.stringify(expectedIds))throw Error('The affected lessons changed. Preview again.');
    if(preview.noOpReason){persist({operation:{occurrenceId:lesson.id,action,params,preview:null},message:noOpMessages[preview.noOpReason]||'Nothing will change.'});return false;}
    return persist({operation:{occurrenceId:lesson.id,action,params,preview:{...preview,changes},command},message:'Preview ready. Review the affected lessons before applying.'});
   }catch(e){emit({error:e.message||'Could not preview this lesson change. Nothing was applied.'});return false;}finally{emit({busy:false,progress:''});}
  },
  async applyOperation(pullConfirmed=false){
   const op=state.operation;if(retired||state.busy||state.pending||state.storageError||!op?.preview)return false;
   emit({busy:true,error:'',message:'',progress:'Applying lesson change…'});let committing=false;
   try{
    if(Object.keys(state.drafts).length)throw Error('Save your unsaved lesson edits before applying this change.');
    if(op.action==='pull'&&!pullConfirmed)throw Error('Confirm that the selected planning will be replaced before deleting and pulling.');
    const pending={academicYearId:scope.academicYearId,previewId:op.preview.previewId,requestId:uuid(),candidateHash:op.preview.candidateHash,occurrenceId:op.occurrenceId,kind:op.action,...(op.action==='move'?{destinationDate:op.params.date}:{})};
    if(!persist({pending}))return false;committing=true;
    await confirm(await api(scope,'/api/planner/lessons/commit',{academicYearId:pending.academicYearId,previewId:pending.previewId,requestId:pending.requestId,candidateHash:pending.candidateHash}));return true;
   }catch(e){if(committing&&[400,422].includes(e.status))rejectKnown({pending:null,operation:{...op,preview:null}});emit({error:state.pending?'We couldn’t confirm whether your lesson was saved. Check saving status before trying again.':(e.message||'Could not apply this change.')});return false;}finally{emit({busy:false,progress:''});}
  },
  async save(week,lesson){
   if(retired||state.busy||state.pending||state.storageError)return false;
   emit({busy:true,error:'',message:'',progress:'Saving lesson…'});let committing=false;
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
    if(committing && [400,422].includes(e.status))rejectKnown({pending:null});
    emit({error:state.pending?'We couldn’t confirm whether your lesson was saved. Check saving status before trying again.':(e.message||'Could not save. Your edits are kept.')});return false;
   }finally{emit({busy:false,progress:''});}
  },
  async status(){if(retired||state.busy||!state.pending)return false;emit({busy:true,error:'',progress:'Checking saving status…'});try{
   const p=state.pending;const s=await api(scope,'/api/planner/requests/'+p.requestId+'?'+new URLSearchParams({academicYearId:scope.academicYearId}));
   if(s.state!=='committed'){emit({error:'Saving status is not confirmed yet. Check again before trying to save.'});return false;}
   await confirm(s.result);return true;
  }catch(e){emit({error:e.message||'Could not check the original save. Try checking status again.'});return false;}finally{emit({busy:false,progress:''});}},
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
