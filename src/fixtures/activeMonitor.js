import {addDays} from '../utils/datedTimetable.js';
export const monitorScope={userId:'30000000-0000-4000-8000-000000000001',organisationId:'40000000-0000-4000-8000-000000000001',academicYearId:'10000000-0000-4000-8000-000000000001'};
export const monitorClass='50000000-0000-4000-8000-000000000001';
export const monitorYear={id:monitorScope.academicYearId,label:'2026/2027',startDate:'2026-09-01',endDate:'2027-08-31',holidays:[]};
const closures=[
 {id:'school-before',label:'Synthetic school holiday',startDate:'2026-12-07',endDate:'2026-12-07',holidayType:'school'},
 {id:'inset-before',label:'Synthetic INSET before',startDate:'2026-12-08',endDate:'2026-12-08',closureType:'closure'},
 {id:'school-after',label:'Synthetic school holiday after',startDate:'2026-12-10',endDate:'2026-12-10',holidayType:'school'},
 {id:'inset-after',label:'Synthetic INSET after',startDate:'2026-12-11',endDate:'2026-12-11',closureType:'closure'},
];
const period=date=>({id:date<'2026-12-09'?'old-period':'new-period',label:'Period 1',order:1,type:'teaching',startTime:date<'2026-12-09'?'09:00':'10:00',endTime:date<'2026-12-09'?'10:00':'11:00'});
const lesson=(id,date,cancelled=false)=>{const p=period(date);return {id,classId:monitorClass,className:date<'2026-12-09'?'Year 9 English':'Year 9 English (new)',roomId:'room-'+p.id,roomName:date<'2026-12-09'?'22':'24',date,periodId:p.id,periodVersionId:p.id,periodLabel:p.label,startTime:p.startTime,endTime:p.endTime,cancelled,title:(cancelled?'Retained cancelled ':'Active ')+id,notes:'Synthetic notes for '+id,resources:[{id:'link-'+id,url:'https://example.test/'+id,label:'Synthetic resource',order:0,revision:1}],expected:{occurrenceRevision:1}};};
export const monitorLessons=[lesson('past','2026-11-30'),lesson('manual-before','2026-11-30',true),lesson('old-tuesday','2026-12-01'),lesson('school-before','2026-12-07',true),lesson('inset-before','2026-12-08',true),lesson('new-wednesday','2026-12-09'),lesson('manual-after','2026-12-09',true),lesson('school-after','2026-12-10',true),lesson('inset-after','2026-12-11',true),lesson('next-monday','2026-12-14')];
function freeze(value){Object.freeze(value);for(const child of Object.values(value))if(child&&typeof child==='object'&&!Object.isFrozen(child))freeze(child);return value;}
freeze(monitorLessons);
export function monitorWeek(monday){return {contractVersion:3,state:'ready',active:true,complete:true,...monitorScope,timelineId:'20000000-0000-4000-8000-000000000001',weekStartDate:monday,revision:4,selectionRevision:1,cadence:2,weekCode:Math.abs(Math.round((Date.parse(monday)-Date.parse('2026-11-30'))/604800000))%2,horizonStart:monitorYear.startDate,horizonEnd:monitorYear.endDate,bundles:[{versionId:'old-period',effectiveFrom:monitorYear.startDate,closures},{versionId:'new-period',effectiveFrom:'2026-12-09',closures}],days:Array.from({length:5},(_,i)=>{const date=addDays(monday,i),closure=closures.find(c=>c.startDate<=date&&date<=c.endDate);return {date,closed:!!closure,closureLabel:closure?.label||null,periods:[period(date)]};}),lessons:monitorLessons.filter(l=>l.date>=monday&&l.date<=addDays(monday,6))};}
