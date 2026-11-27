// Local synthetic entry only. Never imported by App or notification workers.
import React,{useEffect,useMemo,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {BrowserRouter} from 'react-router-dom';
import Reports from './Reports';
import Notifications from './Notifications';
import DatedTimetable from '../components/DatedTimetable';
import {AcademicYearContextValue} from '../context/AcademicYearContext';
import {ClassContextValue} from '../context/ClassContext';
import {TimetableLayoutContextValue} from '../context/TimetableLayoutContext';
import {TimetableSessionContextValue} from '../context/TimetableSessionContext';
import {createPlannerApi} from '../utils/plannerApi';
import {datedClasses} from '../utils/effectiveSchedule';
import {addDays} from '../utils/datedTimetable';
import '../styles/base.css';import '../styles/accessibility.css';import '../App.css';
const disabled=async()=>{throw Error('Disabled in local synthetic review. No delivery or preference writes.');};
const preferences={load:async()=>({enabled:false,deliveryTime:'07:00',revision:0,academicYearId:null,lessonDetailConsent:false,eventTitleConsent:false}),save:disabled,day:disabled};
function Review(){
 const [scenes,setScenes]=useState(null),[account,setAccount]=useState(1),[data,setData]=useState(null),[error,setError]=useState('');
 useEffect(()=>{fetch('/__fixture/scopes').then(r=>r.json()).then(setScenes);},[]);
 const scene=scenes?.[account];const api=useMemo(()=>scene?createPlannerApi({getSession:async()=>({user:{id:scene.userId},access_token:'synthetic-'+account})}):null,[scene,account]);
 useEffect(()=>{let current=true;setData(null);if(scene){const scope={userId:scene.userId,organisationId:scene.organisationId,academicYearId:scene.academicYearId};Promise.all([api(scope,'/api/planner/workspace?academicYearId='+scene.academicYearId),api(scope,'/api/planner/lessons/week?'+new URLSearchParams({academicYearId:scene.academicYearId,weekStartDate:addDays(scene.date,-2),timelineId:scene.timelineId}))]).then(([workspace,week])=>{if(current)setData({workspace,week});}).catch(e=>{if(current)setError(e.message);});}return()=>{current=false;};},[scene,api]);
 if(error)return <p role="alert">{error}</p>;if(!data)return <p>Loading synthetic consumer review…</p>;
 const year={id:scene.academicYearId,label:'Synthetic academic year',startDate:data.workspace.horizonStart,endDate:data.workspace.horizonEnd,holidays:[]};
 const classes={isLoaded:true,isLoading:false,authoritativeEntries:datedClasses([data.week]),revision:0};
 const layout={isPersisted:true,isLoading:false,timetableId:scene.timelineId,revision:0,periods:data.week.days[0].periods,weeks:[{id:'A',code:'A'},{id:'B',code:'B'}]};
 return <><aside data-source-year-id={data.week.academicYearId} data-academic-year-id={scene.academicYearId} style={{padding:'1rem',background:'#ffefbe'}}>Local synthetic P3.5 review · not activated · notifications disabled. <a href="/timetable">Timetable</a> · <a href="/reports">Reports</a> · <a href="/settings/notifications">Morning summary preview</a> · <label>Synthetic account <select aria-label="Synthetic account" value={account} onChange={e=>setAccount(Number(e.target.value))}><option value={1}>Teacher A</option><option value={5}>Teacher B — A/B</option></select></label><p>Review the week containing {scene.date}. Summary and notification preference writes/delivery are disabled.</p></aside>
 <AcademicYearContextValue value={{selectedAcademicYearId:year.id,academicYear:year,academicYears:[year],isLoading:false}}><ClassContextValue value={classes}><TimetableLayoutContextValue value={layout}><TimetableSessionContextValue value={{revision:0}}>
 {location.pathname==='/reports'?<Reports user={{id:scene.userId,organisationId:scene.organisationId}} readSchedule={api} previewTimeline={scene.timelineId}/>:location.pathname==='/settings/notifications'?<Notifications userId={scene.userId} organisationId={scene.organisationId} summarySource={{readSchedule:api,previewTimeline:scene.timelineId,preferenceApi:preferences,listEvents:async()=>({events:[]})}}/>:<main className="section content-section main-timetable-section"><DatedTimetable userId={scene.userId} organisationId={scene.organisationId} api={api} previewTimeline={scene.timelineId} initialWeek={addDays(scene.date,-2)}/></main>}
 </TimetableSessionContextValue></TimetableLayoutContextValue></ClassContextValue></AcademicYearContextValue></>;
}
createRoot(document.getElementById('root')).render(<BrowserRouter><Review/></BrowserRouter>);
