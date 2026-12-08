// Explicit synthetic fixture required; never accepts a database URL.
import {createPlannerPreviewServer} from '../server/testing/plannerPreviewServer.js';
import {readFile,writeFile} from 'node:fs/promises';
const file=process.env.PLANNIX_CALENDAR_FIXTURE,output=process.env.PLANNIX_CALENDAR_SERVING;
if(!file||!output)throw Error('Explicit synthetic fixture and serving evidence paths required.');
const state=JSON.parse(await readFile(file,'utf8'));if(!state.syntheticOnly||!state.sourceUnmodified)throw Error('Synthetic clone required.');
const server=await createPlannerPreviewServer(state.container,{dated:true,calendar:true,database:state.database});
await writeFile(output,JSON.stringify({url:server.url,scenes:server.scenes,pid:process.pid,script:process.argv[1],fixture:file},null,2));console.log(server.url);
process.on('SIGTERM',async()=>{await server.close();process.exit(0);});
