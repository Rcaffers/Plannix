import { isDeepStrictEqual } from 'node:util';
import { requireSupabaseAuth } from '../middleware/requireSupabaseAuth.js';
import { createRequestSupabaseClient } from '../supabase/client.js';
const uuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode, expose: true });
const keys = (v, allowed) => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).every(k => allowed.includes(k));
const revision = v => Number.isSafeInteger(v) && v >= 0;
export function scheduleError(e, operation) {
  if (e?.message === 'P2_INVALID_CUTOVER') return fail(422, 'Choose a go-live date on or after today and the timetable coverage start, within this academic year. Your current planner is unchanged.');
  if (e?.message === 'P33_FIRST_START_SETTINGS_REQUIRED') return fail(422, 'The first timetable must start on the academic-year start saved in Settings. Save the draft with that date before previewing.');
  if (e?.message === 'P33_FIRST_CYCLE_ANCHOR') return fail(422, 'The first timetable uses Week A in the calendar week containing the saved academic-year start. Save the draft before previewing.');
  if (e?.message === 'P33_FUTURE_APPEND_DATE_REQUIRED') return fail(422, 'Choose a date after today and after the last published change, within the academic year. Earlier lessons have not been changed.');
  if (e?.message === 'P33_YEAR_HORIZON_CHANGED') return fail(422, 'The saved academic-year dates changed after this draft was prepared. Review the year and draft before publishing; no timetable dates were changed.');
  if (e?.message === 'P33_CYCLE_RESET_REQUIRES_REVIEW') return fail(422, 'This change cannot restart or replace the existing A/B cycle. Keep its cycle and Week A anchor, or return to the draft for review.');
  if (e?.message === 'P33_EMPTY_INITIALIZATION_REQUIRED') return fail(422, 'Past-date initialization is only available for an empty first timetable. Existing lessons have not been changed.');
  if (e?.message === 'P33_PLANS_CHANGED') return Object.assign(fail(422, 'A lesson plan changed since this preview. Refresh the preview to check which lessons are affected.'), { plannerCode: 'PLANS_CHANGED' });
  if (e?.code === '40001' && e?.message === 'P3_STALE_DRAFT') return fail(422, 'The saved draft changed. Reload it and review a new preview.');
  if (e?.code === '22023' && e?.message === 'P3_INCOMPLETE_DRAFT') return fail(422, 'Complete the saved timetable draft before publishing.');
  if (e?.code === '22023' && e?.message === 'P3_REVIEWED_DRAFT_REQUIRED') return fail(422, 'Publication requires a saved draft ID and revision; settings or closure overrides are not accepted.');
  if (e?.code === '23514' && e?.message === 'P3_UNBOUND_PROTOTYPE_REVIEW_REQUIRED') return fail(422, 'This prototype timeline needs separate review. No timetable was changed.');
  if (e?.message === 'P32_RECONCILIATION_REQUIRED') return fail(422, 'Review the lesson conflicts. Retain removed planning as cancelled or revise the saved draft. No lessons or plans were changed.');
  if (e?.message === 'P32_STALE_RECONCILIATION') return fail(422, 'The timetable, planning or date changed after review. Review a fresh publication preview; nothing was published.');
  if (e?.code === '23P01') return fail(422, 'The published timetable would contain clashing lessons. Revise the draft or lesson exceptions; nothing was published.');
  if (e?.code === '42501') return fail(403, 'Personal Organisation Admin access is required.');
  if (e?.code === '55P03' && operation === 'plannix_preview_schedule') return fail(503, 'The timetable is busy. Keep your draft and choices, then request a fresh preview when ready. No publication was requested.');
  if (e?.code === '55P03') return fail(503, 'The request is busy and its outcome is unconfirmed. Check request status before any further action.');
  if (e?.code === '40001') return fail(422, 'The schedule or its source changed or is busy. Review a fresh preview.');
  if (e?.code === '55000') return fail(422, 'Planner activation is not released. The current planner is unchanged.');
  if (e?.code === '23514' && e?.message === 'P1_PLANNED_FUTURE_CONFLICT') return fail(422, 'Future plans, resources or lesson exceptions conflict. They have not been changed.');
  if (['22023', '23514', '23505', '23503', '22P02', '22007', '22008'].includes(e?.code)) return fail(422, 'The schedule request is invalid or conflicts with existing data.');
  if (operation === 'plannix_preview_schedule') return fail(503, 'The preview could not be confirmed. Keep your draft and choices, then request a fresh preview when ready. No publication was requested.');
  return fail(503, 'The outcome could not be confirmed. Check request status before any further action.');
}
async function rpc(client, name, input) {
  let r;
  try { r = await client.rpc(name, input); } catch (e) { throw scheduleError(e, name); }
  if (r.error) throw scheduleError(r.error, name);
  return r.data;
}
export function registerScheduleRoutes({ app, requireAuth = requireSupabaseAuth, createRequestClient = createRequestSupabaseClient } = {}) {
  const route = fn => async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    try { await fn(req, res); } catch (e) { if (e?.plannerCode === 'PLANS_CHANGED') res.status(e.statusCode).json({ message: e.message, code: e.plannerCode }); else next(e?.expose ? e : scheduleError(e)); }
  };
  const scope = body => { if (!uuid(body?.academicYearId)) throw fail(400, 'A valid academic year is required.'); };
  // A separate RPC response confirms committed visibility. No mutation retry occurs here.
  const confirm = async (client, year, requestId, receipt) => {
    let s;
    try { s = await rpc(client, 'plannix_schedule_request_status', { target_year: year, request_id: requestId }); }
    catch { throw fail(503, 'The outcome could not be confirmed. Check request status after restoring access before any further action.'); }
    if (!receipt || receipt.requestId !== requestId || !uuid(receipt.timelineId) || !revision(receipt.revision) || s?.state !== 'committed' || !isDeepStrictEqual(s.result, receipt)) {
      throw fail(503, 'The outcome could not be confirmed. Check request status before any further action.');
    }
    return receipt;
  };
  app.post('/api/planner/prepare', requireAuth, route(async (req, res) => {
    const b = req.body; scope(b);
    if (!keys(b, ['academicYearId', 'requestId']) || !uuid(b.requestId)) throw fail(400, 'A request ID is required.');
    const c = createRequestClient(req.auth);
    const r = await rpc(c, 'plannix_prepare_schedule', { target_year: b.academicYearId, request_id: b.requestId });
    res.json(await confirm(c, b.academicYearId, b.requestId, r));
  }));
  app.post('/api/planner/preview', requireAuth, route(async (req, res) => {
    const b = req.body; scope(b);
    if (!keys(b, ['academicYearId', 'timelineId', 'previewId', 'action', 'expectedRevision', 'expectedSelectionRevision', 'candidate']) || !uuid(b.timelineId) || !uuid(b.previewId) || !['publish', 'activate'].includes(b.action) || !revision(b.expectedRevision) || !(b.expectedSelectionRevision === null || revision(b.expectedSelectionRevision)) || !keys(b.candidate, b.action === 'activate' ? ['cutoverDate'] : ['draftId', 'draftRevision', 'decisions'])) throw fail(400, 'Invalid preview contract.');
    if (b.action === 'publish' && (!uuid(b.candidate.draftId) || !revision(b.candidate.draftRevision))) throw fail(400, 'Publication requires a saved draft ID and revision.');
    const r = await rpc(createRequestClient(req.auth), 'plannix_preview_schedule', { target_year: b.academicYearId, target_timeline: b.timelineId, preview_id: b.previewId, action: b.action, expected_revision: b.expectedRevision, expected_selection_revision: b.expectedSelectionRevision, candidate: b.candidate });
    if (!r || r.previewId !== b.previewId || typeof r.candidateHash !== 'string') throw fail(503, 'Could not confirm preview.');
    res.json(r);
  }));
  app.post('/api/planner/commit', requireAuth, route(async (req, res) => {
    const b = req.body; scope(b);
    if (!keys(b, ['academicYearId', 'previewId', 'requestId', 'candidateHash']) || !uuid(b.previewId) || !uuid(b.requestId) || !/^[a-f0-9]{64}$/.test(b.candidateHash || '')) throw fail(400, 'Invalid commit contract.');
    const c = createRequestClient(req.auth);
    const r = await rpc(c, 'plannix_commit_schedule', { target_year: b.academicYearId, preview_id: b.previewId, request_id: b.requestId, candidate_hash: b.candidateHash });
    res.json(await confirm(c, b.academicYearId, b.requestId, r));
  }));
  app.get('/api/planner/requests/:id', requireAuth, route(async (req, res) => {
    scope(req.query);
    if (!keys(req.query, ['academicYearId']) || !uuid(req.params.id)) throw fail(400, 'Invalid status request.');
    res.json(await rpc(createRequestClient(req.auth), 'plannix_schedule_request_status', { target_year: req.query.academicYearId, request_id: req.params.id }));
  }));
  app.get('/api/planner/workspace', requireAuth, route(async (req, res) => {
    scope(req.query);
    if (!keys(req.query, ['academicYearId'])) throw fail(400, 'Invalid workspace request.');
    res.json(await rpc(createRequestClient(req.auth), 'plannix_schedule_workspace', { target_year: req.query.academicYearId }));
  }));
  app.get('/api/planner/conflicts', requireAuth, route(async (req, res) => {
    const q = req.query; scope(q);
    if (!keys(q, ['academicYearId', 'timelineId', 'effectiveFrom']) || !uuid(q.timelineId) || !/^\d{4}-\d{2}-\d{2}$/.test(q.effectiveFrom || '')) throw fail(400, 'Invalid conflict request.');
    res.json(await rpc(createRequestClient(req.auth), 'plannix_schedule_conflicts', { target_year: q.academicYearId, target_timeline: q.timelineId, effective: q.effectiveFrom }));
  }));
  app.get('/api/planner/week', requireAuth, route(async (req, res) => {
    const q = req.query; scope(q);
    if (!keys(q, ['academicYearId', 'weekStartDate', 'timelineId']) || (q.timelineId != null && !uuid(q.timelineId)) || !/^\d{4}-\d{2}-\d{2}$/.test(q.weekStartDate || '')) throw fail(400, 'Invalid week request.');
    res.json(await rpc(createRequestClient(req.auth), 'plannix_read_schedule_week', { target_year: q.academicYearId, target_monday: q.weekStartDate, target_timeline: q.timelineId ?? null }));
  }));
}
