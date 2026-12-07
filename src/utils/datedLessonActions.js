import {addDays,mondayOf,lessonDraft} from './datedTimetable.js';
export const actionLabels={cancel:'Cancel lesson',move:'Move lesson',swap:'Swap lessons',push:'Push lesson details right one step',pull:'Delete and pull lesson details'};
export const noOpMessages={NO_FURTHER_SAME_CLASS_SLOT:'There is no later lesson of this class in the eight-week window.',PIVOT_NOTHING_TO_SHIFT:'This lesson has no title, notes or active resource links to push.',LAST_DETAIL_WOULD_DROP:'There is no empty lesson of this class in the eight-week window. Nothing will be dropped.',NO_LATER_DETAIL_TO_PULL:'There is no later planning to pull in the eight-week window. This lesson will not be cleared.',UNCHANGED_PLACEMENT:'The lesson is already in that position.'};
export const describeLesson=l=>`${l.className} · ${new Date(l.date+'T12:00:00Z').toLocaleDateString('en-GB',{timeZone:'Europe/London',day:'numeric',month:'short',year:'numeric'})} · ${l.periodLabel} · ${l.startTime.slice(0,5)} – ${l.endTime.slice(0,5)} · ${l.roomName||'No room'}`;
export function ukActionDate(value){const m=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value||'');if(!m)throw Error('Enter a UK date as DD/MM/YYYY.');const iso=`${m[3]}-${m[2]}-${m[1]}`;if(Number.isNaN(Date.parse(iso+'T12:00:00Z'))||new Date(iso+'T12:00:00Z').toISOString().slice(0,10)!==iso)throw Error('Enter a valid UK date as DD/MM/YYYY.');return iso;}
export const displayActionDate=date=>date.slice(8,10)+'/'+date.slice(5,7)+'/'+date.slice(0,4);
const populated=l=>!!(l.title?.trim()||l.notes?.trim()||l.resources.length);
export function planningTransfer(action,lessons,pivot,today){
 const end=addDays(mondayOf(pivot.date),56),order=(a,b)=>a.date.localeCompare(b.date)||a.startTime.localeCompare(b.startTime)||a.id.localeCompare(b.id);
 const chain=lessons.filter(l=>l.classId===pivot.classId&&!l.cancelled&&l.date>=today&&l.date<end&&order(l,pivot)>=0).sort(order);
 if(chain.length<2)return [];
 let stop=-1;
 if(action==='push'){if(!populated(pivot))return [];stop=chain.findIndex((l,i)=>i>0&&!populated(l));}
 else for(let i=1;i<chain.length;i++)if(populated(chain[i]))stop=i;
 if(stop<0)return [];
 return chain.slice(0,stop+1).map((l,i)=>({lesson:l,before:lessonDraft(l),after:action==='push'?(i?lessonDraft(chain[i-1]):{title:'',notes:'',resources:[]}):(i===stop?{title:'',notes:'',resources:[]}:lessonDraft(chain[i+1]))}));
}
export function datedActionCommand(week,lesson,action,params={}){
 if(!Object.hasOwn(actionLabels,action))throw Error('This lesson action is unavailable.');
 const command={action,occurrenceId:lesson.id,expected:lesson.expected,expectedTimelineRevision:week.revision,expectedSelectionRevision:week.selectionRevision??null};
 if(action==='move'){if(!params.date||!params.periodVersionId||!params.periodId)throw Error('Choose a destination date and published teaching period.');Object.assign(command,{date:params.date,periodVersionId:params.periodVersionId,periodId:params.periodId});}
 if(action==='swap'){if(!params.otherId||!params.otherExpected)throw Error('Choose the other dated lesson.');Object.assign(command,{otherId:params.otherId,otherExpected:params.otherExpected});}
 return command;
}

// Direct planning actions still seal and validate the existing server preview.
// The click authorizes pull's replacement/clear-tail semantics; no write replay.
const transferringEditors=new WeakSet();
async function transferSavedLesson(editor,week,lesson,action){
 const state=editor.getSnapshot();
 if(transferringEditors.has(editor)||state.busy||state.pending||state.storageError)return false;
 transferringEditors.add(editor);
 try{
  if(!await editor.previewOperation(week,lesson,action))return false;
  const op=editor.getSnapshot().operation;
  if(op?.action!==action||op.occurrenceId!==lesson.id||!op.preview)return false;
  return await editor.applyOperation(action==='pull');
 }finally{transferringEditors.delete(editor);}
}
export const pushSavedLesson=(editor,week,lesson)=>transferSavedLesson(editor,week,lesson,'push');
export const pullSavedLesson=(editor,week,lesson)=>transferSavedLesson(editor,week,lesson,'pull');
