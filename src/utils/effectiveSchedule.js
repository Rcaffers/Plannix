import {validateLessonWeek,addDays,mondayOf} from './datedTimetable.js';
import {buildMorningSummary} from './morningSummary.js';

// The same v3 source decision as Home/Timetable. Errors never authorize legacy.
export async function readEffectiveWeek({scope,monday,read,signal,timelineId=null}) {
 const raw=await read(scope,'/api/planner/lessons/week?'+new URLSearchParams({academicYearId:scope.academicYearId,weekStartDate:monday,...(timelineId?{timelineId}:{})}),undefined,{signal});
 signal?.throwIfAborted();
 return validateEffectiveDocument(raw,scope,monday,!!timelineId);
}
export function validateEffectiveDocument(raw,scope,monday,previewTimeline=false){
 const doc=validateLessonWeek(raw,{...scope,previewTimeline},monday);
 if(doc.organisationId&&doc.organisationId!==scope.organisationId)throw Error('Complete dated timetable data is unavailable.');
 if(doc.state!=='ready')return {kind:'legacy',week:doc};
 if(!Number.isSafeInteger(doc.revision)||doc.revision<0||!(doc.selectionRevision===null||Number.isSafeInteger(doc.selectionRevision)&&doc.selectionRevision>=0))throw Error('Complete dated timetable data is unavailable.');
 if(doc.organisationId!==scope.organisationId||doc.lessons.some(l=>typeof l.className!=='string'||typeof l.title!=='string'||typeof l.notes!=='string'||typeof l.cancelled!=='boolean'||!l.classId||!/^\d\d:\d\d/.test(l.startTime||'')||!/^\d\d:\d\d/.test(l.endTime||'')))throw Error('Complete dated timetable data is unavailable.');
 if(doc.days.some((d,i)=>d.date!==addDays(monday,i)||!Array.isArray(d.periods)||typeof d.closed!=='boolean'||d.periods.some(p=>!p.id||typeof p.label!=='string'||!Number.isSafeInteger(p.order)||!['teaching','registration','break','lunch'].includes(p.type)||!/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(p.startTime||'')||!/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(p.endTime||''))))throw Error('Complete dated timetable data is unavailable.');
 return {kind:'dated',week:doc};
}
export function coherentEffectiveWeeks(sources) {
 if(!sources.length)return;
 const first=sources[0];
 if(sources.some(s=>s.kind!==first.kind||(s.kind==='dated'&&(s.week.timelineId!==first.week.timelineId||s.week.revision!==first.week.revision||s.week.selectionRevision!==first.week.selectionRevision))))throw Error('The timetable changed. Reload before continuing.');
}
export function datedClasses(weeks) {
 const values=new Map();
 for(const w of weeks)for(const l of w.lessons)if(!values.has(l.classId))values.set(l.classId,{id:l.classId,name:l.className});
 return [...values.values()];
}
export function datedMonitorRows({weeks,classId,from,to}) {
 const rows=[];
 const versions=[...new Map(weeks.flatMap(w=>w.bundles||[]).map(v=>[v.versionId,v])).values()].sort((a,b)=>a.effectiveFrom.localeCompare(b.effectiveFrom));
 // Preserve the existing grouped calendar separators and school/public export
 // categories. Clip frozen ranges at version boundaries, including weekends.
 for(let i=0;i<versions.length;i++){
  const v=versions[i],until=versions[i+1]?addDays(versions[i+1].effectiveFrom,-1):to;
  for(const c of v.closures||[]){
   const start=c.startDate,end=c.endDate||start;
   const visibleStart=[start,from,v.effectiveFrom,weeks[0]?.horizonStart||from].sort().at(-1);
   const visibleEnd=[end,to,until,weeks[0]?.horizonEnd||to].sort()[0];
   if(visibleStart>visibleEnd)continue;
   rows.push({calendarKey:JSON.stringify([c.id,c.label,c.holidayType,c.closureType,start,end]),type:c.holidayType==='public'?'holiday':'school-unknown',date:visibleStart,label:c.label,startDate:start,endDate:end,visibleStart,visibleEnd,holidayType:c.holidayType,closureType:c.closureType});
  }
 }
 const lastRange=new Map(),grouped=[];
 for(const row of rows){const previous=lastRange.get(row.calendarKey);if(previous&&row.visibleStart<=addDays(previous.visibleEnd,1))previous.visibleEnd=[previous.visibleEnd,row.visibleEnd].sort().at(-1);else{grouped.push(row);lastRange.set(row.calendarKey,row);}}
 rows.splice(0,rows.length,...grouped);
 // Minimal dated day DTOs still retain their own labels without consulting a
 // live calendar. The shipped reader supplies frozen bundle ranges above.
 if(!versions.length){
  const days=[...new Map(weeks.flatMap(w=>w.days).filter(d=>d.closed&&d.date>=from&&d.date<=to).map(d=>[d.date,d])).values()].sort((a,b)=>a.date.localeCompare(b.date));
  for(const d of days){const last=rows.at(-1);if(last&&last.label===d.closureLabel&&addDays(last.endDate,1)===d.date){last.endDate=d.date;last.visibleEnd=d.date;}else rows.push({type:'school-unknown',date:d.date,label:d.closureLabel||'',startDate:d.date,endDate:d.date,visibleStart:d.date,visibleEnd:d.date});}
 }
 for(const w of weeks){
  for(const l of w.lessons){
   if(l.classId!==classId||l.date<from||l.date>to)continue;
   const day=w.days.find(d=>d.date===l.date);if(!day)throw Error('Complete dated timetable data is unavailable.');
   const periods=day.periods.filter(p=>p.type==='teaching').sort((a,b)=>a.order-b.order||String(a.id).localeCompare(String(b.id)));
   const index=periods.findIndex(p=>p.id===l.periodId);
   // Retained cancellations can belong to an earlier period bundle.
   if(index<0&&!l.cancelled)throw Error('Complete dated timetable data is unavailable.');
   rows.push({type:l.cancelled?'closure':'lesson',cancelled:l.cancelled,date:l.date,periodOrder:index<0?Math.max(0,(w.bundles?.find(b=>b.versionId===l.periodVersionId)?.periods||[]).filter(p=>p.type==='teaching').sort((a,b)=>a.order-b.order).findIndex(p=>p.id===l.periodId)):index,periodId:l.periodId,periodLabel:l.periodLabel,startTime:l.startTime,endTime:l.endTime,className:l.className,roomName:l.roomName,roomId:l.roomId,label:l.cancelled?'Cancelled':'',title:l.title,notes:l.notes,resources:l.resources,sessionId:l.id});
  }
 }
 return rows.sort((a,b)=>a.date.localeCompare(b.date)||(a.startTime||'').localeCompare(b.startTime||'')||String(a.sessionId||'').localeCompare(String(b.sessionId||'')));
}
// Keep the established summary shape/format; resolved times/rooms/notes/links
// remain on the model for parity checks, never added to notification payloads.
export function datedMorningSummary({week,date,events}) {
 if(week.weekStartDate!==mondayOf(date))throw Error('Morning summary data is incomplete.');
 const day=week.days.find(d=>d.date===date);if(!day)throw Error('Morning summary data is incomplete.');
 if(day.closed)return {eligible:false,reason:'This date is a saved holiday or closure.'};
 const periods=day.periods.filter(p=>p.type==='teaching').map(p=>({...p,startTime:p.startTime.slice(0,5),endTime:p.endTime.slice(0,5)}));
 const lessons=week.lessons.filter(l=>l.date===date&&!l.cancelled);
 const classes=lessons.map(l=>({id:l.id,name:l.className}));
 const dated={weekStartDate:week.weekStartDate,repeatingWeekId:'effective',sessions:lessons.map(l=>({...l,classId:l.id,day:new Date(date+'T12:00:00Z').getUTCDay()-1}))};
 return buildMorningSummary({date,dated,periods,classes,events,weeks:[{id:'effective',code:week.weekCode===0?'A':'B'}]});
}
