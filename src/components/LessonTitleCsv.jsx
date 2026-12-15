import './LessonTitleCsv.css';
import {useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import {getLessonTitleImport} from '../utils/lessonTitleImport.js';
import {makeLessonTitleCsv,readLessonTitleFile,titleCsvFilename} from '../utils/lessonTitleCsv.js';
export default function LessonTitleCsv({scope,available,onApplied,api,storage}){
 const model=useMemo(()=>getLessonTitleImport({scope,...(api?{api}:{}),...(storage?{storage}:{})}),[scope.userId,scope.organisationId,scope.academicYearId,scope.classId,api,storage]);
 const state=useSyncExternalStore(model.subscribe,model.getSnapshot);const [open,setOpen]=useState(false),[fileError,setFileError]=useState('');
 const dialog=useRef(),opener=useRef(),button=useRef(),returnFocus=useRef(false),seen=useRef();
 useEffect(()=>{if(open){opener.current=document.activeElement;dialog.current.showModal();}return()=>{if(dialog.current?.open)dialog.current.close();};},[open]);
 useEffect(()=>{if(state.receipt&&seen.current!==state.receipt.requestId){seen.current=state.receipt.requestId;onApplied();}},[state.receipt,onApplied]);
 useEffect(()=>{if(!open&&returnFocus.current&&button.current&&!button.current.disabled){returnFocus.current=false;const target=opener.current?.isConnected&&!opener.current.disabled?opener.current:button.current;target.focus();}},[open,available,state.pending]);
 const changedTitles=state.review?.changes.filter(change=>change.before!==change.after)||[];
 const replacedTitles=changedTitles.filter(change=>change.before?.trim());
 const newTitleCount=changedTitles.length-replacedTitles.length;
 const close=()=>{returnFocus.current=true;setOpen(false);};
 const download=async()=>{setFileError('');const doc=await model.download();if(!doc)return;try{const csv=makeLessonTitleCsv(doc),url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=titleCsvFilename(scope.academicYearId,scope.classId);a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}catch(e){setFileError(e.message);}};
 return <><button ref={button} type="button" className="classes-subnav-link lessons-upload-button" disabled={!available&&!state.pending} onClick={()=>setOpen(true)}>Lessons upload</button>
 {state.pending&&!open&&<button type="button" className="settings-reset lessons-upload-button" disabled={state.busy} onClick={()=>setOpen(true)}>Check title import status</button>}
 {open&&<dialog ref={dialog} className="lesson-modal lesson-title-csv" aria-labelledby="lesson-title-csv-heading" onCancel={e=>{e.preventDefault();close();}}>
 <button type="button" className="lesson-modal-close" aria-label="Close Lessons upload" onClick={close}>×</button>
 <h2 id="lesson-title-csv-heading">Lessons upload</h2>
 <div className="lesson-modal-form"><p>Use Lessons upload to update lesson titles with a CSV file. Download all active lessons for this class and academic year, including past lessons. Cancelled lessons are excluded.</p>
 <p>Edit only Lesson title. Keep every row and the other columns unchanged. Blank titles keep the saved title. Notes and resource links will not change.</p>
 <button type="button" className="settings-reset" aria-busy={state.busy&&state.message==='Preparing full-year download…'} disabled={state.busy||!!state.pending||state.storageError||!available} onClick={download}>Download lesson titles CSV</button>
 <input className="visually-hidden lessons-upload-file" id="lesson-title-csv-file" type="file" accept=".csv,text/csv" disabled={state.busy||!!state.pending||state.storageError||!available} onChange={async e=>{const file=e.target.files?.[0];if(!file)return;setFileError('');if(!model.clearReview())return;try{const parsed=await readLessonTitleFile(file);await model.preview(parsed);}catch(error){setFileError(error.message);}e.target.value='';}}/><label className="settings-reset lessons-upload-file-button" htmlFor="lesson-title-csv-file">Upload edited lesson titles CSV</label>
 {state.review&&!state.pending&&<section aria-label="Title change preview"><h3>Title change preview</h3>
 <p>{newTitleCount>0&&`${newTitleCount} blank ${newTitleCount===1?'lesson will':'lessons will'} receive ${newTitleCount===1?'a new title':'new titles'}. `}{replacedTitles.length>0&&`${replacedTitles.length} existing ${replacedTitles.length===1?'title will':'titles will'} be replaced.`}{!changedTitles.length&&'No title changes.'}</p>
 {replacedTitles.map(c=><article key={c.lessonId}><p><strong>{c.date} · {c.className}</strong></p><p><span className="visually-hidden">Current title: </span>{c.before} <span aria-hidden="true">→</span> <span className="visually-hidden">Uploaded title: </span>{c.after}</p></article>)}
 <button type="button" className="settings-save" disabled={state.busy||state.storageError||!state.review.changes.length} onClick={()=>model.apply()}>Apply title changes</button></section>}
 {state.busy&&<p role="status">{state.message}</p>}{(fileError||state.error)&&<p role="alert">{fileError||state.error}</p>}
 {!state.busy&&state.message&&<p role="status">{state.message}</p>}
 {state.pending&&<button type="button" className="settings-save" aria-busy={state.busy&&state.message==='Checking original import status…'} disabled={state.busy} onClick={()=>model.status()}>Check original import status</button>}
 {state.storageError&&<button type="button" className="settings-reset" disabled={state.busy} onClick={()=>model.recoverStorage()}>Retry local recovery</button>}
 <button type="button" className="settings-reset" onClick={close}>Back to report</button></div></dialog>}</>;
}
