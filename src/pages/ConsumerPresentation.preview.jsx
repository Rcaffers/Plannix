// Same synthetic values through the exact-base and current consumer renderers.
import React from 'react';import {createRoot} from 'react-dom/client';import {BrowserRouter} from 'react-router-dom';
import ReferenceReports from '__p35_reference_reports__';import ReferenceSummary from '__p35_reference_summary__';
import Reports from './Reports';import MorningSummaryPanel from '../components/MorningSummaryPanel';
import {AcademicYearContextValue} from '../context/AcademicYearContext';import {ClassContextValue} from '../context/ClassContext';import {TimetableLayoutContextValue} from '../context/TimetableLayoutContext';import {TimetableSessionContextValue} from '../context/TimetableSessionContext';
import {addDays,mondayOf,ukToday} from '../utils/datedTimetable';
import '../styles/base.css';import '../styles/accessibility.css';import '../App.css';
const q=new URLSearchParams(location.search),calendar=q.get('calendar'),before=q.get('before')==='1';
const monday=mondayOf(ukToday()),period={id:'p',label:'Period 1',type:'teaching',order:0,number:1,enabled:true,startTime:'09:00',endTime:'10:00'};
const year={id:'year',label:'Synthetic year',startDate:monday,endDate:addDays(monday,4),holidays:calendar?[{id:'h',label:calendar==='public'?'Public day':'Half term',startDate:addDays(monday,2),endDate:addDays(monday,4),holidayType:calendar}]:[]};
const sessions=Array.from({length:5},(_,day)=>({id:'lesson'+day,classId:'class',periodId:'p',day,title:'A wrapping synthetic lesson title',notes:'Synthetic lesson notes. The original layout and controls stay familiar.'}));
const dated={revision:1,weekStartDate:monday,repeatingWeekId:'A',sessions};window.__consumerFixture={dated};
const week={contractVersion:3,state:'ready',active:true,complete:true,academicYearId:'year',organisationId:'org',timelineId:'timeline',revision:1,selectionRevision:1,weekStartDate:monday,weekCode:0,cadence:1,days:sessions.map((s,i)=>({date:addDays(monday,i),versionId:'v',periods:[period],closed:!!calendar&&i>=2,closureLabel:calendar==='public'?'Public day':'Half term'})),bundles:[{versionId:'v',effectiveFrom:monday,closures:year.holidays}],lessons:sessions.filter(s=>!calendar||s.day<2).map(s=>({...s,date:addDays(monday,s.day),className:'Year 9 English',periodLabel:'Period 1',startTime:'09:00',endTime:'10:00',roomName:'22',roomId:'room',cancelled:false,expected:{occurrenceRevision:1},resources:[]}))};
const prefs={load:async()=>({enabled:false,deliveryTime:'07:00',revision:0,academicYearId:'year',lessonDetailConsent:false,eventTitleConsent:false}),save:async()=>{throw Error('Writes disabled');}};
const empty=q.get('empty')==='1';
const readSchedule=async()=>empty?{contractVersion:3,state:'not_activated',active:false,academicYearId:year.id,weekStartDate:monday,lessons:[]}:week;
const ReportsComponent=before?ReferenceReports:Reports,SummaryComponent=before?ReferenceSummary:MorningSummaryPanel;
createRoot(document.getElementById('root')).render(<BrowserRouter><AcademicYearContextValue value={{selectedAcademicYearId:'year',academicYear:year,academicYears:[year],isLoading:false}}><ClassContextValue value={{isLoaded:true,isLoading:false,revision:1,authoritativeEntries:empty?[]:[{id:'class',name:'Year 9 English'}]}}><TimetableLayoutContextValue value={{isPersisted:!empty,isLoading:false,timetableId:empty?null:'timeline',revision:1,periods:[period],weeks:[{id:'A',code:'A'}]}}><TimetableSessionContextValue value={{revision:1}}>
{q.get('summary')==='1'?<main className="settings-page"><div className="container settings-inner"><SummaryComponent userId="user" organisationId="org" preferenceApi={prefs} loadDated={async()=>dated} listEvents={async()=>({events:[]})} readSchedule={readSchedule}/></div></main>:<ReportsComponent user={{id:'user',organisationId:'org'}} readSchedule={readSchedule}/>}
</TimetableSessionContextValue></TimetableLayoutContextValue></ClassContextValue></AcademicYearContextValue></BrowserRouter>);
