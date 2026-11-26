import { buildRowSegments, buildDayColumnLabels, normalizeLayout, formatMinutesAsTime, TIMETABLE_CYCLE } from './timetableLayout.js';
import { createDefaultLayoutDraft } from './timetableLayoutPersistence.js';
export function editorLayout(doc) {
  if (doc.editor?.layout) return doc.editor.layout;
  if (!doc.periods.length) return {...createDefaultLayoutDraft(),cycle:doc.cadence===2?TIMETABLE_CYCLE.TWO_WEEK:TIMETABLE_CYCLE.ONE_WEEK};
  const teaching=doc.periods.filter(p=>(p.type||'teaching')==='teaching').sort((a,b)=>a.order-b.order);
  const block=type=>doc.periods.find(p=>p.type===type);
  const registration=block('registration'),lunch=block('lunch');
  return {...createDefaultLayoutDraft(),cycle:doc.cadence===2?TIMETABLE_CYCLE.TWO_WEEK:TIMETABLE_CYCLE.ONE_WEEK,periodsPerDay:teaching.length||5,schoolStartTime:teaching[0]?.startTime?.slice(0,5)||'09:00',periodLengthMinutes:teaching[0]?minutes(teaching[0].endTime)-minutes(teaching[0].startTime):60,registration:registration?{enabled:true,startTime:registration.startTime.slice(0,5),lengthMinutes:minutes(registration.endTime)-minutes(registration.startTime)}:{enabled:false,startTime:'08:40',lengthMinutes:15},breaks:doc.periods.filter(p=>p.type==='break').map(p=>({startTime:p.startTime.slice(0,5),lengthMinutes:minutes(p.endTime)-minutes(p.startTime)})),lunch:lunch?{startTime:lunch.startTime.slice(0,5),lengthMinutes:minutes(lunch.endTime)-minutes(lunch.startTime)}:{startTime:'12:30',lengthMinutes:0},showBreaksInTimetable:!doc.periods.some(p=>p.type==='break'&&p.visible===false),showLunchInTimetable:lunch?.visible!==false};
}
const minutes=t=>Number(t.slice(0,2))*60+Number(t.slice(3,5));
export function layoutDocument(doc, layout, uuid=()=>crypto.randomUUID()) {
 const normalized={name:layout.name,...normalizeLayout(layout)};
 const all=buildRowSegments({...normalized,showBreaksInTimetable:true,showLunchInTimetable:true});
 const periods=all.map((r,i)=>{const type=r.kind==='lesson'?'teaching':r.kind;const number=type==='teaching'?r.lessonIndex+1:null;const prior=doc.periods.find(p=>(p.type||'teaching')===type&&(type==='teaching'?p.number===number:p.order===i));return {id:prior?.id||uuid(),label:type==='teaching'?'Period '+number:type==='break'?'Break '+(r.breakIndex+1):type==='registration'?'Registration':'Lunch',order:i,startTime:formatMinutesAsTime(r.startM),endTime:formatMinutesAsTime(r.endM),type,number,enabled:true,visible:type==='break'?normalized.showBreaksInTimetable:type==='lunch'?normalized.showLunchInTimetable:true};});
 return {...doc,cadence:normalized.cycle===TIMETABLE_CYCLE.TWO_WEEK?2:1,periods,editor:{...doc.editor,layout:normalized,classes:doc.editor?.classes||[]}};
}
export function draftClassEntries(doc) { return doc.classes.map(c=>{const prefs=doc.editor?.classes?.find(p=>p.id===c.id);return {...c,clientKey:c.id,frequency:prefs?.frequency||Math.max(1,doc.lines.filter(l=>l.classId===c.id).length),defaultRoomId:prefs?.defaultRoomId??null};}); }
export function classesDocument(doc,entries) {
 return {...doc,classes:entries.map(c=>({id:c.id,name:c.name})),lines:doc.lines.filter(l=>entries.some(c=>c.id===l.classId)),editor:{layout:doc.editor?.layout||editorLayout(doc),classes:entries.map(c=>({id:c.id,frequency:Number(c.frequency),defaultRoomId:c.defaultRoomId||null}))}};
}
export function recurringDraft(doc) {return ['A',...(doc.cadence===2?['B']:[])].map((code,week)=>({code,weekId:code,collectionId:code,sessions:doc.lines.filter(l=>l.week===week).map(l=>({id:l.seriesId,day:l.day,periodId:l.periodId,classId:l.classId,roomId:l.roomId,title:'',notes:''}))}));}
export function placedDocument(doc,target,sessions,uuid=()=>crypto.randomUUID()) {
 const week=target.weekId==='B'?1:0;
 const seen=new Set();const lines=sessions.map(s=>{if(s.title?.trim()||s.notes?.trim())throw new Error('Lesson planning cannot be attached to a repeating draft placement.');const key=s.day+':'+s.periodId;if(seen.has(key))throw new Error('Two lessons cannot use the same slot.');seen.add(key);const old=doc.lines.find(l=>l.seriesId===s.id&&l.classId===s.classId);return {seriesId:old?.seriesId||uuid(),classId:s.classId,week,day:s.day,periodId:s.periodId,roomId:s.roomId??null};});
 return {...doc,lines:[...doc.lines.filter(l=>l.week!==week),...lines]};
}
export {buildRowSegments,buildDayColumnLabels};
// Never reinterpret an irregular frozen layout through uniform-period controls.
export function layoutMatchesDraft(doc) {
 if(!doc.periods.length)return true;
 const shape=p=>[(p.type||'teaching'),p.number??null,p.startTime.slice(0,5),p.endTime.slice(0,5),p.enabled!==false,p.visible!==false];
 const actual=doc.periods.map(shape).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
 const expected=layoutDocument(doc,editorLayout(doc),()=> 'unused').periods.map(shape).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
 return JSON.stringify(actual)===JSON.stringify(expected);
}
