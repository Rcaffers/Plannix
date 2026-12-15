import {isDeepStrictEqual} from 'node:util';
import {requireSupabaseAuth} from '../middleware/requireSupabaseAuth.js';
import {createRequestSupabaseClient} from '../supabase/client.js';
import {scheduleError} from './schedule-routes.js';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const object=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const fail=(statusCode,message)=>Object.assign(Error(message),{statusCode,expose:true});
const messages={TITLE_CSV_IDENTITY_CHANGED:'Only Lesson title can change. Keep all other columns and lesson identities unchanged.',TITLE_CSV_DUPLICATE_OR_MISSING:'Keep every downloaded lesson row exactly once. Duplicate or missing lessons cannot be imported.',TITLE_CSV_TITLE_TOO_LONG:'Keep lesson titles within 200 characters.',TITLE_CSV_DATED_REQUIRED:'A published dated timetable must be available before downloading lesson titles.',TITLE_CSV_NO_ACTIVE_LESSONS:'This class has no active teaching lessons in the selected academic year.',TITLE_CSV_TOO_LARGE:'This full-year file exceeds the safe import limit. No lessons were changed.',TITLE_CSV_STALE_DOWNLOAD:'Lessons changed since this file was downloaded. Download a new file and review your titles again. Nothing was imported.',TITLE_CSV_FILE_EXPIRED_OR_USED:'This download has expired or was already imported. Download a new file.',TITLE_CSV_PREVIEW_EXPIRED_OR_USED:'The review expired or this file was already imported. Download and review a new file.'};
function safeError(e){if(e?.expose)return e;if(messages[e?.message])return fail(422,messages[e.message]);if(['22023','23514','40001','23505'].includes(e?.code))return fail(422,'The file or review is incompatible or has changed. Download a new file and review it again. Nothing was imported.');return scheduleError(e);}
export function registerLessonTitleRoutes({app,requireAuth=requireSupabaseAuth,createRequestClient=createRequestSupabaseClient}={}){
 const handle=fn=>async(req,res,next)=>{res.set('Cache-Control','no-store');try{await fn(req,res);}catch(e){next(safeError(e));}};
 const rpc=async(c,name,args)=>{const r=await c.rpc(name,args);if(r.error)throw safeError(r.error);return r.data;};
 const binding=b=>object(b,['academicYearId','previewId','requestId','candidateHash'])&&uuid(b.academicYearId)&&uuid(b.previewId)&&uuid(b.requestId)&&/^[a-f0-9]{64}$/.test(b.candidateHash||'');
 const params=b=>({target_year:b.academicYearId,preview_id:b.previewId,request_id:b.requestId,candidate_hash:b.candidateHash});
 const receipt=(r,b)=>r&&r.action==='lesson_title_import'&&r.requestId===b.requestId&&r.previewId===b.previewId&&r.candidateHash===b.candidateHash&&r.academicYearId===b.academicYearId&&uuid(r.classId)&&uuid(r.timelineId)&&uuid(r.downloadId)&&Number.isSafeInteger(r.changedCount)&&r.changedCount>=0;
 app.post('/api/planner/lesson-titles/download',requireAuth,handle(async(req,res)=>{
  const b=req.body;if(!object(b,['academicYearId','classId','downloadId'])||!uuid(b.academicYearId)||!uuid(b.classId)||!uuid(b.downloadId))throw fail(400,'Choose an academic year and class.');
  const r=await rpc(createRequestClient(req.auth),'plannix_download_lesson_titles',{target_year:b.academicYearId,target_class:b.classId,download_id:b.downloadId});
  if(r?.contractVersion!==1||r.downloadId!==b.downloadId||r.academicYearId!==b.academicYearId||r.classId!==b.classId||!uuid(r.timelineId)||!Array.isArray(r.rows))throw fail(503,'The download could not be verified. No titles were changed.');res.json(r);
 }));
 app.post('/api/planner/lesson-titles/preview',requireAuth,handle(async(req,res)=>{
  const b=req.body;if(!object(b,['academicYearId','downloadId','previewId','requestId','rows'])||![b.academicYearId,b.downloadId,b.previewId,b.requestId].every(uuid)||!Array.isArray(b.rows)||b.rows.length>2000)throw fail(400,'Invalid lesson-title file.');
  const r=await rpc(createRequestClient(req.auth),'plannix_preview_lesson_titles',{target_year:b.academicYearId,download_id:b.downloadId,preview_id:b.previewId,request_id:b.requestId,uploaded_rows:b.rows});
  if(r?.contractVersion!==1||r.previewId!==b.previewId||r.requestId!==b.requestId||r.downloadId!==b.downloadId||r.academicYearId!==b.academicYearId||!/^[a-f0-9]{64}$/.test(r.candidateHash||'')||!Array.isArray(r.changes))throw fail(503,'The title-change preview could not be verified. No titles were changed.');res.json(r);
 }));
 app.post('/api/planner/lesson-titles/commit',requireAuth,handle(async(req,res)=>{
  const b=req.body;if(!binding(b))throw fail(400,'Invalid title-import request.');const c=createRequestClient(req.auth);
  const r=await rpc(c,'plannix_commit_lesson_titles',params(b));
  let s;try{s=await rpc(c,'plannix_lesson_titles_status',params(b));}catch{throw fail(503,'The import outcome is unconfirmed. Check the original import status before any further action.');}
  if(!receipt(r,b)||s?.state!=='committed'||!isDeepStrictEqual(r,s.result))throw fail(503,'The import outcome is unconfirmed. Check the original import status.');res.json(r);
 }));
 app.get('/api/planner/lesson-titles/status',requireAuth,handle(async(req,res)=>{
  const b=req.query;if(!binding(b))throw fail(400,'Invalid title-import status request.');const r=await rpc(createRequestClient(req.auth),'plannix_lesson_titles_status',params(b));
  if(r?.state!=='not_confirmed'&&(r?.state!=='committed'||!receipt(r.result,b)))throw fail(503,'The original import status could not be confirmed.');res.json(r);
 }));
}
