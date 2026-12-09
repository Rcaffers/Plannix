import { createSavedCalendar } from '../utils/savedCalendar';
import SettingsPageLoading from '../components/SettingsPageLoading';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAcademicYear, AcademicYearContextValue } from '../context/AcademicYearContext';
import { TimetableLayoutContextValue,useTimetableLayout } from '../context/TimetableLayoutContext';
import { ClassContextValue } from '../context/ClassContext';
import { TimetableSessionContextValue } from '../context/TimetableSessionContext';
import { createPlannerWorkspace } from '../utils/plannerWorkspace';
import { teachingDaySeed } from '../utils/teachingDaySetup';
import { plannerApi } from '../utils/plannerApi';
import { editorLayout, layoutMatchesDraft, layoutDocument, draftClassEntries, classesDocument, recurringDraft, placedDocument, buildRowSegments, buildDayColumnLabels } from '../utils/personalDraftAdapters';
import { createDefaultLayoutDraft } from '../utils/timetableLayoutPersistence';
import Settings from './Settings';
import Classes from './Classes';
import AcademicYear from './AcademicYear';
import { PlannerWorkspaceView } from './PlannerWorkspace';
import SettingsSubnav from '../components/SettingsSubnav';
import SetupChecklist from './SetupChecklist';
import SetupGuide from '../components/SetupGuide';
import PublicationWeekGrid from '../components/PublicationWeekGrid';
import ProjectCard from '../components/ProjectCard';
import { beginSetupGuidanceSave, finishSetupGuidanceSave } from '../utils/setupGuidance';
import { timetableProject } from '../utils/projectsData';
const storage=()=>{try{return window.sessionStorage;}catch{return {getItem(){return null;},setItem(){throw Error('Local recovery unavailable');}};}};
export default function PersonalDraftSetup({ user, children, screen }) {
 const year=useAcademicYear();const route=useLocation();
 const scope={userId:user?.id,organisationId:user?.organisationId,academicYearId:year.selectedAcademicYearId};
 const model=useMemo(()=>createPlannerWorkspace({scope,api:plannerApi,storage:storage()}),[scope.userId,scope.organisationId,scope.academicYearId]);
 useEffect(()=>{model.resume();if(scope.academicYearId)void model.load();return()=>model.dispose();},[model]);
 // School accounts keep their existing journey; draft RPC authority is personal-only.
 const s=useSyncExternalStore(model.subscribe,model.getSnapshot);
 if(year.isLoading)return <SettingsPageLoading/>;
 if(!scope.academicYearId)return children;
 if(s.errorStatus===403)return <AcademicYearContextValue value={{...year,dateCorrectionsAllowed:false}}>{children}</AcademicYearContextValue>;
 if(s.loaded&&!s.document&&route.pathname==='/settings/academic-year')return <AcademicYearContextValue value={{...year,dateCorrectionsAllowed:true}}>{children}</AcademicYearContextValue>;
 if(!s.loaded)return <SettingsPageLoading loading={!!s.busy||!s.error} error={s.error} onRetry={()=>model.load()}/>;
 return <PersonalDraftSetupView model={model} scope={scope} year={year} screen={screen}/>;
}
function ApplyTimetableDialog({model,onClose,children}) {
 const ref=useRef(null);
 useEffect(()=>{ref.current.showModal();},[]);
 return <dialog ref={ref} className="planner-apply-dialog" aria-labelledby="apply-timetable-title" onCancel={e=>{e.preventDefault();onClose();}} onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();onClose();}}}>
  <h1 id="apply-timetable-title">When should these changes start?</h1>
  <PlannerWorkspaceView model={model} section="publish" personalSetup applyFlow onBack={onClose}/>{children}
  <button className="settings-reset" onClick={onClose}>Back to Input classes</button>
 </dialog>;
}
export function PersonalDraftSetupView({model,scope,year,screen,calendarApi=plannerApi}) {
 const savedDay=useTimetableLayout();
 const location=useLocation();const s=useSyncExternalStore(model.subscribe,model.getSnapshot);const d=s.document;
 const calendar=useMemo(()=>createSavedCalendar({scope,api:calendarApi,storage:storage(),onApplied:async()=>{model.focus();await model.load();}}),[model,scope.userId,scope.organisationId,scope.academicYearId,calendarApi]);
 const calendarState=useSyncExternalStore(calendar.subscribe,calendar.getSnapshot);
 const savedCalendarDraft=s.workspace?.timelines.flatMap(t=>t.drafts).find(d=>d.draftId===s.draftId);
 useEffect(()=>{if((screen==='year'||location.pathname==='/settings/academic-year')&&savedCalendarDraft)void calendar.load(savedCalendarDraft.draftId,savedCalendarDraft.revision);},[calendar,s.draftId,savedCalendarDraft?.revision,screen,location.pathname]);
 const [applying,setApplying]=useState(false);const applyButton=useRef(null);
 const closeApply=()=>{setApplying(false);requestAnimationFrame(()=>applyButton.current?.focus());};
 useEffect(()=>setApplying(false),[model]);
 const busy=!!s.busy||!!s.pending||s.storageError||!s.loaded||calendarState.busy||!!calendarState.pending||calendarState.storageError;
 useEffect(()=>{const warn=e=>{if(model.dirty()||model.getSnapshot().pending||calendar.getSnapshot().pending){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[model,calendar]);
 const closureIds=useRef(new Map());
 const asClosures=value=>value.holidays.map(h=>{let id=h.id;if(!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(id)){if(!closureIds.current.has(id))closureIds.current.set(id,crypto.randomUUID());id=closureIds.current.get(id);}return {id,label:h.label,start:h.startDate,end:h.endDate,holidayType:h.holidayType,closureType:d.closures.some(c=>c.id===id)?(d.closures.find(c=>c.id===id).closureType??null):(s.workspace.savedCalendar.find(c=>c.id===id)?.closureType??null)};});
 const section=screen||(location.pathname==='/setup'?'setup':location.pathname==='/classes/input'?'input':location.pathname==='/classes'?'classes':location.pathname==='/settings/academic-year'?'year':location.pathname.endsWith('/publish')?'publish':'settings');
 const edit=doc=>model.edit(doc);const save=async()=>{const ticket=beginSetupGuidanceSave(scope.userId,section==='settings'?'layout':section==='classes'?'classes':section==='year'?'year':'placements');await model.save();const ok=!model.getSnapshot().pending&&!model.getSnapshot().error;if(ok){finishSetupGuidanceSave(ticket);void year.refreshTeachingDay?.();}return ok;};
 const loadSaved=()=>model.select(s.draftId,true);
 if(!s.loaded||!s.workspace)return <SettingsPageLoading/>;
 if(!d&&(savedDay.isLoading||savedDay.error||savedDay.loadedAcademicYearId!==scope.academicYearId))return <SettingsPageLoading loading={!savedDay.error} error={savedDay.error} onRetry={savedDay.reload}/>;
 if(!d)return <SettingsPageLoading loading={false}><label className="settings-field">Academic year<select value={scope.academicYearId} onChange={e=>year.selectAcademicYear(e.target.value)}>{year.academicYears.map(y=><option key={y.id} value={y.id}>{y.label}</option>)}</select></label><p>Create an empty saved timetable draft. Your current timetable stays unchanged.</p><button className="settings-save" disabled={busy} onClick={()=>model.prepare(teachingDaySeed(savedDay,scope.academicYearId))}>Create empty timetable draft</button><Link to="/settings/academic-year">Academic year</Link></SettingsPageLoading>;
 if(!layoutMatchesDraft(d))return <SettingsPageLoading loading={false}><p role="alert">This saved draft has a period layout that the current setup form cannot represent exactly. It has not been changed. Review its periods before continuing.</p></SettingsPageLoading>;
 const layout=editorLayout(d);const entries=draftClassEntries(d);
 const rooms={rooms:d.rooms.map(r=>({...r,isActive:r.active})),loaded:true,loading:false,saving:!!s.busy,canManage:!busy,uncertain:!!s.pending,error:'',message:'Room changes are saved in this timetable draft.',reload:async()=>true,save:async (roomId,value)=>{if(busy)return false;const id=roomId||crypto.randomUUID();edit({...d,rooms:roomId?d.rooms.map(r=>r.id===id?{...r,name:value.name}:r):[...d.rooms,{id,name:value.name,active:true}]});return save();},remove:async id=>{if(d.lines.some(l=>l.roomId===id))return false;edit({...d,rooms:d.rooms.filter(r=>r.id!==id),...(d.editor?{editor:{...d.editor,classes:d.editor.classes.map(c=>c.defaultRoomId===id?{...c,defaultRoomId:null}:c)}}:{})});return save();}};
 const common={isLoading:false,isSaving:!!s.busy||!!s.pending||s.storageError||calendarState.busy||!!calendarState.pending||calendarState.storageError,error:s.error,requestReference:'',saved:s.message==='Draft saved.',isLoaded:!busy,loadedAcademicYearId:scope.academicYearId};
 const layoutValue={...common,layout,draft:layout,isPersisted:!!s.savedDocument?.periods.length,dirty:model.dirty(),success:s.message,setDraft:next=>edit(layoutDocument(d,typeof next==='function'?next(layout):next)),resetLayout:()=>edit(layoutDocument(d,createDefaultLayoutDraft())),save:async()=>{edit(layoutDocument(model.getSnapshot().document,layout));return save();},reload:loadSaved,dayLabels:buildDayColumnLabels(layout),rowSegments:buildRowSegments(layout)};
 const classValue={...common,roomScope:null,entries,authoritativeEntries:draftClassEntries(s.savedDocument||{classes:[],lines:[]}),dirty:model.dirty(),updateEntries:next=>edit(classesDocument(d,typeof next==='function'?next(entries):next)),addClass:()=>edit(classesDocument(d,[...entries,{id:crypto.randomUUID(),name:'',frequency:1,defaultRoomId:null}])),removeClass:index=>edit(classesDocument(d,entries.filter((_,i)=>i!==index))),save,reload:loadSaved};
 const key=[scope.userId,scope.organisationId,scope.academicYearId,s.timelineId].join(':');
 const recurring=recurringDraft(d);
 const sessions={...common,userId:scope.userId,scope,revision:s.revision??0,recurring,recurringReady:true,recurringScopeKey:key,loadedRecurringScopeKey:key,roomAssignmentsReady:true,draftSetup:true,draftRooms:rooms,requireRoomAssignments:()=>()=>{},periods:d.periods,weeks:recurring,classes:entries,dated:null,unsaved:false,conflict:false,reload:async()=>true,reloadRecurring:async()=>true,edit:(target,next)=>{if(busy)return false;try{edit(placedDocument(d,target,next));void save();return true;}catch{return false;}}};
 const academic={...year,...common,isSaving:!!s.busy||s.storageError||!!calendarState.busy||calendarState.storageError,dateCorrectionsAllowed:true,academicYear:{...year.academicYear,id:scope.academicYearId,startDate:s.workspace.horizonStart,endDate:s.workspace.horizonEnd,holidays:d.closures.map(c=>({id:c.id,label:c.label,startDate:c.start,endDate:c.end,holidayType:c.holidayType}))},saveAcademicYear:async value=>{if(model.getSnapshot().busy||model.getSnapshot().pending||calendar.getSnapshot().busy||calendar.getSnapshot().pending)return null;if(value.startDate!==s.workspace.horizonStart||value.endDate!==s.workspace.horizonEnd)throw new Error('Changing the prepared academic-year horizon needs separate review.');edit({...model.getSnapshot().document,closures:asClosures(value)});if(!await save())return null;const saved=model.getSnapshot();if(saved.workspace.timelines.find(t=>t.id===saved.timelineId)?.firstEffective)await calendar.apply(saved.draftId,saved.revision);return value;}};
 const first=!s.workspace.timelines.find(t=>t.id===s.timelineId)?.firstEffective;
 const timetablePreview=<div className="container"><h2>Timetable preview</h2>{s.preview?.summary?.weekPreview ? <PublicationWeekGrid week={s.preview.summary.weekPreview}/> : <><p>Repeating layout in the draft. Run a successful preview to see the dated change week, including earlier days and saved closures.</p><ProjectCard project={timetableProject} readOnlyPreview enableEditing={false} weekMode="fixed" fixedWeekKey="cycle-1" fixedWeekLabel="Week A"/>{d.cadence===2&&<ProjectCard project={timetableProject} readOnlyPreview enableEditing={false} weekMode="fixed" fixedWeekKey="cycle-2" fixedWeekLabel="Week B"/>}</>}</div>;
 const step=section==='settings'?'layout':section==='classes'?'classes':section==='input'?'placements':'year';
 return <AcademicYearContextValue value={academic}><TimetableLayoutContextValue value={layoutValue}><ClassContextValue value={classValue}><TimetableSessionContextValue value={sessions}>

  {section==='publish'&&<div className="container"><SettingsSubnav/></div>}
  {section==='setup'?<SetupChecklist userId={scope.userId}/>:section==='publish'?<><PlannerWorkspaceView model={model} section="publish" personalSetup years={year.academicYears} changeYear={year.selectAcademicYear}/>{timetablePreview}</>:<SetupGuide userId={scope.userId} stepId={step} draftMode>{section==='settings'?<Settings userId={scope.userId} draftMode/>:section==='year'?<AcademicYear userId={scope.userId} draftMode saveBlocked={!!s.pending||!!calendarState.pending} dateEditBlocked={model.dirty()} dateEditBusy={busy} onDatesSaved={async()=>{await model.load();model.select(model.getSnapshot().draftId,true);}} calendarFeedback={<section aria-label="Holiday saving status">{s.message.startsWith('The older save did not commit')&&<p className="settings-hint" role="status">{s.message}</p>}{model.dirty()&&!s.pending&&<p className="settings-hint" role="status">Your holiday edits are not saved yet. Use Save academic year to save them.</p>}{calendarState.message&&<p className="settings-hint" role="status">{calendarState.message}</p>}{calendarState.readBusy&&<p role="status" className="settings-hint">Checking applied holiday state…</p>}{(calendarState.error||calendarState.stateError)&&<p role="alert" className="settings-hint settings-hint--error">{calendarState.error||calendarState.stateError}</p>}{calendarState.stateError&&<button type="button" className="settings-save" disabled={calendarState.readBusy||calendarState.busy||!!calendarState.pending||calendarState.storageError||!savedCalendarDraft} onClick={()=>calendar.load(savedCalendarDraft.draftId,savedCalendarDraft.revision)}>Retry holiday status</button>}<p className="settings-hint">Removing a holiday from this draft does not reopen published dates or reverse planning already transferred.</p>{calendarState.pending&&<button type="button" className="settings-save" disabled={calendarState.busy||calendarState.storageError} onClick={()=>calendar.status()}>{calendarState.busy==='status'?'Checking holiday status…':calendarState.busy?'Applying holiday changes…':'Check saving status'}</button>}{calendarState.storageError&&<button type="button" onClick={()=>calendar.retryStorage()}>Retry local holiday recovery</button>}</section>} savedDraftHolidays={s.workspace.savedCalendar.map(c=>({id:c.id,label:c.label,startDate:c.start,endDate:c.end,holidayType:c.holidayType}))} draftValue={academic.academicYear} onDraftChange={value=>edit({...model.getSnapshot().document,closures:asClosures(value)})}/>:<Classes draftRooms={rooms}/>}</SetupGuide>}
 {(s.storageError||s.pending)&&<section className="container settings-hint" aria-label="Draft recovery">{s.storageError&&<p role="alert">Local draft recovery is unavailable. Keep this page open. <button onClick={()=>model.retryStorage()}>Retry local draft recovery</button></p>}{s.pending&&<><p role="alert">{['publish','activate'].includes(s.pending.action)?'We couldn’t confirm whether your timetable was published.':'We couldn’t confirm this save.'} Your draft and choices are kept.</p><button className="settings-save" disabled={!!s.busy} onClick={()=>model.status()}>{['publish','activate'].includes(s.pending.action)?'Check publishing status':'Check save status'}</button>{section==='year'&&s.pending.action==='draft_save'&&<button type="button" className="settings-save" disabled={!!s.busy||s.storageError} onClick={()=>model.recoverDraftSave()}>Recover holiday editor</button>}</>}</section>}
 {section==='input'&&s.message&&<p className="container" role="status">{s.message}</p>}
 {section==='input'&&<section className="container settings-actions" aria-label="Apply repeating timetable"><button ref={applyButton} className="settings-save" disabled={busy} onClick={()=>setApplying(true)}>{first?'Finish timetable setup':'Apply timetable changes'}</button><p>Review all pending timetable, Settings and holiday changes before applying them. Your timetable in use stays unchanged until the chosen date.</p></section>}
 {applying&&section==='input'&&<ApplyTimetableDialog model={model} onClose={closeApply}>{timetablePreview}</ApplyTimetableDialog>}
 </TimetableSessionContextValue></ClassContextValue></TimetableLayoutContextValue></AcademicYearContextValue>;
}
