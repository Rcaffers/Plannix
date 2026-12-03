// An existing isolated synthetic clone only; never a URL or a production target.
import {readFile,writeFile} from 'node:fs/promises';import {spawnSync} from 'node:child_process';
import {createPersonalSetupPreviewServer} from '../server/testing/personalSetupPreviewServer.js';
const file=process.env.PLANNIX_TEACHING_DAY_STATE;if(!file?.startsWith('/private/tmp/'))throw Error('Explicit local synthetic state required');
const s=JSON.parse(await readFile(file));const c=JSON.parse(spawnSync('docker',['inspect',s.container],{encoding:'utf8'}).stdout)[0];
if(!s.syntheticOnly||c.Id!==s.sourceContainerId||c.HostConfig.NetworkMode!=='none'||!/^teaching_day_[a-f0-9]+$/.test(s.database))throw Error('Synthetic identity mismatch');
const server=await createPersonalSetupPreviewServer(s.container,{database:s.database});
await writeFile(file.replace(/[^/]+$/,'teaching-day-preview.json'),JSON.stringify({url:server.url,pid:process.pid,stateFile:file,accounts:server.accounts,syntheticOnly:true},null,2));
console.log('TEACHING_DAY_PREVIEW='+server.url+'/setup');
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,async()=>{await server.close();process.exit(0);});
