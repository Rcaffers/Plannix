import {createSavedCalendar} from '../utils/savedCalendar';
import {DatedPlanningArrows} from './DatedLessonActions';
import {useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import ProjectGrid from './ProjectGrid';
import LoadingSpinner from './LoadingSpinner';
import EmptyTimetable from './EmptyTimetable';
import ProjectCard from './ProjectCard';
import {timetableProject} from '../utils/projectsData';
import {createDefaultLayoutDraft} from '../utils/timetableLayoutPersistence';
import {TimetableLayoutContextValue} from '../context/TimetableLayoutContext';
import {ClassContextValue} from '../context/ClassContext';
import {TimetableSessionContextValue} from '../context/TimetableSessionContext';
import {AcademicYearContextValue,useAcademicYear} from '../context/AcademicYearContext';
import {plannerApi} from '../utils/plannerApi';
import {mondayOf,ukToday,validateLessonWeek,projectDatedWeek,automaticPublishedTimeline,showCancelledLesson} from '../utils/datedTimetable';
import {getDatedLessonEditor} from '../utils/datedLessonEditor';
// A stable accessor lets recovery resume if browser storage becomes available
// without changing the scope's in-memory model or losing its pending request.
const browserLessonStorage={
 getItem:k=>window.sessionStorage.getItem(k),setItem:(k,v)=>window.sessionStorage.setItem(k,v),
};
const localStorageForLessons=()=>browserLessonStorage;
export default function DatedTimetable({userId,organisationId,api=plannerApi,previewTimeline=null,initialWeek=null}) {
 const year=useAcademicYear();const academicYearId=year.selectedAcademicYearId;
 const today=ukToday();const chosen=initialWeek||mondayOf(year.academicYear?.startDate&&today<year.academicYear.startDate?year.academicYear.startDate:year.academicYear?.endDate&&today>year.academicYear.endDate?year.academicYear.endDate:today);
 if(!academicYearId)return year.error?<p className="container" role="alert">{year.error}</p>:<EmptyTimetable userId={userId} loading={year.isLoading} needsYear={!year.academicYears?.length}/>;
 // Changing account/year destroys visible state synchronously, while recovery
 // stays under its original verified account/org/year/timeline/occurrence scope.
 return <DatedTimetableScope key={JSON.stringify([userId,organisationId,academicYearId,previewTimeline])} {...{userId,organisationId,academicYearId,api,previewTimeline,initialWeek:chosen}}/>;
}
function DatedTimetableScope({userId,organisationId,academicYearId,api,previewTimeline,initialWeek}) {
 const [readTimeline,setReadTimeline]=useState(previewTimeline),[plannedStart,setPlannedStart]=useState(null);
 const [weekStart,setWeekStart]=useState(initialWeek||mondayOf(ukToday()));
 const [week,setWeek]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[retry,setRetry]=useState(0),[editable,setEditable]=useState(false),[editingError,setEditingError]=useState('');
 const scope=useMemo(()=>({userId,organisationId,academicYearId}),[userId,organisationId,academicYearId]);
 useEffect(()=>{let current=true;if(!userId||!academicYearId){setLoading(false);return;}
  setLoading(true);setError('');setEditingError('');
  (async()=>{
   const raw=await api(scope,'/api/planner/lessons/week?'+new URLSearchParams({academicYearId,weekStartDate:weekStart,...(previewTimeline?{timelineId:previewTimeline}:{})}));
   let doc=validateLessonWeek(raw,{...scope,previewTimeline:!!previewTimeline,timelineId:previewTimeline},weekStart);
   if(previewTimeline&&doc.state!=='ready')throw Error('The published timetable is unavailable. Reload before continuing.');
   if(doc.organisationId&&doc.organisationId!==organisationId)throw Error('The timetable scope changed. Reload before continuing.');
   let authorized=false,editFailure='',workspace=null,explicit=previewTimeline;
   try{workspace=await api(scope,'/api/planner/workspace?'+new URLSearchParams({academicYearId}));
    automaticPublishedTimeline(workspace,scope,doc);authorized=true;
   }catch(e){
    workspace=null;
    if(['not_activated','scheduled'].includes(doc.state)&&e.status!==403)throw e;
    if(e.status!==403)editFailure='Lesson editing is unavailable. Reload to check access again. Your timetable is still available.';
   }
   if(workspace&&!previewTimeline){
    const target=automaticPublishedTimeline(workspace,scope,doc);
    if(target){explicit=target.id;
     const published=await api(scope,'/api/planner/lessons/week?'+new URLSearchParams({academicYearId,weekStartDate:weekStart,timelineId:explicit}));
     doc=validateLessonWeek(published,{...scope,previewTimeline:true,timelineId:explicit},weekStart);
     if(doc.state!=='ready')throw Error('The published timetable is unavailable. Reload before continuing.');
    }
   }
   if(current){setWeek(doc);setReadTimeline(explicit);setEditable(authorized);setEditingError(editFailure);setPlannedStart(workspace?.selection?.state==='scheduled'?workspace.selection.cutoverDate:null);}

  })().catch(e=>{if(current)setError(e.message||'Could not load the dated timetable.');}).finally(()=>{if(current)setLoading(false);});
  return()=>{current=false;};
 },[scope,api,previewTimeline,weekStart,retry,userId,academicYearId,organisationId]);
 const changeWeek=useCallback(value=>setWeekStart(value),[]);
 const reload=useCallback(()=>setRetry(v=>v+1),[]);
 const editor=useMemo(()=>week?.timelineId?getDatedLessonEditor({scope:{...scope,timelineId:week.timelineId,previewTimeline:!!readTimeline},api,storage:localStorageForLessons()}):null,[scope,week?.timelineId,api,readTimeline]);

 const loadError=error?<section className="settings-page container"><p role="alert">{error}</p><p>Your lesson edits are kept in local recovery. Reload the timetable before continuing.</p><button className="settings-save" onClick={reload}>Reload timetable</button></section>:null;
 if(!week)return loadError||<div className="container"><LoadingSpinner active label="Loading timetable…"/></div>;
 if(['not_activated','scheduled'].includes(week.state))return <>{loadError}<ProjectGrid projectCardProps={{enableEditing:false,showAssignedRooms:true,weekMode:'date',weekendEventsUserId:userId,onDisplayedWeekChange:changeWeek,weekLoading:!error&&loading}}/></>;
 return <>{loadError}{plannedStart&&<p className="container published-planning-notice">Planner goes live on {plannedStart}. You can plan published lessons now.</p>}{editingError&&<div className="container"><p role="alert">{editingError}</p><button className="settings-save" onClick={reload}>Reload editing access</button></div>}<DatedGrid {...{week,editor,scope,api,changeWeek,reload}} editable={!error&&editable} loading={!error&&(loading||week.weekStartDate!==weekStart)} requestedWeek={weekStart} weekendEventsUserId={previewTimeline?null:userId}/></>;

}
function DatedGrid({week,editor,scope,api,loading,requestedWeek,editable,changeWeek,reload,weekendEventsUserId}) {
 const projection=useMemo(()=>projectDatedWeek(week),[week]);const [opened,setOpened]=useState(null);
 const root=useRef(null),opening=useRef(0),openedRef=useRef(null),focusAfterRefresh=useRef(null);
 const s=useSyncExternalStore(editor.subscribe,editor.getSnapshot);
 const calendar=useMemo(()=>createSavedCalendar({scope,api,storage:localStorageForLessons(),onApplied:async()=>reload()}),[scope,api,reload]);
 const calendarState=useSyncExternalStore(calendar.subscribe,calendar.getSnapshot);
 useEffect(()=>{const sync=()=>calendar.syncRecovery();window.addEventListener('plannix-calendar-recovery-change',sync);window.addEventListener('storage',sync);return()=>{window.removeEventListener('plannix-calendar-recovery-change',sync);window.removeEventListener('storage',sync);};},[calendar]);
 const cancelled=week.lessons.filter(l=>showCancelledLesson(l,{calendarPending:calendarState.pending,storageError:calendarState.storageError,drafts:s.drafts,lessonPending:s.pending}));
 const saveSuccess=s.message==='Saved'||s.message==='No changes to save.';
 const lessonButton=id=>[...(root.current?.querySelectorAll('button[data-occurrence-id]')||[])].find(button=>button.dataset.occurrenceId===id);
 const close=()=>{openedRef.current=null;setOpened(null);};
 const open=id=>{focusAfterRefresh.current=null;const next={id,ticket:++opening.current,button:lessonButton(id)};openedRef.current=next;setOpened(next);};
 const confirmed=(id,ticket)=>{
  const current=openedRef.current;
  // A completion from a closed editor cannot dismiss a newer editor or steal
  // its focus. The shared model still confirms that original request only.
  if((current?.ticket===ticket&&current.id===id) || (!current&&ticket===null)){
   focusAfterRefresh.current={id,previousWeek:week};
   if(current)close();
  }
  reload();
 };
 const lesson=week.lessons.find(l=>l.id===opened?.id);
 useEffect(()=>{if(opened&&!lesson)close();},[opened?.id,lesson]);
 useLayoutEffect(()=>{
  const target=focusAfterRefresh.current;
  if(!target||loading||target.previousWeek===week)return;
  let stopped=false,frames=0;
  const focus=()=>{if(stopped||openedRef.current)return;const button=lessonButton(target.id);if(button||frames++>=10){focusAfterRefresh.current=null;(button||root.current)?.focus();}else requestAnimationFrame(focus);};
  requestAnimationFrame(focus);return()=>{stopped=true;};
 },[week,loading]);
 const layout={...createDefaultLayoutDraft(),cycle:'one-week',periodsPerDay:Math.max(1,projection.periods.length)};
 const token=week.timelineId;const context={userId:null,scope:null,periods:projection.periods,recurring:[],recurringReady:true,recurringScopeKey:token,loadedRecurringScopeKey:token,dated:{weekStartDate:week.weekStartDate,sessions:projection.sessions,roomAssignmentsLoaded:true},draftRooms:{rooms:[],loaded:true,loading:false,error:'',reload(){}},isLoading:loading,isSaving:false,error:'',revision:week.revision,unsaved:false};
 useEffect(()=>{close();focusAfterRefresh.current=null;},[week.weekStartDate]);

 return <section ref={root} tabIndex={-1} aria-label="Dated timetable">
 <AcademicYearContextValue value={{selectedAcademicYearId:week.academicYearId,academicYear:{id:week.academicYearId,startDate:week.horizonStart,endDate:week.horizonEnd,holidays:[]},isLoading:false}}><TimetableLayoutContextValue value={{layout,dayLabels:['Mon','Tue','Wed','Thu','Fri'],rowSegments:projection.rowSegments,isLoading:false,isSaving:false,error:''}}><ClassContextValue value={{authoritativeEntries:projection.entries,roomScope:null,isLoading:false,error:''}}><TimetableSessionContextValue value={context}>
 <div className="projects-grid"><ProjectCard project={timetableProject} enableEditing={false} showAssignedRooms weekendEventsUserId={weekendEventsUserId} weekMode="date" previewDays={week.days} datedLessonView={{loading,requestedWeek,initialWeek:week.weekStartDate,today:week.today,weekLabel:week.cadence===2?(week.weekCode===0?'Week A':'Week B'):null,onWeekChange:changeWeek,onOpen:open}}/></div>
 </TimetableSessionContextValue></ClassContextValue></TimetableLayoutContextValue></AcademicYearContextValue>
 {(calendarState.pending||calendarState.storageError)&&<section className="container" aria-label="Holiday transfer recovery"><p role="status">Holiday planning transfer needs confirmation. Original planning remains available below.</p>{calendarState.pending&&<button className="settings-save" disabled={!!calendarState.busy||calendarState.storageError} onClick={()=>calendar.status()}>Check holiday saving status</button>}{calendarState.storageError&&<button onClick={()=>calendar.retryStorage()}>Retry holiday recovery</button>}{calendarState.error&&<p role="alert">{calendarState.error}</p>}</section>}
 {cancelled.length>0&&<section className="container"><h2>Cancelled lessons</h2>{cancelled.map(l=><p key={l.id}><button data-occurrence-id={l.id} className="settings-save" onClick={()=>open(l.id)}>{l.className} · {l.date} · {l.periodLabel} — Cancelled</button></p>)}</section>}
 {!opened&&s.busy&&<p className="container" role="status">{s.progress||'Saving lesson…'}</p>}
 <p className="visually-hidden dated-save-announcement" role="status" aria-live="polite" aria-atomic="true">{!opened&&saveSuccess?s.message:''}</p>
 {!opened&&s.message&&!saveSuccess&&<p className="container" role="status">{s.message}</p>}
 {Object.keys(s.drafts).length>0&&<p className="container" role="status">Unsaved lesson edits are kept in this browser tab. Reopen the lesson to continue.</p>}
 {s.pending&&!opened&&<div className="container"><p role="alert">We couldn’t confirm whether your lesson was saved.</p><button className="settings-save" disabled={s.busy} onClick={async()=>{const id=editor.getSnapshot().pending?.occurrenceId;if(await editor.status())confirmed(id,null);}}>Check saving status</button>{s.error&&<p role="alert">{s.error}</p>}</div>}
 {lesson&&<LessonDetails key={opened.ticket} {...{week,lesson,editor,editable:editable&&!calendarState.pending,scope,api,reload}} returnFocus={opened.button} onConfirmed={id=>confirmed(id,opened.ticket)} onClose={close}/>}
 </section>;
}
function LessonDetails({week,lesson,editor,editable,scope,api,reload,onClose,onConfirmed,returnFocus}) {
 const s=useSyncExternalStore(editor.subscribe,editor.getSnapshot);const draft=editor.draft(lesson);const ref=useRef(null);const [review,setReview]=useState(false);
 const locked=!editable||s.busy||!!s.pending;
 const [history,setHistory]=useState(null),[historyError,setHistoryError]=useState('');
 useEffect(()=>{let active=true;if(lesson.cancelled&&lesson.closureTransferRequestId)void api(scope,'/api/academic-year/calendar/history?'+new URLSearchParams({academicYearId:week.academicYearId,occurrenceId:lesson.id,requestId:lesson.closureTransferRequestId})).then(r=>{if(r.academicYearId!==week.academicYearId||r.occurrenceId!==lesson.id||r.requestId!==lesson.closureTransferRequestId||!r.original||!Array.isArray(r.original.resources))throw Error('Incomplete retained planning');if(active)setHistory(r.original);}).catch(()=>{if(active)setHistoryError('Retained original planning could not be loaded. It is still kept for recovery.');});return()=>{active=false;};},[scope,api,lesson.id,lesson.closureTransferRequestId]);
 useEffect(()=>{const previous=returnFocus||document.activeElement;const dialog=ref.current;dialog.querySelector('input,button')?.focus();const keys=e=>{if(e.key==='Escape'){e.preventDefault();onClose();}if(e.key==='Tab'){const all=[...dialog.querySelectorAll('button,input,textarea,select,summary,a[href]')].filter(e=>!e.matches(':disabled')&&e.getClientRects().length);const first=all[0],last=all.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}};dialog.addEventListener('keydown',keys);return()=>{dialog.removeEventListener('keydown',keys);if(previous?.isConnected)previous.focus();};},[]);
 const edit=value=>editor.edit(lesson,{...draft,...value});
 const resource=(id,patch)=>edit({resources:draft.resources.map(r=>r.id===id?{...r,...patch}:r)});
 const save=async e=>{e.preventDefault();if(await editor.save(week,lesson))onConfirmed(lesson.id);};
 const planningFeedback=!lesson.cancelled&&lesson.date>=week.today&&((['push','pull'].includes(s.operation?.action)&&s.operation.occurrenceId===lesson.id)||(['push','pull'].includes(s.pending?.kind)&&s.pending.occurrenceId===lesson.id));
 return <div className="lesson-modal-backdrop"><div ref={ref} className="lesson-modal" role="dialog" aria-modal="true" aria-labelledby="dated-lesson-title">
 <button type="button" className="lesson-modal-close" aria-label="Close" onClick={onClose}>×</button><p className="lesson-modal-kicker">Lesson details</p><h2 id="dated-lesson-title">{editable?'Edit lesson':'Lesson details'}</h2>
 <p className="lesson-modal-context"><span className="lesson-modal-class">{lesson.className}</span><span className="lesson-modal-meta">{new Date(lesson.date+'T12:00:00Z').toLocaleDateString('en-GB',{timeZone:'Europe/London',weekday:'long',day:'numeric',month:'long',year:'numeric'})} · {lesson.periodLabel} · {lesson.startTime.slice(0,5)} – {lesson.endTime.slice(0,5)}</span><span className="lesson-modal-teacher">{lesson.roomName||'No room'}{lesson.cancelled?' · Cancelled':''}</span></p>
 {history&&<section aria-label="Retained closure planning"><h3>Original planning retained for recovery</h3><p>{history.title}</p><p>{history.notes}</p><ul>{history.resources.map(r=><li key={r.id}><a href={/^https?:\/\/[^\s]+$/i.test(r.url)?r.url:undefined} target="_blank" rel="noopener noreferrer">{r.label||r.url}</a></li>)}</ul><p>This is the original history. Active planning has moved to later lessons.</p></section>}{historyError&&<p role="alert">{historyError}</p>}
 <form className="lesson-modal-form" onSubmit={save}>
 <label htmlFor="dated-lesson-name">Lesson title</label><input id="dated-lesson-name" maxLength={200} value={draft.title} disabled={locked} onChange={e=>edit({title:e.target.value})}/>
 <label htmlFor="dated-lesson-notes">Notes</label><textarea id="dated-lesson-notes" rows={6} maxLength={5000} value={draft.notes} disabled={locked} onChange={e=>edit({notes:e.target.value})}/>
 {editable&&<DatedPlanningArrows {...{week,lesson,editor,onConfirmed}} state={s}/>}
 <h3>Resource links</h3>{draft.resources.map((r,i)=><fieldset key={r.id} disabled={locked}><legend>Resource link {i+1}</legend><label htmlFor={'link-label-'+r.id}>Label</label><input id={'link-label-'+r.id} maxLength={200} value={r.label} onChange={e=>resource(r.id,{label:e.target.value})}/><label htmlFor={'link-url-'+r.id}>URL</label><input id={'link-url-'+r.id} type="url" maxLength={4096} value={r.url} onChange={e=>resource(r.id,{url:e.target.value})}/><a href={/^https?:\/\/[^\s]+$/i.test(r.url)?r.url:undefined} target="_blank" rel="noopener noreferrer">Open resource link {i+1}</a>{editable&&<button type="button" className="lesson-modal-secondary" onClick={()=>edit({resources:draft.resources.filter(x=>x.id!==r.id)})}>Remove resource link {i+1}</button>}</fieldset>)}
 {editable&&<button type="button" className="lesson-modal-secondary" disabled={locked||draft.resources.length>=50} onClick={()=>edit({resources:[...draft.resources,{id:crypto.randomUUID(),url:'',label:'',order:Math.max(-1,...draft.resources.map(r=>r.order??-1))+1}]})}>Add resource link</button>}
 {s.error&&!planningFeedback&&<p role="alert">{s.error}</p>}{!planningFeedback&&<p role="status">{s.busy?(s.progress||'Saving lesson…'):s.message}</p>}
 {s.storageError&&<div><p role="alert">Keep this page open while restoring local browser storage. Your current edits remain visible.</p><button type="button" onClick={()=>editor.restoreStorage()}>Retry local recovery</button></div>}
 {s.pending?(!planningFeedback&&<button type="button" className="lesson-modal-save" disabled={s.busy} onClick={async()=>{const id=editor.getSnapshot().pending?.occurrenceId;if(await editor.status())onConfirmed(id);}}>Check saving status</button>):editable&&<button type="submit" className="lesson-modal-save" disabled={locked||s.storageError}>Save lesson</button>}
 {!s.pending&&editable&&s.error&&!s.storageError&&<button type="button" className="lesson-modal-secondary" onClick={()=>{setReview(true);reload();}}>Review current saved lesson</button>}
 {review&&<section><h3>Current saved lesson</h3><p>{lesson.title}</p><p>{lesson.notes}</p><ul>{lesson.resources.map(r=><li key={r.id}>{r.label}: {r.url}</li>)}</ul><button type="button" onClick={()=>{editor.reviewCurrent(lesson);setReview(false);}}>Keep my edits after reviewing</button></section>}

 <button type="button" className="lesson-modal-secondary" onClick={onClose}>Close</button>
 </form></div></div>;
}
