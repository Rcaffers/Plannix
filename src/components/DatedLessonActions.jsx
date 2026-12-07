import {useState,useEffect,useRef} from 'react';
import {pushSavedLesson,pullSavedLesson} from '../utils/datedLessonActions';

export function DatedPlanningArrows({week,lesson,editor,state,onConfirmed}){
 const [notice,setNotice]=useState('');const running=useRef(false);
 useEffect(()=>{if(!Object.keys(state.drafts).length)setNotice('');},[state.drafts]);
 if(lesson.cancelled||lesson.date<week.today)return null;
 const disabled=state.busy||!!state.pending||state.storageError;
 const planningState=(state.operation?.occurrenceId===lesson.id&&['push','pull'].includes(state.operation.action))||(state.pending?.occurrenceId===lesson.id&&['push','pull'].includes(state.pending.kind));
 const transfer=async action=>{if(running.current||disabled)return;if(Object.keys(editor.getSnapshot().drafts).length){setNotice('Save your lesson changes first');return;}setNotice('');running.current=true;try{if(await (action==='pull'?pullSavedLesson:pushSavedLesson)(editor,week,lesson))onConfirmed(lesson.id);}finally{running.current=false;}};
 return <div className="lesson-modal-bump-row"><div className="lesson-modal-bump-actions"><button type="button" className="lesson-modal-bump lesson-modal-bump--danger" title="Delete and pull lesson details" aria-label="Delete and pull lesson details" disabled={disabled} onClick={()=>transfer('pull')}>×</button><button type="button" className="lesson-modal-bump" title="Push lesson details right one step" aria-label="Push lesson details right one step" disabled={disabled} onClick={()=>transfer('push')}>→</button></div>
 {notice&&<p role="alert">{notice}</p>}
 {planningState&&!notice&&state.error&&<p role="alert">{state.error}</p>}
 {planningState&&state.busy&&<p role="status">{state.progress}</p>}
 {planningState&&!state.busy&&!state.error&&!state.operation?.preview&&state.message&&<p role="status">{state.message}</p>}
 {planningState&&state.pending&&<button type="button" className="lesson-modal-secondary" disabled={state.busy} onClick={async()=>{const id=editor.getSnapshot().pending?.occurrenceId;if(await editor.status())onConfirmed(id);}}>Check saving status</button>}
 </div>;
}
