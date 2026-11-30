// Local synthetic entry only. Never imported by the application.
import {createRoot} from 'react-dom/client';
import {useState} from 'react';
import {BrowserRouter} from 'react-router-dom';
import DatedTimetable from './DatedTimetable';
import {AcademicYearContextValue} from '../context/AcademicYearContext';
import {TimetableLayoutContextValue} from '../context/TimetableLayoutContext';
import {ClassContextValue} from '../context/ClassContext';
import {TimetableSessionContextValue} from '../context/TimetableSessionContext';
import {createDefaultLayoutDraft} from '../utils/timetableLayoutPersistence';
import {buildRowSegments,buildDayColumnLabels} from '../utils/timetableLayout';
import {addDays} from '../utils/datedTimetable';
import '../styles/base.css';import '../styles/accessibility.css';import '../App.css';import '../pages/Settings.css';
const scope={userId:'synthetic-owner',organisationId:'synthetic-org',academicYearId:'synthetic-year'};
const timeline='synthetic-published-timeline',date='2026-11-30',occurrence='synthetic-monday-lesson';
const live=()=>sessionStorage.getItem('planning-preview-live')==='yes';
const firstPublication=()=>new URLSearchParams(location.search).has('firstPublication');
const plan=(id=occurrence)=>JSON.parse(sessionStorage.getItem('planning-preview-plan:'+id)||JSON.stringify({title:'',notes:id==='synthetic-tuesday-lesson'?'Earlier Tuesday notes':'',resources:id==='synthetic-tuesday-lesson'?[{id:'tuesday-link',url:'https://example.test/tuesday',label:'Tuesday resource',order:0,revision:0}]:[],revision:0}));
const lesson=(day=0,monday=date)=>{const lessonDate=addDays(monday,day);const baseId=['synthetic-monday-lesson','synthetic-tuesday-lesson','synthetic-wednesday-lesson'][day];const id=monday===date?baseId:baseId+':'+lessonDate;const earlier=lessonDate<'2026-12-02'||firstPublication();return {id,classId:'synthetic-class',className:earlier?'Year 9 English':'Year 9 English — new schedule',baselineVersionId:earlier?'synthetic-version':'synthetic-wednesday-version',baselinePeriodId:earlier?'synthetic-period':'synthetic-wednesday-period',periodId:earlier?'synthetic-period':'synthetic-wednesday-period',periodVersionId:earlier?'synthetic-version':'synthetic-wednesday-version',date:lessonDate,startTime:earlier?'09:00:00':'10:00:00',endTime:earlier?'10:00:00':'11:00:00',periodLabel:earlier?'Period 1':'Later period',roomName:earlier?'22':'24',...plan(id),expected:{occurrenceRevision:0,exceptionRevision:null,contentRevision:plan(id).revision}};};

let preview;window.__planningCalls=[];window.__planningFlags={weekDelay:20};
const api=async(_scope,path,body)=>{
 window.__planningCalls.push({path,body});const flags=window.__planningFlags;
 if(path.includes('/workspace?'))return {academicYearId:scope.academicYearId,organisationId:scope.organisationId,horizonStart:date,horizonEnd:'2027-08-31',today:live()?date:'2026-11-29',releaseReady:false,selection:firstPublication()&&!live()?null:{timelineId:timeline,revision:1,cutoverDate:date,state:live()?'effective':'scheduled'},timelines:[{id:timeline,firstEffective:date,lastEffective:firstPublication()?date:addDays(date,2),revision:1}]};
 if(path.includes('/week?')){const q=new URL(path,location.origin).searchParams,monday=q.get('weekStartDate');
  await new Promise(resolve=>setTimeout(resolve,flags.weekDelays?.[monday]??flags.weekDelay??20));
  if(flags.failWeek){flags.failWeek=false;throw Error('Synthetic week read failed. Use Reload timetable to retry.');}
  if(!q.get('timelineId')&&!live())return {contractVersion:3,academicYearId:scope.academicYearId,weekStartDate:monday,state:firstPublication()?'not_activated':'scheduled',cutoverDate:firstPublication()?null:date,active:false,lessons:[]};
  return {contractVersion:3,academicYearId:scope.academicYearId,organisationId:scope.organisationId,weekStartDate:monday,timelineId:timeline,state:'ready',complete:true,active:live(),revision:1,selectionRevision:1,horizonStart:date,horizonEnd:'2027-08-31',today:live()?date:'2026-11-29',cadence:1,weekCode:0,days:Array.from({length:5},(_,i)=>({date:addDays(monday,i),closed:addDays(monday,i)<date||addDays(monday,i)>'2027-08-31',periods:[{id:addDays(monday,i)<'2026-12-02'||firstPublication()?'synthetic-period':'synthetic-wednesday-period',label:addDays(monday,i)<'2026-12-02'||firstPublication()?'Period 1':'Later period',type:'teaching',number:1,order:1,startTime:addDays(monday,i)<'2026-12-02'||firstPublication()?'09:00:00':'10:00:00',endTime:addDays(monday,i)<'2026-12-02'||firstPublication()?'10:00:00':'11:00:00'}]})),lessons:[0,1,2].map(day=>lesson(day,monday)).filter(l=>l.date>=date&&l.date<='2027-08-31')};
 }
 if(path.endsWith('/preview')){if(flags.fail)throw Error('Synthetic preview failed. Your edits are kept.');preview=body;return {previewId:body.previewId,candidateHash:'a'.repeat(64)};}
 if(path.endsWith('/commit')){const cmd=preview.command,old=plan(cmd.occurrenceId);const resources=structuredClone(old.resources);for(const r of cmd.resources||[]){if(r.op==='add')resources.push({id:r.id,url:r.url,label:r.label,order:r.order,revision:0});else if(r.op==='remove'){const index=resources.findIndex(x=>x.id===r.id);if(index>=0)resources.splice(index,1);}else if(r.op==='update'){const index=resources.findIndex(x=>x.id===r.id);if(index>=0)resources[index]={...resources[index],url:r.url,label:r.label,order:r.order,revision:resources[index].revision+1};}}
  sessionStorage.setItem('planning-preview-plan:'+cmd.occurrenceId,JSON.stringify({...old,...cmd.plan,resources,revision:old.revision+1}));
  const receipt={requestId:body.requestId,action:'lesson_edit',timelineId:timeline,lessons:[{id:cmd.occurrenceId}]};sessionStorage.setItem('planning-preview-receipt',JSON.stringify(receipt));if(flags.drop)throw Error('Synthetic reply lost');return receipt;
 }
 if(path.includes('/requests/'))return flags.unconfirmed?{state:'not_confirmed'}:{state:'committed',result:JSON.parse(sessionStorage.getItem('planning-preview-receipt'))};
 throw Error('Unavailable in synthetic preview');
};
const layout=createDefaultLayoutDraft();
function Preview(){const [speed,setSpeed]=useState('20');return <BrowserRouter><aside className="container" style={{padding:'16px 0'}}>Local synthetic Sunday → Monday planning, with a Wednesday change. Notifications disabled. No production connection. <button className="settings-reset" onClick={()=>{sessionStorage.setItem('planning-preview-live',live()?'no':'yes');location.reload();}}>{live()?'Set local clock to Sunday':'Advance local clock to Monday'}</button> <label>Local week loading <select aria-label="Local week loading" value={speed} onChange={e=>{setSpeed(e.target.value);window.__planningFlags.weekDelay=Number(e.target.value);}}><option value="20">Fast (20 ms reads)</option><option value="650">Slow (650 ms reads)</option></select></label> <button className="settings-reset" onClick={()=>{window.__planningFlags.failWeek=true;}}>Fail next week read</button></aside><AcademicYearContextValue value={{academicYears:[{id:scope.academicYearId}],selectedAcademicYearId:scope.academicYearId,academicYear:{id:scope.academicYearId,startDate:date,endDate:'2027-08-31',holidays:[]},isLoading:false}}><TimetableLayoutContextValue value={{layout,dayLabels:buildDayColumnLabels(layout),rowSegments:buildRowSegments(layout),isLoading:false}}><ClassContextValue value={{authoritativeEntries:[],roomScope:null,isLoading:false}}><TimetableSessionContextValue value={{periods:[],recurring:[],dated:null,scope:null,isLoading:false}}><main><section className="section content-section main-timetable-section"><DatedTimetable {...scope} api={api} initialWeek={date}/></section></main></TimetableSessionContextValue></ClassContextValue></TimetableLayoutContextValue></AcademicYearContextValue></BrowserRouter>}
createRoot(document.getElementById('root')).render(<Preview/>);
