import express from 'express';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {buildTimetableSizingPreview} from '../server/testing/timetableSizingPreview.js';
const out=process.env.PLANNIX_P34_SIZING_OUTPUT;if(!out)throw Error('Explicit sizing evidence directory required.');await mkdir(out,{recursive:true});
const recordOnly=process.env.PLANNIX_P34_SIZING_RECORD_ONLY==='1';
const preview=await buildTimetableSizingPreview(),app=express();preview.register(app);const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base='http://127.0.0.1:'+server.address().port;
const profile=await mkdtemp(path.join(tmpdir(),'plannix-sizing-chrome-'));let chrome,ws,send;const samples=[],differences=[],runtimeErrors=[];
try{
 chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-background-networking','--disable-component-update','--disable-extensions','--no-first-run','--disable-gpu','--no-default-browser-check','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'});
 let port;for(let i=0;i<100;i++){try{port=(await readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0];break;}catch{await new Promise(r=>setTimeout(r,100));}}if(!port)throw Error('Isolated Chrome did not start');
 const page=(await(await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(p=>p.type==='page');ws=new WebSocket(page.webSocketDebuggerUrl);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});let serial=0;const pending=new Map();ws.onmessage=e=>{const v=JSON.parse(e.data);if(v.method==='Runtime.exceptionThrown')runtimeErrors.push(v.params);if(v.id&&pending.has(v.id)){const p=pending.get(v.id);pending.delete(v.id);v.error?p.reject(Error(v.error.message)):p.resolve(v.result);}};
 send=(method,params={})=>new Promise((resolve,reject)=>{const id=++serial;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
 const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result?.value;};
 const wait=async(expression,label)=>{for(let i=0;i<200;i++){if(await evaluate(expression))return;await new Promise(r=>setTimeout(r,100));}await writeFile(path.join(out,'failure.json'),JSON.stringify({label,runtimeErrors,body:await evaluate('document.body.innerText')},null,2));throw Error(label);};
 await send('Page.enable');await send('Runtime.enable');await send('Emulation.setTimezoneOverride',{timezoneId:'Europe/London'});
 const measure=()=>evaluate(`(()=>{const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}};const card=document.querySelector('.project-card'),grid=document.querySelector('.schedule-grid');return {viewport:innerWidth,scale:visualViewport.scale,dpr:devicePixelRatio,bodyWidth:document.documentElement.scrollWidth,card:rect(card),grid:rect(grid),header:rect(document.querySelector('.schedule-head')),titlebar:rect(document.querySelector('.schedule-titlebar')),timeColumn:rect(document.querySelector('.time-col')),columns:[...document.querySelectorAll('.day-col')].map(rect),slots:[...document.querySelectorAll('.day-col .slot')].map(rect),lessons:[...document.querySelectorAll('.lesson-card')].map(rect),mobile:card.classList.contains('project-card--compact-day'),dayLabel:document.querySelector('.schedule-day-label')?.textContent||null,lessonPadding:getComputedStyle(document.querySelector('.lesson-card')).padding,slotPadding:getComputedStyle(document.querySelector('.day-col .slot')).padding,gridRows:getComputedStyle(document.querySelector('.day-col')).gridTemplateRows};})()`);
 const pairs=[...['normal','long-details','split-week'].flatMap(fixture=>[1365,1024,768,767,390,320].map(width=>({fixture,width,shell:'timetable'}))),... [1365,390].map(width=>({fixture:'normal',width,shell:'home'}))];
 for(const pair of pairs){
  const {fixture,width,shell}=pair;const results={};
  await send('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width<768});await send('Emulation.setTouchEmulationEnabled',{enabled:width<768});await send('Emulation.setPageScaleFactor',{pageScaleFactor:1});
  for(const mode of ['live','dated']){
   await send('Page.navigate',{url:base+'/__sizing/'+mode+'?case='+fixture+'&shell='+shell});await wait(`document.querySelectorAll('.lesson-card').length>0`,'render '+mode+' '+fixture);if(mode==='dated')await wait(`document.querySelector('[aria-label="Dated timetable"]')?.getAttribute('aria-busy')==='false'`,'dated read complete');
   await evaluate('document.fonts.ready');await new Promise(r=>setTimeout(r,80));results[mode]=await measure();
   if(mode==='dated') {const fit=await evaluate(`(()=>[...document.querySelectorAll('.session-meta--dated')].every(e=>{const t=e.querySelector('.session-time-range').getBoundingClientRect(),d=e.querySelector('.session-extra-details').getBoundingClientRect();return d.x>=t.right-.5&&d.right<=e.getBoundingClientRect().right+.5&&e.closest('.lesson-card').title.length>0}))()`);if(!fit)throw Error('Period/room details overlap the original time or lack full accessible detail');}
   if(width===1365||width===390){const metrics=await send('Page.getLayoutMetrics');await send('Page.captureScreenshot',{captureBeyondViewport:true,clip:{x:0,y:0,width,height:Math.min(3000,Math.ceil(metrics.cssContentSize.height)),scale:1}}).then(r=>writeFile(path.join(out,`${shell}-${fixture}-${width}-${mode}.png`),Buffer.from(r.data,'base64')));}
   if(width<768){await evaluate(`(()=>{const date=new Date(document.querySelector('.schedule-date-input').value+'T12:00:00Z');document.querySelector(date.getUTCDay()===1?'[aria-label="Next day"]':'[aria-label="Previous day"]').click();})()`);await new Promise(r=>setTimeout(r,50));results[mode+'AfterDayNavigation']=await measure();}
  }
  const compare=(a,b,context)=>{
   if(a.viewport!==b.viewport||a.scale!==1||b.scale!==1||a.dpr!==1||b.dpr!==1)throw Error('Viewport or 100% zoom mismatch');
   const eq=(label,left,right)=>{if(typeof left==='number'){if(Math.abs(left-right)>.5)differences.push({...pair,context,metric:label,live:left,dated:right,delta:right-left});}else if(left!==right)differences.push({...pair,context,metric:label,live:left,dated:right});};
   for(const box of ['card','grid','header','titlebar','timeColumn'])for(const field of ['x','y','width','height'])eq(box+'.'+field,a[box][field],b[box][field]);
   for(const group of ['columns','slots','lessons']){eq(group+'.length',a[group].length,b[group].length);for(let i=0;i<Math.min(a[group].length,b[group].length);i++)for(const field of ['width','height'])eq(`${group}[${i}].${field}`,a[group][i][field],b[group][i][field]);}
   for(const field of ['mobile','lessonPadding','slotPadding','bodyWidth'])eq(field,a[field],b[field]);
   if(width<768){eq('dayLabel',a.dayLabel,b.dayLabel);if(b.bodyWidth>width)throw Error('Mobile page overflow');}
  };
  compare(results.live,results.dated,'initial');if(width<768)compare(results.liveAfterDayNavigation,results.datedAfterDayNavigation,'day navigation');
  samples.push({...pair,...results});
 }
 if(runtimeErrors.length)throw Error('Runtime exceptions: '+JSON.stringify(runtimeErrors));
 const report={passed:recordOnly?null:differences.length===0,recordOnly,reference:preview.reference,zoom:'100%',tolerancePx:.5,matchedPairs:samples.length,measurements:samples,differences,syntheticOnly:true,productionAccessed:false};await writeFile(path.join(out,'sizing-results.json'),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({recordOnly,pairs:samples.length,differences:differences.length}));if(!recordOnly&&differences.length)throw Error('Timetable geometry differs from the existing layout; see sizing-results.json');
}catch(error){await writeFile(path.join(out,'failure.txt'),String(error));if(send)try{await send('Page.captureScreenshot').then(r=>writeFile(path.join(out,'failure.png'),Buffer.from(r.data,'base64')));}catch{}throw error;}
finally{ws?.close();chrome?.kill();await new Promise(r=>server.close(r));await preview.close();await rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:200});}
