import {TimetableLayoutContextValue} from '../context/TimetableLayoutContext';
// Synthetic-only entry. No real identity, server cookie, selector or delivery.
import React,{useMemo,useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {createBrowserRouter,RouterProvider,useLocation,Link} from 'react-router-dom';
import {createPlannerApi} from '../utils/plannerApi';
import {createPlannerWorkspace} from '../utils/plannerWorkspace';
import {PersonalDraftSetupView} from './PersonalDraftSetup';
import DatedTimetable from '../components/DatedTimetable';
import {AcademicYearContextValue} from '../context/AcademicYearContext';
import {addDays} from '../utils/datedTimetable';
import '../styles/base.css';import '../styles/accessibility.css';import '../App.css';
function Preview(){
 const [scenes,setScenes]=useState(null),[account,setAccount]=useState(()=>Number(sessionStorage.getItem('plannix-calendar-preview-account')||1)),[loaded,setLoaded]=useState(false);const route=useLocation();
 useEffect(()=>{fetch('/__fixture/scopes').then(r=>r.json()).then(setScenes);},[]);
 const scope=scenes?.[account];
 const api=useMemo(()=>scope?createPlannerApi({cookieMode:false,getSession:async()=>({user:{id:scope.userId},access_token:'synthetic-'+account})}):null,[scope,account]);
 const model=useMemo(()=>scope?createPlannerWorkspace({scope,api,storage:sessionStorage}):null,[scope,api]);
 useEffect(()=>{if(!model)return;let active=true;setLoaded(false);model.resume();window.__plannerModel=model;void model.load().then(()=>{if(active){if(model.getSnapshot().timelineId!==scope.timelineId)model.select(scope.draftId,true);setLoaded(true);}});return()=>{active=false;model.dispose();};},[model]);
 if(!loaded||!model?.getSnapshot().workspace||model.getSnapshot().timelineId!==scope?.timelineId)return <p>Loading local synthetic example…</p>;
 const year={academicYears:[{id:scope.academicYearId,label:'Synthetic 2026/2027'}],selectedAcademicYearId:scope.academicYearId,selectAcademicYear:()=>{},registerAcademicYearChangeGuard:()=>()=>{},academicYear:{id:scope.academicYearId,label:'Synthetic 2026/2027',startDate:model.getSnapshot().workspace.horizonStart,endDate:model.getSnapshot().workspace.horizonEnd,holidays:[],terms:[]},isLoading:false};
 const control=b=>fetch('/__fixture/control',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});
 const reproduceInterruptedRemoval=()=>{const s=model.getSnapshot();if(s.pending||s.busy||!s.document.closures.length)return;const local=structuredClone(s.document);local.closures=local.closures.filter(c=>c.label!=='Unexpected school closure');const pending={action:'draft_save',path:'/drafts/save',body:{academicYearId:scope.academicYearId,timelineId:s.timelineId,draftId:s.draftId,expectedRevision:s.revision-1,document:structuredClone(s.savedDocument),requestId:crypto.randomUUID()}};sessionStorage.setItem('plannix-planner-draft-v1:'+ [scope.userId,scope.organisationId,scope.academicYearId].join(':'),JSON.stringify({timelineId:s.timelineId,draftId:s.draftId,revision:s.revision-1,document:local,savedDocument:local,choices:{},vault:{},pending}));location.reload();};
 return <><aside style={{padding:'1rem',background:'#ffefbe'}}>Local synthetic calendar · notifications disabled · gate closed. <Link to="/settings/academic-year">Academic year</Link> · <Link to="/timetable">Timetable</Link><label> Synthetic account<select aria-label="Synthetic account" value={account} onChange={e=>{sessionStorage.setItem('plannix-calendar-preview-account',e.target.value);setAccount(Number(e.target.value));}}><option value={1}>Teacher A</option><option value={5}>Teacher B — A/B</option></select></label></aside>
 {route.pathname==='/timetable'?<AcademicYearContextValue value={year}><main className="section content-section main-timetable-section"><DatedTimetable api={api} userId={scope.userId} organisationId={scope.organisationId} previewTimeline={scope.timelineId} initialWeek={addDays(scope.date,-2)}/></main></AcademicYearContextValue>:<TimetableLayoutContextValue value={{}}><PersonalDraftSetupView model={model} scope={scope} year={year} screen="year" calendarApi={api}/></TimetableLayoutContextValue>}
 <details className="container"><summary>Local holiday test controls</summary><p>Add a school closure for 7–9 December to see both sides of the Wednesday change and planning A/B/C followed by populated D/E. Save moves A/B/C forward in order and shifts D/E without a review. Completed closure sources disappear from the cancelled list; uncertain transfers stay accessible until their original status is confirmed. Controls affect this synthetic database only.</p>{[['Fail holiday status read',{failCalendarState:true}],['Restore holiday status read',{failCalendarState:false}],['Fail holiday application',{failCalendar:true}],['Lose holiday reply',{failCalendar:false,dropCalendar:true}],['Status not confirmed',{unconfirmedCalendar:true}],['Restore holiday requests',{failCalendar:false,dropCalendar:false,unconfirmedCalendar:false}],['Prepare synthetic eight-week blocker',{fillCalendarCapacity:true,account}]].map(([label,b])=><button key={label} onClick={()=>control(b)}>{label}</button>)}<button onClick={reproduceInterruptedRemoval}>Reproduce interrupted holiday removal</button></details></>;
}
createRoot(document.getElementById('root')).render(<React.StrictMode><RouterProvider router={createBrowserRouter([{path:'*',element:<Preview/>}])}/></React.StrictMode>);
