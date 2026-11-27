// Real disposable SQL and shipped HTTP/security middleware. Auth provider and cookie repository
// are synthetic; this is not a real GoTrue/email journey (the P4 release test covers that).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { registerLessonEditRoutes } from './lesson-edit-routes.js';
import { registerScheduleDraftRoutes } from './schedule-draft-routes.js';
import { registerScheduleRoutes, scheduleError } from './schedule-routes.js';
import { createRequireSupabaseAuth } from '../middleware/requireSupabaseAuth.js';
import { createRequireServerSession } from '../auth/requireServerSession.js';
import { createSessionRequestSecurity } from '../auth/sessionRequestSecurity.js';
import { errorHandler } from '../middleware/errorHandler.js';
const container = process.env.PLANNIX_P2_TEST_CONTAINER;
test('P3.4 dated content and individual actions, rollback and recovery HTTP contracts against isolated database, both authentication paths', { skip: !container }, async t => {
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
    plannix_lesson_destination_periods:['target_year:uuid','target_timeline:uuid','target_date:date'],
    plannix_read_lesson_week:['target_year:uuid','target_monday:date','target_timeline:uuid'],
    plannix_preview_lesson_edit:['target_year:uuid','target_timeline:uuid','preview_id:uuid','command:jsonb'],
    plannix_commit_lesson_edit:['target_year:uuid','preview_id:uuid','request_id:uuid','candidate_hash:text'],
    plannix_prepare_schedule: ['target_year:uuid', 'request_id:uuid'],
    plannix_save_schedule_draft:['target_year:uuid','target_timeline:uuid','draft_id:uuid','expected_revision:bigint','request_id:uuid','document:jsonb'],
    plannix_read_schedule_draft:['target_year:uuid','draft_id:uuid'],
    plannix_preview_schedule: ['target_year:uuid', 'target_timeline:uuid', 'preview_id:uuid', 'action:text', 'expected_revision:bigint', 'expected_selection_revision:bigint', 'candidate:jsonb'],
    plannix_commit_schedule: ['target_year:uuid', 'preview_id:uuid', 'request_id:uuid', 'candidate_hash:text'],
    plannix_schedule_request_status: ['target_year:uuid', 'request_id:uuid'],
    plannix_read_schedule_week: ['target_year:uuid', 'target_monday:date', 'target_timeline:uuid'],
  };
  for (const mode of ['bearer', 'server']) await t.test(mode, async () => {
    let calls = 0, writeCalls = 0, failStatus = false, rollbackCommit = false, dropReply = false, previewBusy = false, dropPreviewReply = false;
    const client = auth => ({ async rpc(name, input) {
      calls++;
      if (['plannix_prepare_schedule','plannix_commit_schedule','plannix_save_schedule_draft','plannix_commit_lesson_edit'].includes(name)) writeCalls++;
      assert.ok(signatures[name]);
      if (previewBusy && name === 'plannix_preview_schedule') return { error: { code: '55P03' } };
      if (failStatus && name === 'plannix_schedule_request_status') return { error: { code: typeof failStatus === 'string' ? failStatus : 'XX000' } };
      const args = signatures[name].map(x => { const [key, type] = x.split(':'); return lit(input[key]) + '::' + type; });
      const sql = `begin;set local request.jwt.claim.sub=${lit(auth.userId)};set local role authenticated;select public.${name}(${args.join(',')});${rollbackCommit && ['plannix_commit_schedule','plannix_save_schedule_draft','plannix_commit_lesson_edit'].includes(name) ? 'rollback' : 'commit'};`;
      const r = spawnSync('docker', ['exec', '-i', container, 'psql', '-X', '-qAt', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose'], { input: sql, encoding: 'utf8' });
      if (r.status !== 0) return { error: { code: r.stderr.match(/ERROR:\s+([A-Z0-9]{5})/)?.[1], message: r.stderr.match(/ERROR:\s+[A-Z0-9]{5}:\s*([^\n]+)/)?.[1] } };
      if (dropPreviewReply && name === 'plannix_preview_schedule') throw new TypeError('Synthetic preview response lost');
      if (dropReply && ['plannix_commit_schedule','plannix_save_schedule_draft','plannix_commit_lesson_edit'].includes(name)) throw new TypeError('Synthetic committed response lost');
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
    registerScheduleRoutes({ app, requireAuth: guard, createRequestClient: client });registerScheduleDraftRoutes({app,requireAuth:guard,createRequestClient:client});registerLessonEditRoutes({app,requireAuth:guard,createRequestClient:client});app.use(errorHandler);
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
      const draftId=randomUUID();const document={effectiveFrom:monday,anchorMonday:monday,cadence:1,classes:[{id:randomUUID(),name:'Synthetic reconciliation class'}],rooms:[],periods:[{id:randomUUID(),label:'P1',order:0,startTime:'09:00',endTime:'10:00'}],lines:[],closures:[{id:randomUUID(),start:inset,end:inset,label:'Saved school INSET',holidayType:'school',closureType:'closure'}]};
      document.lines=[{seriesId:randomUUID(),classId:document.classes[0].id,week:0,day:0,periodId:document.periods[0].id,roomId:null}];
      const firstSettings=spawnSync('docker',['exec','-i',container,'psql','-X','-qAt','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'],{input:`select start_date from public.plannix_academic_years where id=${lit(year)};`,encoding:'utf8'});assert.equal(firstSettings.status,0);
      document.effectiveFrom=firstSettings.stdout.trim();const firstAnchor=new Date(document.effectiveFrom+'T12:00:00Z');firstAnchor.setUTCDate(firstAnchor.getUTCDate()-((firstAnchor.getUTCDay()+6)%7));document.anchorMonday=firstAnchor.toISOString().slice(0,10);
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
      previewBusy=true;const beforeBusy=writeCalls;r=await request('/api/planner/preview',preview);assert.equal(r.status,503);const busy=await r.json();assert.match(busy.message,/Keep your draft and choices/);assert.doesNotMatch(busy.message,/Check request status/);assert.equal(writeCalls,beforeBusy);previewBusy=false;
      dropPreviewReply=true;r=await request('/api/planner/preview',preview);assert.equal(r.status,503);const uncertainPreview=await r.json();assert.match(uncertainPreview.message,/No publication was requested/);assert.doesNotMatch(uncertainPreview.message,/Check request status/);assert.equal(writeCalls,beforeBusy);dropPreviewReply=false;preview.previewId=randomUUID();
      r=await request('/api/planner/preview',preview);assert.equal(r.status,200);let p=await r.json();assert.equal(p.draftId,draftId);assert.equal(p.draftRevision,0);assert.equal(p.comparison.closures[0].new.holidayType,'school');
      failStatus='42501';r=await request('/api/planner/drafts/save',{...save,expectedRevision:0,requestId:randomUUID(),document:{...document,closures:[]}});assert.equal(r.status,503);failStatus=false;
      r=await request('/api/planner/commit',{academicYearId:year,previewId:p.previewId,candidateHash:p.candidateHash,requestId:randomUUID()});assert.equal(r.status,422);
      r=await request(`/api/planner/drafts/${draftId}?academicYearId=${year}`);read=await r.json();assert.equal(read.revision,1);assert.deepEqual(read.document.closures,[]);
      r=await request('/api/planner/preview',{...preview,previewId:randomUUID(),candidate:{draftId,draftRevision:1}});assert.equal(r.status,200);p=await r.json();assert.ok(p.comparison.savedClosureEdits.some(x=>x.revision===1&&x.changes.some(c=>c.old?.label==='Saved school INSET'&&c.new===null)));
      const commit={academicYearId:year,previewId:p.previewId,requestId:randomUUID(),candidateHash:p.candidateHash};
      const beforePublish=writeCalls;dropReply=true;r=await request('/api/planner/commit',commit);assert.equal(r.status,503);dropReply=false;
      r=await request(`/api/planner/requests/${commit.requestId}?academicYearId=${year}`);assert.equal(r.status,200);const published=await r.json();assert.equal(published.state,'committed');assert.equal(published.result.draftId,draftId);assert.equal(published.result.draftRevision,1);assert.equal(published.result.documentHash,p.documentHash);assert.equal(writeCalls,beforePublish+1);
      r=await request('/api/planner/commit',commit);assert.equal(r.status,200);assert.deepEqual(await r.json(),published.result);
      // The shipped content mutation uses a dated UUID and complete expected
      // tokens. Rollback and unknown outcome are exercised with real SQL.
      const readLessons=async()=>{const r=await request(`/api/planner/lessons/week?academicYearId=${year}&weekStartDate=${monday}&timelineId=${tid}`);assert.equal(r.status,200);return r.json();};
      let lessonWeek=await readLessons();const lesson=lessonWeek.lessons[0];assert.ok(lesson?.id);const linkId=randomUUID();
      const content={academicYearId:year,timelineId:tid,previewId:randomUUID(),command:{action:'content',occurrenceId:lesson.id,expected:lesson.expected,expectedTimelineRevision:lessonWeek.revision,expectedSelectionRevision:lessonWeek.selectionRevision,plan:{title:'HTTP dated title',notes:'HTTP dated notes'},resources:[{op:'add',id:linkId,url:'https://example.test/dated-http',label:'Dated link',order:0}]}};
      if(mode==='server'){const denied=await request('/api/planner/lessons/preview',content,{'X-Plannix-CSRF':'invalid'});assert.equal(denied.status,403);}
      r=await request('/api/planner/lessons/preview',content);assert.equal(r.status,200);const contentPreview=await r.json();
      const contentCommit={academicYearId:year,previewId:contentPreview.previewId,requestId:randomUUID(),candidateHash:contentPreview.candidateHash};
      rollbackCommit=true;r=await request('/api/planner/lessons/commit',contentCommit);assert.equal(r.status,503);rollbackCommit=false;
      assert.equal((await readLessons()).lessons[0].notes,'');
      const priorWrites=writeCalls;dropReply=true;r=await request('/api/planner/lessons/commit',contentCommit);assert.equal(r.status,503);dropReply=false;
      r=await request(`/api/planner/requests/${contentCommit.requestId}?academicYearId=${year}`);const contentReceipt=await r.json();assert.equal(contentReceipt.state,'committed');assert.equal(contentReceipt.result.action,'lesson_edit');assert.equal(writeCalls,priorWrites+1);
      lessonWeek=await readLessons();assert.equal(lessonWeek.lessons[0].id,lesson.id);assert.equal(lessonWeek.lessons[0].notes,'HTTP dated notes');assert.equal(lessonWeek.lessons[0].resources[0].id,linkId);
      r=await request('/api/planner/lessons/preview',{...content,previewId:randomUUID()});assert.equal(r.status,422);
      const planRevision=lessonWeek.lessons[0].planRevision;
      const resourcesOnly=async resources=>{const current=(await readLessons()).lessons[0];const r=await request('/api/planner/lessons/preview',{...content,previewId:randomUUID(),command:{action:'content',occurrenceId:current.id,expected:current.expected,expectedTimelineRevision:lessonWeek.revision,expectedSelectionRevision:lessonWeek.selectionRevision,resources}});assert.equal(r.status,200);const p=await r.json();const done=await request('/api/planner/lessons/commit',{academicYearId:year,previewId:p.previewId,requestId:randomUUID(),candidateHash:p.candidateHash});assert.equal(done.status,200);return readLessons();};
      lessonWeek=await resourcesOnly([{op:'update',id:linkId,expectedRevision:lessonWeek.lessons[0].resources[0].revision,label:'Updated independently'}]);assert.equal(lessonWeek.lessons[0].planRevision,planRevision);assert.equal(lessonWeek.lessons[0].resources[0].id,linkId);assert.equal(lessonWeek.lessons[0].notes,'HTTP dated notes');
      lessonWeek=await resourcesOnly([{op:'remove',id:linkId,expectedRevision:lessonWeek.lessons[0].resources[0].revision}]);assert.equal(lessonWeek.lessons[0].planRevision,planRevision);assert.deepEqual(lessonWeek.lessons[0].resources,[]);


      // Slice 2 uses the same preview/commit/status protocol in both auth modes.
      const plus=(date,days)=>{const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);};
      const readAt=async date=>{const r=await request(`/api/planner/lessons/week?academicYearId=${year}&weekStartDate=${date}&timelineId=${tid}`);assert.equal(r.status,200);return r.json();};
      const previewAction=async(w,l,action,fields={})=>request('/api/planner/lessons/preview',{academicYearId:year,timelineId:tid,previewId:randomUUID(),command:{action,occurrenceId:l.id,expected:l.expected,expectedTimelineRevision:w.revision,expectedSelectionRevision:w.selectionRevision,...fields}});
      const commitAction=async p=>{const r=await request('/api/planner/lessons/commit',{academicYearId:year,previewId:p.previewId,requestId:randomUUID(),candidateHash:p.candidateHash});assert.equal(r.status,200);return r.json();};
      const transferLink=randomUUID();lessonWeek=await readLessons();r=await previewAction(lessonWeek,lessonWeek.lessons[0],'content',{resources:[{op:'add',id:transferLink,url:'https://example.test/transfer',label:'Transferred link',order:9}]});assert.equal(r.status,200);await commitAction(await r.json());
      const original=(await readLessons()).lessons[0],nextMonday=plus(monday,7);
      lessonWeek=await readLessons();r=await previewAction(lessonWeek,lessonWeek.lessons[0],'push');assert.equal(r.status,200);p=await r.json();assert.equal(p.affectedOccurrences.length,2);
      const bulk={academicYearId:year,previewId:p.previewId,requestId:randomUUID(),candidateHash:p.candidateHash};
      rollbackCommit=true;r=await request('/api/planner/lessons/commit',bulk);assert.equal(r.status,503);rollbackCommit=false;assert.deepEqual((await readLessons()).lessons[0],original);
      r=await request('/api/planner/lessons/commit',bulk);assert.equal(r.status,200);let next=(await readAt(nextMonday)).lessons[0];assert.equal(next.notes,original.notes);assert.equal(next.resources[0].url,original.resources[0].url);assert.notEqual(next.resources[0].id,original.resources[0].id);assert.equal(next.date,nextMonday);assert.equal(next.roomId,original.roomId);
      lessonWeek=await readLessons();assert.equal(lessonWeek.lessons[0].notes,'');r=await previewAction(lessonWeek,lessonWeek.lessons[0],'pull');assert.equal(r.status,200);await commitAction(await r.json());lessonWeek=await readLessons();assert.equal(lessonWeek.lessons[0].notes,original.notes);assert.equal(lessonWeek.lessons[0].resources[0].url,original.resources[0].url);assert.equal((await readAt(nextMonday)).lessons[0].notes,'');
      const kept=lessonWeek.lessons[0];next=(await readAt(nextMonday)).lessons[0];
      r=await previewAction(lessonWeek,kept,'move',{date:nextMonday,periodVersionId:next.periodVersionId,periodId:next.periodId});assert.equal(r.status,422);assert.match((await r.json()).message,/occupied/);
      r=await previewAction(lessonWeek,kept,'swap',{otherId:next.id,otherExpected:next.expected});assert.equal(r.status,200);await commitAction(await r.json());let shifted=(await readAt(nextMonday)).lessons.find(l=>l.id===kept.id);assert.equal(shifted.notes,kept.notes);assert.deepEqual(shifted.resources,kept.resources);assert.equal(shifted.date,nextMonday);
      const left=(await readLessons()).lessons.find(l=>l.id===next.id);r=await previewAction(await readAt(nextMonday),shifted,'swap',{otherId:left.id,otherExpected:left.expected});assert.equal(r.status,200);await commitAction(await r.json());
      const targetDate=plus(monday,1);r=await request(`/api/planner/lessons/periods?academicYearId=${year}&timelineId=${tid}&date=${targetDate}`);assert.equal(r.status,200);const periods=await r.json();assert.equal(periods.date,targetDate);assert.equal(periods.periods.length,1);
      lessonWeek=await readLessons();r=await previewAction(lessonWeek,lessonWeek.lessons.find(l=>l.id===kept.id),'move',{date:targetDate,periodVersionId:periods.versionId,periodId:periods.periods[0].id});assert.equal(r.status,200);p=await r.json();
      const staleMove={academicYearId:year,previewId:p.previewId,requestId:randomUUID(),candidateHash:p.candidateHash};
      const live=lessonWeek.lessons.find(l=>l.id===kept.id);r=await previewAction(lessonWeek,live,'content',{plan:{title:live.title,notes:live.notes+' intervening edit'}});assert.equal(r.status,200);await commitAction(await r.json());r=await request('/api/planner/lessons/commit',staleMove);assert.equal(r.status,422);assert.equal((await readLessons()).lessons.find(l=>l.id===kept.id).date,monday);
      lessonWeek=await readLessons();r=await previewAction(lessonWeek,lessonWeek.lessons.find(l=>l.id===kept.id),'move',{date:targetDate,periodVersionId:periods.versionId,periodId:periods.periods[0].id});assert.equal(r.status,200);await commitAction(await r.json());shifted=(await readLessons()).lessons.find(l=>l.id===kept.id);assert.equal(shifted.date,targetDate);assert.equal(shifted.notes,kept.notes+' intervening edit');assert.deepEqual(shifted.resources,kept.resources);
      r=await previewAction(await readLessons(),shifted,'cancel');assert.equal(r.status,200);p=await r.json();const cancelRequest={academicYearId:year,previewId:p.previewId,requestId:randomUUID(),candidateHash:p.candidateHash};const beforeCancel=writeCalls;dropReply=true;r=await request('/api/planner/lessons/commit',cancelRequest);assert.equal(r.status,503);dropReply=false;r=await request(`/api/planner/requests/${cancelRequest.requestId}?academicYearId=${year}`);assert.equal((await r.json()).state,'committed');assert.equal(writeCalls,beforeCancel+1);const cancelled=(await readLessons()).lessons.find(l=>l.id===kept.id);assert.equal(cancelled.cancelled,true);assert.deepEqual(cancelled.resources,shifted.resources);assert.equal(cancelled.notes,shifted.notes);

      r=await request('/api/planner/lessons/week?academicYearId=21000000-0000-4000-8000-000000000001&weekStartDate='+monday+'&timelineId='+tid);assert.equal(r.status,403);
      // Reconcile real synthetic planning and URL data through the shipped route.
      const nextDay=new Date(monday+'T00:00:00Z');nextDay.setUTCDate(nextDay.getUTCDate()+16);const boundary=nextDay.toISOString().slice(0,10);
      const sqlFixture=sql=>{const x=spawnSync('docker',['exec','-i',container,'psql','-X','-qAt','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'],{input:sql,encoding:'utf8'});assert.equal(x.status,0,x.stderr);return x.stdout.trim();};
      const oid=sqlFixture(`select id from public.plannix_lesson_occurrences where timeline_id=${lit(tid)} and base_date>=${lit(boundary)}::date order by base_date,id limit 1;`);
      assert.ok(oid);const resourceId=randomUUID();
      sqlFixture(`begin;insert into public.plannix_lesson_plans(occurrence_id,timeline_id,organisation_id,title,notes) select id,timeline_id,organisation_id,'Synthetic future plan','https://example.test/notes' from public.plannix_lesson_occurrences where id=${lit(oid)};insert into public.plannix_lesson_resources(id,occurrence_id,timeline_id,organisation_id,url) select ${lit(resourceId)}::uuid,id,timeline_id,organisation_id,'https://example.test/retained' from public.plannix_lesson_occurrences where id=${lit(oid)};commit;`);
      r=await request('/api/planner/drafts/save',{...save,expectedRevision:1,requestId:randomUUID(),document:{...document,effectiveFrom:boundary,lines:[],closures:[]}});assert.equal(r.status,200);
      const later={...preview,previewId:randomUUID(),expectedRevision:1,candidate:{draftId,draftRevision:2}};
      r=await request('/api/planner/preview',later);assert.equal(r.status,200);const pending=await r.json();assert.equal(pending.publishable,false);assert.equal(pending.reconciliation.pendingDecisions,1);
      r=await request('/api/planner/commit',{academicYearId:year,previewId:pending.previewId,requestId:randomUUID(),candidateHash:pending.candidateHash});assert.equal(r.status,422);assert.match((await r.json()).message,/Retain removed planning/);
      r=await request('/api/planner/preview',{...later,previewId:randomUUID(),candidate:{...later.candidate,decisions:[{occurrenceId:oid,choice:'retain_cancelled'}]}});assert.equal(r.status,200);const reviewed=await r.json();assert.equal(reviewed.publishable,true);assert.notEqual(reviewed.candidateHash,pending.candidateHash);
      const retainedCommit={academicYearId:year,previewId:reviewed.previewId,requestId:randomUUID(),candidateHash:reviewed.candidateHash};
      const beforeRetain=writeCalls;dropReply=true;r=await request('/api/planner/commit',retainedCommit);assert.equal(r.status,503);dropReply=false;
      r=await request(`/api/planner/requests/${retainedCommit.requestId}?academicYearId=${year}`);assert.equal(r.status,200);const retained=await r.json();assert.equal(retained.state,'committed');assert.equal(writeCalls,beforeRetain+1);
      assert.equal(sqlFixture(`select count(*) from public.plannix_lesson_occurrences o join public.plannix_lesson_exceptions x on x.occurrence_id=o.id join public.plannix_lesson_plans p on p.occurrence_id=o.id join public.plannix_lesson_resources r on r.occurrence_id=o.id where o.id=${lit(oid)} and x.cancelled and not o.superseded and p.title='Synthetic future plan' and r.id=${lit(resourceId)} and not r.removed;`),'1');
      r=await request('/api/planner/commit',retainedCommit);assert.equal(r.status,200);assert.deepEqual(await r.json(),retained.result);
      r=await request('/api/planner/week?academicYearId='+year+'&weekStartDate='+monday);assert.equal((await r.json()).state,'not_activated');
      r=await request(`/api/planner/drafts/${draftId}?academicYearId=21000000-0000-4000-8000-000000000001`);assert.equal(r.status,403);
    } finally { await new Promise(r => server.close(r)); }
  });
});
