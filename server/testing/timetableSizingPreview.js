// Loopback-only, read-only reference viewer. Never imported by the production app.
import {spawnSync} from 'node:child_process';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {build} from 'vite';
import react from '@vitejs/plugin-react';
export const referenceCommit='b44f8f08d2d843347b8cb7c988d78a26225f6cb9';
const referenceFiles=['src/components/ProjectCard.jsx','src/components/ProjectCard.css','src/components/ProjectGrid.css','src/styles/base.css','src/App.css'];
const readReference=file=>{const r=spawnSync('git',['show',referenceCommit+':'+file],{encoding:'utf8'});if(r.status!==0)throw Error('Local live-layout source reference unavailable');return r.stdout;};
export async function buildTimetableSizingPreview(){
 const directory=await mkdtemp(path.join(tmpdir(),'plannix-sizing-local-'));
 const hashes=Object.fromEntries(referenceFiles.map(file=>[file,createHash('sha256').update(readReference(file)).digest('hex')]));
 const virtualCard='\0plannix-live-card.jsx',virtualCss='\0plannix-live-card.css',stub='\0plannix-unused-sizing-component.jsx';
 try{for(const reference of [true,false]){
  const folder=path.join(directory,reference?'live':'dated');
  await build({configFile:false,envFile:false,envDir:false,plugins:[{name:'local-live-layout-reference',enforce:'pre',resolveId(source,importer){
   if(source==='virtual:plannix-live-card')return reference?virtualCard:stub;
   if(reference&&importer?.endsWith('/TimetableSizing.preview.jsx')&&source==='../components/DatedTimetable')return stub;
   if(importer===virtualCard&&source==='./ProjectCard.css')return virtualCss;
   if(importer===virtualCard&&source.startsWith('.'))return this.resolve(path.resolve('src/components',source));
   if(importer?.endsWith('/TimetableEvents.jsx')&&source==='../utils/eventApi.js')return path.resolve('server/testing/plannerPreviewServices.js');
  },load(id){if(id===virtualCard)return readReference('src/components/ProjectCard.jsx');if(id===virtualCss)return readReference('src/components/ProjectCard.css');if(id===stub)return 'export default function Unused(){return null}';}},react()],logLevel:'error',define:{'process.env.NODE_ENV':'"production"','import.meta.env.VITE_API_BASE_URL':'""','import.meta.env.PLANNIX_SIZING_REFERENCE':JSON.stringify(reference)},build:{outDir:folder,emptyOutDir:false,lib:{entry:'src/pages/TimetableSizing.preview.jsx',formats:['iife'],name:'SizingPreview',fileName:()=>'sizing.js',cssFileName:'sizing'}}});
  await writeFile(path.join(folder,'index.html'),`<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/__sizing/${reference?'live':'dated'}/sizing.css"><title>Read-only synthetic timetable sizing</title></head><body><div id="root"></div><script src="/__sizing/${reference?'live':'dated'}/sizing.js"></script></body></html>`);
 }
 const page=`<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Local timetable size comparison</title><style>body{margin:0;background:#f2eee8;font:16px system-ui;color:#111}header{padding:16px}a{color:#22564e}iframe{display:block;width:100%;height:1000px;border:0}h2{margin:0;padding:16px}p{max-width:75ch}label{margin-right:16px}</style></head><body><header><h1>Local timetable size comparison</h1><p>Read-only synthetic data. Both frames use the same browser width and zoom. Set browser zoom to 100%. The reference is existing layout source at ${referenceCommit.slice(0,7)}; no production account or site is accessed. Each shows identical periods, classes and planning. Full period/room names remain in the updated lesson dialog and accessible labels.</p><p><a href="/timetable">Back to editable preview</a> · <a href="?case=normal">Normal timetable</a> · <a href="?case=long-details">Long labels and notes</a> · <a href="?case=split-week">Wednesday change</a> · <a href="?case=unbroken-details">Unbroken long labels</a> · <a href="?case=unassigned">Unassigned teaching periods</a></p><p>Resize this window for desktop/mobile; each frame fills the same width. Measurements and matched screenshots are recorded in the review report.</p></header><h2>Existing layout reference</h2><iframe title="Existing timetable layout" src="/__sizing/live${'?case=CASE'}"></iframe><h2>P3.4 dated timetable</h2><iframe title="P3.4 dated layout" src="/__sizing/dated${'?case=CASE'}"></iframe></body></html>`;
 return {directory,reference:{commit:referenceCommit,hashes},register(app){app.get('/__local-timetable-comparison',(req,res)=>res.type('html').send(page.replaceAll('CASE',encodeURIComponent(['normal','long-details','split-week','unbroken-details','unassigned'].includes(req.query.case)?req.query.case:'normal'))));for(const mode of ['live','dated']){app.get('/__sizing/'+mode,(_req,res)=>res.sendFile(path.join(directory,mode,'index.html')));app.get('/__sizing/'+mode+'/sizing.js',(_req,res)=>res.sendFile(path.join(directory,mode,'sizing.js')));app.get('/__sizing/'+mode+'/sizing.css',(_req,res)=>res.sendFile(path.join(directory,mode,'sizing.css')));}app.get('/__sizing/reference',(_req,res)=>res.json({commit:referenceCommit,hashes}));},close:()=>rm(directory,{recursive:true,force:true})};
 }catch(error){await rm(directory,{recursive:true,force:true});throw error;}
}
