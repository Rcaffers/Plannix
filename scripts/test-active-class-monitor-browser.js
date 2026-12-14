import assert from 'node:assert/strict';
import {build} from 'vite';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {execFileSync,spawn} from 'node:child_process';
import {createServer} from 'node:http';
import path from 'node:path';
import readExcelFile from 'read-excel-file/node';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
const base='c76a581a360a10130eba22bc60d1d177e674bb7c';
const output=path.resolve(process.argv.find(a=>a.startsWith('--output='))?.slice(9)||'/private/tmp/plannix-class-monitor-active-review');
const serve=process.argv.includes('--serve');
await mkdir(output,{recursive:true});
const baseline=path.join(output,'Reports.before.jsx');
await writeFile(baseline,execFileSync('git',['show',`${base}:src/pages/Reports.jsx`]));
const preview=path.resolve('src/pages/Reports.active-lessons.preview.jsx');
const mocked=['../context/AcademicYearContext.jsx','../context/ClassContext.jsx','../context/TimetableLayoutContext.jsx','../context/TimetableSessionContext.jsx','../utils/timetableSessionApi.js'];
const publicDir=path.join(output,'preview');
await build({configFile:false,logLevel:'error',define:{'process.env.NODE_ENV':'"production"'},esbuild:{jsx:'automatic'},plugins:[{name:'synthetic-report',enforce:'pre',resolveId(source,importer){if(source==='__baseline_reports__')return baseline;if(importer===baseline||importer?.endsWith('/Reports.jsx')){if(mocked.includes(source))return preview;if(importer===baseline){if(source.startsWith('.'))return path.resolve('src/pages',source);return this.resolve(source,path.resolve('src/pages/Reports.jsx'),{skipSelf:true});}}}}],build:{outDir:publicDir,emptyOutDir:true,lib:{entry:preview,formats:['iife'],name:'ActiveMonitorPreview',fileName:()=>'preview.js',cssFileName:'preview'}}});
await writeFile(path.join(publicDir,'index.html'),'<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="preview.css"></head><body><div id="root"></div><script>window.fetch=()=>Promise.reject(Error("Network disabled in synthetic preview"))</script><script src="preview.js"></script></body></html>');
const server=createServer(async(req,res)=>{const file=req.url.split('?')[0];try{const name=file.endsWith('.js')?'preview.js':file.endsWith('.css')?'preview.css':'index.html';res.setHeader('Content-Type',name.endsWith('.js')?'text/javascript':name.endsWith('.css')?'text/css':'text/html');res.end(await readFile(path.join(publicDir,name)));}catch{res.writeHead(404);res.end();}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url=`http://127.0.0.1:${server.address().port}/reports`;
let chrome,socket;let checks=0;const results=[];
try{
 chrome=spawn(process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless','--disable-background-networking','--disable-component-update','--no-first-run','--disable-gpu','--remote-debugging-port=0',`--user-data-dir=${output}/chrome-profile`,'about:blank'],{stdio:['ignore','ignore','pipe']});
 const ws=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Chrome startup timeout')),20000);chrome.on('error',reject);chrome.stderr.on('data',chunk=>{const m=String(chunk).match(/DevTools listening on (ws:\/\/[^\s]+)/);if(m){clearTimeout(timer);resolve(m[1]);}});});
 socket=new WebSocket(ws);await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});let serial=0;const pending=new Map();
 let onLoaded;
 socket.onmessage=e=>{const m=JSON.parse(e.data);if(m.method==='Page.loadEventFired')onLoaded?.();const p=pending.get(m.id);if(p){pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);}};
 const send=(method,params={},sessionId)=>new Promise((resolve,reject)=>{const id=++serial;const timer=setTimeout(()=>reject(Error(method+' timed out')),20000);pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}));});
 const target=(await send('Target.getTargets')).targetInfos.find(t=>t.type==='page');
 const {sessionId}=await send('Target.attachToTarget',{targetId:target.targetId,flatten:true});
 await send('Page.enable',{},sessionId);
 const navigate=async(url)=>{const loaded=new Promise(resolve=>{onLoaded=resolve;});await send('Page.navigate',{url},sessionId);await loaded;onLoaded=null;};
 const evaluate=async(expression)=>{const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true},sessionId);if(r.exceptionDetails)throw Error(r.exceptionDetails.text+': '+r.result?.description);return r.result.value;};
 const wait=async(expression)=>evaluate(`new Promise((resolve,reject)=>{let n=0;const t=setInterval(()=>{if(${expression}){clearInterval(t);resolve(true)}else if(++n>200){clearInterval(t);reject(Error('Preview wait timeout'))}},25)})`);
 const click=async(text)=>evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(text)}).click()`);
 const input=async(selector,value)=>evaluate(`(()=>{const n=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(n instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value').set.call(n,${JSON.stringify(value)});n.dispatchEvent(new Event('change',{bubbles:true}));n.dispatchEvent(new Event('input',{bubbles:true}));})()`);
 const titles=()=>evaluate(`[...document.querySelectorAll('.reports-results .session-lesson-title')].map(n=>n.textContent)`);
 const check=(value,label)=>{assert.ok(value,label);checks++;};
 const full=['Active past','Active old-tuesday','Active new-wednesday','Active next-monday'];
 const geometry=()=>evaluate(`(()=>{const rect=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return [r.x,r.y,r.width,r.height,s.backgroundColor,s.fontSize,s.borderRadius,s.padding,s.display]};return {card:rect(document.querySelector('.reports-card')),filters:[...document.querySelectorAll('.reports-filters input,.reports-filters select')].map(rect),lessons:[...document.querySelectorAll('.reports-entry')].map(rect),scroll:document.documentElement.scrollWidth,width:innerWidth}})()`);
 await navigate(url);
 await wait('window.activeMonitorFixture');
 const initial=JSON.stringify(await evaluate('window.activeMonitorFixture.lessons'));
 for(const width of [1365,390]){
  await send('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width===390},sessionId);
  const measurements=[];
  for(const before of [false,true]){
   await navigate(url+(before?'?baseline=1':''));
   await wait("document.querySelector('#report-class option[value=\"50000000-0000-4000-8000-000000000001\"]')");
   await input('#report-class','50000000-0000-4000-8000-000000000001');await wait("document.querySelector('.reports-results') && !document.querySelector('.reports-actions button').disabled");
   check(JSON.stringify(await titles())===JSON.stringify(full.slice(2)),`${width} default display excludes past and cancelled lessons`);
   await click('Show all lessons');await wait("document.querySelector('.reports-actions button[aria-pressed=false]')");
   check(JSON.stringify(await titles())===JSON.stringify(full),`${width} Show all retains past active lessons, excludes all six cancellations`);
   check(await evaluate(`!document.querySelector('.reports-entry--closure')&&!document.querySelector('.reports-results').textContent.includes('Retained cancelled')`),`${width} no cancelled planning rendered`);
   check(initial===JSON.stringify(await evaluate('window.activeMonitorFixture.lessons')),`${width} immutable original records, notes and links`);
   await input('#report-from','2026-11-30');await input('#report-to','2026-12-18');await wait("document.querySelector('.reports-results') && !document.querySelector('.reports-actions button').disabled");
   await evaluate(`new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`);
   measurements.push(await geometry());
   const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true},sessionId);await writeFile(path.join(output,`${width}-${before?'before':'after'}.png`),Buffer.from(shot.data,'base64'));
   if(!before){
    // Capture the actual download bytes; do not navigate away or touch server data.
    await evaluate(`window.capturedWorkbook=null;URL.createObjectURL=b=>{b.arrayBuffer().then(a=>window.capturedWorkbook=Array.from(new Uint8Array(a)));return 'blob:synthetic';};HTMLAnchorElement.prototype.click=function(){};`);
    await click('Export Excel');await wait('window.capturedWorkbook');
    const bytes=Buffer.from(await evaluate('window.capturedWorkbook'));await writeFile(path.join(output,`${width}-all.xlsx`),bytes);
    const workbook=await readExcelFile(bytes),sheet=workbook.find(s=>s.sheet==='Class Monitor').data;
    check(JSON.stringify(sheet.slice(1).filter(r=>r[5]==='Lesson').map(r=>r[3]))===JSON.stringify(full),`${width} Excel active rows exactly match screen`);
    check(sheet[0].length===6&&workbook.length===2,`${width} Excel six columns and two sheets unchanged`);
    check(!JSON.stringify(sheet).includes('Retained cancelled'),`${width} Excel excludes retained cancelled notes/titles`);
    await send('Emulation.setEmulatedMedia',{media:'print'},sessionId);
    const pdfData=await send('Page.printToPDF',{printBackground:false,preferCSSPageSize:true},sessionId);const pdfBytes=Buffer.from(pdfData.data,'base64');await writeFile(path.join(output,`${width}-report.pdf`),pdfBytes);
    const task=getDocument({data:new Uint8Array(pdfBytes),useSystemFonts:true}),pdf=await task.promise;let text='';for(let i=1;i<=pdf.numPages;i++)text+=(await(await pdf.getPage(i)).getTextContent()).items.map(t=>t.str).join(' ');await task.destroy();
    check(full.every(t=>text.includes(t))&&!text.includes('Retained cancelled')&&!text.includes('Lesson not held'),`${width} A4 print includes past active lessons and excludes cancellations`);
    await send('Emulation.setEmulatedMedia',{media:'screen'},sessionId);
    await click('Hide past lessons');await wait("document.querySelector('.reports-actions button[aria-pressed=true]')");
    await evaluate('window.capturedWorkbook=null');await click('Export Excel');await wait('window.capturedWorkbook');
    const filtered=(await readExcelFile(Buffer.from(await evaluate('window.capturedWorkbook')))).find(s=>s.sheet==='Class Monitor').data;
    check(JSON.stringify(filtered.slice(1).filter(r=>r[5]==='Lesson').map(r=>r[3]))===JSON.stringify(await titles()),`${width} hide-past Excel matches filtered report exactly`);
    check(await evaluate('window.activeMonitorFixture.writes===0'),`${width} read-only preview makes no mutation`);
   }
  }
  assert.deepEqual(measurements[0],measurements[1],`${width} active report geometry/style equals exact base with identical active data`);checks++;
  check(measurements[0].scroll===width,`${width} report fits viewport`);results.push({width,sameDataLayoutMatch:true,measurements:measurements[0]});
 }
 // Leave the current version, not the baseline comparison, ready for review.
 await navigate(url);
 await writeFile(path.join(output,'browser-results.json'),JSON.stringify({base,passed:true,checks,comparisons:results,preview:url,synthetic:true,productionAccess:false,notificationsEnabled:false},null,2)+'\n');
 console.log(`${checks} dated report checks passed; desktop/mobile preview: ${url}`);
}finally{socket?.close();if(chrome&&chrome.exitCode===null){chrome.kill();await new Promise(resolve=>{chrome.once('exit',resolve);setTimeout(resolve,3000);});}if(!serve)server.close();}
if(serve){console.log('Synthetic preview remains running on loopback only. Ctrl-C stops only this preview.');process.on('SIGTERM',()=>server.close(()=>process.exit(0)));process.on('SIGINT',()=>server.close(()=>process.exit(0)));}
