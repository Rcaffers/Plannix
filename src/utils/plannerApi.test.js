import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlannerApi } from './plannerApi.js';
const scope={userId:'owner'};
test('bearer requests verify account before and after response, never replay writes',async()=>{
 let calls=0,changed=false;const api=createPlannerApi({getSession:async()=>({user:{id:changed?'other':'owner'},access_token:'synthetic'}),fetchImpl:async(_p,init)=>{calls++;assert.equal(init.headers.Authorization,'Bearer synthetic');changed=true;return Response.json({ok:true});}});
 await assert.rejects(api(scope,'/api/planner/commit',{requestId:'original'}),/account changed/);assert.equal(calls,1);
 await assert.rejects(api(scope,'/api/planner/commit',{requestId:'original'}),/account changed/);assert.equal(calls,1);
});
test('network loss preserves one mutation attempt and the domain code remains available',async()=>{
 let calls=0;const api=createPlannerApi({getSession:async()=>({user:{id:'owner'},access_token:'synthetic'}),fetchImpl:async()=>{calls++;throw new TypeError('lost');}});await assert.rejects(api(scope,'/api/planner/commit',{requestId:'original'}),/lost/);assert.equal(calls,1);
 const stale=createPlannerApi({getSession:async()=>({user:{id:'owner'},access_token:'synthetic'}),fetchImpl:async()=>Response.json({message:'changed',code:'PLANS_CHANGED'},{status:422})});await assert.rejects(stale(scope,'/api/planner/commit',{}),e=>e.status===422&&e.code==='PLANS_CHANGED');
});
test('cookie mode uses the current owner/session context and never reads a bearer session',async()=>{
 const context=Object.freeze({userId:'owner',sessionName:'synthetic-cookie-session'});let checked=0,calls=0;const api=createPlannerApi({cookieMode:true,captureContext:id=>{assert.equal(id,'owner');return context;},verifyContext:c=>{assert.equal(c,context);checked++;},getSession:async()=>{throw new Error('Bearer fallback forbidden');},fetchServer:async(path,init,options)=>{calls++;assert.equal(options.operationContext,context);assert.equal(init.headers.Authorization,undefined);assert.equal(init.method,'POST');return Response.json({ok:true});}});
 assert.deepEqual(await api(scope,'/api/planner/preview',{}),{ok:true});assert.equal(calls,1);assert.equal(checked,2);
});
