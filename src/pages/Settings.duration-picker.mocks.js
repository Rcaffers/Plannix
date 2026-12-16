import {createDefaultLayoutDraft,editableLayout} from '../utils/timetableLayoutPersistence.js';
const params=new URLSearchParams(location.search),fresh=params.has('fresh'),year=params.has('year');
const key='plannix-duration-preview-v1:'+(year?'year':fresh?'fresh':'existing');
const seed={...createDefaultLayoutDraft(),name:'Synthetic teaching day',periodLengthMinutes:57,registration:{enabled:true,startTime:'08:40',lengthMinutes:17},breaks:[{startTime:'10:45',lengthMinutes:13}],lunch:{startTime:'12:30',lengthMinutes:43},revision:1,timetableId:'synthetic-layout'};
let stored;try{stored=JSON.parse(sessionStorage.getItem(key)||'null');}catch{}
if(!stored&&!fresh)stored=seed;
let calls=0,fail=false;
const context={selectedAcademicYearId:year?'synthetic-year':null,registerAcademicYearChangeGuard:()=>()=>{},teachingDay:{applicable:true},refreshTeachingDay:async()=>{}};
export const useAcademicYear=()=>context;
export const fetchTeachingDay=async()=>({layout:stored});
export const fetchTimetableLayout=fetchTeachingDay;
async function save(expected,draft){calls++;if(fail)throw Object.assign(Error('Synthetic save failure. Your edits are kept.'),{status:422});if((stored?.revision||0)!==expected)throw Object.assign(Error('Synthetic stale revision.'),{status:409});stored={...editableLayout(draft),name:draft.name.trim(),revision:expected+1,timetableId:'synthetic-layout'};sessionStorage.setItem(key,JSON.stringify(stored));return {layout:stored};}
export const saveTeachingDay=async(_org,revision,draft)=>save(revision,draft);
export const saveTimetableLayout=async(_org,_year,_id,revision,draft)=>save(revision,draft);
window.durationFixture={getSaved:()=>structuredClone(stored),getSaveCalls:()=>calls,setFail:value=>fail=value};
