// Synthetic navigation reads only. No production entry imports this module.
import {createDefaultLayoutDraft} from '../../src/utils/timetableLayoutPersistence.js';
import {layoutDocument,buildRowSegments,buildDayColumnLabels} from '../../src/utils/personalDraftAdapters.js';
import {emptyPlannerDraft} from '../../src/utils/plannerWorkspace.js';
export const ids={user:'01000000-0000-4000-8000-000000000001',org:'02000000-0000-4000-8000-000000000001',year:'03000000-0000-4000-8000-000000000001',timeline:'04000000-0000-4000-8000-000000000001',draft:'05000000-0000-4000-8000-000000000001',class:'06000000-0000-4000-8000-000000000001',room:'07000000-0000-4000-8000-000000000001'};
// Empty-workspace checks use their own synthetic scope, preserving other local recovery.
if(new URLSearchParams(location.search).has('empty')){ids.user='01000000-0000-4000-8000-000000000002';ids.year='03000000-0000-4000-8000-000000000002';}
export const year={id:ids.year,label:'Synthetic 2026/2027',startDate:'2026-09-01',endDate:'2027-08-31',holidays:[]};
export const layout=createDefaultLayoutDraft();
let count=0;const uuid=()=>`08000000-0000-4000-8000-${String(++count).padStart(12,'0')}`;
const base=layoutDocument(emptyPlannerDraft(),layout,uuid);
export const document={...base,effectiveFrom:'2026-09-01',classes:[{id:ids.class,name:'Synthetic Year 9 English'}],rooms:[{id:ids.room,name:'22',active:true}],lines:[]};
export const layoutValue={layout,draft:layout,isLoading:false,isSaving:false,isLoaded:true,isPersisted:true,loadedAcademicYearId:ids.year,timetableId:ids.timeline,periods:document.periods,weeks:[{id:'A',code:'A'}],dayLabels:buildDayColumnLabels(layout),rowSegments:buildRowSegments(layout),error:'',dirty:false};
export const classValue={entries:[{id:ids.class,clientKey:ids.class,name:'Synthetic Year 9 English',frequency:1,defaultRoomId:ids.room}],authoritativeEntries:[{id:ids.class,name:'Synthetic Year 9 English'}],isLoading:false,isSaving:false,isLoaded:true,loadedAcademicYearId:ids.year,roomScope:{userId:ids.user,organisationId:ids.org,academicYearId:ids.year,key:'synthetic-navigation'},dirty:false,error:'',reload:async()=>{await read('classes');return true;}};
export const sessionValue={scope:{organisationId:ids.org,academicYearId:ids.year,timetableId:ids.timeline},userId:ids.user,revision:0,periods:document.periods,recurring:[{code:'A',sessions:[]}],recurringReady:true,roomAssignmentsReady:true,recurringScopeKey:'synthetic-navigation',loadedRecurringScopeKey:'synthetic-navigation',isLoading:false,isSaving:false,error:'',requireRoomAssignments:()=>()=>{},reload:()=>read('sessions'),reloadRecurring:()=>read('sessions')};
export const policy={delay:Math.max(0,Number(new URLSearchParams(location.search).get('delay')||0)),fail:new URLSearchParams(location.search).get('fail')||'',legacy:new URLSearchParams(location.search).has('legacy'),empty:new URLSearchParams(location.search).has('empty'),noLayout:new URLSearchParams(location.search).has('noLayout'),reads:[],writes:0};
export async function read(kind){const entry={kind,started:performance.now(),delay:policy.delay};policy.reads.push(entry);const fail=policy.fail===kind;await new Promise(r=>setTimeout(r,entry.delay));entry.finished=performance.now();if(fail)throw Object.assign(Error('Synthetic '+kind+' read failed.'),{status:503});}
const disabled=async()=>{policy.writes++;throw Error('Writes and notification delivery are disabled in this local preview.');};
export async function plannerApi(scope,path,body){if(body)return disabled();if(path.includes('/lessons/week?')){await read('summary');const monday=new URLSearchParams(path.split('?')[1]).get('weekStartDate');const add=i=>{const d=new Date(monday+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+i);return d.toISOString().slice(0,10);};return {contractVersion:3,academicYearId:scope.academicYearId,organisationId:ids.org,state:'ready',complete:true,active:true,timelineId:ids.timeline,revision:0,selectionRevision:0,weekStartDate:monday,cadence:1,weekCode:0,days:Array.from({length:5},(_,i)=>({date:add(i),periods:[],closed:false})),lessons:[]};}await read('workspace');if(policy.legacy)throw Object.assign(Error('Synthetic legacy account'),{status:403});return {academicYearId:scope.academicYearId,organisationId:ids.org,horizonStart:year.startDate,horizonEnd:year.endDate,today:'2026-12-02',savedCalendar:[],selection:null,timelines:policy.empty?[]:[{id:ids.timeline,revision:0,firstEffective:year.startDate,drafts:[{draftId:ids.draft,revision:0,document}]}]};}
export const fetchHolidayCountries=async()=>[];
export const fetchPublicHolidays=async()=>[];
export const resolveCountryFromCoordinates=async()=>null;
export async function fetchAcademicYearPlan(){await read('year');return {plan:year};}
// Unused provider exports are explicit; no request can escape to a real API.
export async function fetchAcademicYears(){await read('year');return {academicYears:[year]};}
export const saveAcademicYearPlan=disabled,saveTimetableLayout=disabled,saveClassCollection=disabled;
export const fetchTimetableLayout=async()=>{await read('layout');return layoutValue;};
export const fetchClassCollection=async()=>{await read('classes');return classValue;};
export const eventApi={list:async()=>{await read('events');return {events:[]};},create:disabled,update:disabled,remove:disabled};
export async function fetchRooms(){await read('rooms');return {rooms:[{id:ids.room,name:'22',isActive:true}],canManage:false};}
export const saveRoom=disabled,deleteRoom=disabled;
export const aiConnectionApi={load:async()=>null};
export const morningSummaryApi={load:async()=>{await read('summary');return {enabled:false,deliveryTime:'07:00',revision:0,academicYearId:null,lessonDetailConsent:false,eventTitleConsent:false};},save:disabled,day:disabled};
export const pushSupport=()=>true;
export const currentPushSubscription=async()=>null;
export const reconcilePushAccount=async()=>{};
export const waitForPushAccountReconciliation=async()=>{};
export const disableCurrentDevice=disabled,vapidBytes=()=>{throw Error('Disabled local delivery');};
export const pushRequest=async kind=>{if(kind!=='config')return disabled();await read('notifications');return {configured:false};};
export const fetchDatedTimetableSessions=async()=>{await read('sessions');return {sessions:[],revision:0};};
export const fetchRecurringTimetableSessions=async()=>{await read('sessions');return {weeks:sessionValue.recurring,revision:0,roomAssignmentsLoaded:true};};
export const removeDatedTimetableOverride=disabled,saveDatedTimetableSessions=disabled,saveRecurringTimetableSessions=disabled,saveTimetableSessionBatch=disabled;

export const API_BASE_URL='';
export class ApiError extends Error{constructor(message,details={}){super(message);Object.assign(this,details);}}
export const parseJsonSafe=async response=>response.json();
