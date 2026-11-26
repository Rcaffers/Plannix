import ProjectCard from './ProjectCard';
import { timetableProject } from '../utils/projectsData';
import { createDefaultLayoutDraft } from '../utils/timetableLayoutPersistence';
import { TimetableLayoutContextValue } from '../context/TimetableLayoutContext';
import { ClassContextValue } from '../context/ClassContext';
import { TimetableSessionContextValue } from '../context/TimetableSessionContext';
// Render-only keys unite frozen time ranges. They are never lesson/series IDs
// and are never sent to a save API. This uses the existing timetable component.
export default function PublicationWeekGrid({week}) {
 if(!week?.days||!week?.lessons)return null;
 const key=p=>p.startTime+'–'+p.endTime;
 const ranges=new Map();for(const d of week.days)for(const p of d.periods)if(p.type==='teaching')ranges.set(key(p),p);for(const p of week.lessons)if(!p.cancelled)ranges.set(key(p),p);
 const ordered=[...ranges.entries()].sort((a,b)=>a[1].startTime.localeCompare(b[1].startTime)||a[1].endTime.localeCompare(b[1].endTime));
 const periods=ordered.map(([id,p],i)=>({id,type:'teaching',number:i+1,order:i,startTime:p.startTime,endTime:p.endTime}));
 const rowSegments=periods.map((p,i)=>({kind:'lesson',lessonIndex:i,rowIndex:i,timeLabel:p.startTime.slice(0,5),rangeLabel:p.startTime.slice(0,5)+' – '+p.endTime.slice(0,5)}));
 const classKey=l=>l.classId+':'+l.periodVersionId+':'+l.className;
 const entries=[...new Map(week.lessons.map(l=>[classKey(l),{id:classKey(l),name:l.className,frequency:50}])).values()];
 const sessions=week.lessons.filter(l=>!l.cancelled).map(l=>({id:l.id,classId:classKey(l),periodId:key(l),day:week.days.findIndex(d=>d.date===l.date),title:'',notes:'',roomName:l.roomName,periodLabel:l.periodLabel}));
 const layout={...createDefaultLayoutDraft(),cycle:'one-week',periodsPerDay:Math.max(1,periods.length),name:'Publication week'};
 return <section aria-label="Resolved publication week"><h2>Week of {week.weekStartDate}</h2><p>Earlier days keep their published timetable. From {week.effectiveFrom}, days use the reviewed changes. Rows cover teaching times used across this week; times and room names stay frozen for each lesson.</p>
 <TimetableLayoutContextValue value={{layout,dayLabels:['Mon','Tue','Wed','Thu','Fri'],rowSegments,isLoading:false,isSaving:false,error:''}}><ClassContextValue value={{authoritativeEntries:entries,roomScope:null,isLoading:false,error:''}}><TimetableSessionContextValue value={{userId:null,scope:null,periods,recurring:[{code:'A',weekId:'A',sessions}],recurringReady:true,recurringScopeKey:'publication-preview',loadedRecurringScopeKey:'publication-preview',isLoading:false,isSaving:false,saved:false,error:'',revision:0,unsaved:false}}>
 <ProjectCard project={timetableProject} readOnlyPreview enableEditing={false} enableFixedPhoneSingleDay weekMode="fixed" fixedWeekKey="cycle-1" fixedWeekLabel={'Week of '+week.weekStartDate} previewDays={week.days}/>
 </TimetableSessionContextValue></ClassContextValue></TimetableLayoutContextValue>
 {week.lessons.some(l=>!l.cancelled&&(l.hasPlan||l.hasResources))&&<><h3>Planning kept with these lessons</h3><ul>{week.lessons.filter(l=>!l.cancelled&&(l.hasPlan||l.hasResources)).map(l=><li key={l.id}>{l.className} · {l.date} · {l.periodLabel} — {l.hasPlan?'plan and notes kept':''}{l.hasPlan&&l.hasResources?'; ':''}{l.hasResources?'resource links kept':''}</li>)}</ul></>}
 {week.lessons.some(l=>l.cancelled)&&<><h3>Kept as cancelled</h3><ul>{week.lessons.filter(l=>l.cancelled).map(l=><li key={l.id}>{l.className} · {l.date} · {l.startTime.slice(0,5)} — the original plan and resource links stay with this cancelled lesson.</li>)}</ul></>}
 </section>;
}
