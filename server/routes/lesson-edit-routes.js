import { isDeepStrictEqual } from 'node:util';
import { requireSupabaseAuth } from '../middleware/requireSupabaseAuth.js';
import { createRequestSupabaseClient } from '../supabase/client.js';
import { scheduleError } from './schedule-routes.js';
const uuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const object = (v, keys) => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).every(k => keys.includes(k));
const fail = (statusCode,message) => Object.assign(new Error(message),{statusCode,expose:true});
function error(e) {
  if (e?.code === '23P01') return fail(422,'The destination is occupied by another lesson. Nothing was changed.');
  if (['22023','23514','23503','22P02','22007','22008','22003','23505'].includes(e?.code)) return fail(422,'The lesson request is invalid or no longer available. Reload its current state.');
  if (e?.code === '40001') return fail(422,'The lesson or preview changed. Review a fresh preview; nothing from this request was saved.');
  if (e?.code === '55000') return fail(503,'Complete lesson data is unavailable. Reload before continuing.');
  return scheduleError(e);
}
async function rpc(c,name,input) { const r = await c.rpc(name,input);if(r.error)throw error(r.error);return r.data; }
export function registerLessonEditRoutes({app,requireAuth=requireSupabaseAuth,createRequestClient=createRequestSupabaseClient}={}) {
  const handle = action => async(req,res,next) => {
    res.set('Cache-Control','no-store');try { await action(req,res); } catch(e) { next(e?.expose?e:error(e)); }
  };
  const year = value => { if(!uuid(value?.academicYearId))throw fail(400,'A valid academic year is required.'); };
  app.post('/api/planner/lessons/preview',requireAuth,handle(async(req,res)=>{
    const b=req.body;year(b);
    if(!object(b,['academicYearId','timelineId','previewId','command'])||!uuid(b.timelineId)||!uuid(b.previewId)||!object(b.command,['action','occurrenceId','expected','expectedTimelineRevision','expectedSelectionRevision','plan','resources','roomId','date','periodVersionId','periodId','otherId','otherExpected'])||!uuid(b.command.occurrenceId))throw fail(400,'Invalid lesson preview contract.');
    const p=await rpc(createRequestClient(req.auth),'plannix_preview_lesson_edit',{target_year:b.academicYearId,target_timeline:b.timelineId,preview_id:b.previewId,command:b.command});
    if(!p||p.previewId!==b.previewId||!/^[a-f0-9]{64}$/.test(p.candidateHash||'')||!Array.isArray(p.affectedOccurrences))throw fail(503,'Could not confirm the lesson preview.');
    res.json(p);
  }));
  app.post('/api/planner/lessons/commit',requireAuth,handle(async(req,res)=>{
    const b=req.body;year(b);
    if(!object(b,['academicYearId','previewId','requestId','candidateHash'])||!uuid(b.previewId)||!uuid(b.requestId)||!/^[a-f0-9]{64}$/.test(b.candidateHash||''))throw fail(400,'Invalid lesson commit contract.');
    const c=createRequestClient(req.auth);
    const r=await rpc(c,'plannix_commit_lesson_edit',{target_year:b.academicYearId,preview_id:b.previewId,request_id:b.requestId,candidate_hash:b.candidateHash});
    // A second transaction confirms durability. Never retry the mutation, including on lost access.
    let s;try { s=await rpc(c,'plannix_schedule_request_status',{target_year:b.academicYearId,request_id:b.requestId}); }
    catch { throw fail(503,'The outcome is unconfirmed. Restore access and check the original request status before any further action.'); }
    if(!r||r.requestId!==b.requestId||r.action!=='lesson_edit'||!uuid(r.timelineId)||s?.state!=='committed'||!isDeepStrictEqual(s.result,r))throw fail(503,'The outcome is unconfirmed. Check the original request status before any further action.');
    res.json(r);
  }));
  app.get('/api/planner/lessons/week',requireAuth,handle(async(req,res)=>{
    const q=req.query;year(q);
    if(!object(q,['academicYearId','weekStartDate','timelineId'])||!/^\d{4}-\d{2}-\d{2}$/.test(q.weekStartDate||'')||(q.timelineId!=null&&!uuid(q.timelineId)))throw fail(400,'Invalid lesson read contract.');
    const r=await rpc(createRequestClient(req.auth),'plannix_read_lesson_week',{target_year:q.academicYearId,target_monday:q.weekStartDate,target_timeline:q.timelineId??null});
    if(r?.contractVersion!==3||!Array.isArray(r.lessons))throw fail(503,'Complete lesson data is unavailable.');res.json(r);
  }));
  app.get('/api/planner/lessons/periods',requireAuth,handle(async(req,res)=>{
    const q=req.query;year(q);
    if(!object(q,['academicYearId','timelineId','date'])||!uuid(q.timelineId)||!/^\d{4}-\d{2}-\d{2}$/.test(q.date||''))throw fail(400,'Invalid destination date.');
    const r=await rpc(createRequestClient(req.auth),'plannix_lesson_destination_periods',{target_year:q.academicYearId,target_timeline:q.timelineId,target_date:q.date});
    if(r?.timelineId!==q.timelineId||!Array.isArray(r.periods))throw fail(503,'Destination periods are unavailable.');res.json(r);
  }));
}
