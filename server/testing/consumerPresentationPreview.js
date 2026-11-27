// Frozen baseline renderer comparison; no production import or transport.
import {build} from 'vite';import react from '@vitejs/plugin-react';
import {execFileSync} from 'node:child_process';import {mkdtemp,rm,writeFile} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';
const base='23857f9f4e02630746b5727c3aaa6d4c429a56a7';
export async function buildConsumerPresentationPreview(){
 const directory=await mkdtemp(path.join(tmpdir(),'plannix-p35-presentation-'));
 const baseline={};for(const file of ['src/pages/Reports.jsx','src/components/MorningSummaryPanel.jsx'])baseline[file]=execFileSync('git',['show',base+':'+file],{encoding:'utf8'});
 baseline['src/pages/Reports.jsx']=baseline['src/pages/Reports.jsx'].replace('Read-only lessons from the saved dated timetable. This report uses the current period times and repeating pattern; earlier versions of the layout and pattern are not archived. School records do not yet store whether they are holidays or closures, so unclassified ranges are not counted as missed lessons.','Read-only lessons from the saved dated timetable. Published lessons use the schedule and labels saved for each date.');
 const legacy=`export const fetchDatedTimetableSessions=async()=>window.__consumerFixture.dated;export const fetchRecurringTimetableSessions=async()=>({revision:1,weeks:[{weekId:'A',sessions:window.__consumerFixture.dated.sessions}]});`;
 await build({configFile:false,envFile:false,envDir:false,logLevel:'error',plugins:[react(),{name:'frozen-consumer-baseline',enforce:'pre',resolveId(source,importer){
 if(source==='__p35_reference_reports__')return '\0p35:src/pages/Reports.jsx';if(source==='__p35_reference_summary__')return '\0p35:src/components/MorningSummaryPanel.jsx';
 if(importer?.startsWith('\0p35:')){if(source==='../utils/timetableSessionApi.js')return '\0p35-legacy';if(source.startsWith('.'))return path.resolve(path.dirname(importer.slice(5)),source);}
 },load(id){if(id==='\0p35-legacy')return legacy;if(id.startsWith('\0p35:'))return baseline[id.slice(5)];}}],define:{'process.env.NODE_ENV':'"production"','import.meta.env.VITE_API_BASE_URL':'""'},build:{outDir:directory,emptyOutDir:false,lib:{entry:'src/pages/ConsumerPresentation.preview.jsx',formats:['iife'],name:'ConsumerPresentation',fileName:()=>'comparison.js',cssFileName:'comparison'}}});
 await writeFile(path.join(directory,'index.html'),'<!doctype html><html lang="en"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/__p35/assets/comparison.css"><div id="root"></div><script src="/__p35/assets/comparison.js"></script></html>');
 return {directory,register(app){app.get('/__p35/compare',(_req,res)=>res.sendFile(path.join(directory,'index.html')));},close:()=>rm(directory,{recursive:true,force:true})};
}
