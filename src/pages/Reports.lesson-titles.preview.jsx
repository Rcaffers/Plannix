// Standalone local-only synthetic entry; not imported by the production router.
import React from 'react';import {createRoot} from 'react-dom/client';import {BrowserRouter} from 'react-router-dom';
import Reports from './Reports.jsx';
import {monitorScope,monitorClass,monitorYear,monitorWeek,monitorLessons} from '../fixtures/activeMonitor.js';
import {datedMonitorRows} from '../utils/effectiveSchedule.js';import {classMonitorExportRows} from '../utils/classMonitorWorkbook.js';
import {makeLessonTitleCsv,parseLessonTitleCsv} from '../utils/lessonTitleCsv.js';
import '../styles/base.css';import '../styles/accessibility.css';
export function useAcademicYear(){return {selectedAcademicYearId:monitorYear.id,academicYear:monitorYear,isLoading:false,error:''};}
export function useClasses(){return {isLoaded:true,authoritativeEntries:[{id:monitorClass,name:'Year 9 English'}],revision:1,error:''};}
export function useTimetableLayout(){return {isPersisted:true,isLoading:false,timetableId:'layout',revision:1,periods:[],error:''};}
export function useTimetableSessions(){return {revision:1};}
export function fetchDatedTimetableSessions(){throw Error('No legacy reads in dated fixture');}
export function fetchRecurringTimetableSessions(){throw Error('No legacy reads in dated fixture');}
const fixtureKey='plannix-title-csv-synthetic-fixture-v1';
const id=n=>`02000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const seeded=structuredClone(monitorLessons).map((l,n)=>({...l,title:l.id==='next-monday'?'':l.title,id:id(n+1),expected:{...l.expected,contentRevision:1}}));
let data;try{data=JSON.parse(sessionStorage.getItem(fixtureKey)||'null');}catch{}
if(!data)data={lessons:seeded,files:{},previews:{},mutations:0};
let loseReply=false,notConfirmed=false,failCommit=false,delayMs=0;
const save=()=>sessionStorage.setItem(fixtureKey,JSON.stringify(data));
const snapshot=()=>JSON.stringify(data.lessons);
const week=monday=>({...monitorWeek(monday),lessons:data.lessons.filter(l=>l.date>=monday&&l.date<=new Date(Date.parse(monday+'T12:00:00Z')+6*86400000).toISOString().slice(0,10))});
const fullRows=()=>datedMonitorRows({weeks:['2026-11-30','2026-12-07','2026-12-14'].map(week),classId:monitorClass,from:monitorYear.startDate,to:monitorYear.endDate}).filter(r=>r.type==='lesson');
const fail=message=>Object.assign(Error(message),{status:422});
const api=async(scope,path,body)=>{
 if(delayMs)await new Promise(resolve=>setTimeout(resolve,delayMs));
 if(scope.academicYearId!==monitorYear.id||scope.classId!==monitorClass||scope.organisationId!==monitorScope.organisationId)throw fail('Wrong synthetic scope');
 if(path.endsWith('/download')){const rows=fullRows().map(r=>({lessonId:r.sessionId,downloadId:body.downloadId,cells:classMonitorExportRows([r],'Year 9 English')[0].map((c,i)=>i===0?c.value.slice(8,10)+'/'+c.value.slice(5,7)+'/'+c.value.slice(0,4):c.value)}));const f={contractVersion:1,academicYearId:monitorYear.id,classId:monitorClass,timelineId:id(100),downloadId:body.downloadId,rows};data.files[f.downloadId]={download:f,snapshot:snapshot(),used:false};save();return f;}
 if(path.endsWith('/preview')){const f=data.files[body.downloadId];if(!f||f.used||f.snapshot!==snapshot())throw fail('Lessons changed since download. Download a new file. Nothing was imported.');
  if(body.rows.length!==f.download.rows.length||new Set(body.rows.map(r=>r.lessonId)).size!==body.rows.length)throw fail('Missing or duplicate CSV rows.');
  const changes=[];let blanks=0;
  for(const r of body.rows){const original=f.download.rows.find(l=>l.lessonId===r.lessonId);if(!original||r.downloadId!==body.downloadId||r.cells.some((c,i)=>i!==3&&c!==original.cells[i]))throw fail('Read-only lesson identity fields changed.');if(!r.cells[3].trim()){blanks++;continue;}if(r.cells[3]!==original.cells[3])changes.push({lessonId:r.lessonId,before:original.cells[3],after:r.cells[3],date:data.lessons.find(l=>l.id===r.lessonId).date,className:r.cells[2]});}
  const review={...body,rows:undefined,contractVersion:1,classId:monitorClass,timelineId:id(100),candidateHash:'a'.repeat(64),changes,unchangedCount:body.rows.length-changes.length,blankPreservedCount:blanks};data.previews[body.previewId]={review,snapshot:snapshot(),result:null};save();return review;}
 if(path.endsWith('/commit')){const p=data.previews[body.previewId];if(!p||p.review.requestId!==body.requestId||p.review.candidateHash!==body.candidateHash)throw fail('Wrong original request');if(p.result)return p.result;
  if(failCommit)throw fail('Synthetic stale review. Nothing was imported.');if(p.snapshot!==snapshot())throw fail('Lessons changed since download. Download a new file. Nothing was imported.');
  for(const c of p.review.changes){const l=data.lessons.find(l=>l.id===c.lessonId);l.title=c.after;l.expected.contentRevision++;}
  data.mutations++;p.result={...body,action:'lesson_title_import',classId:monitorClass,downloadId:p.review.downloadId,timelineId:id(100),changedCount:p.review.changes.length};data.files[p.review.downloadId].used=true;save();if(loseReply)throw Error('Synthetic lost response');return p.result;}
 if(path.includes('/status?')){const q=new URLSearchParams(path.split('?')[1]),p=data.previews[q.get('previewId')];if(!p||p.review.requestId!==q.get('requestId')||p.review.candidateHash!==q.get('candidateHash'))throw fail('Wrong original request');return p.result&&!notConfirmed?{state:'committed',result:p.result}:{state:'not_confirmed'};}
 throw Error('Unexpected synthetic operation');
};
const downloadText=(name,text)=>{const url=URL.createObjectURL(new Blob([text],{type:'text/csv'})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);};
const sample=async(mode='replacements')=>{const doc=await api({...monitorScope,classId:monitorClass},'/download',{downloadId:crypto.randomUUID()}),edited=structuredClone(doc);
 if(mode==='new-only'||mode==='mixed')edited.rows.at(-1).cells[3]='Synthetic new lesson title';
 if(mode==='replacements'||mode==='mixed'){edited.rows[0].cells[3]='Synthetic imported past title';edited.rows[1].cells[3]='';edited.rows[2].cells[3]='Synthetic imported Wednesday title';}
 return makeLessonTitleCsv(edited);};
window.titleCsvFixture={getSnapshot:()=>structuredClone(data),sample,parse:parseLessonTitleCsv,setDelay:v=>delayMs=v,setLose:v=>loseReply=v,setNot:v=>notConfirmed=v,setFail:v=>failCommit=v,changeNotes:()=>{data.lessons.find(l=>!l.cancelled).notes+=' · edited elsewhere';save();}};
function Preview(){return <><aside style={{padding:'12px 24px',background:'#fff6df'}}>Local synthetic lesson-title CSV preview. No production connection. Notifications and delivery off.
 <details><summary>Local test controls</summary><button onClick={async()=>downloadText('synthetic-edited-lesson-titles.csv',await sample('mixed'))}>Download synthetic edited example</button><button onClick={async()=>downloadText('synthetic-new-titles-only.csv',await sample('new-only'))}>Download new titles only example</button><button onClick={()=>loseReply=true}>Lose import reply</button><button onClick={()=>notConfirmed=true}>Status not confirmed</button><button onClick={()=>{loseReply=false;notConfirmed=false;failCommit=false;}}>Restore import replies</button><button onClick={()=>window.titleCsvFixture.changeNotes()}>Change notes elsewhere</button></details></aside>
 <Reports user={{id:monitorScope.userId,organisationId:monitorScope.organisationId}} clock={clock} readSchedule={read} titleImportApi={api}/></>;}
const clock=()=>new Date('2026-12-09T12:00:00Z');const read=async(scope,path)=>week(new URLSearchParams(path.split('?')[1]).get('weekStartDate'));
createRoot(document.getElementById('root')).render(<BrowserRouter><Preview/></BrowserRouter>);
