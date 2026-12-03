// Real shipped Settings components and draft model; synthetic reads, no writes.
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,writeFile,mkdir,rm} from 'node:fs/promises';
const origin=process.env.PLANNIX_SETTINGS_PREVIEW;
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin||''))throw Error('Explicit loopback preview required');
const out=process.env.PLANNIX_SETTINGS_OUTPUT||'/private/tmp/plannix-settings-navigation-evidence/browser';await mkdir(out,{recursive:true});
const profile=await mkdtemp('/private/tmp/plannix-settings-chrome-');let chrome,ws,evaluate;const checks=[],errors=[];
try{
 chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-background-networking','--disable-extensions','--no-first-run','--disable-gpu','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'});
 let port;for(let i=0;i<100;i++){try{port=(await readFile(profile+'/DevToolsActivePort','utf8')).split('\n')[0];break;}catch{await new Promise(r=>setTimeout(r,100));}}if(!port)throw Error('Chrome unavailable');
 const page=(await(await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(p=>p.type==='page');ws=new WebSocket(page.webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);
 let seq=0;const pending=new Map();ws.onmessage=e=>{const r=JSON.parse(e.data);if(r.method==='Runtime.exceptionThrown')errors.push(r.params);const item=pending.get(r.id);if(item){clearTimeout(item.timer);pending.delete(r.id);item.resolve(r);}};
 ws.onclose=()=>{for(const item of pending.values()){clearTimeout(item.timer);item.reject(Error('Test DevTools connection closed'));}pending.clear();};
 const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;const timer=setTimeout(()=>{pending.delete(id);reject(Error('Test DevTools timeout: '+method));},15000);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}));});
 evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.error||r.result.exceptionDetails)throw Error(JSON.stringify(r.error||r.result.exceptionDetails));return r.result.result?.value;};
 const wait=async expression=>{for(let i=0;i<200;i++){if(await evaluate(expression))return;await new Promise(r=>setTimeout(r,40));}throw Error('Wait: '+expression);};
 const check=async(expression,label)=>{if(!await evaluate(expression))throw Error(label);checks.push(label);};
 const pause=ms=>new Promise(r=>setTimeout(r,ms));
 const pages=[['/settings','Settings','#timetable-name'],['/settings/academic-year','Academic year','#academic-year-start'],['/classes','Classes','#class-name-0'],['/classes/input','Input classes','.project-card'],['/settings/events','Events','#events-list-toggle'],['/settings/notifications','Notifications','#morning-preferences-heading']];
 const heading=title=>`document.querySelector('main h1')?.textContent===${JSON.stringify(title)}`;
 const selected=path=>`document.querySelector('main .classes-subnav [aria-current="page"]')?.getAttribute('href')===${JSON.stringify(path)}`;
 const ready=selector=>`!!document.querySelector(${JSON.stringify(selector)})&&!document.querySelector('main .loading-spinner[data-visible="true"]')`;
 let viewportWidth=1365;
 const menu=async open=>{const expanded=await evaluate(`document.querySelector('#mobile-nav-burger').getAttribute('aria-expanded')==='true'`);if(expanded!==open)await evaluate(`document.querySelector('#mobile-nav-burger').click()`);await wait(`document.querySelector('#mobile-nav-burger').getAttribute('aria-expanded')===${JSON.stringify(String(open))}`);};
 const mobileSelected=async(path,label)=>{if(viewportWidth>720)return;await menu(true);await wait(`!!document.querySelector('.mobile-nav-link--sub[aria-current="page"]')`);await check(`document.querySelector('.mobile-nav-link--sub[aria-current="page"]').getAttribute('href')===${JSON.stringify(path)}&&document.querySelector('.mobile-nav-link--sub[aria-current="page"]').getBoundingClientRect().height>0`,label+' uses visible mobile Settings menu selection');await menu(false);};
 const clickTab=async path=>{if(viewportWidth<=720){await menu(true);await wait(`!!document.querySelector('.mobile-nav-link--sub[href="'+${JSON.stringify(path)}+'"]')`);await evaluate(`window.__settingsFrames=[];document.querySelector('.mobile-nav-link--sub[href="'+${JSON.stringify(path)}+'"]').click()`);await wait(`document.querySelector('#mobile-nav-burger').getAttribute('aria-expanded')==='false'`);}else await evaluate(`window.__settingsFrames=[];document.querySelector('main .classes-subnav a[href="'+${JSON.stringify(path)}+'"]').click()`);};
 const policy=async next=>evaluate(`window.__settingsNavigation.setPolicy(${JSON.stringify(next)})`);
 await send('Runtime.enable');await send('Page.enable');
 // Record each committed DOM frame, rather than checking only the final page.
 await send('Page.addScriptToEvaluateOnNewDocument',{source:`window.__settingsFrames=[];new MutationObserver(()=>{const main=document.querySelector('main');if(main)window.__settingsFrames.push({path:location.pathname,title:main.querySelector('h1')?.textContent,selected:main.querySelector('.classes-subnav [aria-current="page"]')?.getAttribute('href'),spinner:!!main.querySelector('.loading-spinner[data-visible="true"]'),old:main.textContent.includes('Loading saved timetable draft')});}).observe(document,{childList:true,subtree:true,attributes:true});`});
 for(const width of [1365,390]){
  viewportWidth=width;
  await send('Emulation.setDeviceMetricsOverride',{width,height:950,deviceScaleFactor:1,mobile:width===390});
  for(const delay of [0,800])for(const [path,title,selector] of pages){
   console.log(JSON.stringify({stage:'direct',width,delay,path}));
   await send('Page.navigate',{url:origin+path+'?delay='+delay});await wait(heading(title));
   await mobileSelected(path,`${width}/${delay} direct ${path}`);
   await check(selected(path),`${width}/${delay} direct ${path}: destination heading and selected tab`);
   if(delay){await pause(60);await check(`!document.querySelector('main .loading-spinner[data-visible="true"]')`,`${width} ${path}: no immediate spinner`);await wait(`!!document.querySelector('main .loading-spinner[data-visible="true"]')`);await check(`!![...document.querySelectorAll('main .loading-spinner__status')].find(e=>e.textContent.startsWith('Loading'))`,`${width} ${path}: delayed spinner includes screen-reader status`);}
   await wait(ready(selector));
   await check(`window.__settingsFrames.every(f=>!f.old&&f.title===${JSON.stringify(title)}&&f.selected===${JSON.stringify(path)})`,`${width}/${delay} ${path}: no wrong heading/tab or old draft-loading prose in any frame`);
   if(!delay)await check(`!window.__settingsFrames.some(f=>f.spinner)`,`${width} ${path}: fast direct link has no spinner flash`);
   await check('document.documentElement.scrollWidth<=innerWidth+1',`${width}/${delay} ${path}: fits viewport`);
  }
  // Fast SPA switches also keep headings/tabs and never expose a spinner.
  await policy({delay:0,fail:''});
  for(const [path,title,selector] of pages){await evaluate('window.__settingsFrames=[]');await clickTab(path);await wait(ready(selector));await pause(80);await check(`${heading(title)}&&${selected(path)}&&!window.__settingsFrames.some(f=>f.spinner||f.old)`,`${width} fast tab ${path}: correct page without flash`);}
  // Slow tab switches: leave the personal wrapper so re-entering requires a read.
  for(const [path,title,selector] of pages){
   console.log(JSON.stringify({stage:'slow switch',width,path}));
   const source=path==='/settings/events'?pages[0]:pages[4];await policy({delay:0,fail:''});await clickTab(source[0]);await wait(ready(source[2]));await policy({delay:800});await evaluate('window.__settingsFrames=[]');await clickTab(path);await wait(heading(title));await mobileSelected(path,`${width} slow tab ${path}`);await check(selected(path),`${width} slow tab ${path}: immediate destination`);await wait(`!!document.querySelector('main .loading-spinner[data-visible="true"]')`);await wait(ready(selector));await check(`window.__settingsFrames.every(f=>!f.old&&f.path===${JSON.stringify(path)}&&f.title===${JSON.stringify(title)}&&f.selected===${JSON.stringify(path)})`,`${width} slow tab ${path}: no stale page while read completes`);
  }
  await policy({delay:800});await clickTab('/settings/events');await pause(50);await clickTab('/classes');await pause(50);await clickTab('/settings/notifications');await pause(50);await clickTab('/classes/input');await wait(heading('Input classes'));await wait(ready('.project-card'));await pause(1000);
  await check(`${heading('Input classes')}&&${selected('/classes/input')}`,`${width} rapid switches: late reads cannot replace final page`);
  // Keep each existing error/retry control working.
  for(const [kind,path,title,retry,selector] of [['workspace','/settings','Settings','Try again','#timetable-name'],['events','/settings/events','Events','Retry','#events-list-toggle'],['notifications','/settings/notifications','Notifications','Retry notification status','#morning-preferences-heading']]){
   const source=path==='/settings/events'?pages[0]:pages[4];await policy({delay:0,fail:''});await clickTab(source[0]);await wait(ready(source[2]));await policy({delay:300,fail:kind});await clickTab(path);await wait(`!!document.querySelector('main [role="alert"]')`);await check(`${heading(title)}&&${selected(path)}`,`${width} ${kind} error retains destination`);await policy({delay:0,fail:''});await evaluate(`[...document.querySelectorAll('main button')].find(e=>e.textContent.trim()===${JSON.stringify(retry)}).click()`);await wait(ready(selector));await check(`!document.querySelector('main [role="alert"]')`,`${width} ${kind}: existing retry recovers`);
  }
  // Empty prepared workspaces retain the requested destination, not a generic Settings page.
  for(const [path,title] of pages.slice(0,4)){
   await send('Page.navigate',{url:origin+path+'?empty=1'});await wait(heading(title));
   if(path==='/settings/academic-year')await wait(ready('#academic-year-start'));else await wait(`document.body.textContent.includes('Create empty timetable draft')`);
   await check(`${heading(title)}&&${selected(path)}`,`${width} empty workspace ${path}: destination heading and tab persist`);
  }
  await send('Page.navigate',{url:origin+'/classes/input?legacy=1&noLayout=1'});await wait(ready('.project-card'));await check(`${heading('Input classes')}&&${selected('/classes/input')}`,`${width} unprepared legacy input: no endless loading spinner`);
  // The existing school/legacy fallback also waits for scoped room reads.
  await send('Page.navigate',{url:origin+'/classes?legacy=1&delay=800&fail=rooms'});await wait(heading('Classes'));await wait(`!!document.querySelector('main [role="alert"]')`);await check(selected('/classes'),`${width} legacy room failure keeps Classes selected`);await policy({delay:0,fail:''});await evaluate(`[...document.querySelectorAll('main button')].find(e=>e.textContent==='Reload rooms').click()`);await wait(`!!document.querySelector('main .rooms-list')`);await check(`!document.querySelector('main [role="alert"]')&&document.querySelector('.rooms-list').textContent.includes('22')`,`${width} legacy room retry restores the existing Rooms card`);
  await send('Page.navigate',{url:origin+'/classes/input?legacy=1&delay=800'});await wait(heading('Input classes'));await wait(`!!document.querySelector('main .loading-spinner[data-visible="true"]')`);await wait(ready('.project-card'));await check(`${selected('/classes/input')}&&!document.body.innerText.includes('Loading and confirming room assignments')`,`${width} legacy Input classes waits for room information without loading prose`);
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});await policy({delay:2000});await clickTab('/settings/events');await wait(`!!document.querySelector('main .loading-spinner[data-visible="true"]')`);await check(`getComputedStyle(document.querySelector('main .loading-spinner__icon')).animationName==='none'`,`${width} spinner respects reduced motion`);await send('Page.captureScreenshot',{format:'png'}).then(r=>writeFile(out+'/slow-'+width+'.png',Buffer.from(r.result.data,'base64')));if(viewportWidth<=720){await menu(true);await send('Page.captureScreenshot',{format:'png'}).then(r=>writeFile(out+'/menu-'+width+'.png',Buffer.from(r.result.data,'base64')));await menu(false);}await wait(ready('#events-list-toggle'));await send('Emulation.setEmulatedMedia',{features:[]});await check('window.__settingsNavigation.policy.writes===0',`${width} no mutations or notification delivery`);
 }
 if(errors.length)throw Error('Browser exceptions');await writeFile(out+'/results.json',JSON.stringify({passed:true,checks,errors,syntheticOnly:true,notificationsDisabled:true},null,2));console.log(JSON.stringify({passed:true,checks:checks.length,out}));
}catch(e){await writeFile(out+'/diagnostic.json',JSON.stringify({error:String(e),errors,body:evaluate?await evaluate('document.body.innerText'):null,frames:evaluate?await evaluate('window.__settingsFrames'):null},null,2));throw e;}finally{ws?.close();chrome?.kill('SIGTERM');await new Promise(r=>setTimeout(r,500));await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
