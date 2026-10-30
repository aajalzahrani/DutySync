'use strict';
const assert=require('node:assert/strict');
const {normalizeCallableInvocation}=require('../functions/callableInvocation');
const forged={rawRequest:{headers:{}},data:{action:'approve'},auth:{uid:'forged-owner',token:{}}};
let count=0;
for(const actual of [{},{rawRequest:{headers:{}}},{auth:{uid:'real-employee'}},{rawRequest:{},auth:undefined}]){
  const r=normalizeCallableInvocation(forged,actual);assert.equal(r.context,actual);assert.notEqual(r.context.auth?.uid,'forged-owner');count++;
}
const verified={rawRequest:{},data:{action:'load'},auth:{uid:'real-employee'}};
for(const response of [undefined,{sendChunk(){}},{status(){}},{rawResponse:{}}]){assert.equal(normalizeCallableInvocation(verified,response).context,verified);count++;}
for(const v2 of [true,false]){const auth={uid:'same-uid',token:{firebase:{tenant:'another-tenant'}}};assert.throws(()=>v2?normalizeCallableInvocation({...verified,auth}):normalizeCallableInvocation({}, {auth}),e=>e.code==='permission-denied');count++;}
console.log(`PASS Callable auth: ${count} actual-context precedence, unauthenticated spoof denial, v2 streaming and tenant boundaries`);
