// Disposable synthetic preview only. No delivery or activation.
import {createPlannerPreviewServer} from '../server/testing/plannerPreviewServer.js';
const server=await createPlannerPreviewServer(process.env.PLANNIX_P2_TEST_CONTAINER,{dated:true,consumers:true});
console.log('LOCAL_DISPOSABLE_PREVIEW='+server.url+'/reports');
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,async()=>{await server.close();process.exit(0);});
