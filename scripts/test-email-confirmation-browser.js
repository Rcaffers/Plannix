// Stage 4 synthetic browser integration. No Supabase or push transport is used.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import express from 'express';
import { createServerSessionTestApp } from '../server/auth/serverSessionTestApp.js';
import { createRequireServerSession } from '../server/auth/requireServerSession.js';
import { registerServerAuthMembershipRoutes } from '../server/routes/server-auth-membership-routes.js';
import { registerAcademicYearRoutes } from '../server/routes/academic-year-routes.js';

const owner='dd000000-0000-4000-8000-000000000001';
const otherOwner='dd000000-0000-4000-8000-000000000002';
const organisation='dd000000-0000-4000-8000-000000000003';
const marker=`__Host-plannix-b-1=${'a'.repeat(43)}`;
const work=await mkdtemp(path.join(tmpdir(),'plannix-stage4-browser-'));
let server; let chrome; let socket;let testFailure;
let holdOldRead=false;let oldReadHeld=false;let releaseOldRead;let oldReadOperationId;
let heldProfileStatuses=[];let holdProfileStatuses=0;let holdStatusPurpose='profile-entry';
let profileHoldSerial=0;
let failProfileStatus=false;let profileFailures=0;
let deletions=0;
let profileUpdates=0;
try {
  const probe=createServer().listen(0,'localhost');
  await new Promise(resolve=>probe.once('listening',resolve));
  const port=probe.address().port;
  await new Promise(resolve=>probe.close(resolve));
  const origin=`http://localhost:${port}`;
  const build=await new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,['node_modules/vite/bin/vite.js','build',
      '--configLoader','runner','--mode','stage4-app-browser-test',
      '--outDir',path.join(work,'dist'),'--emptyOutDir'],{
      cwd:process.cwd(),env:{...process.env,VITE_PLANNIX_AUTH_MODE:'server',
        VITE_API_BASE_URL:origin},stdio:['ignore','ignore','pipe']});
    child.stderr.resume();
    child.once('error',reject);
    child.once('exit',code=>code===0?resolve(true):reject(Error('Synthetic browser build failed.')));
  });
  assert.equal(build,true);
  const htmlPath=path.join(work,'dist','index.html');
  const html=await readFile(htmlPath,'utf8');
  const observer=`<script>window.__authTestOperations=[];
    window.__plannixAuthTestObserver=event=>window.__authTestOperations.push(event);</script>`;
  await writeFile(htmlPath,html.replace('<script type="module"',observer+'<script type="module"').replace('<body>','<body><aside style="padding:12px;background:#ffefbe">Local synthetic email-confirmation preview · no emails, real accounts or notifications.</aside>'));
  let current=null;let latest=null;let sessionGeneration=1;
  const repository={
    async issueBinding(){return {state:'issued',setCookie:`${marker}; Path=/; Secure; HttpOnly; SameSite=Lax`};},
    async resolve(header){
      if(!header)return {state:'missing'};
      if(!header.includes(marker))return {state:'invalid'};
      const selected=current&&header.includes(current.cookie)?current.cookie:null;
      return {state:'selected',header:[marker,selected].filter(Boolean).join('; '),
        markerName:'__Host-plannix-b-1',sessionName:selected?.split('=')[0]||null,cleanup:[]};
    },
    async begin(){latest=randomUUID();return {state:'started',intentId:latest};},
    async settle(intent,outcome,details){
      if(intent!==latest)return {state:'superseded'};
      if(outcome!=='created')return {state:outcome};
      sessionGeneration+=1;
      current={cookie:`__Host-plannix-s-${sessionGeneration}=${String(sessionGeneration).repeat(43).slice(0,43)}`,
        ownerId:details.confirmedOwnerId,
        accessToken:details.accessToken};
      return {state:'created',setCookie:`${current.cookie}; Path=/; Secure; HttpOnly; SameSite=Lax`};
    },
    async readTokens(header,kind){return kind==='ordinary'&&current&&header.includes(current.cookie)
        ? {state:'current',ownerId:current.ownerId,accessToken:current.accessToken,
          tokenVersion:1}:{state:'absent'};},
    async resolveForApplication(header){const selected=await this.resolve(header);
      if(selected.state!=='selected'||!selected.sessionName)return selected;
      const tokens=await this.readTokens(selected.header,'ordinary');
      return tokens.state==='current'?{...selected,...tokens}:tokens;},
    async inspect(header,kind){const found=await this.readTokens(header,kind);
      return found.state==='current'?{state:'current',ownerId:owner,tokenVersion:1}:found;},
    async logout(header){if(!current||!header.includes(current.cookie))return {state:'absent'};
      const cleanup=current.cookie.split('=')[0];current=null;return {state:'revoked',cleanup};},
  };
  Object.assign(repository,{reserveCallback:async()=>({state:'reserved'}),attachCallback:async()=>({state:'attached'}),readyCallback:async()=>({state:'ready'}),cancelCallback:async()=>({state:'cancelled'})});
  const identity={
    async signup({onVerifier}){await onVerifier('a'.repeat(32),JSON.stringify('a'.repeat(43)));return {confirmationPending:true};},
    async login({email}){const id=email.startsWith('other')?otherOwner:owner;
      return {user:{id},session:{access_token:`synthetic-access-${id}`,
        refresh_token:`synthetic-refresh-${id}`}};},
    async validateAccess({expectedUserId}){return {userId:expectedUserId,
      email:'synthetic@example.test'};},
    async loadCurrentUser({expectedUserId}){return {id:expectedUserId,
      name:expectedUserId===owner?'Synthetic Teacher':'Other Teacher',
      email:'synthetic@example.test',firstName:'Synthetic',lastName:'Teacher',
      initials:'ST',organisationId:organisation};},
    async deleteAccount(){deletions+=1;holdStatusPurpose='deletion-reconcile';
      holdProfileStatuses+=1;},
    async updateProfileName({expectedUserId,firstName,lastName}){
      profileUpdates+=1;
      return {id:expectedUserId,name:`${firstName} ${lastName}`,firstName,lastName,
        initials:`${firstName[0]}${lastName[0]}`};
    },
  };
  const boundary={repository,identity,origin,csrfKey:Buffer.alloc(32,8),requireLogoutVersion:true,
    beforeAuth(req,res,next){
      if(req.path==='/status'&&holdOldRead){
        holdOldRead=false;oldReadHeld=true;
        oldReadOperationId=req.get('X-Plannix-Test-Operation');
        releaseOldRead=()=>res.json({authenticated:false,csrfToken:'a'.repeat(43)});
        return;
      }
      if(req.path==='/status'&&req.get('X-Plannix-Verification')==='profile-entry'
        &&failProfileStatus){
        failProfileStatus=false;profileFailures+=1;
        res.status(503).json({message:'Synthetic status outage.'});return;
      }
      if(req.path==='/status'&&req.get('X-Plannix-Verification')===holdStatusPurpose
        &&holdProfileStatuses>0){
        holdProfileStatuses-=1;heldProfileStatuses.push({id:++profileHoldSerial,
          purpose:req.get('X-Plannix-Verification'),
          operationId:req.get('X-Plannix-Test-Operation'),release:next,
          fail:()=>res.status(503).json({message:'Synthetic status outage.'})});return;
      }
      next();
    }};
  const app=createServerSessionTestApp(boundary);
  app.use(express.json({limit:'8kb'}));
  const guard=createRequireServerSession(boundary);
  const requireAuth=(req,res,next)=>guard(req,res,()=>{
    req.auth={userId:req.serverSession.userId,accessToken:req.serverSession.accessToken};next();
  });
  const observed=[];
  const mutations=[];
  const createRequestClient=auth=>({from(table){
    const query={select(){return query;},eq(){return query;},in(){return query;},
      order(){return query;},then(resolve,reject){
        observed.push({table,userId:auth.userId,token:auth.accessToken});
        return Promise.resolve({data:[],error:null}).then(resolve,reject);
      }};
    return query;
  },rpc(name,args){mutations.push({name,userId:auth.userId,args});
    return Promise.resolve({data:organisation,error:null});}});
  registerServerAuthMembershipRoutes({app,requireAuth,createRequestClient});
  registerAcademicYearRoutes({app,requireAuth,createRequestClient});
  app.get('/api/ai/connection',requireAuth,(_req,res)=>res.json({connection:{
    provider:'openai',lastFour:'TEST',active:true,
  }}));
  app.use(express.static(path.join(work,'dist')));
  app.get(/.*/,(req,res)=>res.sendFile(path.join(work,'dist','index.html')));
  server=createServer(app);
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'localhost',resolve);});
  const output=process.env.PLANNIX_CONFIRMATION_OUTPUT;
  if(process.env.PLANNIX_CONFIRMATION_PREVIEW==='1'){
    console.log('LOCAL_CONFIRMATION_PREVIEW='+origin+'/email-confirmation?status=expired');
    if(output)await writeFile(output+'/preview.json',JSON.stringify({url:origin+'/email-confirmation?status=expired',unavailable:origin+'/email-confirmation?status=unavailable',pid:process.pid,syntheticOnly:true,notificationsEnabled:false},null,2));
    await new Promise(resolve=>{process.once('SIGTERM',resolve);process.once('SIGINT',resolve);});
  }else{
  chrome=spawn(process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ['--headless','--disable-background-networking','--disable-component-update',
      '--no-first-run','--disable-gpu','--remote-debugging-port=0',
      `--user-data-dir=${path.join(work,'chrome')}`,origin],
    {stdio:['ignore','ignore','pipe']});
  const wsUrl=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Chrome startup timeout')),15000);
    chrome.once('error',reject);
    chrome.stderr.on('data',chunk=>{const found=String(chunk).match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if(found){clearTimeout(timer);resolve(found[1]);}});
  });
  socket=new WebSocket(wsUrl);
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
  let serial=0;const pending=new Map();
  socket.onmessage=event=>{const message=JSON.parse(event.data);const call=pending.get(message.id);
    if(!call)return;clearTimeout(call.timer);pending.delete(message.id);
    message.error?call.reject(Error(message.error.message)):call.resolve(message.result);};
  const cdp=(method,params={},sessionId)=>new Promise((resolve,reject)=>{
    const id=++serial;const timer=setTimeout(()=>{pending.delete(id);reject(Error(`${method} timeout`));},12000);
    pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params,
      ...(sessionId?{sessionId}:{})}));});
  const {targetInfos}=await cdp('Target.getTargets');
  const target=targetInfos.find(item=>item.type==='page'&&item.url.startsWith(origin));
  assert.ok(target);
  const {sessionId:tab}=await cdp('Target.attachToTarget',{targetId:target.targetId,flatten:true});
  const evaluate=async(expression,sessionId=tab)=>{const result=await cdp('Runtime.evaluate',
    {expression,awaitPromise:true,returnByValue:true},sessionId);
    if(result.exceptionDetails)throw Error(result.exceptionDetails.text);return result.result.value;};
  const waitFor=async expression=>{const until=Date.now()+10000;
    for(;;){if(await evaluate(expression))return;
      if(Date.now()>until){if(output)await writeFile(output+'/browser-failure.json',JSON.stringify({waitingFor:expression,path:await evaluate('location.pathname'),body:await evaluate('document.body.innerText')},null,2));throw Error('Synthetic browser state timeout');}
      await new Promise(resolve=>setTimeout(resolve,50));}};
  const checks=[];
  const visit=async path=>{await cdp('Page.navigate',{url:origin+path},tab);await waitFor("Boolean(document.querySelector('#email-confirmation-title'))");if(await evaluate("[...document.querySelectorAll('button')].some(e=>e.textContent.trim()==='Reject analytics')")){await evaluate("[...document.querySelectorAll('button')].find(e=>e.textContent.trim()==='Reject analytics').click()");await waitFor("![...document.querySelectorAll('button')].some(e=>e.textContent.trim()==='Reject analytics')");}await waitFor("Boolean(document.querySelector('.nav-login') && !document.querySelector('.nav-login').disabled)");};
  const button=text=>evaluate(`([...document.querySelectorAll('button')].find(e=>e.textContent.trim()===${JSON.stringify(text)})).click()`);
  for(const width of [1365,390]){
    current=null;
    await cdp('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<768},tab);
    await visit('/email-confirmation?status=expired');
    assert.equal(await evaluate("document.getElementById('email-confirmation-title').textContent"),'This sign-in link has expired');checks.push(width+' expired handoff shows actionable guidance');
    assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true);checks.push(width+' existing recovery card fits viewport');
    if(output)await cdp('Page.captureScreenshot',{captureBeyondViewport:true},tab).then(r=>writeFile(output+'/confirmation-'+width+'.png',Buffer.from(r.data,'base64')));
    await button('Request a fresh signup link');await waitFor("Boolean(document.getElementById('signup-email'))");checks.push(width+' fresh link recovery opens existing signup form');
    await evaluate("document.querySelector('.login-close').click()");
    await button('Log in to continue');await waitFor("Boolean(document.getElementById('login-email'))");
    await evaluate(`(()=>{for(const [id,value] of [['login-email','synthetic@example.test'],['login-password','synthetic-password']]){const e=document.getElementById(id);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,value);e.dispatchEvent(new Event('input',{bubbles:true}));}document.querySelector('.login-form .login-submit').focus();})()`);
    await new Promise(r=>setTimeout(r,150));
    const formState=await evaluate("(()=>{const b=document.querySelector('.login-form .login-submit');b.focus();return {focus:document.activeElement===b,valid:b.form.checkValidity(),fields:[...b.form.elements].filter(e=>e.tagName==='INPUT').map(e=>({id:e.id,type:e.type,length:e.value.length,valid:e.validity.valid}))}})()");
    if(output)await writeFile(output+'/form-state.json',JSON.stringify(formState,null,2));
    assert.equal(formState.focus&&formState.valid,true,'Login submit has keyboard focus and valid fields');
    await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',text:'\r',unmodifiedText:'\r',windowsVirtualKeyCode:13},tab);await cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13},tab);
    await waitFor("location.pathname==='/setup'&&document.body.textContent.includes('Synthetic Teacher')");checks.push(width+' keyboard login leads to setup with confirmed identity');
    await cdp('Page.navigate',{url:origin+'/email-confirmation?status=unavailable'},tab);await waitFor("Boolean(document.querySelector('.reset-password-actions a'))&&document.body.textContent.includes('You are already signed in')");assert.equal(await evaluate("Boolean(document.querySelector('#login-email'))"),false);checks.push(width+' used link preserves existing account and offers its setup checklist');
  }
  if(output)await writeFile(output+'/browser-results.json',JSON.stringify({passed:true,checks,syntheticOnly:true,notificationsEnabled:false},null,2));
  console.log(JSON.stringify({passed:true,checks:checks.length}));
  }
} catch(error) { testFailure=error; } finally {
  const cleanupErrors=[];
  const cleanup=async work=>{try{await work();}catch(error){cleanupErrors.push(error);}};
  await cleanup(async()=>{releaseOldRead?.();
    for (const held of heldProfileStatuses) held.release();});
  await cleanup(async()=>socket?.close());
  let chromeStopped=!chrome||chrome.exitCode!==null||chrome.signalCode!==null;
  await cleanup(async()=>{if(chrome&&!chromeStopped){
    const awaitExit=ms=>new Promise(resolve=>{
      const timer=setTimeout(()=>resolve(false),ms);
      chrome.once('exit',()=>{clearTimeout(timer);resolve(true);});
    });
    const graceful=awaitExit(3000);chrome.kill('SIGTERM');chromeStopped=await graceful;
    if(!chromeStopped){const forced=awaitExit(3000);chrome.kill('SIGKILL');chromeStopped=await forced;}
    if(!chromeStopped)throw Error('Synthetic Chrome did not exit before cleanup.');
  }});
  await cleanup(async()=>{if(server){server.closeAllConnections();
    await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}});
  if(chromeStopped)await cleanup(()=>rm(work,{recursive:true,force:true,maxRetries:12,retryDelay:150}));
  if(cleanupErrors.length){
    if(testFailure)console.error('Cleanup errors after primary assertion:',cleanupErrors);
    else testFailure=new AggregateError(cleanupErrors,'Browser fixture cleanup failed.');
  }
}
if(testFailure)throw testFailure;
