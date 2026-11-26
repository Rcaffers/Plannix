import { isDeepStrictEqual } from 'node:util';
import { requireSupabaseAuth } from '../middleware/requireSupabaseAuth.js';
import { createRequestSupabaseClient } from '../supabase/client.js';
import { scheduleError } from './schedule-routes.js';
const uuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const object = (v, keys) => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).every(k => keys.includes(k));
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode, expose: true });
async function rpc(c, name, input) { const r = await c.rpc(name, input); if (r.error) throw scheduleError(r.error); return r.data; }
export function registerScheduleDraftRoutes({ app, requireAuth = requireSupabaseAuth, createRequestClient = createRequestSupabaseClient } = {}) {
  const handle = f => async (req, res, next) => { res.set('Cache-Control', 'no-store'); try { await f(req, res); } catch (e) { next(e?.expose ? e : scheduleError(e)); } };
  app.post('/api/planner/drafts/save', requireAuth, handle(async (req, res) => {
    const b = req.body;
    if (!object(b, ['academicYearId', 'timelineId', 'draftId', 'expectedRevision', 'requestId', 'document']) || !uuid(b.academicYearId) || !uuid(b.timelineId) || !uuid(b.draftId) || !uuid(b.requestId) || !Object.hasOwn(b, 'expectedRevision') || !(b.expectedRevision === null || (Number.isSafeInteger(b.expectedRevision) && b.expectedRevision >= 0)) || !object(b.document, ['effectiveFrom', 'cadence', 'anchorMonday', 'periods', 'lines', 'closures', 'classes', 'rooms', 'editor'])) throw fail(400, 'Invalid saved timetable draft contract.');
    const c = createRequestClient(req.auth);
    const r = await rpc(c, 'plannix_save_schedule_draft', { target_year: b.academicYearId, target_timeline: b.timelineId, draft_id: b.draftId, expected_revision: b.expectedRevision, request_id: b.requestId, document: b.document });
    let s; try { s = await rpc(c, 'plannix_schedule_request_status', { target_year: b.academicYearId, request_id: b.requestId }); } catch { throw fail(503, 'The draft outcome is unconfirmed. Check the original request status after restoring access.'); }
    if (r?.action !== 'draft_save' || r.requestId !== b.requestId || r.timelineId !== b.timelineId || r.draftId !== b.draftId || !Number.isSafeInteger(r.revision) || r.revision < 0 || s?.state !== 'committed' || !isDeepStrictEqual(s.result, r)) throw fail(503, 'The draft outcome is unconfirmed. Check the original request status before any further action.');
    res.json(r);
  }));
  app.get('/api/planner/drafts/:id', requireAuth, handle(async (req, res) => {
    if (!uuid(req.params.id) || !object(req.query, ['academicYearId']) || !uuid(req.query.academicYearId)) throw fail(400, 'Invalid draft scope.');
    const r = await rpc(createRequestClient(req.auth), 'plannix_read_schedule_draft', { target_year: req.query.academicYearId, draft_id: req.params.id });
    if (r?.draftId !== req.params.id || r.academicYearId !== req.query.academicYearId || !uuid(r.timelineId) || !Number.isSafeInteger(r.revision) || !r.document) throw fail(503, 'Complete saved draft data is unavailable.');
    res.json(r);
  }));
}
