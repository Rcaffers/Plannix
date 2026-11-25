// Real disposable SQL and shipped HTTP/security middleware. Auth provider and cookie repository
// are synthetic; this is not a real GoTrue/email journey (the P4 release test covers that).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { registerLessonEditRoutes } from './lesson-edit-routes.js';
import { registerScheduleRoutes, scheduleError } from './schedule-routes.js';
import { createRequireSupabaseAuth } from '../middleware/requireSupabaseAuth.js';
import { createRequireServerSession } from '../auth/requireServerSession.js';
import { createSessionRequestSecurity } from '../auth/sessionRequestSecurity.js';
import { errorHandler } from '../middleware/errorHandler.js';
const container = process.env.PLANNIX_P2_TEST_CONTAINER;
test('Part 2 lesson HTTP and durable recovery against isolated database, both authentication paths', { skip: !container }, async t => {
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
    plannix_preview_schedule: ['target_year:uuid', 'target_timeline:uuid', 'preview_id:uuid', 'action:text', 'expected_revision:bigint', 'expected_selection_revision:bigint', 'candidate:jsonb'],
    plannix_commit_schedule: ['target_year:uuid', 'preview_id:uuid', 'request_id:uuid', 'candidate_hash:text'],
    plannix_schedule_request_status: ['target_year:uuid', 'request_id:uuid'],
    plannix_read_schedule_week: ['target_year:uuid', 'target_monday:date', 'target_timeline:uuid'],
    plannix_preview_lesson_edit:['target_year:uuid','target_timeline:uuid','preview_id:uuid','command:jsonb'],
    plannix_commit_lesson_edit:['target_year:uuid','preview_id:uuid','request_id:uuid','candidate_hash:text'],
    plannix_read_lesson_week:['target_year:uuid','target_monday:date','target_timeline:uuid'],
    plannix_lesson_destination_periods:['target_year:uuid','target_timeline:uuid','target_date:date'],
  };
  for (const mode of ['bearer', 'server']) await t.test(mode, async () => {
    let calls = 0, writeCalls = 0, failStatus = false, rollbackCommit = false, dropReply = false;
    const client = auth => ({ async rpc(name, input) {
      calls++;
      if (['plannix_prepare_schedule','plannix_commit_schedule','plannix_commit_lesson_edit'].includes(name)) writeCalls++;
      assert.ok(signatures[name]);
      if (failStatus && name === 'plannix_schedule_request_status') return { error: { code: typeof failStatus === 'string' ? failStatus : 'XX000' } };
      const args = signatures[name].map(x => { const [key, type] = x.split(':'); return lit(input[key]) + '::' + type; });
      const sql = `begin;set local request.jwt.claim.sub=${lit(auth.userId)};set local role authenticated;select public.${name}(${args.join(',')});${rollbackCommit && ['plannix_commit_schedule','plannix_commit_lesson_edit'].includes(name) ? 'rollback' : 'commit'};`;
      const r = spawnSync('docker', ['exec', '-i', container, 'psql', '-X', '-qAt', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose'], { input: sql, encoding: 'utf8' });
      if (r.status !== 0) return { error: { code: r.stderr.match(/ERROR:\s+([A-Z0-9]{5})/)?.[1], message: r.stderr.match(/ERROR:\s+[A-Z0-9]{5}:\s*([^\n]+)/)?.[1] } };
      if (dropReply && ['plannix_commit_schedule','plannix_commit_lesson_edit'].includes(name)) throw new TypeError('Synthetic committed response lost');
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
    registerScheduleRoutes({ app, requireAuth: guard, createRequestClient: client });registerLessonEditRoutes({app,requireAuth:guard,createRequestClient:client});app.use(errorHandler);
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
      let r=await request('/api/planner/prepare',{academicYearId:year,requestId:randomUUID()});assert.equal(r.status,200);const tid=(await r.json()).timelineId;
      const day=new Date();while(day.getUTCDay()!==1)day.setUTCDate(day.getUTCDate()+1);day.setUTCDate(day.getUTCDate()+7);const monday=day.toISOString().slice(0,10);
      const p1=randomUUID(),p2=randomUUID(),classId='41000000-0000-4000-8000-000000000003';
      r=await request('/api/planner/preview',{academicYearId:year,timelineId:tid,previewId:randomUUID(),action:'publish',expectedRevision:0,expectedSelectionRevision:null,candidate:{effectiveFrom:monday,anchorMonday:monday,cadence:1,periods:[{id:p1,label:'Synthetic P1',order:0,startTime:'09:00',endTime:'10:00'},{id:p2,label:'Synthetic P2',order:1,startTime:'10:00',endTime:'11:00'}],lines:[{seriesId:randomUUID(),classId,week:0,day:0,periodId:p1,roomId:null},{seriesId:randomUUID(),classId,week:0,day:1,periodId:p1,roomId:null}],closures:[]}});
      assert.equal(r.status,200);let p=await r.json();r=await request('/api/planner/commit',{academicYearId:year,previewId:p.previewId,candidateHash:p.candidateHash,requestId:randomUUID()});assert.equal(r.status,200);
      const weekPath=`/api/planner/lessons/week?academicYearId=${year}&timelineId=${tid}&weekStartDate=${monday}`;
      const read=async()=>{const r=await request(weekPath);assert.equal(r.status,200);return r.json();};
      const command=(doc,lesson,action,extra={})=>({action,occurrenceId:lesson.id,expected:lesson.expected,expectedTimelineRevision:doc.revision,expectedSelectionRevision:doc.selectionRevision,...extra});
      const preview=async command=>{const r=await request('/api/planner/lessons/preview',{academicYearId:year,timelineId:tid,previewId:randomUUID(),command});assert.equal(r.status,200);return r.json();};
      const save=async command=>{const p=await preview(command);const r=await request('/api/planner/lessons/commit',{academicYearId:year,previewId:p.previewId,requestId:randomUUID(),candidateHash:p.candidateHash});assert.equal(r.status,200);return r.json();};
      let doc=await read(),first=doc.lessons[0],second=doc.lessons[1];const originalIds=doc.lessons.map(x=>[x.id,x.date,x.periodId,x.roomId]);
      const resource=randomUUID();p=await preview(command(doc,first,'content',{resources:[{op:'add',id:resource,url:'https://example.test/http-resource',label:'Synthetic URL',order:0}]}));
      let body={academicYearId:year,previewId:p.previewId,requestId:randomUUID(),candidateHash:p.candidateHash};rollbackCommit=true;
      r=await request('/api/planner/lessons/commit',body);assert.equal(r.status,503);rollbackCommit=false;
      r=await request(`/api/planner/requests/${body.requestId}?academicYearId=${year}`);assert.equal((await r.json()).state,'not_confirmed');assert.equal((await read()).lessons[0].resources.length,0);
      body={...body,requestId:randomUUID()};const before=writeCalls;dropReply=true;r=await request('/api/planner/lessons/commit',body);assert.equal(r.status,503);dropReply=false;
      r=await request(`/api/planner/requests/${body.requestId}?academicYearId=${year}`);assert.equal(r.status,200);const confirmed=await r.json();assert.equal(confirmed.state,'committed');assert.equal(writeCalls,before+1);
      doc=await read();first=doc.lessons[0];assert.equal(first.planExists,false);assert.equal(first.resources.length,1);
      p=await preview(command(doc,first,'content',{plan:{title:'Synthetic HTTP plan',notes:'https://example.test/inline-notes'}}));body={academicYearId:year,previewId:p.previewId,requestId:randomUUID(),candidateHash:p.candidateHash};
      failStatus='42501';r=await request('/api/planner/lessons/commit',body);assert.equal(r.status,503);failStatus=false;
      r=await request(`/api/planner/requests/${body.requestId}?academicYearId=${year}`);assert.equal((await r.json()).state,'committed');
      doc=await read();first=doc.lessons[0];assert.equal(first.resources[0].id,resource);
      // Resolve a lost BULK response through its original receipt; never push twice.
      p=await preview(command(doc,first,'push'));body={academicYearId:year,previewId:p.previewId,requestId:randomUUID(),candidateHash:p.candidateHash};
      const beforePush=writeCalls;dropReply=true;r=await request('/api/planner/lessons/commit',body);assert.equal(r.status,503);dropReply=false;
      r=await request(`/api/planner/requests/${body.requestId}?academicYearId=${year}`);assert.equal(r.status,200);const pushed=await r.json();assert.equal(pushed.state,'committed');assert.equal(pushed.result.kind,'push');assert.equal(writeCalls,beforePush+1);
      doc=await read();assert.equal(doc.lessons[0].title,'');assert.equal(doc.lessons[1].title,'Synthetic HTTP plan');assert.equal(doc.lessons[1].notes,'https://example.test/inline-notes');assert.notEqual(doc.lessons[1].resources[0].id,resource);
      assert.deepEqual(doc.lessons.map(x=>[x.id,x.date,x.periodId,x.roomId]),originalIds);
      await save(command(doc,doc.lessons[0],'pull'));doc=await read();assert.equal(doc.lessons[0].title,'Synthetic HTTP plan');assert.equal(doc.lessons[1].title,'');
      const resourcesBeforeMove=doc.lessons[0].resources;
      r=await request(`/api/planner/lessons/periods?academicYearId=${year}&timelineId=${tid}&date=${monday}`);assert.equal(r.status,200);const periods=await r.json();assert.equal(periods.periods.length,2);
      await save(command(doc,doc.lessons[0],'move',{date:monday,periodVersionId:periods.versionId,periodId:p2}));doc=await read();first=doc.lessons.find(x=>x.id===first.id);second=doc.lessons.find(x=>x.id===second.id);assert.equal(first.periodId,p2);assert.deepEqual(first.resources,resourcesBeforeMove);
      await save(command(doc,first,'swap',{otherId:second.id,otherExpected:second.expected}));doc=await read();first=doc.lessons.find(x=>x.id===first.id);assert.deepEqual(first.resources,resourcesBeforeMove);assert.equal(first.title,'Synthetic HTTP plan');
      await save(command(doc,first,'cancel'));doc=await read();first=doc.lessons.find(x=>x.id===first.id);assert.equal(first.cancelled,true);assert.equal(first.title,'Synthetic HTTP plan');assert.deepEqual(first.resources,resourcesBeforeMove);
      r=await request('/api/planner/lessons/preview',{academicYearId:year,timelineId:tid,previewId:randomUUID(),command:command(doc,first,'push')});assert.equal(r.status,422);
      r=await request('/api/planner/lessons/preview',{academicYearId:'21000000-0000-4000-8000-000000000001',timelineId:tid,previewId:randomUUID(),command:command(doc,first,'content',{plan:null})});assert.equal(r.status,403);
    } finally {await new Promise(r=>server.close(r));}
  });
});
