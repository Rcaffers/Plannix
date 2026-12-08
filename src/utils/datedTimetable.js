// Presentation keys never enter mutation payloads. Save by occurrence UUID only.
export const addDays = (date, days) => { const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10); };
export const mondayOf = date => addDays(date,-((new Date(date+'T12:00:00Z').getUTCDay()+6)%7));
export const ukToday = () => new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export function validateLessonWeek(doc, scope, monday) {
 if(doc?.contractVersion!==3 || doc.academicYearId!==scope.academicYearId || doc.weekStartDate!==monday || (doc.organisationId&&doc.organisationId!==scope.organisationId) || !Array.isArray(doc.lessons))throw Error('Complete lesson data is unavailable.');
 if(['not_activated','scheduled'].includes(doc.state) && doc.active===false && doc.lessons.length===0)return doc;
 if((!scope.previewTimeline&&doc.active!==true)||doc.state!=='ready'||doc.complete!==true||!doc.timelineId||doc.weekStartDate!==monday||!Array.isArray(doc.days)||doc.days.length!==5||![0,1].includes(doc.weekCode)||![1,2].includes(doc.cadence))throw Error('Complete dated timetable data is unavailable.');
 if(scope.previewTimeline&&scope.timelineId&&doc.timelineId!==scope.timelineId)throw Error('The published timetable changed. Reload before continuing.');
 const ids=new Set();for(const l of doc.lessons){if(ids.has(l.id)||!l.id||!l.expected||!Array.isArray(l.resources)||l.date<monday||l.date>addDays(monday,6))throw Error('Complete lesson data is unavailable.');ids.add(l.id);}
 return doc;
}
export function projectDatedWeek(week) {
 const range=p=>p.startTime+'–'+p.endTime, ranges=new Map();
 for(const day of week.days)for(const p of day.periods)ranges.set(p.type+':'+range(p),p);
 for(const l of week.lessons)if(!l.cancelled)ranges.set('teaching:'+range(l),{...l,type:'teaching'});
 const periods=[...ranges].sort((a,b)=>a[1].startTime.localeCompare(b[1].startTime)||a[1].endTime.localeCompare(b[1].endTime)).map(([id,p],i)=>({id,type:p.type,number:i+1,order:i,label:p.label,startTime:p.startTime,endTime:p.endTime}));
 const classKey=l=>JSON.stringify([l.classId,l.baselineVersionId,l.className]);
 const entries=[...new Map(week.lessons.map(l=>[classKey(l),{id:classKey(l),name:l.className,frequency:50}])).values()];
 const sessions=week.lessons.filter(l=>!l.cancelled).map(l=>({...l,classId:classKey(l),periodId:'teaching:'+range(l),day:week.days.findIndex(d=>d.date===l.date)}));
 return {periods,entries,sessions,rowSegments:periods.map((p,i)=>({kind:p.type==='teaching'?'lesson':p.type,periodKey:p.id,lessonIndex:i,rowIndex:i,timeLabel:p.startTime.slice(0,5),rangeLabel:p.startTime.slice(0,5)+' – '+p.endTime.slice(0,5)}))};
}
export const lessonDraft = lesson => ({title:lesson.title||'',notes:lesson.notes||'',resources:lesson.resources.map(r=>({...r}))});
export function contentCommand(week, lesson, draft) {
 const original=new Map(lesson.resources.map(r=>[r.id,r]));
 const resources=[];
 for(const [index,r] of draft.resources.entries()) {
  if(!/^https?:\/\/[^\s]+$/i.test(r.url)||r.url.length>4096||r.label.length>200)throw Error('Use an http or https resource link and a label of up to 200 characters.');
  const old=original.get(r.id);const value={url:r.url,label:r.label,order:Number.isInteger(r.order)?r.order:index};
  if(!old&&r.revision!=null)throw Error('A resource link was removed elsewhere. Remove that local resource link, or add it again as a new resource link, before saving. Your notes are kept.');
  if(!old)resources.push({op:'add',id:r.id,...value});
  else if(old.url!==r.url||old.label!==r.label||old.order!==value.order)resources.push({op:'update',id:r.id,expectedRevision:old.revision,...value});
  original.delete(r.id);
 }
 for(const r of original.values())resources.push({op:'remove',id:r.id,expectedRevision:r.revision});
 if(draft.title.length>200||draft.notes.length>5000||draft.resources.length>50)throw Error('Keep the title within 200 characters, notes within 5,000 and resource links within 50.');
 const planChanged=draft.title!==(lesson.title||'')||draft.notes!==(lesson.notes||'');
 if(!planChanged&&!resources.length)return null;
 return {action:'content',occurrenceId:lesson.id,expected:lesson.expected,expectedTimelineRevision:week.revision,expectedSelectionRevision:week.selectionRevision??null,...(planChanged?{plan:{title:draft.title,notes:draft.notes}}:{}),...(resources.length?{resources}:{})};
}

// Workspace discovery is personal-owner authorized by SQL. It never arms a
// selector; a scheduled selection must resolve to that exact published timeline.
export function publishedPlanningTargets(workspace,scope,week) {
 if(workspace?.academicYearId!==scope.academicYearId||workspace.organisationId!==scope.organisationId||!Array.isArray(workspace.timelines))throw Error('The planner scope changed.');
 if(workspace.timelines.some(t=>!t||typeof t.id!=='string'||!t.id||!Object.hasOwn(t,'firstEffective')||(t.firstEffective!==null&&!/^\d{4}-\d{2}-\d{2}$/.test(t.firstEffective))))throw Error('Complete published timetable data is unavailable.');
 if(!Object.hasOwn(workspace,'selection')||(workspace.selection!==null&&(!workspace.selection.timelineId||!['unselected','scheduled','effective'].includes(workspace.selection.state))))throw Error('Complete timetable selection data is unavailable.');
 const published=workspace.timelines.filter(t=>t.firstEffective!==null);
 if(week.state==='scheduled'){
  const selected=published.find(t=>t.id===workspace.selection?.timelineId);
  if(workspace.selection?.state!=='scheduled'||workspace.selection.cutoverDate!==week.cutoverDate||!selected)throw Error('The scheduled timetable changed. Reload before continuing.');
  return [selected];
 }
 return week.state==='not_activated'?published:[];
}

export function automaticPublishedTimeline(workspace,scope,week) {
 const targets=publishedPlanningTargets(workspace,scope,week);
 if(targets.length<=1)return targets[0]||null;
 const selected=targets.find(t=>t.id===workspace.selection?.timelineId);
 if(selected)return selected;
 throw Error('More than one published timetable is available. Review the selected timetable before continuing.');
}

// Hide only a revision-bound, confirmed closure transfer. Manual cancellations,
// stale markers, pending operations and local edits stay reachable.
export function showCancelledLesson(lesson,{calendarPending=null,storageError=false,drafts={},lessonPending=null}={}){
 if(!lesson.cancelled)return false;
 const done=lesson.closurePlanningTransferred===true&&typeof lesson.closureTransferRequestId==='string'&&/^[0-9a-f-]{36}$/i.test(lesson.closureTransferRequestId)&&Number.isSafeInteger(lesson.closureTransferContentRevision)&&lesson.closureTransferContentRevision===lesson.contentRevision;
 return !done||storageError||calendarPending?.requestId===lesson.closureTransferRequestId||Object.hasOwn(drafts,lesson.id)||lessonPending?.occurrenceId===lesson.id;
}
