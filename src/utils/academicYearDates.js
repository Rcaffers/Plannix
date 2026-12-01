// Scoped, recoverable date corrections. An unknown commit is resolved by its
// original receipt; neither a timeout nor not_confirmed authorizes a replay.
export function validateYearDates(start, end) {
 const valid = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10) === s;
 if (!valid(start) || !valid(end) || end <= start) return 'Enter a valid start date and an end date after it.';
 if ((Date.parse(end)-Date.parse(start))/86400000 > 370) return 'The academic year cannot exceed 371 inclusive days.';
 return '';
}
export function createYearDateEditor({scope, plan, api, storage, onSaved=async()=>{}, uuid=()=>crypto.randomUUID()}) {
 const key='plannix-year-dates:'+JSON.stringify([scope.userId,scope.organisationId,scope.academicYearId]);
 let savedDates={startDate:plan.startDate,endDate:plan.endDate};
 let s={editingField:null,previousProposal:null,editing:false,startDate:plan.startDate,endDate:plan.endDate,review:null,pending:null,busy:'',error:'',storageError:false,message:''};
 const listeners=new Set();let active=true;let rejectedCleanup=null;let deferredPlan=null;let restoreFailed=false;
 const emit=next=>{s={...s,...next};if(active)listeners.forEach(f=>f());};
 const persist=next=>{if(restoreFailed){emit({storageError:true,error:'Local date recovery could not be read. Retry recovery before making changes.'});return false;}const value={...s,...next};try {storage.setItem(key,JSON.stringify({editingField:value.editingField,previousProposal:value.previousProposal,editing:value.editing,startDate:value.startDate,endDate:value.endDate,review:value.review,pending:value.pending}));emit({...next,storageError:false});return true;}catch{emit({...(Object.hasOwn(next,'startDate')?{startDate:next.startDate}:{}),...(Object.hasOwn(next,'endDate')?{endDate:next.endDate}:{}),...(next.editing?{editing:true,editingField:next.editingField??s.editingField}:{}),storageError:true,error:'Local date recovery is unavailable. Keep this page open and retry recovery.'});return false;}};
 function restore(saved){
  if(!saved||typeof saved.startDate!=='string'||typeof saved.endDate!=='string')return;
  const field=['startDate','endDate'].includes(saved.editingField)?saved.editingField:saved.editing?(saved.startDate===savedDates.startDate&&saved.endDate!==savedDates.endDate?'endDate':'startDate'):null;
  s={...s,...saved,editing:!!field,editingField:field};
  if(field&&!s.pending){const other=field==='startDate'?'endDate':'startDate';if(s[other]!==savedDates[other]){s.previousProposal={startDate:s.startDate,endDate:s.endDate};s[other]=savedDates[other];s.review=null;}}
 }
 try {restore(JSON.parse(storage.getItem(key)||'null'));}catch{restoreFailed=true;s.storageError=true;s.error='Local date recovery could not be read. Retry recovery before making changes.';}
 const settled=()=>{emit({busy:''});if(deferredPlan&&!s.editing&&!s.pending){const p=deferredPlan;deferredPlan=null;emit({startDate:p.startDate,endDate:p.endDate});}};
 const path='/api/academic-year/dates';
 const check=(r,p)=>r?.state==='committed'&&r.academicYearId===scope.academicYearId&&r.requestId===p.requestId&&r.reviewId===p.reviewId&&r.startDate===p.startDate&&r.endDate===p.endDate;
 async function confirmed(r,p){if(!check(r,p))throw Error('The original save could not be confirmed. Check saving status.');savedDates={startDate:r.startDate,endDate:r.endDate};if(persist({pending:null,review:null,editing:false,editingField:null,startDate:r.startDate,endDate:r.endDate,message:'Academic-year dates saved.',error:''}))if(active)await onSaved(r);}
 return {getSnapshot:()=>s,subscribe:f=>{listeners.add(f);return()=>listeners.delete(f);},resume(){active=true;},dispose(){active=false;},
 syncPlan(p){savedDates={startDate:p.startDate,endDate:p.endDate};if(s.pending)return;if(s.editingField){const other=s.editingField==='startDate'?'endDate':'startDate';if(s[other]!==savedDates[other])persist({[other]:savedDates[other],review:null,error:'The other saved date changed. Review the date impact again.'});}else if(s.busy)deferredPlan=p;else emit(savedDates);},
 edit(field='startDate'){if(!s.pending&&!s.busy&&!s.editing&&['startDate','endDate'].includes(field))persist({...savedDates,editing:true,editingField:field,review:null,message:'',error:''});},
 change(field,value){if(!s.pending&&!s.busy&&field===s.editingField)persist({[field]:value,review:null,error:''});},
 cancel(){if(!s.pending&&!s.busy)persist({...savedDates,editing:false,editingField:null,review:null,error:'',message:''});},
 back(){if(!s.pending&&!s.busy)persist({review:null});},
 retryStorage(){if(restoreFailed){try{const saved=JSON.parse(storage.getItem(key)||'null');restore(saved);restoreFailed=false;emit({storageError:false,error:''});}catch{emit({storageError:true,error:'Local date recovery could not be read. Keep this page open and retry recovery.'});}return;}if(persist(rejectedCleanup||{}))rejectedCleanup=null;},
 async preview(){if(s.busy||s.pending||s.storageError||!s.editingField)return;const other=s.editingField==='startDate'?'endDate':'startDate';if(s[other]!==savedDates[other]&&!persist({[other]:savedDates[other],review:null}))return;const error=validateYearDates(s.startDate,s.endDate);if(error){emit({error});return;}
  emit({busy:'preview',error:'',message:''});try{const r=await api(scope,path+'/preview',{academicYearId:scope.academicYearId,startDate:s.startDate,endDate:s.endDate,reviewId:uuid()});
   if(r?.academicYearId!==scope.academicYearId||r.startDate!==s.startDate||r.endDate!==s.endDate||typeof r.blocked!=='boolean'||!Array.isArray(r.affectedDates)||!Array.isArray(r.addedLessons)||!Array.isArray(r.weeks)||typeof r.reviewId!=='string')throw Error('A complete date impact preview is unavailable.');if(validateYearDates(r.oldStart,r.oldEnd))throw Error('The saved date comparison is unavailable.');
   savedDates={startDate:r.oldStart,endDate:r.oldEnd};
   if(r[other]!==r[other==='startDate'?'oldStart':'oldEnd']){persist({[other]:savedDates[other],review:null,error:'The other saved date changed. Your proposed date is kept; review the impact again.'});return;}
   persist({review:r});
  }catch(e){emit({error:e.message||'Preview failed. Your proposed dates are kept.'});}finally{settled();}},
 async commit(){if(s.busy||s.pending||s.storageError||!s.review||s.review.blocked)return;const p={reviewId:s.review.reviewId,requestId:uuid(),startDate:s.startDate,endDate:s.endDate};if(!persist({pending:p,error:''}))return;
  emit({busy:'save'});try{const r=await api(scope,path+'/commit',{academicYearId:scope.academicYearId,reviewId:p.reviewId,requestId:p.requestId});await confirmed(r,p);
  }catch(e){if([400,403,409,422].includes(e.status)){rejectedCleanup={pending:null,review:null,error:e.message};if(persist(rejectedCleanup))rejectedCleanup=null;}else emit({error:'We couldn’t confirm the date save. Check saving status for the original request.'});}finally{settled();}},
 async status(){if(s.busy||!s.pending||s.storageError)return;const p=s.pending;emit({busy:'status',error:''});try{const r=await api(scope,path+'/status?'+new URLSearchParams({academicYearId:scope.academicYearId,requestId:p.requestId}));if(r.state==='not_confirmed'){emit({error:'The original request is not yet confirmed. Check saving status again; do not submit another save.'});return;}await confirmed(r,p);}catch(e){emit({error:e.message||'The original request remains unconfirmed.'});}finally{settled();}}
 };
}
export function clearYearDateRecoveryForOrganisation(organisationId,storage){
 if(!organisationId||!storage)return;
 const remove=[];for(let i=0;i<storage.length;i++){const key=storage.key(i);if(!key?.startsWith('plannix-year-dates:'))continue;try{if(JSON.parse(key.slice('plannix-year-dates:'.length))[1]===organisationId)remove.push(key);}catch{/* Leave unrelated storage alone. */}}
 remove.forEach(k=>storage.removeItem(k));
}
