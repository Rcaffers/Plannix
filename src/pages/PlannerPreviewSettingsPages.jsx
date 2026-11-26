// Local preview composition only; App continues to use its existing page routes.
import { useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import Events from './Events';
import Notifications from './Notifications';
import { AcademicYearContextValue } from '../context/AcademicYearContext';
import { ClassContextValue } from '../context/ClassContext';
import { TimetableLayoutContextValue } from '../context/TimetableLayoutContext';
export default function PlannerPreviewSettingsPages({model,scope,years,changeYear,section}) {
 const s=useSyncExternalStore(model.subscribe,model.getSnapshot);
 if(!s.loaded||!s.workspace)return <p role="status">Loading synthetic Settings data…</p>;
 const year={organisationId:scope.organisationId,selectedAcademicYearId:scope.academicYearId,academicYears:years,selectAcademicYear:changeYear,isLoading:false,error:'',academicYear:{id:scope.academicYearId,label:'Disposable year',startDate:s.workspace.horizonStart,endDate:s.workspace.horizonEnd,holidays:[]},registerAcademicYearChangeGuard:()=>()=>{}};
 return <AcademicYearContextValue value={year}><ClassContextValue value={{isLoaded:true,isLoading:false,error:'',revision:0,authoritativeEntries:[]}}><TimetableLayoutContextValue value={{isPersisted:false,isLoading:false,error:'',revision:0,timetableId:null,periods:[],weeks:[]}}>
  <aside className="container settings-hint"><p>{section==='notifications'?'Notification delivery is disabled in this local preview.':'Events are shown without real event storage in this local routing preview.'}</p><Link to="/settings">Back to timetable settings</Link></aside>
  {section==='events'?<Events userId={scope.userId}/>:<Notifications userId={scope.userId} organisationId={scope.organisationId}/>}
 </TimetableLayoutContextValue></ClassContextValue></AcademicYearContextValue>;
}
