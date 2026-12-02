import {useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import {createYearDateEditor} from '../utils/academicYearDates';
import {plannerApi} from '../utils/plannerApi';
import '../pages/PlannerWorkspace.css';
const localStorage=()=>({getItem:key=>window.sessionStorage.getItem(key),setItem:(key,value)=>window.sessionStorage.setItem(key,value)});
function Impact({state,model}){
 const ref=useRef(null);useEffect(()=>{ref.current.showModal();return()=>ref.current?.close();},[]);
 const r=state.review;return <dialog ref={ref} className="planner-apply-dialog planner-publication" aria-labelledby="year-date-impact-title" onCancel={e=>{e.preventDefault();if(!state.pending)model.back();}}>
  <h2 id="year-date-impact-title">Review academic-year dates</h2>
  <p>{r.oldStart} – {r.oldEnd} → {r.startDate} – {r.endDate}</p>
  <p>Planner go-live stays {r.goLive||'unset'}. Saving these dates does not activate the planner.</p>
  {r.blocked?<><p role="alert">These dates would exclude saved records. Address the affected lessons, events or boundaries before shortening the year. Nothing will be removed.</p><ul>{r.affectedDates.map((d,i)=><li key={i}>{d.date}: {d.reason}</li>)}</ul></>:<>
   <p>{r.preparedTimelines} prepared timetable(s); all saved draft copies are kept.</p>
   <p>{r.addedLessonCount} additional dated lessons. Earlier dates use the first published timetable; later dates use the last. Existing lesson dates, rooms, notes and resource links stay unchanged.</p>
   <p>The A/B pattern on already published dates stays unchanged. Earlier weeks count backwards from the existing cycle anchor; fully closed weeks do not advance it. Adding days to the original opening week does not shift later weeks from A to B or B to A.</p>
   {r.weeks.length>0&&<details><summary>Review week pattern</summary><ul>{r.weeks.map((w,i)=><li key={i}>Week commencing {w.weekStart}: {w.cadence===2?`Week ${w.weekCode===0?'A':'B'}`:'One-week cycle'}</li>)}</ul></details>}
   {r.addedLessons.length>0&&<details><summary>Review additional lessons</summary><ul>{r.addedLessons.map((l,i)=><li key={i}>{l.date} · {l.startTime} – {l.endTime} · {l.className}{l.roomName?' · '+l.roomName:''}</li>)}</ul></details>}
  </>}
  {state.error&&<p role="alert">{state.error}</p>}
  <button type="button" className="settings-reset" disabled={!!state.busy||!!state.pending} onClick={()=>model.back()}>Back to dates</button>
  {!state.pending&&<button type="button" className="settings-save" disabled={r.blocked||!!state.busy||state.storageError} onClick={()=>model.commit()}>{state.busy==='save'?'Saving academic-year dates…':'Confirm date change'}</button>}
  {state.pending&&<button type="button" className="settings-save" disabled={!!state.busy||state.storageError} onClick={()=>model.status()}>{state.busy==='status'?'Checking saving status…':'Check saving status'}</button>}
 </dialog>;
}
export default function AcademicYearDates({scope,plan,onSaved,disabled=false,unsavedChanges=false,api=plannerApi}){
 const callback=useRef(onSaved);callback.current=onSaved;
 const model=useMemo(()=>createYearDateEditor({scope,plan,api,storage:localStorage(),onSaved:r=>callback.current?.(r)}),[scope.userId,scope.organisationId,scope.academicYearId,api]);
 const s=useSyncExternalStore(model.subscribe,model.getSnapshot);const buttons=useRef({});const focusField=useRef(s.editingField);
 useEffect(()=>{model.resume();return()=>model.dispose();},[model]);
 useEffect(()=>{if(s.editingField)focusField.current=s.editingField;if(focusField.current&&!s.editing&&!s.busy){buttons.current[focusField.current]?.focus();focusField.current=null;}},[s.editingField,s.editing,s.busy]);
 useEffect(()=>{model.syncPlan(plan);},[model,plan.startDate,plan.endDate]);
 const [blockedEdit,setBlockedEdit]=useState(false);
 useEffect(()=>{if(!unsavedChanges)setBlockedEdit(false);},[unsavedChanges]);
 const locked=!!s.busy||!!s.pending||s.storageError||disabled;
 return <section aria-label="Academic-year dates">
  <h3>Academic-year dates</h3>
  {[['startDate','academic-year-start','Start date of academic year (required)','start'],['endDate','academic-year-end','End date of academic year (required)','end']].map(([field,id,label,name])=><div className="settings-field academic-year-date-field" key={field}>
   <label htmlFor={id}>{label}</label>
   <div className="academic-year-date-row" data-date-field={field}>
    <input id={id} type="date" readOnly={s.editingField!==field} disabled={locked||unsavedChanges} value={s[field]} onChange={e=>model.change(field,e.target.value)}/>
    <button ref={el=>{buttons.current[field]=el;}} type="button" className="settings-save" aria-label={`${s.editingField===field?'Save':'Edit'} ${name} date`} disabled={locked||(s.editing&&s.editingField!==field)||(s.editingField===field&&unsavedChanges)} onClick={()=>{if(unsavedChanges){setBlockedEdit(true);return;}s.editingField===field?model.preview():model.edit(field);}}>{s.editingField===field?'Save':'Edit'}</button>
   </div>
  </div>)}
  <p className="settings-hint">The end date is inclusive. Go-live is chosen separately.</p>
  {s.editing&&<div className="settings-actions"><button type="button" className="settings-reset" disabled={!!s.busy||!!s.pending||s.storageError} onClick={()=>model.cancel()}>Cancel date edit</button></div>}
  {s.busy==='preview'&&<p role="status">Checking date changes…</p>}

  {blockedEdit&&unsavedChanges&&<p role="status" className="settings-hint settings-hint--error">Save your academic year changes before editing the dates.</p>}
  {s.error&&!s.review&&<p role="alert" className="settings-hint settings-hint--error">{s.error}</p>}
  {s.message&&<p role="status">{s.message}</p>}
  {s.storageError&&<button type="button" onClick={()=>model.retryStorage()}>Retry local date recovery</button>}
  {s.pending&&!s.review&&<button type="button" disabled={!!s.busy||s.storageError} onClick={()=>model.status()}>Check saving status</button>}
  {s.review&&<Impact state={s} model={model}/>}
 </section>;
}
