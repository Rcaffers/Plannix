// Explicit loopback-only synthetic Auth boundary. No database or delivery.
import {createServer} from 'node:http';import {randomUUID} from 'node:crypto';import {mkdtemp,readFile,writeFile,mkdir} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';import {spawn} from 'node:child_process';import express from 'express';
import {createServerSessionTestApp} from '../server/auth/serverSessionTestApp.js';
const out=process.env.PLANNIX_LOGIN_OUTPUT;if(!out||!path.isAbsolute(out))throw Error('Explicit local evidence output required.');await mkdir(out,{recursive:true});
const owner='dd000000-0000-4000-8000-000000000001',otherOwner='dd000000-0000-4000-8000-000000000002',organisation='dd000000-0000-4000-8000-000000000003';
const marker=`__Host-plannix-b-1=${'a'.repeat(43)}`;let scenario='focus-race',meIndex=0;const requests=[];
const probe=createServer().listen(0,'127.0.0.1');await new Promise(r=>probe.once('listening',r));const port=probe.address().port;await new Promise(r=>probe.close(r));const origin=`http://localhost:${port}`;const work=await mkdtemp(path.join(tmpdir(),'plannix-login-preview-'));
const child=spawn(process.execPath,['node_modules/vite/bin/vite.js','build','--mode','stage4-app-browser-test','--outDir',path.join(work,'dist'),'--emptyOutDir'],{cwd:process.cwd(),env:{...process.env,VITE_PLANNIX_AUTH_MODE:'server',VITE_API_BASE_URL:origin},stdio:['ignore','ignore','pipe']});child.stderr.resume();if(await new Promise(r=>child.once('exit',r))!==0)throw Error('Synthetic preview build failed.');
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
  const identity={
    async login({email}){if(scenario==='invalid')throw Object.assign(Error('synthetic'),{kind:'credentials'});if(scenario==='unconfirmed')throw Object.assign(Error('synthetic'),{kind:'confirmation'});const id=email.startsWith('other')?otherOwner:owner;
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

const boundary={repository,identity,origin,csrfKey:Buffer.alloc(32,8),requireLogoutVersion:true,beforeAuth(req,res,next){
 const start=Date.now(),name=scenario;res.once('finish',()=>requests.push({method:req.method,path:'/__stage3/auth'+req.path,status:res.statusCode,elapsedMs:Date.now()-start,scenario:name}));
 if(req.path==='/login'&&scenario==='outage')return res.status(503).json({message:'Authentication service is temporarily unavailable.'});
 let delay=scenario==='slow'?350:0;
 if(req.path==='/me'&&scenario==='focus-race'){meIndex++;delay=meIndex===1?450:1100;}
 if(req.path==='/me'&&scenario==='me-outage')return res.status(503).json({message:'Authentication service is temporarily unavailable.'});
 if(delay)setTimeout(next,delay);else next();}};
const app=createServerSessionTestApp(boundary);app.use(express.json({limit:'8kb'}));
app.get('/__fixture/state',(_req,res)=>res.json({scenario,meIndex,requests,safety:{syntheticOnly:true,notificationsEnabled:false,database:false}}));
app.post('/__fixture/config',(req,res)=>{if(!['focus-race','fast','slow','invalid','outage','unconfirmed','me-outage'].includes(req.body.scenario))return res.sendStatus(400);scenario=req.body.scenario;meIndex=0;current=null;latest=null;requests.length=0;res.json({syntheticOnly:true});});
app.get('/api/academic-years',(_req,res)=>res.json({academicYears:[]}));app.get('/api/memberships',(_req,res)=>res.json({memberships:[]}));app.get('/api/teaching-day',(_req,res)=>res.json({applicable:true,valid:false,layout:null,revision:0}));app.get('/api/notifications/config',(_req,res)=>res.json({enabled:false,detailDisplayAvailable:false}));app.all(/^\/api\//,(_req,res)=>res.status(503).json({message:'Unavailable in this synthetic login example.'}));
const trace=`<script>window.__loginTrace=[];addEventListener('DOMContentLoaded',()=>{let last='';const observe=()=>{const state={message:document.querySelector('.login-message.error')?.textContent||'',spinner:!!document.querySelector('.loading-spinner[data-visible="true"]'),modal:!!document.querySelector('#login-email'),signedIn:!!document.querySelector('#nav-user-menu-button')};const value=JSON.stringify(state);if(last!==value){last=value;window.__loginTrace.push({ms:Math.round(performance.now()),...state});}};new MutationObserver(observe).observe(document.body,{subtree:true,childList:true,attributes:true,characterData:true});observe();});</script>`;
const htmlPath=path.join(work,'dist/index.html');let html=await readFile(htmlPath,'utf8');html=html.replace('<script type="module"',trace+'<script type="module"');
const banner=`<aside style="padding:12px;background:#ffefbe">Local synthetic login only · notifications disabled. Use teacher@example.test and any nonempty synthetic password. <label>Scenario <select id="local-login-scenario">${['focus-race','fast','slow','invalid','outage','unconfirmed','me-outage'].map(s=>`<option>${s}</option>`).join('')}</select></label><button id="local-login-reset" onclick="fetch('/__fixture/config',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({scenario:document.querySelector('#local-login-scenario').value})}).then(()=>location.href='/')">Load synthetic scenario</button><button onclick="dispatchEvent(new Event('focus'))">Simulate returning focus</button></aside>`;
html=html.replace('<body>','<body>'+banner+`<script>addEventListener('DOMContentLoaded',()=>fetch('/__fixture/state').then(r=>r.json()).then(s=>{document.querySelector('#local-login-scenario').value=s.scenario;}).catch(()=>{}));</script>`);await writeFile(htmlPath,html);app.use(express.static(path.join(work,'dist')));app.get(/.*/,(_req,res)=>res.sendFile(htmlPath));const server=createServer(app);await new Promise(r=>server.listen(port,'127.0.0.1',r));await writeFile(path.join(out,'serving.json'),JSON.stringify({url:origin,pid:process.pid,syntheticOnly:true,scenario,script:process.argv[1]},null,2));console.log(origin);process.on('SIGTERM',()=>server.close(()=>process.exit(0)));
