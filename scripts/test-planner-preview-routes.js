import { createPlannerPreviewServer } from '../server/testing/plannerPreviewServer.js';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out=process.env.PLANNIX_P33_BROWSER_OUTPUT;if(!out)throw new Error('Explicit disposable artifact directory required.');await mkdir(out,{recursive:true});
const server=await createPlannerPreviewServer(process.env.PLANNIX_P2_TEST_CONTAINER);
const profile=await mkdtemp(path.join(tmpdir(),'plannix-planner-chrome-'));let chrome,ws;
const results=[];
try {
  chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-background-networking','--disable-component-update','--disable-extensions','--no-first-run','--disable-gpu','--no-default-browser-check','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'});
  let port;for(let i=0;i<100;i++){try{port=(await readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0];break;}catch{await new Promise(r=>setTimeout(r,100));}}
  if(!port)throw new Error('Isolated Chrome did not start.');
  const page=(await(await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(p=>p.type==='page');ws=new WebSocket(page.webSocketDebuggerUrl);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
  const runtimeErrors=[];let serial=0;const pending=new Map();ws.onmessage=e=>{const v=JSON.parse(e.data);if(v.method==='Runtime.exceptionThrown')runtimeErrors.push(v.params);if(v.id&&pending.has(v.id)){const{resolve,reject}=pending.get(v.id);pending.delete(v.id);v.error?reject(new Error(v.error.message)):resolve(v.result);}};
  const send=(method,params={},sessionId)=>new Promise((resolve,reject)=>{const id=++serial;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}));});
  const evaluate=async(expression)=>{const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.text+' '+JSON.stringify(r.exceptionDetails.exception));return r.result?.value;};
  const wait=async(expression,label)=>{for(let i=0;i<300;i++){if(await evaluate(expression))return;await new Promise(r=>setTimeout(r,100));}await writeFile(path.join(out,'browser-diagnostic.json'),JSON.stringify({label,runtimeErrors,page:await evaluate('({body:document.body.innerText,state:window.__plannerModel?.getSnapshot()})')},null,2));throw new Error('Browser wait failed: '+label);};
  const check=async(expression,label)=>{if(!await evaluate(expression)){await writeFile(path.join(out,'browser-diagnostic.json'),JSON.stringify({label,runtimeErrors,page:await evaluate('({body:document.body.innerText,state:window.__plannerModel?.getSnapshot(),canPublish:window.__plannerModel?.canPublish(),dirty:window.__plannerModel?.dirty()})')},null,2));throw new Error(label);}results.push(label);};
  const click=async(text)=>evaluate(`(()=>{const e=[...document.querySelectorAll('button,a')].find(e=>e.textContent.trim()===${JSON.stringify(text)});if(!e||e.disabled)throw new Error('Missing/enabled control: '+${JSON.stringify(text)});e.click();return true;})()`);
  const input=async(label,value)=>evaluate(`(()=>{const l=[...document.querySelectorAll('label')].find(l=>l.textContent.trim().startsWith(${JSON.stringify(label)}));const e=l?.control||l?.querySelector('input,select');if(!e)throw new Error('Missing input '+${JSON.stringify(label)});Object.getOwnPropertyDescriptor(e instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event(e instanceof HTMLSelectElement?'change':'input',{bubbles:true}));return true;})()`);
  const idle=()=>wait('window.__plannerModel?.getSnapshot().loaded && !window.__plannerModel.getSnapshot().busy','workspace idle');
  const control=body=>fetch(server.url+'/__fixture/control',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).then(r=>r.json());
  const broken=process.env.PLANNIX_P33_EXPECT_BROKEN_ROUTES==='1';
  await send('Page.enable');await send('Runtime.enable');
  const open=async route=>{await send('Page.navigate',{url:server.url+route});await wait(`document.readyState==='complete' && location.pathname===${JSON.stringify(route)}`,'document '+route);};
  for(const [label,route,heading] of [['Events','/settings/events','Events'],['Notifications','/settings/notifications','Notifications'],['Timetable settings','/settings','Settings']]) {
   await open('/settings');await wait(`!!document.getElementById('timetable-name')`,'layout start');await click(label);
   const expected=broken&&route!=='/settings'?'Settings':heading;
   await wait(`document.querySelector('h1')?.textContent.trim()===${JSON.stringify(expected)}`,'tab '+label);
   await check(`document.querySelector('nav[aria-label="Settings sections"] a[aria-current="page"]')?.getAttribute('href')===${JSON.stringify(route)}`,'selected tab '+label);
   results.push((broken&&route!=='/settings'?'REPRODUCED wrong layout on tab: ':'correct page on tab: ')+label);
   const http=await fetch(server.url+route);if(http.status!==(broken&&route!=='/settings'?404:200))throw Error('Unexpected HTTP '+route+': '+http.status);
   await open(route);
   if(broken&&route!=='/settings')await wait(`document.body.textContent.includes('Cannot GET')`,'direct 404 '+route);
   else await wait(`document.querySelector('h1')?.textContent.trim()===${JSON.stringify(heading)}`,'direct page '+route);
   await send('Page.reload');await wait(`document.readyState==='complete' && location.pathname===${JSON.stringify(route)}`,'refresh '+route);
   if(broken&&route!=='/settings')await wait(`document.body.textContent.includes('Cannot GET')`,'refresh 404 '+route);
   else {await wait(`document.querySelector('h1')?.textContent.trim()===${JSON.stringify(heading)}`,'refreshed page '+route);await check(`document.querySelector('nav[aria-label="Settings sections"] a[aria-current="page"]')?.getAttribute('href')===${JSON.stringify(route)}`,'refreshed selected tab '+label);}
   results.push((broken&&route!=='/settings'?'REPRODUCED direct/refresh HTTP 404: ':'direct URL and refresh correct: ')+label);
   if(!broken&&route==='/settings/notifications')await check(`document.body.textContent.includes('Notification delivery is disabled in this local preview.')`,'real notification delivery disabled');
   await send('Page.captureScreenshot').then(r=>writeFile(path.join(out,heading.toLowerCase()+'.png'),Buffer.from(r.data,'base64')));
  }
  if(!broken){await open('/settings');await idle();await evaluate(`history.pushState({},'', '/settings/not-a-page');dispatchEvent(new PopStateEvent('popstate'));`);await wait(`document.querySelector('h1')?.textContent==='Page not available in this local preview'`,'unknown client route');await check(`(async()=> (await fetch('/settings/not-a-page')).status===404)()`,'unknown direct route remains 404');}
  await writeFile(path.join(out,'route-results.json'),JSON.stringify({mode:broken?'before-fix-reproduction':'fixed-route-checks',passed:true,checks:results,localOnly:true,realNotificationsEnabled:false},null,2)+'\n');console.log(JSON.stringify({mode:broken?'reproduced':'fixed',checks:results.length}));
} catch(e){await writeFile(path.join(out,'browser-failure.txt'),String(e));throw e;}
finally{ws?.close();chrome?.kill();await server.close();await rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:200});}
