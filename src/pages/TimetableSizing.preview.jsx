// Local timetable size comparison only; neither entry is imported by App.
import React,{useMemo} from 'react';
import {createRoot} from 'react-dom/client';
import LiveReferenceCard from 'virtual:plannix-live-card';
import DatedTimetable from '../components/DatedTimetable';
import {AcademicYearContextValue} from '../context/AcademicYearContext';
import {TimetableLayoutContextValue} from '../context/TimetableLayoutContext';
import {ClassContextValue} from '../context/ClassContext';
import {TimetableSessionContextValue} from '../context/TimetableSessionContext';
import {createDefaultLayoutDraft} from '../utils/timetableLayoutPersistence';
import {projectDatedWeek} from '../utils/datedTimetable';
import {sizingWeek} from '../../server/testing/timetableSizingFixtures';
import {timetableProject} from '../utils/projectsData';
import '../styles/base.css';
import '../styles/accessibility.css';
import '../App.css';
import '../components/ProjectGrid.css';
function Comparison(){
 const query=new URLSearchParams(location.search),name=query.get('case')||'normal';const week=useMemo(()=>sizingWeek(name),[name]);
 const projection=useMemo(()=>projectDatedWeek(week),[week]);
 const api=useMemo(()=>async(_scope,path,body)=>{if(body)throw Error('Writing is disabled in the local sizing comparison.');if(path.startsWith('/api/planner/workspace'))throw Object.assign(Error('Read-only synthetic comparison.'),{status:403});if(path.startsWith('/api/planner/lessons/week'))return week;throw Error('No external services in the sizing comparison.');},[week]);
 const academic={selectedAcademicYearId:week.academicYearId,academicYear:{id:week.academicYearId,startDate:week.horizonStart,endDate:week.horizonEnd,holidays:[]},isLoading:false};
 const layout={...createDefaultLayoutDraft(),cycle:week.cadence===2?'two-week':'one-week',periodsPerDay:projection.periods.filter(p=>p.type==='teaching').length};
 const sessions={userId:null,scope:null,periods:projection.periods,recurring:[],recurringReady:true,dated:{weekStartDate:week.weekStartDate,sessions:projection.sessions,overrideExists:false},isLoading:false,isSaving:false,saved:false,error:'',unsaved:false,revision:1};
 const readonly=e=>{if(e.target.closest('.lesson-card')){e.preventDefault();e.stopPropagation();}};
 return <AcademicYearContextValue value={academic}><main className={'section content-section'+(query.get('shell')==='home'?'':' main-timetable-section')} onClickCapture={readonly}>
 {import.meta.env.PLANNIX_SIZING_REFERENCE?<TimetableLayoutContextValue value={{layout,dayLabels:['Mon','Tue','Wed','Thu','Fri'],rowSegments:projection.rowSegments,isLoading:false,isSaving:false,error:''}}><ClassContextValue value={{authoritativeEntries:projection.entries,isLoading:false,error:''}}><TimetableSessionContextValue value={sessions}><div className="projects-grid"><LiveReferenceCard project={timetableProject} enableEditing={false} weekMode="date"/></div></TimetableSessionContextValue></ClassContextValue></TimetableLayoutContextValue>:<DatedTimetable userId="64000000-0000-4000-8000-000000000999" organisationId={week.organisationId} api={api} previewTimeline={week.timelineId} initialWeek={week.weekStartDate}/>}
 </main></AcademicYearContextValue>;
}
createRoot(document.getElementById('root')).render(<Comparison/>);
