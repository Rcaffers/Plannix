import {useState,useRef,useEffect} from 'react';
import {actionLabels,describeLesson,ukActionDate,displayActionDate} from '../utils/datedLessonActions';
function Payload({value}){return <><p>{value.title||'No lesson title'}</p><p style={{whiteSpace:'pre-wrap'}}>{value.notes||'No notes'}</p><ul>{value.resources.map(r=><li key={r.id}>{r.label||'Resource link'}: {r.url}</li>)}</ul>{!value.resources.length&&<p>No resource links</p>}</>;}
export default function DatedLessonActions({week,lesson,editor,state,onConfirmed}){
 const op=state.operation?.occurrenceId===lesson.id?state.operation:null;
 const [date,setDate]=useState(op?.params?.dateText||(op?.params?.date?displayActionDate(op.params.date):displayActionDate(lesson.date)));
 const [periods,setPeriods]=useState(null),[otherWeek,setOtherWeek]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),[pullConfirmed,setPullConfirmed]=useState(false);
 const loadTicket=useRef(0);useEffect(()=>()=>{loadTicket.current++;},[]);
 useEffect(()=>{loadTicket.current++;setLoading(false);setError('');setPeriods(null);setOtherWeek(null);},[op?.action]);
 useEffect(()=>setPullConfirmed(false),[op?.action,op?.preview?.previewId]);
 const disabled=state.busy||!!state.pending||state.storageError;
 const allowed=!lesson.cancelled&&lesson.date>=week.today;
 const choose=action=>{loadTicket.current++;setLoading(false);editor.setOperation({occurrenceId:lesson.id,action,params:{},preview:null});setPeriods(null);setOtherWeek(null);setError('');setPullConfirmed(false);};
 const setParams=patch=>{editor.setOperation({...op,params:{...op.params,...patch},preview:null});setPullConfirmed(false);};
 const load=async()=>{const ticket=++loadTicket.current;setLoading(true);setError('');setPeriods(null);setOtherWeek(null);try{const iso=ukActionDate(date);if(iso<week.today)throw Error('Choose today or a later date.');const doc=op.action==='move'?await editor.destinations(iso):await editor.swapWeek(iso);if(ticket!==loadTicket.current)return;setParams({date:iso,dateText:displayActionDate(iso),periodId:null,periodVersionId:null,otherId:null,otherExpected:null,otherDate:null,targetLabel:'',otherLabel:''});if(op.action==='move')setPeriods(doc);else setOtherWeek(doc);}catch(e){if(ticket===loadTicket.current)setError(e.message);}finally{if(ticket===loadTicket.current)setLoading(false);}};
 return <section aria-label="Individual dated lesson changes">
 <h3>Individual lesson changes</h3>
 <p>Assigned room: {lesson.roomName||'No room'}. Repeating room assignments can be edited in Input classes.</p>
 {!allowed?<p>Timetable changes and planning transfers are available for lessons dated today or later that are not cancelled. Saved planning remains available.</p>:<>
 <p>Save unsaved lesson edits first. Each action has its own preview and confirmation.</p>
 <div className="dated-action-buttons">{['cancel','move','swap'].map(action=><button key={action} type="button" className="lesson-modal-secondary" disabled={disabled} onClick={()=>choose(action)}>{actionLabels[action]}</button>)}
</div>
 {op&&<section aria-label="Lesson change review">
 <h3>{actionLabels[op.action]}</h3>
 {['push','pull'].includes(op.action)?<p>Titles, notes and active resource links transfer together through lessons of the same class in this calendar week and the next seven. Scheduled times and assigned rooms stay in place. Push stops at the first empty lesson; delete and pull includes gaps through the last later populated lesson.</p>:<p>Each lesson keeps its identity, notes, resource links and assigned room. Cancelled planning remains available under Cancelled lessons.</p>}
 {['move','swap'].includes(op.action)&&<><label htmlFor="dated-action-date">Destination date (UK)</label><input id="dated-action-date" type="text" onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();if(!disabled&&!loading)load();}}} placeholder="DD/MM/YYYY" value={date} disabled={disabled||loading} onChange={e=>{setDate(e.target.value);setPeriods(null);setOtherWeek(null);setParams({date:null,dateText:e.target.value,periodId:null,otherId:null});}}/>
 <button type="button" className="lesson-modal-secondary" disabled={disabled||loading} onClick={load}>{loading?'Loading destinations…':op.action==='move'?'Load teaching periods':'Load dated lessons'}</button>
 {periods&&<><label htmlFor="dated-action-period">Published teaching period</label><select id="dated-action-period" disabled={disabled} value={op.params.periodId||''} onChange={e=>{const p=periods.periods.find(p=>p.id===e.target.value);setParams({periodId:e.target.value,periodVersionId:periods.versionId,targetLabel:p?`${p.label} · ${p.startTime.slice(0,5)} – ${p.endTime.slice(0,5)}`:''});}}><option value="">Choose a period</option>{periods.periods.map(p=><option key={p.id} value={p.id}>{p.label} · {p.startTime.slice(0,5)} – {p.endTime.slice(0,5)}</option>)}</select>{!periods.periods.length&&<p>No open teaching periods on that date.</p>}</>}
 {otherWeek&&<><label htmlFor="dated-action-other">Swap with dated lesson</label><select id="dated-action-other" disabled={disabled} value={op.params.otherId||''} onChange={e=>{const other=otherWeek.lessons.find(l=>l.id===e.target.value);setParams({otherId:other?.id,otherExpected:other?.expected,otherDate:other?.date,otherLabel:other?describeLesson(other):''});}}><option value="">Choose a lesson</option>{otherWeek.lessons.filter(l=>l.date===op.params.date&&l.id!==lesson.id&&!l.cancelled&&l.date>=week.today).map(l=><option key={l.id} value={l.id}>{describeLesson(l)}</option>)}</select></>}
 </>}
 {error&&<p role="alert">{error}</p>}
 {op.params.date&&<p>Destination: {displayActionDate(op.params.date)}{op.params.otherLabel?' · '+op.params.otherLabel:op.params.targetLabel?' · '+op.params.targetLabel:''}</p>}
 {op.preview?<><h4>Review before applying</h4><p>{op.preview.changes.length} dated lesson(s) affected.</p>{op.preview.changes.map(c=><details key={c.lesson.id} open><summary>{describeLesson(c.lesson)}</summary>{['push','pull'].includes(op.action)?<><h5>Current planning</h5><Payload value={c.before}/><h5>Planning after this change</h5><Payload value={c.after}/></>:<p>Notes and {c.before.resources.length} resource link(s) stay attached to this lesson.</p>}</details>)}
 {op.action==='pull'&&<label><input type="checkbox" checked={pullConfirmed} disabled={disabled} onChange={e=>setPullConfirmed(e.target.checked)}/>Replace the selected planning with later planning, including blank gaps, and clear the tail shown above.</label>}
 <button type="button" className="lesson-modal-save" disabled={disabled||(op.action==='pull'&&!pullConfirmed)} onClick={async()=>{if(await editor.applyOperation(pullConfirmed))onConfirmed(lesson.id);}}>Apply lesson change</button>
 <button type="button" className="lesson-modal-secondary" disabled={disabled} onClick={()=>editor.setOperation({...op,preview:null})}>Revise this change</button></>:<button type="button" className="lesson-modal-secondary" disabled={disabled||loading} onClick={()=>editor.previewOperation(week,lesson,op.action,op.params)}>Preview lesson change</button>}
 <button type="button" className="lesson-modal-secondary" disabled={disabled} onClick={()=>editor.setOperation(null)}>Back to lesson</button>
 </section>}
 </>}
 </section>;
}

export function DatedPlanningArrows({week,lesson,editor,state}){
 if(lesson.cancelled||lesson.date<week.today)return null;
 const disabled=state.busy||!!state.pending||state.storageError;
 const choose=action=>{editor.setOperation({occurrenceId:lesson.id,action,params:{},preview:null});requestAnimationFrame(()=>document.querySelector('[aria-label="Lesson change review"]')?.scrollIntoView({block:'nearest'}));};
 return <div className="lesson-modal-bump-row"><div className="lesson-modal-bump-actions"><button type="button" className="lesson-modal-bump lesson-modal-bump--danger" title="Delete and pull lesson details" aria-label="Delete and pull lesson details" disabled={disabled} onClick={()=>choose('pull')}>×</button><button type="button" className="lesson-modal-bump" title="Push lesson details right one step" aria-label="Push lesson details right one step" disabled={disabled} onClick={()=>choose('push')}>→</button></div></div>;
}
