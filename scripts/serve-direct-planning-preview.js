// Operator-started loopback preview using only a newly created synthetic clone.
import {readFile,writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {createPlannerPreviewServer} from '../server/testing/plannerPreviewServer.js';
const statePath=process.env.PLANNIX_LESSON_UI_STATE;
if(!statePath)throw Error('An explicit synthetic clone state is required.');
const state=JSON.parse(await readFile(statePath,'utf8'));
if(!state.syntheticOnly||!/^lesson_ui_[a-f0-9]{10}$/.test(state.database))throw Error('A separate synthetic lesson UI clone is required.');
const inspect=spawnSync('docker',['inspect',state.container],{encoding:'utf8'});
if(inspect.status||JSON.parse(inspect.stdout)[0].Id!==state.containerId)throw Error('Synthetic clone container identity changed.');
const server=await createPlannerPreviewServer(state.container,{dated:true,planningSequence:true,database:state.database});
const result={...state,pid:process.pid,url:server.url+'/timetable',controls:server.url+'/timetable?localTest=1',scenes:server.scenes,notificationsEnabled:false,releaseReady:false};
await writeFile(statePath.replace(/\.json$/, '-serving.json'),JSON.stringify(result,null,2)+'\n');
console.log('LOCAL_SYNTHETIC_PREVIEW='+result.url);
let closing=false;
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,async()=>{if(closing)return;closing=true;await server.close();console.log('Preview stopped; synthetic database retained.');process.exit(0);});
