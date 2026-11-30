import ProjectGrid from './ProjectGrid';
import SetupGuide from './SetupGuide';
import {AcademicYearContextValue} from '../context/AcademicYearContext';
import {TimetableLayoutContextValue} from '../context/TimetableLayoutContext';
import {ClassContextValue} from '../context/ClassContext';
import {TimetableSessionContextValue} from '../context/TimetableSessionContext';
import {createDefaultLayoutDraft} from '../utils/timetableLayoutPersistence';
import {buildDayColumnLabels,buildRowSegments} from '../utils/timetableLayout';

// Display-only defaults: never persist a year, layout, class or lesson. Isolated
// values also prevent a previous account/year's data appearing during reload.
export default function EmptyTimetable({userId,loading,needsYear}) {
 const layout=createDefaultLayoutDraft();
 const grid=<AcademicYearContextValue value={{selectedAcademicYearId:null,academicYear:{holidays:[]},isLoading:false}}>
  <TimetableLayoutContextValue value={{layout,dayLabels:buildDayColumnLabels(layout),rowSegments:buildRowSegments(layout),isLoading:false,isSaving:false,error:''}}>
   <ClassContextValue value={{authoritativeEntries:[],roomScope:null,isLoading:false,error:''}}>
    <TimetableSessionContextValue value={{userId:null,scope:null,periods:[],recurring:[],dated:null,isLoading:false,isSaving:false,error:'',recurringReady:true}}>
     <ProjectGrid projectCardProps={{enableEditing:false,weekMode:'date'}}/>
    </TimetableSessionContextValue>
   </ClassContextValue>
  </TimetableLayoutContextValue>
 </AcademicYearContextValue>;
 return <section aria-label="Empty timetable" aria-busy={Boolean(loading)}>
  {loading&&<p className="container" role="status">Loading timetable…</p>}
  {needsYear&&!loading?<SetupGuide userId={userId} stepId="year" entryPrompt>{grid}</SetupGuide>:grid}
 </section>;
}
