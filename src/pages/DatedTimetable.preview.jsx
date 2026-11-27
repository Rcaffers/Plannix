// Local disposable entry only. Explicit timeline reads do not activate a selector.
import React,{useEffect,useMemo,useState} from 'react';
import {createRoot} from 'react-dom/client';
import DatedTimetable from '../components/DatedTimetable';
import {AcademicYearContextValue} from '../context/AcademicYearContext';
import {createPlannerApi} from '../utils/plannerApi';
import {addDays} from '../utils/datedTimetable';
import '../styles/base.css';
import '../styles/accessibility.css';
import '../App.css';
function Preview(){
 const [scenes,setScenes]=useState(null),[account,setAccount]=useState(1);const local=new URLSearchParams(location.search).get('localTest')==='1';
 useEffect(()=>{fetch('/__fixture/scopes').then(r=>r.json()).then(setScenes);},[]);
 const scope=scenes?.[account];const api=useMemo(()=>scope?createPlannerApi({getSession:async()=>({user:{id:scope.userId},access_token:'synthetic-'+account})}):null,[scope,account]);
 if(!scope)return <p>Loading synthetic timetable…</p>;
 const displayDate=d=>new Date(d+'T12:00:00Z').toLocaleDateString('en-GB',{timeZone:'Europe/London',weekday:'long',day:'numeric',month:'long'});
 const control=body=>fetch('/__fixture/control',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 return <><aside style={{padding:'1rem',background:'#ffefbe'}}>Local synthetic dated timetable · not activated · notifications disabled. <a href="/timetable">Timetable</a> <a href="/__local-guide">Local guide</a> · <a href="/__local-timetable-comparison">Compare timetable sizing</a>
 {local&&<label>Synthetic account <select aria-label="Synthetic account" value={account} onChange={e=>setAccount(Number(e.target.value))}><option value={1}>Teacher A</option><option value={5}>Teacher B — A/B</option></select></label>}</aside>
 {location.pathname==='/__local-guide'?<main className="container settings-page"><h1>Local dated timetable guide</h1><p>Synthetic data only. Teacher A demonstrates {displayDate(addDays(scope.date,-2))} and {displayDate(addDays(scope.date,-1))} on the earlier schedule, with {displayDate(scope.date)} on the new one. Teacher B adds the A/B cycle. Click a lesson to edit its dated notes and resource links. Below Save lesson, Individual lesson changes provides Cancel lesson, Move lesson and Swap lessons. Below Notes, the → arrow previews a push; × previews delete and pull. Save unsaved planning first, then preview and review before applying. Moves use a UK date and the published teaching periods; swaps choose another dated lesson. A move to another week announces its destination; use the date/week chooser to view it. Assigned rooms stay visible; one-off room editing is not offered. Test controls require ?localTest=1. Closing lesson details or returning here keeps unsaved edits in this tab.</p><a href="/timetable">Back to timetable</a></main>:<AcademicYearContextValue value={{selectedAcademicYearId:scope.academicYearId,academicYear:{id:scope.academicYearId,startDate:addDays(scope.date,-90),endDate:addDays(scope.date,280),holidays:[]},isLoading:false}}>
 <main className="section content-section main-timetable-section"><DatedTimetable userId={scope.userId} organisationId={scope.organisationId} api={api} previewTimeline={scope.timelineId} initialWeek={addDays(scope.date,-2)}/></main>
 </AcademicYearContextValue>}
 {local&&<details><summary>Local lesson test controls</summary><p>Teacher A: choose {displayDate(addDays(scope.date,-1))} for earlier saved notes and resource link; {displayDate(scope.date)} uses the later frozen period and room. Teacher B repeats this with A/B weeks. Close lesson details before changing a failure switch. The failure/reply-loss switches cover lesson actions as well as planning saves. Check saving status reads the original request; do not apply again after a lost reply. Restore saving status separately after testing an initially unconfirmed result. No real sign-in or delivery.</p>{[['Fail next lesson previews',{failLesson:true}],['Restore lesson saves',{failLesson:false,dropLesson:false}],['Lose lesson save replies',{dropLesson:true}],['Change Tuesday notes in another tab',{changeDatedPlan:true,account}],['Show saving status not confirmed',{unconfirmedLesson:true}],['Restore saving status',{unconfirmedLesson:false}]].map(([label,body])=><button key={label} className="settings-save" onClick={()=>control(body)}>{label}</button>)}</details>}
 </>;
}
createRoot(document.getElementById('root')).render(<React.StrictMode><Preview/></React.StrictMode>);
