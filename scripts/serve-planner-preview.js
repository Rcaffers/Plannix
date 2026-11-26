// Started only by the disposable Python runner; never reads project URLs or .env.
import { createPlannerPreviewServer } from '../server/testing/plannerPreviewServer.js';
const server=await createPlannerPreviewServer(process.env.PLANNIX_P2_TEST_CONTAINER);
console.log('LOCAL_DISPOSABLE_PREVIEW='+server.url+'/settings');
console.log('Before explaining the choices, ask: “What do you think will happen to your Tuesday Year 9 notes?”');
console.log('Synthetic data only. Hosted previews need separate approval. Ctrl-C stops the preview; the runner cleans its database.');
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,async()=>{await server.close();process.exit(0);});
