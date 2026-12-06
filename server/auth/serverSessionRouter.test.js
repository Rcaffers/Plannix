import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request as httpRequest } from 'node:http';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { createServerSessionTestApp } from './serverSessionTestApp.js';
import { observeRecoveryResponse } from './serverSessionRouter.js';

const ownerA = 'dd000000-0000-4000-8000-000000000011';
const ownerB = 'dd000000-0000-4000-8000-000000000012';
const marker = `__Host-plannix-b-1=${'a'.repeat(43)}`;
const setMarker = `${marker}; Max-Age=2592000; Path=/; Secure; HttpOnly; SameSite=Lax`;
const flowId = 'a'.repeat(32);
const session = (number, kind='s') => `__Host-plannix-${kind}-${number}=${'b'.repeat(43)}`;
const user = id => ({ id, name:'Synthetic Teacher', email:'teacher@example.test' });
const tokens = id => ({ access_token:`synthetic-access-${id}`,refresh_token:`synthetic-refresh-${id}` });
const deferred = () => { let resolve; const promise = new Promise(done => { resolve=done; }); return {promise,resolve}; };

function fakeRepository() {
  let current = null; let version=1; let next=1; let latest=null; let refreshClaim=null;
  const callbacks = new Map();
  const transitions = new Map();
  const calls = [];
  return {
    calls,
    async issueBinding() { return {state:'issued',setCookie:setMarker}; },
    async resolve(header) {
      if (!header) return {state:'missing'};
      if (!header.includes(marker)) return {state:'invalid'};
      const supplied = header.split(';').map(item=>item.trim()).find(item=>item.startsWith('__Host-plannix-s-')
        || item.startsWith('__Host-plannix-r-'));
      return {state:'selected',header: supplied && supplied===current?.cookie ? `${marker}; ${supplied}`:marker,
        markerName:'__Host-plannix-b-1',sessionName:supplied && supplied===current?.cookie?current.cookie.split('=')[0]:null,
        cleanup:supplied && supplied!==current?.cookie?[supplied.split('=')[0]]:[]};
    },
    async begin(_header,kind) {
      if (latest && transitions.get(latest)?.state==='pending') transitions.get(latest).state='superseded';
      latest=randomUUID(); transitions.set(latest,{state:'pending',kind});
      calls.push(['begin',kind,latest]); return {state:'started',intentId:latest};
    },
    async settle(intent,outcome,details) {
      calls.push(['settle',intent,outcome]);
      const transition=transitions.get(intent);
      if (intent!==latest || transition?.state!=='pending') return {state:transition?.state||'invalid'};
      transition.state=outcome;
      if (outcome!=='created') { latest=null; return {state:outcome}; }
      next+=1; version=1;
      current={cookie:session(next,transition.kind==='recovery'?'r':'s'),
        ownerId:details.confirmedOwnerId,accessToken:details.accessToken,
        refreshToken:details.refreshToken};
      latest=null;
      return {state:'created',setCookie:`${current.cookie}; Path=/; Secure; HttpOnly; SameSite=Lax`};
    },
    async readTokens(header,kind) {
      if (!current || !header.includes(current.cookie)) return {state:'absent'};
      if ((kind==='recovery')!==current.cookie.includes('-r-')) return {state:'wrong-kind'};
      return {state:'current',ownerId:current.ownerId,accessToken:current.accessToken,
        refreshToken:current.refreshToken,tokenVersion:version};
    },
    async resolveForApplication(header) {
      const selected=await this.resolve(header);
      if (selected.state!=='selected' || !selected.sessionName) return selected;
      const tokens=await this.readTokens(selected.header,'ordinary');
      return tokens.state==='current'?{...selected,...tokens}:tokens;
    },
    async inspect(header,kind) {
      const found=await this.readTokens(header,kind);
      return found.state==='current'?{state:'current',tokenVersion:version,ownerId:found.ownerId}:found;
    },
    async reserveCallback(_header,{state,kind,intentId}) {
      if (intentId!==latest || transitions.get(intentId)?.state!=='pending') return {state:'invalid'};
      callbacks.set(state,{kind,intentId,initialCookie:current?.cookie||null,
        used:false,ready:false,cancelled:false}); return {state:'reserved'};
    },
    async attachCallback(_header,{state,flowId:flow,kind,verifier}) {
      const found=callbacks.get(state);
      if (!found || found.kind!==kind || found.cancelled || found.flow
        || found.intentId!==latest || transitions.get(found.intentId)?.state!=='pending') return {state:'invalid'};
      Object.assign(found,{flow,verifier}); return {state:'attached'};
    },
    async readyCallback(_header,{state,kind}) {
      const found=callbacks.get(state);
      if (!found || found.kind!==kind || found.cancelled || !found.flow
        || found.intentId!==latest || transitions.get(found.intentId)?.state!=='pending'
        || found.initialCookie!==(current?.cookie||null)) return {state:'invalid'};
      found.ready=true; return {state:'ready'};
    },
    async cancelCallback(_header,{state,kind}) {
      const found=callbacks.get(state);
      if (found?.kind===kind && !found.used) found.cancelled=true;
      return {state:'cancelled'};
    },
    async claimCallback(header,{state,flowId:flow,kind}) {
      const found=callbacks.get(state);
      if (!found || found.used || found.cancelled || !found.ready
        || found.flow!==flow || found.kind!==kind || found.intentId!==latest
        || transitions.get(found.intentId)?.state!=='pending'
        || found.initialCookie!==(current?.cookie||null)
        || found.initialCookie && !header.includes(found.initialCookie)) return {state:'invalid'};
      const started=await this.begin(header,kind==='confirmation'?'ordinary':'recovery');
      found.used=true; return {state:'claimed',intentId:started.intentId,verifier:found.verifier};
    },
    async claimRefresh(_header,expectedVersion) {
      if (refreshClaim) return {state:'busy'};
      if (expectedVersion!==version) return {state:'conflict'};
      refreshClaim=randomUUID();
      return {state:'claimed',claimId:refreshClaim,sessionId:randomUUID(),ownerId:current.ownerId,
        tokenVersion:version,refreshToken:current.refreshToken};
    },
    async finishRefresh(claim,newTokens) {
      if (claim.claimId!==refreshClaim || claim.tokenVersion!==version) return {state:'conflict'};
      version+=1; refreshClaim=null;
      current.accessToken=newTokens.accessToken; current.refreshToken=newTokens.refreshToken;
      return {state:'refreshed',tokenVersion:version};
    },
    async releaseRefresh(claim) { if (refreshClaim===claim.claimId) refreshClaim=null; return {state:'released'}; },
    async logout(header) {
      const supplied=header.split(';').map(item=>item.trim()).find(item=>item.startsWith('__Host-plannix-s-')
        || item.startsWith('__Host-plannix-r-'));
      if (supplied!==current?.cookie) return {state:'absent',cleanup:supplied?.split('=')[0]};
      current=null; return {state:'revoked',cleanup:supplied.split('=')[0]};
    },
    current:()=>current,
    callback:state=>callbacks.get(state),
    transition:intent=>transitions.get(intent),
  };
}

function fakeIdentity() {
  const calls=[];
  const service={calls,
    async login({email}) { calls.push(['login',email]); const id=email.startsWith('b')?ownerB:ownerA;
      return {user:user(id),session:tokens(id)}; },
    async signup({redirectTo,onVerifier}) { calls.push(['signup',redirectTo]); await onVerifier(flowId,'synthetic-verifier');
      return {confirmationPending:true}; },
    async sendRecovery({redirectTo,onVerifier}) { calls.push(['recover',redirectTo]);
      await onVerifier(flowId,'synthetic-verifier/recovery'); },
    async exchange({verifier}) { calls.push(['exchange',verifier]);
      return verifier.endsWith('/recovery')
        ? {kind:'recovery',userId:ownerA,session:tokens(ownerA)}
        : {kind:'ordinary',user:user(ownerA),session:tokens(ownerA)}; },
    async validateAccess({expectedUserId}) { calls.push(['validate',expectedUserId]);
      return {userId:expectedUserId,email:'teacher@example.test'}; },
    async updateRecoveryPassword({expectedUserId}) { calls.push(['update-password',expectedUserId]);
      return {updated:true}; },
    async refresh({expectedUserId}) { calls.push(['refresh',expectedUserId]);return tokens(expectedUserId); },
    async deleteAccount({userId}) { calls.push(['delete',userId]);return {deleted:true}; },
  };
  return service;
}

async function fixture({identity=fakeIdentity(),repository=fakeRepository(),providerDeadlineMs=1000,
  callbackDiagnosticsEnabled=false,callbackDiagnosticWrite,
  recoveryDiagnosticsEnabled=false,recoveryDiagnosticWrite,recoveryDiagnosticIdFactory}={}) {
  const portServer=createServer().listen(0,'localhost');
  await new Promise(resolve=>portServer.once('listening',resolve));
  const port=portServer.address().port;
  await new Promise(resolve=>portServer.close(resolve));
  const origin=`http://localhost:${port}`;
  const app=createServerSessionTestApp({identity,repository,origin,
    csrfKey:Buffer.alloc(32,1),providerDeadlineMs,
    callbackDiagnosticsEnabled,callbackDiagnosticWrite,
    recoveryDiagnosticsEnabled,recoveryDiagnosticWrite,recoveryDiagnosticIdFactory});
  const server=app.listen(port,'localhost');
  await new Promise(resolve=>server.once('listening',resolve));
  async function request(path,{method='GET',body,cookie,csrf,originHeader=origin,headers={},absolute=false}={}) {
    const expectedSession=cookie?.match(/__Host-plannix-[sr]-[1-9]\d*/)?.[0];
    const response=await fetch(`${origin}${absolute?'':'/__stage3/auth'}${path}`,{method,redirect:'manual',
      headers:{...(originHeader?{Origin:originHeader}:{}),...(cookie?{Cookie:cookie}:{}),
        ...(expectedSession?{'X-Plannix-Expected-Session':expectedSession}:{}),
        ...(csrf?{'X-Plannix-CSRF':csrf}:{}),...(body?{'Content-Type':'application/json'}:{}),...headers},
      body:body?JSON.stringify(body):undefined});
    const raw=await response.text();
    return {status:response.status,contentType:response.headers.get('content-type'),
      html:response.headers.get('content-type')?.includes('text/html') ? raw : null,
      body:raw && response.headers.get('content-type')?.includes('json')
      ? JSON.parse(raw):null,
      cookies:response.headers.getSetCookie(),location:response.headers.get('location'),
      cache:response.headers.get('cache-control'),
      recoveryOutcome:response.headers.get('x-plannix-recovery-outcome'),
      bootstrapOutcome:response.headers.get('x-plannix-bootstrap-outcome'),
      diagnosticId:response.headers.get('x-plannix-callback-diagnostic-id'),
      recoveryDiagnosticId:response.headers.get('x-plannix-recovery-diagnostic-id')};
  }
  return {request,repository,identity,origin,close:()=>new Promise(resolve=>server.close(resolve))};
}

async function readyRecovery(ctx) {
  const boot=await ctx.request('/bootstrap');
  const started=await ctx.request('/recover',{method:'POST',cookie:marker,
    csrf:boot.body.csrfToken,body:{email:'synthetic@example.test'}});
  assert.equal(started.status,200);
  const destination=new URL(ctx.identity.calls.find(item=>item[0]==='recover')[1]);
  const confirmed=await ctx.request(`/callback?state=${destination.searchParams.get('state')}`
    + `&kind=recovery&sb_flow_id=${flowId}&code=synthetic-code`,
  {cookie:marker,originHeader:null});
  assert.equal(confirmed.status,303);
  const cookie=`${marker}; ${confirmed.cookies[0].split(';')[0]}`;
  const status=await ctx.request('/status',{cookie});
  assert.equal(status.body.recovery,true);
  return {cookie,csrf:status.body.csrfToken};
}

test('recovery response observer distinguishes finish, early close and later close',()=>{
  for (const [events, expected] of [
    [['finish'],'finished'],
    [['close'],'closed_before_finish'],
    [['finish','close'],'finished'],
    [['close','finish'],'closed_before_finish'],
  ]) {
    const res=new EventEmitter(),records=[];
    const stop=observeRecoveryResponse(res,(stage,outcome)=>records.push([stage,outcome]));
    assert.equal(res.listenerCount('finish'),1);
    assert.equal(res.listenerCount('close'),1);
    for (const event of events) res.emit(event);
    assert.deepEqual(records,[['response',expected]]);
    assert.equal(res.listenerCount('finish'),0);
    assert.equal(res.listenerCount('close'),0);
    stop();
    assert.deepEqual(records,[['response',expected]]);
  }
});

test('recovery response observer suppresses handler and registration failures',()=>{
  const res=new EventEmitter();
  observeRecoveryResponse(res,()=>{ throw Error('private-observer-error'); });
  assert.doesNotThrow(()=>{res.emit('finish');res.emit('close');});
  const broken=new EventEmitter();
  broken.once=()=>{throw Error('private-registration-error');};
  assert.doesNotThrow(()=>observeRecoveryResponse(broken,()=>{}));
  assert.equal(broken.listenerCount('finish'),0);
  assert.equal(broken.listenerCount('close'),0);
});

test('recovery diagnostics distinguish preflight, provider, revocation and response without private data',async()=>{
  const cases=[
    {stage:'preflight',override:(identity,repository)=>{
      repository.readTokens=async()=>{throw Error('private-token-error');}; },status:503},
    {stage:'provider',override:identity=>{
      identity.updateRecoveryPassword=async()=>{throw Error('private-provider-error');}; },status:503},
    {stage:'revoke',override:(identity,repository)=>{
      repository.logout=async()=>{throw Error('private-database-error');}; },status:503},
    {stage:'response',override:(identity,repository)=>{
      repository.logout=async()=>({state:'absent'}); },status:204,notRevoked:true},
    {stage:'response',override:()=>{},status:204},
  ];
  for (const item of cases) {
    const identity=fakeIdentity(),repository=fakeRepository(),lines=[];
    const ctx=await fixture({identity,repository,recoveryDiagnosticsEnabled:true,
      recoveryDiagnosticWrite:line=>lines.push(line)});
    try {
      const ready=await readyRecovery(ctx);
      item.override(identity,repository);
      let providerInvocations=0;
      const update=identity.updateRecoveryPassword;
      identity.updateRecoveryPassword=async args=>{ providerInvocations+=1; return update(args); };
      const result=await ctx.request('/recovery/password',{method:'POST',
        cookie:ready.cookie,csrf:ready.csrf,body:{password:'private-synthetic-password'}});
      assert.equal(result.status,item.status);
      assert.match(result.recoveryDiagnosticId,/^[0-9a-f-]{36}$/);
      const records=lines.map(JSON.parse);
      assert(records.length>0);
      assert(records.every(record=>record.correlationId===result.recoveryDiagnosticId));
      assert(records.every(record=>Object.keys(record).sort().join(',')==='correlationId,outcome,stage'));
      assert.equal(records.at(-1).stage,item.stage);
      assert.equal(records.at(-1).outcome,item.stage==='response'?'finished':'failed');
      if (item.stage==='response') assert.deepEqual(records.filter(record=>record.stage==='response')
        .map(record=>record.outcome),['attempted','finished']);
      if (item.notRevoked) assert(records.some(record=>record.stage==='revoke'
        && record.outcome==='not_revoked'));
      assert.doesNotMatch(lines.join(''),/private|synthetic|password|token|database|provider-error/);
      assert.equal(providerInvocations,item.stage==='preflight'?0:1);
    } finally { await ctx.close(); }
  }
});

test('recovery provider substages share the request ID and reject unlisted diagnostic data',async()=>{
  const identity=fakeIdentity(),lines=[];
  identity.updateRecoveryPassword=async({onDiagnostic})=>{
    onDiagnostic('user_validation','started');
    onDiagnostic('user_validation','succeeded');
    onDiagnostic('session_setup_or_refresh','started');
    onDiagnostic('session_setup_or_refresh','succeeded');
    onDiagnostic('password_update','started');
    onDiagnostic('password_update','failed','private-provider-code');
    onDiagnostic('private-substage','failed','same_password');
    throw Error('private-provider-response');
  };
  const ctx=await fixture({identity,recoveryDiagnosticsEnabled:true,
    recoveryDiagnosticWrite:line=>lines.push(line)});
  try {
    const ready=await readyRecovery(ctx);
    const result=await ctx.request('/recovery/password',{method:'POST',
      cookie:ready.cookie,csrf:ready.csrf,body:{password:'private-synthetic-password'}});
    assert.equal(result.status,503);
    const records=lines.map(JSON.parse);
    assert(records.every(record=>record.correlationId===result.recoveryDiagnosticId));
    assert.deepEqual(records.filter(record=>record.substage).map(record=>({
      substage:record.substage,outcome:record.outcome,category:record.category})),[
      {substage:'user_validation',outcome:'started',category:undefined},
      {substage:'user_validation',outcome:'succeeded',category:undefined},
      {substage:'session_setup_or_refresh',outcome:'started',category:undefined},
      {substage:'session_setup_or_refresh',outcome:'succeeded',category:undefined},
      {substage:'password_update',outcome:'started',category:undefined},
      {substage:'password_update',outcome:'failed',category:'generic'},
    ]);
    assert.doesNotMatch(lines.join(''),/private|synthetic|provider-response/);
    assert.equal(ctx.repository.current()?.cookie,ready.cookie.split('; ')[1]);
  } finally { await ctx.close(); }
});

test('recovery diagnostics default off and failing writers cannot alter reset',async()=>{
  for (const settings of [
    {recoveryDiagnosticWrite:()=>{throw Error('private-log-error');}},
    {recoveryDiagnosticsEnabled:true,recoveryDiagnosticWrite:()=>{throw Error('private-log-error');}},
    {recoveryDiagnosticsEnabled:true,
      recoveryDiagnosticWrite:()=>Promise.reject(Error('private-log-error'))},
  ]) {
    const ctx=await fixture(settings);
    try {
      const ready=await readyRecovery(ctx);
      const result=await ctx.request('/recovery/password',{method:'POST',
        cookie:ready.cookie,csrf:ready.csrf,body:{password:'private-synthetic-password'}});
      assert.equal(result.status,204);
      assert.equal(ctx.identity.calls.filter(call=>call[0]==='update-password').length,1);
      assert.equal(result.recoveryDiagnosticId===null,!settings.recoveryDiagnosticsEnabled);
      await new Promise(resolve=>setImmediate(resolve));
    } finally { await ctx.close(); }
  }
  const identity=fakeIdentity();
  identity.updateRecoveryPassword=async()=>{ throw Error('private-provider-error'); };
  const failed=await fixture({identity,recoveryDiagnosticsEnabled:true,
    recoveryDiagnosticWrite:()=>{ throw Error('private-log-error'); }});
  try {
    const ready=await readyRecovery(failed);
    const result=await failed.request('/recovery/password',{method:'POST',
      cookie:ready.cookie,csrf:ready.csrf,body:{password:'private-synthetic-password'}});
    assert.equal(result.status,503);
    assert.deepEqual(result.body,{message:'Authentication service is temporarily unavailable.'});
    assert.equal(failed.repository.current()?.cookie,ready.cookie.split('; ')[1]);
  } finally { await failed.close(); }
});

test('recovery diagnostic ID generation failure leaves the password operation unchanged',async()=>{
  const lines=[];
  for (const recoveryDiagnosticIdFactory of [
    () => {throw Error('private-id-error');},
    () => 'private-invalid-id',
  ]) {
    const ctx=await fixture({recoveryDiagnosticsEnabled:true,recoveryDiagnosticIdFactory,
      recoveryDiagnosticWrite:line=>lines.push(line)});
    try {
      const ready=await readyRecovery(ctx);
      const result=await ctx.request('/recovery/password',{method:'POST',
        cookie:ready.cookie,csrf:ready.csrf,body:{password:'private-synthetic-password'}});
      assert.equal(result.status,204);
      assert.equal(result.recoveryDiagnosticId,null);
      assert.equal(ctx.identity.calls.filter(call=>call[0]==='update-password').length,1);
    } finally { await ctx.close(); }
  }
  assert.deepEqual(lines,[]);
});

test('callback diagnostics default off and classify query shape without values',async()=>{
  const disabled=[];
  const off=await fixture({callbackDiagnosticWrite:line=>disabled.push(line)});
  try {
    const response=await off.request('/callback?code=synthetic-code-secret');
    assert.equal(response.status,400);
    assert.deepEqual(response.body,{message:'Authentication callback is invalid.'});
    assert.equal(response.diagnosticId,null);
    assert.deepEqual(disabled,[]);
  } finally { await off.close(); }

  const records=[];
  const on=await fixture({callbackDiagnosticsEnabled:true,
    callbackDiagnosticWrite:line=>records.push(line)});
  try {
    const base=`code=synthetic-code-secret&kind=confirmation&sb_flow_id=${flowId}`
      + '&state=dd000000-0000-4000-8000-000000000088';
    const cases=[
      [`/callback?code=synthetic-code-secret`,'missing_key'],
      [`/callback?${base}&unexpected=private-content`,'unexpected_key'],
      [`/callback?${base}&code=another-secret`,'duplicate_key'],
      [`/callback?${base.replace(flowId,'malformed-flow')}`,'invalid_format'],
    ];
    for (const [path,reason] of cases) {
      const response=await on.request(path);
      assert.equal(response.status,400);
      assert.deepEqual(response.body,{message:'Authentication callback is invalid.'});
      const record=JSON.parse(records.at(-1));
      assert.deepEqual(Object.keys(record),['correlationId','outcome','reason']);
      assert.match(record.correlationId,/^[0-9a-f]{8}-[0-9a-f-]{27,}$/);
      assert.equal(record.correlationId,response.diagnosticId);
      assert.equal(record.outcome,'query_invalid');
      assert.equal(record.reason,reason);
      assert.doesNotMatch(records.at(-1),/synthetic-code-secret|another-secret|private-content|malformed-flow/);
    }
    assert.equal(records.length,cases.length);
  } finally { await on.close(); }
});

test('expired and reused browser recovery links show a fixed useful page without exchange',async()=>{
  const ctx=await fixture();
  try {
    const expired=await ctx.request('/callback?error=access_denied&error_code=otp_expired'
      + '&error_description=private-link-value',{originHeader:null,
        headers:{Accept:'text/html,application/xhtml+xml'}});
    assert.equal(expired.status,400);
    assert.match(expired.contentType,/^text\/html/);
    assert.equal(expired.cache,'no-store');
    assert.deepEqual(expired.cookies,[]);
    assert.match(expired.html,/email link is invalid or has expired/i);
    assert.match(expired.html,/href="\/"/);
    assert.doesNotMatch(expired.html,/private-link-value|otp_expired|error_description/);
    assert.equal(ctx.identity.calls.filter(call=>call[0]==='exchange').length,0);

    const expiredConfirmation=await ctx.request('/callback?kind=confirmation&error_code=otp_expired'
      + '&error_description=private-confirmation-value',{originHeader:null,
        headers:{Accept:'text/html'}});
    assert.equal(expiredConfirmation.status,303);
    assert.equal(expiredConfirmation.location,'/email-confirmation?status=unavailable');
    assert.deepEqual(expiredConfirmation.cookies,[]);
    assert.equal(expiredConfirmation.cache,'no-store');
    assert.equal(ctx.identity.calls.filter(call=>call[0]==='exchange').length,0);

    const boot=await ctx.request('/bootstrap');
    const initiated=await ctx.request('/recover',{method:'POST',cookie:marker,
      csrf:boot.body.csrfToken,body:{email:'synthetic@example.test'}});
    assert.equal(initiated.status,200);
    const redirect=new URL(ctx.identity.calls.find(call=>call[0]==='recover')[1]);
    const callback='/callback?state='+redirect.searchParams.get('state')
      +'&kind=recovery&sb_flow_id='+flowId+'&code=synthetic-code';
    const fresh=await ctx.request(callback,{cookie:marker,originHeader:null,
      headers:{Accept:'text/html'}});
    assert.equal(fresh.status,303);
    assert.equal(fresh.location,'/reset-password');
    const recoveryCookie=fresh.cookies[0].split(';')[0];
    const status=await ctx.request('/status',{cookie:`${marker}; ${recoveryCookie}`});
    assert.equal(status.status,200);
    assert.equal(status.body.recovery,true);
    const reused=await ctx.request(callback,{cookie:marker,originHeader:null,
      headers:{Accept:'text/html'}});
    assert.equal(reused.status,400);
    assert.equal(reused.cache,'no-store');
    assert.deepEqual(reused.cookies,[]);
    assert.match(reused.html,/email link is invalid or has expired/i);
    assert.doesNotMatch(reused.html,/synthetic-code|state=|sb_flow_id/);
    assert.equal(ctx.identity.calls.filter(call=>call[0]==='exchange').length,1);

    const api=await ctx.request(callback,{cookie:marker,originHeader:null});
    assert.equal(api.status,400);
    assert.deepEqual(api.body,{message:'Authentication callback is invalid.'});
  } finally { await ctx.close(); }
});

test('callback claim rejection logs only an existing safe outcome',async()=>{
  const records=[];
  const repository=fakeRepository();
  repository.claimCallback=async()=>({state:'expired',raw:'private-content'});
  const ctx=await fixture({repository,callbackDiagnosticsEnabled:true,
    callbackDiagnosticWrite:line=>records.push(line)});
  try {
    const response=await ctx.request('/callback?code=synthetic-code-secret&kind=confirmation'
      + `&sb_flow_id=${flowId}&state=dd000000-0000-4000-8000-000000000088`,
    {cookie:marker});
    assert.equal(response.status,400);
    assert.deepEqual(response.body,{message:'Authentication callback is invalid.'});
    assert.deepEqual(JSON.parse(records[0]),{
      correlationId:response.diagnosticId,outcome:'claim_rejected',reason:'expired' });
    assert.doesNotMatch(records[0],/private-content|synthetic-code-secret/);
    repository.claimCallback=async()=>({state:'private-content'});
    const unknown=await ctx.request('/callback?code=synthetic-code-secret&kind=confirmation'
      + `&sb_flow_id=${flowId}&state=dd000000-0000-4000-8000-000000000088`,
    {cookie:marker});
    assert.equal(unknown.status,400);
    assert.equal(JSON.parse(records[1]).reason,'other');
    assert.doesNotMatch(records[1],/private-content|synthetic-code-secret/);
    assert.equal(ctx.identity.calls.length,0);
  } finally { await ctx.close(); }
});

test('callback exchange-kind mismatch remains generic and logs no provider data',async()=>{
  const records=[];
  const identity=fakeIdentity();
  identity.exchange=async()=>({kind:'recovery',userId:ownerA,session:tokens(ownerA),
    raw:'private-provider-error'});
  const ctx=await fixture({identity,callbackDiagnosticsEnabled:true,
    callbackDiagnosticWrite:line=>records.push(line)});
  try {
    const boot=await ctx.request('/bootstrap');
    const signup=await ctx.request('/signup',{method:'POST',cookie:marker,
      csrf:boot.body.csrfToken,body:{firstName:'Synthetic',lastName:'Teacher',
        email:'teacher@example.test',password:'synthetic-password'}});
    assert.equal(signup.status,200);
    const state=new URL(identity.calls.find(item=>item[0]==='signup')[1]).searchParams.get('state');
    const response=await ctx.request(`/callback?code=synthetic-code-secret&kind=confirmation`
      + `&sb_flow_id=${flowId}&state=${state}`,{cookie:marker});
    assert.equal(response.status,400);
    assert.deepEqual(response.body,{message:'Authentication callback is invalid.'});
    assert.equal(response.cookies.length,0);
    assert.deepEqual(JSON.parse(records[0]),{
      correlationId:response.diagnosticId,outcome:'exchange_kind_mismatch',reason:'kind_mismatch' });
    assert.doesNotMatch(records[0],/private-provider-error|synthetic-code-secret|teacher@example.test/);
  } finally { await ctx.close(); }
});

test('callback diagnostic writer failures cannot change either rejection path',async()=>{
  for (const callbackDiagnosticWrite of [() => { throw Error('private-writer-error'); },
    () => Promise.reject(Error('private-writer-error'))]) {
    const ctx=await fixture({callbackDiagnosticsEnabled:true,callbackDiagnosticWrite});
    try {
      const query=await ctx.request('/callback?code=synthetic-code-secret');
      const claim=await ctx.request('/callback?code=synthetic-code-secret&kind=confirmation'
        + `&sb_flow_id=${flowId}&state=dd000000-0000-4000-8000-000000000088`,
      {cookie:marker});
      assert.equal(query.status,400);
      assert.equal(claim.status,400);
      assert.deepEqual(query.body,{message:'Authentication callback is invalid.'});
      assert.deepEqual(claim.body,query.body);
      await new Promise(resolve=>setImmediate(resolve));
    } finally { await ctx.close(); }
  }
});

test('bootstrap and signed-in login require exact origin and session-bound CSRF',async()=>{
  const ctx=await fixture();
  try {
    const boot=await ctx.request('/bootstrap');
    assert.equal(boot.status,200);
    assert.match(boot.cookies[0],/Secure; HttpOnly; SameSite=Lax/);
    assert.equal((await ctx.request('/login',{method:'POST',cookie:marker,
      body:{email:'a@example.test',password:'synthetic'}})).status,403);
    const login=await ctx.request('/login',{method:'POST',cookie:marker,csrf:boot.body.csrfToken,
      body:{email:'a@example.test',password:'synthetic'}});
    assert.equal(login.status,200);
    assert.equal(login.body.user.id,ownerA);
    assert.equal(login.cache,'no-store');
    const currentCookie=login.cookies[0].split(';')[0];
    const status=await ctx.request('/status',{cookie:`${marker}; ${currentCookie}`});
    assert.equal(status.body.authenticated,true);
    assert.equal((await ctx.request('/__stage3/protected',{cookie:`${marker}; ${currentCookie}`,
      absolute:true})).body.userId,ownerA);
    assert.notEqual(status.body.csrfToken,boot.body.csrfToken);
    assert.equal((await ctx.request('/logout',{method:'POST',cookie:`${marker}; ${currentCookie}`,
      csrf:boot.body.csrfToken,body:{}})).status,403);
    assert.equal((await ctx.request('/logout',{method:'POST',cookie:`${marker}; ${currentCookie}`,
      csrf:status.body.csrfToken,body:{}})).status,204);
    assert.equal(ctx.repository.current(),null);
  } finally { await ctx.close(); }
});

test('ordinary application writes require exact Origin and session-bound CSRF',async()=>{
  const ctx=await fixture();
  try {
    const boot=await ctx.request('/bootstrap');
    const login=await ctx.request('/login',{method:'POST',cookie:marker,csrf:boot.body.csrfToken,
      body:{email:'a@example.test',password:'synthetic'}});
    const signed=`${marker}; ${login.cookies[0].split(';')[0]}`;
    const status=await ctx.request('/status',{cookie:signed});
    const write={absolute:true,method:'POST',cookie:signed};
    assert.equal((await ctx.request('/__stage3/protected',write)).status,403);
    assert.equal((await ctx.request('/__stage3/protected',{...write,csrf:'forged'})).status,403);
    assert.equal((await ctx.request('/__stage3/protected',{
      ...write,csrf:boot.body.csrfToken})).status,403);
    assert.equal((await ctx.request('/__stage3/protected',{
      ...write,csrf:status.body.csrfToken,originHeader:null})).status,403);
    assert.equal((await ctx.request('/__stage3/protected',{
      ...write,csrf:status.body.csrfToken,originHeader:'https://evil.test'})).status,403);
    assert.equal((await ctx.request('/__stage3/protected',{
      ...write,csrf:status.body.csrfToken,headers:{'X-Forwarded-Host':'evil.test'}})).status,200);
    assert.equal((await ctx.request('/__stage3/protected',{
      ...write,csrf:status.body.csrfToken})).body.userId,ownerA);
    assert.equal((await ctx.request('/__stage3/protected',{
      absolute:true,method:'GET',cookie:signed,originHeader:null})).status,200);
  } finally { await ctx.close(); }
});

test('failed or timed-out callback initiation cannot be claimed or revived by late provider work',async()=>{
  for (const outcome of ['failure','timeout']) {
    let pendingVerifier;
    const lateResult=deferred();
    const identity=fakeIdentity();
    identity.signup=({redirectTo,onVerifier})=>{
      identity.calls.push(['signup',redirectTo]);
      pendingVerifier=onVerifier;
      if (outcome==='failure') return Promise.reject(new Error('Synthetic provider detail'));
      return lateResult.promise;
    };
    const ctx=await fixture({identity,providerDeadlineMs:30});
    try {
      const boot=await ctx.request('/bootstrap');
      const result=await ctx.request('/signup',{method:'POST',cookie:marker,
        csrf:boot.body.csrfToken,body:{firstName:'Test',lastName:'Teacher',
          email:'a@example.test',password:'synthetic-password'}});
      assert.equal(result.status,503);
      assert.doesNotMatch(JSON.stringify(result.body),/Synthetic provider detail/);
      const state=new URL(identity.calls.find(item=>item[0]==='signup')[1]).searchParams.get('state');
      assert.equal(ctx.repository.callback(state).cancelled,true);
      await assert.rejects(pendingVerifier(flowId,'synthetic-verifier'));
      if (outcome==='timeout') {
        lateResult.resolve({confirmationPending:true});
        await new Promise(resolve=>setImmediate(resolve));
        assert.equal(ctx.repository.callback(state).cancelled,true);
      }
      const path=`/callback?state=${state}&kind=confirmation&sb_flow_id=${flowId}&code=abc`;
      assert.equal((await ctx.request(path,{cookie:marker,originHeader:null})).status,400);
      assert.equal(ctx.repository.current(),null);
    } finally { await ctx.close(); }
  }
});

test('uncertain recovery email issuance returns generic response and leaves callback unclaimable',async()=>{
  const identity=fakeIdentity();
  let pendingVerifier;
  identity.sendRecovery=({redirectTo,onVerifier})=>{
    identity.calls.push(['recover',redirectTo]);
    pendingVerifier=onVerifier;
    return new Promise(()=>{});
  };
  const ctx=await fixture({identity,providerDeadlineMs:25});
  try {
    const boot=await ctx.request('/bootstrap');
    const response=await ctx.request('/recover',{method:'POST',cookie:marker,
      csrf:boot.body.csrfToken,body:{email:'a@example.test'}});
    assert.equal(response.status,200);
    assert.match(response.body.message,/If an account exists/);
    const state=new URL(identity.calls.find(item=>item[0]==='recover')[1]).searchParams.get('state');
    assert.equal(ctx.repository.callback(state).cancelled,true);
    await assert.rejects(pendingVerifier(flowId,'synthetic-verifier'));
    assert.equal((await ctx.request(`/callback?state=${state}&kind=recovery&sb_flow_id=${flowId}&code=abc`,
      {cookie:marker,originHeader:null})).status,400);
  } finally { await ctx.close(); }
});

test('delayed signup and recovery initiation cannot ready an old callback after newer login',async()=>{
  for (const kind of ['confirmation','recovery']) {
    const identity=fakeIdentity();
    const entered=deferred(); const provider=deferred();
    if (kind==='confirmation') identity.signup=async({redirectTo,onVerifier})=>{
      identity.calls.push(['signup',redirectTo]);
      await onVerifier(flowId,'synthetic-verifier');
      entered.resolve(); return provider.promise;
    };
    else identity.sendRecovery=async({redirectTo,onVerifier})=>{
      identity.calls.push(['recover',redirectTo]);
      await onVerifier(flowId,'synthetic-verifier/recovery');
      entered.resolve(); return provider.promise;
    };
    const ctx=await fixture({identity});
    try {
      const boot=await ctx.request('/bootstrap');
      const pending=kind==='confirmation'
        ? ctx.request('/signup',{method:'POST',cookie:marker,csrf:boot.body.csrfToken,
          body:{firstName:'Test',lastName:'Teacher',email:'a@example.test',password:'synthetic-password'}})
        : ctx.request('/recover',{method:'POST',cookie:marker,csrf:boot.body.csrfToken,
          body:{email:'a@example.test'}});
      await entered.promise;
      const login=await ctx.request('/login',{method:'POST',cookie:marker,csrf:boot.body.csrfToken,
        body:{email:'b@example.test',password:'synthetic'}});
      assert.equal(login.status,200);
      provider.resolve(kind==='confirmation'?{confirmationPending:true}:{acknowledged:true});
      const completed=await pending;
      assert.equal(completed.status,kind==='confirmation'?503:200);
      assert.equal(completed.cookies.length,0);
      const state=new URL(identity.calls.find(item=>item[0]===(kind==='confirmation'?'signup':'recover'))[1])
        .searchParams.get('state');
      assert.equal(ctx.repository.callback(state).ready,false);
      const path=`/callback?state=${state}&kind=${kind}&sb_flow_id=${flowId}&code=abc`;
      const newer=`${marker}; ${login.cookies[0].split(';')[0]}`;
      assert.equal((await ctx.request(path,{cookie:newer,originHeader:null})).status,400);
      assert.equal((await ctx.request('/status',{cookie:newer})).body.userId,ownerB);
    } finally { await ctx.close(); }
  }
});

test('new login during a claimed callback exchange supersedes the exchange without stale cookies',async()=>{
  const identity=fakeIdentity();
  const entered=deferred(); const exchange=deferred();
  identity.exchange=async()=>{entered.resolve();return exchange.promise;};
  const ctx=await fixture({identity});
  try {
    const boot=await ctx.request('/bootstrap');
    const signup=await ctx.request('/signup',{method:'POST',cookie:marker,csrf:boot.body.csrfToken,
      body:{firstName:'Test',lastName:'Teacher',email:'a@example.test',password:'synthetic-password'}});
    assert.equal(signup.status,200);
    const state=new URL(identity.calls.find(item=>item[0]==='signup')[1]).searchParams.get('state');
    const pending=ctx.request(`/callback?state=${state}&kind=confirmation&sb_flow_id=${flowId}&code=abc`,
      {cookie:marker,originHeader:null});
    await entered.promise;
    const login=await ctx.request('/login',{method:'POST',cookie:marker,csrf:boot.body.csrfToken,
      body:{email:'b@example.test',password:'synthetic'}});
    assert.equal(login.status,200);
    exchange.resolve({kind:'ordinary',user:user(ownerA),session:tokens(ownerA)});
    const old=await pending;
    assert.equal(old.status,409);
    assert.equal(old.cookies.length,0);
    assert.equal((await ctx.request('/status',
      {cookie:`${marker}; ${login.cookies[0].split(';')[0]}`})).body.userId,ownerB);
  } finally { await ctx.close(); }
});

test('confirmation callback is one-use and recovery cookie cannot authorize ordinary status',async()=>{
  const ctx=await fixture();
  try {
    const boot=await ctx.request('/bootstrap');
    const signup=await ctx.request('/signup',{method:'POST',cookie:marker,csrf:boot.body.csrfToken,
      body:{firstName:'Test',lastName:'Teacher',email:'a@example.test',password:'synthetic-password'}});
    assert.equal(signup.body.confirmationPending,true);
    const destination=new URL(ctx.identity.calls.find(item=>item[0]==='signup')[1]);
    const path=`/callback?state=${destination.searchParams.get('state')}&kind=confirmation&sb_flow_id=${flowId}&code=abc`;
    const confirmed=await ctx.request(path,{cookie:marker,originHeader:null});
    assert.equal(confirmed.status,303);
    assert.equal(confirmed.location,'/setup');
    assert.equal((await ctx.request(path,{cookie:marker,originHeader:null})).status,400);
    const confirmedCookie=confirmed.cookies[0].split(';')[0];
    assert.equal((await ctx.request('/status',{cookie:`${marker}; ${confirmedCookie}`})).body.authenticated,true);

    const status=await ctx.request('/status',{cookie:`${marker}; ${confirmedCookie}`});
    const recovery=await ctx.request('/recover',{method:'POST',cookie:`${marker}; ${confirmedCookie}`,
      csrf:status.body.csrfToken,body:{email:'a@example.test'}});
    assert.equal(recovery.status,200);
    const resetUrl=new URL(ctx.identity.calls.find(item=>item[0]==='recover')[1]);
    const resetPath=`/callback?state=${resetUrl.searchParams.get('state')}&kind=recovery&sb_flow_id=${flowId}&code=xyz`;
    const recovered=await ctx.request(resetPath,{cookie:`${marker}; ${confirmedCookie}`,originHeader:null});
    assert.equal(recovered.status,303);
    assert.equal(recovered.location,'/reset-password');
    const recoveryCookie=recovered.cookies[0].split(';')[0];
    const recoveryStatus=await ctx.request('/status',{cookie:`${marker}; ${recoveryCookie}`});
    assert.equal(recoveryStatus.body.authenticated,false);
    assert.equal(recoveryStatus.body.recovery,true);
    assert.equal(recoveryStatus.body.sessionName,recoveryCookie.split('=')[0]);
    assert.equal((await ctx.request('/__stage3/protected',{cookie:`${marker}; ${recoveryCookie}`,
      absolute:true})).status,401);
    const updatesBefore=ctx.identity.calls.filter(call=>call[0]==='update-password').length;
    for (const headers of [{ 'X-Plannix-Expected-Session':'' },
      { 'X-Plannix-Expected-Session':'__Host-plannix-r-999' },
      { 'X-Plannix-Expected-Session':'__Host-plannix-s-2' }]) {
      const rejected=await ctx.request('/recovery/password',{method:'POST',
        cookie:`${marker}; ${recoveryCookie}`,csrf:recoveryStatus.body.csrfToken,
        body:{password:'new-synthetic-password'},headers});
      assert.equal(rejected.status,409);
      assert.equal(rejected.recoveryOutcome,'invalid-session');
    }
    assert.equal(ctx.identity.calls.filter(call=>call[0]==='update-password').length,updatesBefore);
    const updated=await ctx.request('/recovery/password',{method:'POST',cookie:`${marker}; ${recoveryCookie}`,
      csrf:recoveryStatus.body.csrfToken,body:{password:'new-synthetic-password'}});
    assert.equal(updated.status,204);
    assert.equal(updated.recoveryOutcome,null);
    assert.equal(ctx.identity.calls.filter(call=>call[0]==='update-password').length,updatesBefore+1);
  } finally { await ctx.close(); }
});

test('refresh, stale logout, deletion and provider timeout stay bounded',async()=>{
  const ctx=await fixture();
  try {
    const boot=await ctx.request('/bootstrap');
    const login=await ctx.request('/login',{method:'POST',cookie:marker,csrf:boot.body.csrfToken,
      body:{email:'a@example.test',password:'synthetic'}});
    const oldCookie=login.cookies[0].split(';')[0];
    const status=await ctx.request('/status',{cookie:`${marker}; ${oldCookie}`});
    assert.equal((await ctx.request('/refresh',{method:'POST',cookie:`${marker}; ${oldCookie}`,
      csrf:status.body.csrfToken,body:{}})).body.tokenVersion,2);
    const second=await ctx.request('/login',{method:'POST',cookie:`${marker}; ${oldCookie}`,
      csrf:status.body.csrfToken,body:{email:'b@example.test',password:'synthetic'}});
    assert.equal(second.body.user.id,ownerB);
    const newerCookie=second.cookies[0].split(';')[0];
    assert.equal((await ctx.request('/logout',{method:'POST',cookie:`${marker}; ${oldCookie}`,
      csrf:boot.body.csrfToken,body:{}})).status,204);
    assert.equal((await ctx.request('/status',{cookie:`${marker}; ${newerCookie}`})).body.userId,ownerB);
    const newerStatus=await ctx.request('/status',{cookie:`${marker}; ${newerCookie}`});
    // A real auth.users deletion cascades the session row before the router
    // attempts logout, so there may be no row left to return a cleanup name.
    ctx.repository.logout=async()=>({state:'absent'});
    const removed=await ctx.request('/account',{method:'DELETE',cookie:`${marker}; ${newerCookie}`,
      csrf:newerStatus.body.csrfToken,body:{password:'synthetic'}});
    assert.equal(removed.status,204);
    assert.ok(removed.cookies.some(value=>value.startsWith(`${newerCookie.split('=')[0]}=; Max-Age=0;`)));
    assert.deepEqual(ctx.identity.calls.find(item=>item[0]==='delete'),['delete',ownerB]);
  } finally { await ctx.close(); }

  const pending=deferred();
  const slow=fakeIdentity(); slow.login=()=>pending.promise;
  const timed=await fixture({identity:slow,providerDeadlineMs:50});
  try {
    const boot=await timed.request('/bootstrap');
    const result=await timed.request('/login',{method:'POST',cookie:marker,csrf:boot.body.csrfToken,
      body:{email:'a@example.test',password:'synthetic'}});
    assert.equal(result.status,503);
    pending.resolve({user:user(ownerA),session:tokens(ownerA)});
    await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(timed.repository.current(),null);
  } finally { await timed.close(); }
});

test('reversed logins select latest started transition and spoofed host/origin fail',async()=>{
  const first=deferred(); const second=deferred();
  const identity=fakeIdentity(); let index=0;
  identity.login=()=>{index+=1;return index===1?first.promise:second.promise;};
  const ctx=await fixture({identity});
  try {
    const boot=await ctx.request('/bootstrap');
    const input={method:'POST',cookie:marker,csrf:boot.body.csrfToken,
      body:{email:'a@example.test',password:'synthetic'}};
    const a=ctx.request('/login',input);
    await new Promise(resolve=>setTimeout(resolve,10));
    const b=ctx.request('/login',input);
    await new Promise(resolve=>setTimeout(resolve,10));
    second.resolve({user:user(ownerB),session:tokens(ownerB)});
    const bResponse=await b;
    assert.equal(bResponse.status,200);
    first.resolve({user:user(ownerA),session:tokens(ownerA)});
    assert.equal((await a).status,409);
    assert.equal(ctx.repository.current().ownerId,ownerB);
    assert.equal((await ctx.request('/bootstrap',{headers:{'X-Forwarded-Host':'evil.test'},
      originHeader:'https://evil.test'})).status,403);
    const spoofedStatus=await new Promise((resolve,reject)=>{
      const target=new URL(ctx.origin);
      const request=httpRequest({hostname:'localhost',port:target.port,
        path:'/__stage3/auth/bootstrap',headers:{Host:'evil.test'}},response=>{
        response.resume();response.once('end',()=>resolve(response.statusCode));
      });
      request.once('error',reject);request.end();
    });
    assert.equal(spoofedStatus,400);
  } finally { await ctx.close(); }
});

test('failed signed-in replacement preserves the previous ordinary session',async()=>{
  const identity=fakeIdentity();
  const original=identity.login;
  identity.login=async input=>{
    if(input.email.startsWith('b')) throw Object.assign(new Error('Synthetic rejection'),
      {kind:'credentials'});
    return original(input);
  };
  const ctx=await fixture({identity});
  try {
    const boot=await ctx.request('/bootstrap');
    const first=await ctx.request('/login',{method:'POST',cookie:marker,csrf:boot.body.csrfToken,
      body:{email:'a@example.test',password:'synthetic'}});
    const currentCookie=first.cookies[0].split(';')[0];
    const status=await ctx.request('/status',{cookie:`${marker}; ${currentCookie}`});
    const failed=await ctx.request('/login',{method:'POST',cookie:`${marker}; ${currentCookie}`,
      csrf:status.body.csrfToken,body:{email:'b@example.test',password:'synthetic'}});
    assert.equal(failed.status,401);
    assert.equal((await ctx.request('/status',{cookie:`${marker}; ${currentCookie}`})).body.userId,ownerA);
    assert.equal(ctx.repository.current().ownerId,ownerA);
  } finally { await ctx.close(); }
});

test('verified terminal cleanup requires a separate explicit bootstrap before login', async () => {
  const repository=fakeRepository();
  const original=repository.resolve;
  repository.resolve=async(header,options)=>header===session(90)
    ? options?.bootstrap ? {state:'terminal',cleanup:['__Host-plannix-s-90']} : {state:'invalid'}
    : original(header);
  const ctx=await fixture({repository});
  try {
    assert.equal((await ctx.request('/status',{cookie:session(90)})).status,401);
    assert.equal((await ctx.request('/bootstrap',{cookie:session(90),originHeader:'https://wrong.example.test'})).status,403);
    assert.equal((await ctx.request('/bootstrap?unexpected=1',{cookie:session(90)})).status,400);
    const terminal=await ctx.request('/bootstrap',{cookie:session(90)});
    assert.equal(terminal.status,409);
    assert.equal(terminal.bootstrapOutcome,'expired-context');
    assert.equal(terminal.body.csrfToken,undefined);
    assert.equal(terminal.cookies.length,1);
    assert.match(terminal.cookies[0],/Max-Age=0/);
    assert.equal(ctx.identity.calls.length,0,'bootstrap never exchanges credentials or grants a user');
    const boot=await ctx.request('/bootstrap');
    assert.equal(boot.status,200);
    assert.equal((await ctx.request('/login',{method:'POST',cookie:marker,
      csrf:'x'.repeat(43),body:{email:'a@example.test',password:'synthetic'}})).status,403);
    assert.equal((await ctx.request('/login',{method:'POST',cookie:marker,csrf:boot.body.csrfToken,
      originHeader:'https://wrong.example.test',body:{email:'a@example.test',password:'synthetic'}})).status,403);
    const login=await ctx.request('/login',{method:'POST',cookie:marker,csrf:boot.body.csrfToken,
      body:{email:'a@example.test',password:'synthetic'}});
    assert.equal(login.status,200,'explicit login uses the new anonymous context');
    const rejected=await ctx.request('/bootstrap',{cookie:'malformed'});
    assert.equal(rejected.status,401);
    assert.equal(rejected.cookies.length,0,'unverified inputs are never cleared or adopted');
  } finally {await ctx.close();}
});

test('late terminal cleanup cannot issue an anonymous marker over a concurrent newer login', async () => {
  const repository=fakeRepository(), original=repository.resolve;
  const terminal=deferred(), admitted=deferred(); let bindings=0;
  const issue=repository.issueBinding;
  repository.issueBinding=async()=>{bindings++;return issue();};
  repository.resolve=async(header,options)=>{
    if(header!==session(90))return original(header);
    if(!options?.bootstrap)return {state:'invalid'};
    admitted.resolve(); await terminal.promise;
    return {state:'terminal',cleanup:['__Host-plannix-s-90']};
  };
  const ctx=await fixture({repository});
  try {
    const pending=ctx.request('/bootstrap',{cookie:session(90)}); await admitted.promise;
    const fresh=await ctx.request('/bootstrap');
    const login=await ctx.request('/login',{method:'POST',cookie:marker,csrf:fresh.body.csrfToken,
      body:{email:'b@example.test',password:'synthetic'}});
    assert.equal(login.status,200);
    const currentCookie=login.cookies[0].split(';')[0];
    terminal.resolve(); const old=await pending;
    assert.equal(old.status,409);
    assert.equal(old.bootstrapOutcome,'expired-context');
    assert.equal(old.body.csrfToken,undefined);
    assert.equal(bindings,1,'old completion must not issue another anonymous marker');
    assert.equal(old.cookies.length,1);
    assert.match(old.cookies[0],/^__Host-plannix-s-90=; Max-Age=0/);
    assert.equal((await ctx.request('/status',{cookie:`${marker}; ${currentCookie}`})).body.userId,ownerB);
    assert.equal(ctx.identity.calls.filter(call=>call[0]==='login').length,1,'no login replay');
  } finally {terminal.resolve(); await ctx.close();}
});

test('public signup rejects school, organisation and role provisioning fields before identity calls',async()=>{
 const ctx=await fixture();
 try{
  const boot=await ctx.request('/bootstrap');
  for(const forged of [{organisationType:'school'},{organisationId:ownerB},{role:'Organisation Admin'},{metadata:{organisation_type:'school'}}]){
   const response=await ctx.request('/signup',{method:'POST',cookie:marker,csrf:boot.body.csrfToken,body:{firstName:'Synthetic',lastName:'Personal',email:'fresh@example.test',password:'synthetic-password',...forged}});
   assert.equal(response.status,400);assert.deepEqual(response.body,{message:'Authentication request is invalid.'});
  }
  assert.equal(ctx.identity.calls.filter(c=>c[0]==='signup').length,0);
 }finally{await ctx.close();}
});

test('browser signup exchange failures return a fixed recovery route without token leakage or cookies',async()=>{
 for(const kind of ['callback_expired','callback_invalid','unavailable']){
  const identity=fakeIdentity();identity.exchange=async()=>{throw Object.assign(Error('private-provider-message'),{kind,status:400});};
  const ctx=await fixture({identity});
  try{
   const boot=await ctx.request('/bootstrap');await ctx.request('/signup',{method:'POST',cookie:marker,csrf:boot.body.csrfToken,body:{firstName:'Synthetic',lastName:'Teacher',email:'synthetic@example.test',password:'synthetic-password'}});
   const url=new URL(ctx.identity.calls.find(c=>c[0]==='signup')[1]);const path='/callback?state='+url.searchParams.get('state')+'&kind=confirmation&sb_flow_id='+flowId+'&code=private-test-code';
   const r=await ctx.request(path,{cookie:marker,originHeader:null,headers:{Accept:'text/html'}});
   assert.equal(r.status,303);assert.equal(r.location,'/email-confirmation?status='+(kind==='callback_expired'?'expired':'unavailable'));assert.equal(r.cache,'no-store');assert.deepEqual(r.cookies,[]);assert.doesNotMatch(r.location,/private|code=|state=|flow_id/);assert.equal(ctx.repository.current(),null);
   const reused=await ctx.request(path,{cookie:marker,originHeader:null,headers:{Accept:'text/html'}});assert.equal(reused.location,'/email-confirmation?status=unavailable');
  }finally{await ctx.close();}
 }
});

test('confirmation without its signup browser offers login without accepting the link or clearing cookies',async()=>{
 const ctx=await fixture();
 try{
  const path='/callback?state='+randomUUID()+'&kind=confirmation&sb_flow_id='+flowId+'&code=private-link-code';
  const html=await ctx.request(path,{originHeader:null,headers:{Accept:'text/html'}});assert.equal(html.status,303);assert.equal(html.location,'/email-confirmation?status=unavailable');assert.deepEqual(html.cookies,[]);assert.equal(ctx.identity.calls.filter(c=>c[0]==='exchange').length,0);
  const api=await ctx.request(path,{originHeader:null});assert.equal(api.status,401);assert.deepEqual(api.body,{message:'Authentication was not accepted.'});
 }finally{await ctx.close();}
});
