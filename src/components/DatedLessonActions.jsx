import {useState,useEffect,useRef} from 'react';
import {actionLabels,describeLesson,pushSavedLesson} from '../utils/datedLessonActions';
function Payload({value}){return <><p>{value.title||'No lesson title'}</p><p style={{whiteSpace:'pre-wrap'}}>{value.notes||'No notes'}</p><ul>{value.resources.map(r=><li key={r.id}>{r.label||'Resource link'}: {r.url}</li>)}</ul>{!value.resources.length&&<p>No resource links</p>}</>;}
export default function DatedLessonActions({week,lesson,editor,state,onConfirmed}){
 const op=state.operation?.occurrenceId===lesson.id&&state.operation.action==='pull'?state.operation:null;
 const [pullConfirmed,setPullConfirmed]=useState(false);
 useEffect(()=>setPullConfirmed(false),[op?.action,op?.preview?.previewId]);
 const disabled=state.busy||!!state.pending||state.storageError;
 if(!op||lesson.cancelled||lesson.date<week.today)return null;
 return <section aria-label="Lesson change review">
 <h3>{actionLabels.pull}</h3>
 <p>Titles, notes and active resource links transfer together through lessons of the same class in this calendar week and the next seven. Scheduled times and assigned rooms stay in place. Push stops at the first empty lesson; delete and pull includes gaps through the last later populated lesson.</p>
 {op.preview?<><h4>Review before applying</h4><p>{op.preview.changes.length} dated lesson(s) affected.</p>{op.preview.changes.map(c=><details key={c.lesson.id} open><summary>{describeLesson(c.lesson)}</summary><h5>Current planning</h5><Payload value={c.before}/><h5>Planning after this change</h5><Payload value={c.after}/></details>)}
 <label><input type="checkbox" checked={pullConfirmed} disabled={disabled} onChange={e=>setPullConfirmed(e.target.checked)}/>Replace the selected planning with later planning, including blank gaps, and clear the tail shown above.</label>
 <button type="button" className="lesson-modal-save" disabled={disabled||!pullConfirmed} onClick={async()=>{if(await editor.applyOperation(pullConfirmed))onConfirmed(lesson.id);}}>Apply lesson change</button>
 <button type="button" className="lesson-modal-secondary" disabled={disabled} onClick={()=>editor.setOperation({...op,preview:null})}>Revise this change</button></>:<button type="button" className="lesson-modal-secondary" disabled={disabled} onClick={()=>editor.previewOperation(week,lesson,'pull',op.params)}>Preview lesson change</button>}
 <button type="button" className="lesson-modal-secondary" disabled={disabled} onClick={()=>editor.setOperation(null)}>Back to lesson</button>
 </section>;
}

export function DatedPlanningArrows({week,lesson,editor,state,onConfirmed}){
 const [notice,setNotice]=useState('');const running=useRef(false);
 useEffect(()=>{if(!Object.keys(state.drafts).length)setNotice('');},[state.drafts]);
 if(lesson.cancelled||lesson.date<week.today)return null;
 const disabled=state.busy||!!state.pending||state.storageError;
 const pushState=(state.operation?.occurrenceId===lesson.id&&state.operation.action==='push')||(state.pending?.occurrenceId===lesson.id&&state.pending.kind==='push');
 const push=async()=>{if(running.current||disabled)return;if(Object.keys(editor.getSnapshot().drafts).length){setNotice('Save your lesson changes first');return;}setNotice('');running.current=true;try{if(await pushSavedLesson(editor,week,lesson))onConfirmed(lesson.id);}finally{running.current=false;}};
 const pull=()=>{setNotice('');editor.setOperation({occurrenceId:lesson.id,action:'pull',params:{},preview:null});requestAnimationFrame(()=>document.querySelector('[aria-label="Lesson change review"]')?.scrollIntoView({block:'nearest'}));};
 return <div className="lesson-modal-bump-row"><div className="lesson-modal-bump-actions"><button type="button" className="lesson-modal-bump lesson-modal-bump--danger" title="Delete and pull lesson details" aria-label="Delete and pull lesson details" disabled={disabled} onClick={pull}>×</button><button type="button" className="lesson-modal-bump" title="Push lesson details right one step" aria-label="Push lesson details right one step" disabled={disabled} onClick={push}>→</button></div>
 {notice&&<p role="alert">{notice}</p>}
 {pushState&&state.error&&<p role="alert">{state.error}</p>}
 {pushState&&state.busy&&<p role="status">{state.progress}</p>}
 {pushState&&!state.busy&&!state.error&&state.message&&<p role="status">{state.message}</p>}
 </div>;
}
