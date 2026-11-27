import assert from 'node:assert/strict';
import {unzipSync,strFromU8} from 'fflate';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
import {addDays} from '../src/utils/datedTimetable.js';
import { createPlannerPreviewServer } from '../server/testing/plannerPreviewServer.js';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out=process.env.PLANNIX_P35_BROWSER_OUTPUT;if(!out)throw new Error('Explicit disposable artifact directory required.');await mkdir(out,{recursive:true});
const server=await createPlannerPreviewServer(process.env.PLANNIX_P2_TEST_CONTAINER,{dated:true,consumers:true});
const changeDate=server.scenes[1].date,weekMonday=addDays(changeDate,-2),tuesdayDate=addDays(changeDate,-1);
const shortDate=d=>new Date(d+'T12:00:00Z').toLocaleDateString('en-GB',{timeZone:'Europe/London',day:'numeric',month:'short'});
const longDate=d=>new Date(d+'T12:00:00Z').toLocaleDateString('en-GB',{timeZone:'Europe/London',weekday:'long',day:'numeric',month:'long',year:'numeric'});
const profile=await mkdtemp(path.join(tmpdir(),'plannix-planner-chrome-'));let chrome,ws,send;
const results=[];
try {
  chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-background-networking','--disable-component-update','--disable-extensions','--no-first-run','--disable-gpu','--no-default-browser-check','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'});
  let port;for(let i=0;i<100;i++){try{port=(await readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0];break;}catch{await new Promise(r=>setTimeout(r,100));}}
  if(!port)throw new Error('Isolated Chrome did not start.');
  const page=(await(await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(p=>p.type==='page');ws=new WebSocket(page.webSocketDebuggerUrl);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
  const runtimeErrors=[];let serial=0;const pending=new Map();ws.onmessage=e=>{const v=JSON.parse(e.data);if(v.method==='Runtime.exceptionThrown')runtimeErrors.push(v.params);if(v.id&&pending.has(v.id)){const{resolve,reject}=pending.get(v.id);pending.delete(v.id);v.error?reject(new Error(v.error.message)):resolve(v.result);}};
  send=(method,params={},sessionId)=>new Promise((resolve,reject)=>{const id=++serial;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}));});
  const evaluate=async(expression)=>{const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.text+' '+JSON.stringify(r.exceptionDetails.exception));return r.result?.value;};
  const wait=async(expression,label)=>{for(let i=0;i<900;i++){if(await evaluate('Boolean('+expression+')'))return;await new Promise(r=>setTimeout(r,100));}await writeFile(path.join(out,'browser-diagnostic.json'),JSON.stringify({label,runtimeErrors,page:await evaluate('({body:document.body.innerText,focus:document.activeElement?.outerHTML,state:window.__plannerModel?.getSnapshot()})')},null,2));throw new Error('Browser wait failed: '+label);};
  const check=async(expression,label)=>{if(!await evaluate(expression)){await writeFile(path.join(out,'browser-diagnostic.json'),JSON.stringify({label,runtimeErrors,page:await evaluate('({body:document.body.innerText,focus:document.activeElement?.outerHTML,state:window.__plannerModel?.getSnapshot(),canPublish:window.__plannerModel?.canPublish(),dirty:window.__plannerModel?.dirty()})')},null,2));throw new Error(label);}results.push(label);await writeFile(path.join(out,'checks-progress.json'),JSON.stringify(results,null,2));};
  const click=async(text)=>{await wait(`([...document.querySelectorAll('button,a')].some(e=>e.textContent.trim()===${JSON.stringify(text)}&&!e.disabled))`,'enabled control '+text);return evaluate(`(()=>{const e=[...document.querySelectorAll('button,a')].find(e=>e.textContent.trim()===${JSON.stringify(text)});if(!e||e.disabled)throw new Error('Missing/enabled control: '+${JSON.stringify(text)});e.click();return true;})()`);};
  const setValue=async(id,value)=>evaluate(`(()=>{const e=document.getElementById(${JSON.stringify(id)});Object.getOwnPropertyDescriptor(e instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event(e instanceof HTMLSelectElement?'change':'input',{bubbles:true}));})()`);
  const navigate=async route=>{const previousOrigin=await evaluate('performance.timeOrigin');await send('Page.navigate',{url:server.url+route});await wait(`performance.timeOrigin!==${previousOrigin}&&document.readyState==='complete'&&!!document.querySelector('#report-class,#morning-preview-date')`,'consumer mounted in new document');};
  const rawWeek=async(account=1)=>{const s=server.scenes[account],r=await fetch(server.url+'/api/planner/lessons/week?'+new URLSearchParams({academicYearId:s.academicYearId,timelineId:s.timelineId,weekStartDate:weekMonday}),{headers:{Authorization:'Bearer synthetic-'+account}});assert.ok(r.ok);return r.json();};
  const raw=await rawWeek();
  const screenshot=async name=>{const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});await writeFile(path.join(out,name+'.png'),Buffer.from(shot.data,'base64'));};
  await send('Runtime.enable');
  for(const width of [1365,390]){
    await send('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:false});
    await navigate('/reports');
    await setValue('report-from',weekMonday);await setValue('report-to',addDays(weekMonday,4));
    await wait(`document.querySelector('#report-class option[value]')&&document.querySelector('#report-class').options.length>1`,'frozen class options');
    await setValue('report-class',raw.lessons[0].classId);
    await wait(`document.querySelector('.reports-results .session-lesson-notes')?.textContent.includes('Synthetic earlier Tuesday notes')||[...document.querySelectorAll('.reports-results .session-lesson-notes')].some(e=>e.textContent.includes('Synthetic earlier Tuesday notes'))`,'dated report planning');
    const checks=await evaluate(`([...document.querySelectorAll('.reports-entry')].map(e=>({date:e.querySelector('.reports-entry-date').textContent,className:e.querySelector('.session-class')?.textContent,title:e.querySelector('.session-lesson-title')?.textContent,notes:e.querySelector('.session-lesson-notes')?.textContent})))`);
    for(const l of raw.lessons.filter(l=>!l.cancelled)){assert.ok(checks.some(r=>r.className===l.className&&r.title===l.title&&r.notes===l.notes),'displayed frozen labels and planning match SQL '+l.id);}
    results.push(width+'px Monitor matches per-date SQL labels and planning');
    await check(`document.documentElement.scrollWidth<=innerWidth+1`,width+'px Monitor fits without layout overflow');
    await evaluate(`(()=>{window.__p35Download=null;URL.createObjectURL=blob=>{window.__p35Bytes=blob.arrayBuffer().then(b=>Array.from(new Uint8Array(b)));return 'blob:synthetic'};HTMLAnchorElement.prototype.click=function(){window.__p35Download=this.download;};})()`);
    await click('Export Excel');
    const bytes=await evaluate('window.__p35Bytes'),zip=unzipSync(new Uint8Array(bytes)),sheet=strFromU8(zip['xl/worksheets/sheet1.xml']);
    assert.match(sheet,/Synthetic earlier Tuesday notes/);assert.match(sheet,/Published room|Year 9 English/);assert.equal((sheet.match(/<col /g)||[]).length,6);assert.ok(zip['xl/worksheets/sheet2.xml']);results.push(width+'px Excel keeps two sheets and six columns with dated planning');
    await screenshot(width+'-reports');
    await fetch(server.url+'/__fixture/control',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({incompleteRead:true})});
    await setValue('report-to',addDays(weekMonday,3));await wait(`document.body.textContent.includes('Could not load Class Monitor.')`,'incomplete read fails closed');
    await check(`!document.querySelector('.reports-results')&&[...document.querySelectorAll('.reports-actions button')].every(b=>b.disabled)&&document.getElementById('report-class').value===${JSON.stringify(raw.lessons[0].classId)}&&document.getElementById('report-from').value===${JSON.stringify(weekMonday)}`,width+'px incomplete source disables export/print without legacy fallback or losing filters');
    await setValue('report-from',addDays(weekMonday,5));await setValue('report-to',addDays(weekMonday,6));
    await wait(`document.body.textContent.includes('Could not load Class Monitor.')`,'weekend-only source also fails closed');
    await check(`!document.querySelector('.reports-results')&&[...document.querySelectorAll('.reports-actions button')].every(b=>b.disabled)`,width+'px weekend-only range still requires an explicit source decision');
    await fetch(server.url+'/__fixture/control',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({incompleteRead:false})});await setValue('report-from',weekMonday);await setValue('report-to',addDays(weekMonday,3));await wait(`!!document.querySelector('.reports-results .session-lesson-notes')`,'report recovery');

    await send('Emulation.setEmulatedMedia',{media:'print'});const pdf=await send('Page.printToPDF',{printBackground:true,preferCSSPageSize:true});await writeFile(path.join(out,width+'-report.pdf'),Buffer.from(pdf.data,'base64'));const pdfDocument=await getDocument({data:new Uint8Array(Buffer.from(pdf.data,'base64'))}).promise;let printed='';for(let page=1;page<=pdfDocument.numPages;page++)printed+=(await(await pdfDocument.getPage(page)).getTextContent()).items.map(i=>i.str).join(' ');assert.match(printed,/Synthetic earlier Tuesday notes/);assert.ok(printed.includes('Year 9 English'));await pdfDocument.destroy?.();await send('Emulation.setEmulatedMedia',{media:''});results.push(width+'px existing print layout renders dated report');
    await navigate('/settings/notifications');
    for(const offset of [0,1,2]){
      const date=addDays(weekMonday,offset),lesson=raw.lessons.find(l=>l.date===date&&!l.cancelled);
      await setValue('morning-preview-date',date);await wait(`document.querySelector('.morning-preview-content')?.textContent.includes(${JSON.stringify(lesson.className)})`,'summary date '+date);
      await check(`document.querySelector('.morning-preview-content').textContent.includes(${JSON.stringify(lesson.title)})`,width+'px summary '+date+' uses frozen class and title');
    }
    await setValue('morning-preview-date',addDays(weekMonday,3));await wait(`document.body.textContent.includes('No morning summary — This date is a saved holiday or closure.')`,'dated holiday summary suppressed');results.push(width+'px frozen INSET suppresses preview');
    await screenshot(width+'-summary-closure');
  }
  await navigate('/settings/notifications');
  await evaluate(`(()=>{const e=document.querySelector('select[aria-label="Synthetic account"]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(e,'5');e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await wait(`document.querySelector('aside')?.dataset.academicYearId===${JSON.stringify(server.scenes[5].academicYearId)}&&document.querySelector('aside')?.dataset.sourceYearId===${JSON.stringify(server.scenes[5].academicYearId)}&&!!document.querySelector('#morning-preview-date')`,'Teacher B scoped preview');
  const bWeek=await rawWeek(5);await setValue('morning-preview-date',server.scenes[5].date);
  await wait(`document.querySelector('.morning-preview-content')?.textContent.includes(${JSON.stringify(server.scenes[5].date)})`,'A/B effective preview');
  await check(`document.querySelector('.morning-preview-content').textContent.includes(${JSON.stringify('Week '+(bWeek.weekCode===0?'A':'B'))})`,'Teacher B summary uses authoritative calendar-counted A/B phase');
  // Presentation comparisons use one identical synthetic week through the
  // exact-base renderer and new data adapter. Approved note is normalized.
  const comparisons=[];
  for(const width of [1365,390])for(const summary of [false,true])for(const scenario of ['normal','empty','school','public']){
    const empty=scenario==='empty',calendar=['school','public'].includes(scenario)?scenario:'';
    await send('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:false});const pair=[];
    for(const before of [true,false]){
      await navigate('/__p35/compare?before='+(before?1:0)+'&summary='+(summary?1:0)+'&empty='+(empty?1:0)+'&calendar='+calendar);
      if(empty){await wait(`document.body.textContent.includes('Save a timetable layout')&&!document.body.textContent.includes('Loading Class Monitor')&&!document.body.textContent.includes('Loading daily summary preview')`,'empty-year guidance');await check(`!document.body.textContent.includes('Could not load')`,'empty-year retains existing setup guidance without new load error');}
      else if(!summary){await setValue('report-class','class');await wait(`document.querySelector('.reports-results')`,'comparison report');await click('Show all lessons');}
      else if(calendar)await wait(`document.body.textContent.includes('No morning summary — This date is a saved holiday or closure.')`,'calendar suppresses summary');
      else await wait(`document.querySelector('.morning-preview-content')`,'comparison summary');
      if(calendar)await check(summary?`document.body.textContent.includes('No morning summary — This date is a saved holiday or closure.')`:`document.querySelectorAll('.reports-holiday').length===1`,width+'px '+calendar+' calendar retains grouped existing presentation');
      if(summary)await wait(`!document.body.textContent.includes('Loading morning summary preferences.')&&!document.body.textContent.includes('Loading daily summary preview.')`,'settled summary comparison');
      pair.push(await evaluate(`(()=>{const root=document.querySelector('.reports-page,.morning-summary');return {text:root.innerText,rects:[...root.querySelectorAll('h1,h2,h3,button,input,select,.reports-entry,.lesson-card,.morning-preview-content')].map(e=>{const r=e.getBoundingClientRect();return [e.tagName,e.className,Math.round(r.x*100)/100,Math.round(r.y*100)/100,Math.round(r.width*100)/100,Math.round(r.height*100)/100]})};})()`));
      await screenshot(width+'-'+(summary?'summary':'monitor')+(empty?'-empty':calendar?'-'+calendar:'')+'-'+(before?'before':'after'));
    }
    assert.deepEqual(pair[0],pair[1],'same-data baseline/current presentation '+width+' '+summary);comparisons.push({width,summary,empty,calendar,sameData:true,identicalTextAndGeometry:true});
  }
  const safety=await(await fetch(server.url+'/__fixture/safety')).json();assert.deepEqual(safety,{releaseReady:false,activeSelections:0,notificationsEnabled:false});
  await writeFile(path.join(out,'browser-results.json'),JSON.stringify({passed:true,checks:results,comparisons,safety},null,2)+'\n');console.log(results.length+' effective consumer checks and '+comparisons.length+' same-data presentation pairs passed.');
}finally{ws?.close();if(chrome&&chrome.exitCode===null){chrome.kill('SIGTERM');await new Promise(resolve=>{chrome.once('exit',resolve);setTimeout(resolve,3000);});}await server.close();await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
