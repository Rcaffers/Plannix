// Real disposable SQL and shipped HTTP/security middleware. Auth provider and cookie repository
// are synthetic; this is not a real GoTrue/email journey (the P4 release test covers that).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { registerScheduleDraftRoutes } from './schedule-draft-routes.js';
import { registerScheduleRoutes, scheduleError } from './schedule-routes.js';
import { createRequireSupabaseAuth } from '../middleware/requireSupabaseAuth.js';
import { createRequireServerSession } from '../auth/requireServerSession.js';
import { createSessionRequestSecurity } from '../auth/sessionRequestSecurity.js';
import { errorHandler } from '../middleware/errorHandler.js';
const container = process.env.PLANNIX_P2_TEST_CONTAINER;
test('P3 saved-draft HTTP contracts against isolated database, both authentication paths', { skip: !container }, async t => {
  const inspected = spawnSync('docker', ['inspect', container], { encoding: 'utf8' });
  assert.equal(inspected.status, 0);
  const c = JSON.parse(inspected.stdout)[0];
  assert.equal(c.Config.Labels['plannix.timetable.p1'], 'true');
  assert.equal(c.HostConfig.NetworkMode, 'none');
  assert.ok(!c.HostConfig.PortBindings || !Object.keys(c.HostConfig.PortBindings).length);
  const owner = n => `01000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const year = '21000000-0000-4000-8000-000000000002';
  const lit = v => v === null ? 'null' : `'${String(typeof v === 'object' ? JSON.stringify(v) : v).replaceAll("'", "''")}'`;
  const signatures = {
    plannix_prepare_schedule: ['target_year:uuid', 'request_id:uuid'],
    plannix_save_schedule_draft:['target_year:uuid','target_timeline:uuid','draft_id:uuid','expected_revision:bigint','request_id:uuid','document:jsonb'],
    plannix_read_schedule_draft:['target_year:uuid','draft_id:uuid'],
    plannix_preview_schedule: ['target_year:uuid', 'target_timeline:uuid', 'preview_id:uuid', 'action:text', 'expected_revision:bigint', 'expected_selection_revision:bigint', 'candidate:jsonb'],
    plannix_commit_schedule: ['target_year:uuid', 'preview_id:uuid', 'request_id:uuid', 'candidate_hash:text'],
    plannix_schedule_request_status: ['target_year:uuid', 'request_id:uuid'],
    plannix_read_schedule_week: ['target_year:uuid', 'target_monday:date', 'target_timeline:uuid'],
  };
  for (const mode of ['bearer', 'server']) await t.test(mode, async () => {
    let calls = 0, writeCalls = 0, failStatus = false, rollbackCommit = false, dropReply = false;
    const client = auth => ({ async rpc(name, input) {
      calls++;
      if (['plannix_prepare_schedule','plannix_commit_schedule','plannix_save_schedule_draft'].includes(name)) writeCalls++;
      assert.ok(signatures[name]);
      if (failStatus && name === 'plannix_schedule_request_status') return { error: { code: typeof failStatus === 'string' ? failStatus : 'XX000' } };
      const args = signatures[name].map(x => { const [key, type] = x.split(':'); return lit(input[key]) + '::' + type; });
      const sql = `begin;set local request.jwt.claim.sub=${lit(auth.userId)};set local role authenticated;select public.${name}(${args.join(',')});${rollbackCommit && ['plannix_commit_schedule','plannix_save_schedule_draft'].includes(name) ? 'rollback' : 'commit'};`;
      const r = spawnSync('docker', ['exec', '-i', container, 'psql', '-X', '-qAt', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose'], { input: sql, encoding: 'utf8' });
      if (r.status !== 0) return { error: { code: r.stderr.match(/ERROR:\s+([A-Z0-9]{5})/)?.[1], message: r.stderr.match(/ERROR:\s+[A-Z0-9]{5}:\s*([^\n]+)/)?.[1] } };
      if (dropReply && ['plannix_commit_schedule','plannix_save_schedule_draft'].includes(name)) throw new TypeError('Synthetic committed response lost');
      return { data: JSON.parse(r.stdout.trim().split('\n').at(-1)), error: null };
    } });
    let cookieGuard;
    const bearer = createRequireSupabaseAuth({ getClient: () => ({ auth: { getUser: async token => ({ data: { user: { id: owner(Number(token)), email_confirmed_at: '2026-01-01' } }, error: null }) } }) });
    const guard = (req, res, next) => mode === 'bearer' ? bearer(req, res, next) : cookieGuard(req, res, e => {
      if (e) return next(e);
      req.auth = { userId: req.serverSession.userId, accessToken: req.serverSession.accessToken };
      next();
    });
    const app = express();app.use(express.json({ limit: '100kb' }));
    registerScheduleRoutes({ app, requireAuth: guard, createRequestClient: client });registerScheduleDraftRoutes({app,requireAuth:guard,createRequestClient:client});app.use(errorHandler);
    const server = app.listen(0, '127.0.0.1');await new Promise(r => server.once('listening', r));
    try {
      const origin = `http://127.0.0.1:${server.address().port}`, csrfKey = Buffer.alloc(32, 7);
      const cookie = `__Host-plannix-b-1=${'a'.repeat(43)}; __Host-plannix-s-12=${'b'.repeat(43)}`;
      const security = createSessionRequestSecurity({ origin, csrfKey });
      cookieGuard = createRequireServerSession({ origin, csrfKey, repository: { async resolveForApplication(header) {
        if (header !== cookie) return { state: 'invalid' };
        return { state: 'current', header, sessionName: '__Host-plannix-s-12', ownerId: owner(5), sessionId: 'synthetic-session', tokenVersion: 1, accessToken: '5' };
      } }, identity: { async validateAccess({ accessToken, expectedUserId }) { assert.equal(accessToken, '5');assert.equal(expectedUserId, owner(5)); } } });
      const headers = mode === 'bearer' ? { Authorization: 'Bearer 5' } : { Cookie: cookie, Origin: origin, 'X-Plannix-Expected-Session': '__Host-plannix-s-12', 'X-Plannix-CSRF': security.csrfFor(cookie) };
      const request = (path, body, extra = {}) => fetch(origin + path, { method: body ? 'POST' : 'GET', headers: { ...headers, 'Content-Type': 'application/json', ...extra }, ...(body ? { body: JSON.stringify(body) } : {}) });
      if (mode === 'server') for (const extra of [{ Origin: 'https://wrong.invalid' }, { 'X-Plannix-CSRF': 'invalid' }, { 'X-Plannix-Expected-Session': '__Host-plannix-s-99' }]) {
        const before = calls;
        const r = await request('/api/planner/prepare', { academicYearId: year, requestId: randomUUID() }, extra);
        assert.equal(r.status, extra['X-Plannix-Expected-Session'] ? 409 : 403);assert.equal(calls, before);
      }
      const prep=await request('/api/planner/prepare',{academicYearId:year,requestId:randomUUID()});assert.equal(prep.status,200);const tid=(await prep.json()).timelineId;
      const d=new Date();while(d.getUTCDay()!==1)d.setUTCDate(d.getUTCDate()+1);d.setUTCDate(d.getUTCDate()+7);const monday=d.toISOString().slice(0,10);const day=new Date(d);day.setUTCDate(day.getUTCDate()+1);const inset=day.toISOString().slice(0,10);
      const draftId=randomUUID();const document={effectiveFrom:monday,anchorMonday:monday,cadence:1,classes:[],rooms:[],periods:[{id:randomUUID(),label:'P1',order:0,startTime:'09:00',endTime:'10:00'}],lines:[],closures:[{id:randomUUID(),start:inset,end:inset,label:'Saved school INSET',holidayType:'school',closureType:'closure'}]};
      const save={academicYearId:year,timelineId:tid,draftId,expectedRevision:null,requestId:randomUUID(),document};
      if(mode==='server'){const r=await request('/api/planner/drafts/save',save,{'X-Plannix-CSRF':'invalid'});assert.equal(r.status,403);}
      const beforeSave=writeCalls;dropReply=true;let r=await request('/api/planner/drafts/save',save);assert.equal(r.status,503);dropReply=false;
      r=await request(`/api/planner/requests/${save.requestId}?academicYearId=${year}`);assert.equal(r.status,200);const confirmed=await r.json();assert.equal(confirmed.state,'committed');assert.equal(confirmed.result.action,'draft_save');assert.equal(writeCalls,beforeSave+1);
      r=await request(`/api/planner/drafts/${draftId}?academicYearId=${year}`);assert.equal(r.status,200);let read=await r.json();assert.deepEqual(read.document,document);assert.equal(read.revision,0);
      r=await request('/api/planner/drafts/save',save);assert.equal(r.status,200);assert.deepEqual(await r.json(),confirmed.result);
      r=await request('/api/planner/drafts/save',{...save,document:{...document,closures:[]}});assert.equal(r.status,422);
      r=await request('/api/planner/drafts/save',{...save,requestId:randomUUID()});assert.equal(r.status,422);
      const preview={academicYearId:year,timelineId:tid,previewId:randomUUID(),action:'publish',expectedRevision:0,expectedSelectionRevision:null,candidate:{draftId,draftRevision:0}};
      r=await request('/api/planner/preview',{...preview,candidate:{...preview.candidate,closures:[]}});assert.equal(r.status,400);
      r=await request('/api/planner/preview',{...preview,candidate:{...document}});assert.equal(r.status,400);
      r=await request('/api/planner/preview',preview);assert.equal(r.status,200);let p=await r.json();assert.equal(p.draftId,draftId);assert.equal(p.draftRevision,0);assert.equal(p.comparison.closures[0].new.holidayType,'school');
      failStatus='42501';r=await request('/api/planner/drafts/save',{...save,expectedRevision:0,requestId:randomUUID(),document:{...document,closures:[]}});assert.equal(r.status,503);failStatus=false;
      r=await request('/api/planner/commit',{academicYearId:year,previewId:p.previewId,candidateHash:p.candidateHash,requestId:randomUUID()});assert.equal(r.status,422);
      r=await request(`/api/planner/drafts/${draftId}?academicYearId=${year}`);read=await r.json();assert.equal(read.revision,1);assert.deepEqual(read.document.closures,[]);
      r=await request('/api/planner/preview',{...preview,previewId:randomUUID(),candidate:{draftId,draftRevision:1}});assert.equal(r.status,200);p=await r.json();assert.ok(p.comparison.savedClosureEdits.some(x=>x.revision===1&&x.changes.some(c=>c.old?.label==='Saved school INSET'&&c.new===null)));
      const commit={academicYearId:year,previewId:p.previewId,requestId:randomUUID(),candidateHash:p.candidateHash};
      const beforePublish=writeCalls;dropReply=true;r=await request('/api/planner/commit',commit);assert.equal(r.status,503);dropReply=false;
      r=await request(`/api/planner/requests/${commit.requestId}?academicYearId=${year}`);assert.equal(r.status,200);const published=await r.json();assert.equal(published.state,'committed');assert.equal(published.result.draftId,draftId);assert.equal(published.result.draftRevision,1);assert.equal(published.result.documentHash,p.documentHash);assert.equal(writeCalls,beforePublish+1);
      r=await request('/api/planner/commit',commit);assert.equal(r.status,200);assert.deepEqual(await r.json(),published.result);
      r=await request('/api/planner/week?academicYearId='+year+'&weekStartDate='+monday);assert.equal((await r.json()).state,'not_activated');
      r=await request(`/api/planner/drafts/${draftId}?academicYearId=21000000-0000-4000-8000-000000000001`);assert.equal(r.status,403);
    } finally { await new Promise(r => server.close(r)); }
  });
});
