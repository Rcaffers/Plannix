// Runner-owned loopback fixture only. No activation, signup or real delivery.
import {createPlannerPreviewServer} from '../server/testing/plannerPreviewServer.js';
const server=await createPlannerPreviewServer(process.env.PLANNIX_P2_TEST_CONTAINER,{dated:true});
console.log('LOCAL_DISPOSABLE_PREVIEW='+server.url+'/timetable');
console.log('Synthetic dated timetable only. Optional local test controls: ?localTest=1');
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,async()=>{await server.close();process.exit(0);});
