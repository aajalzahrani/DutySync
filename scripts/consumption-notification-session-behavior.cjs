'use strict';
const assert=require('node:assert/strict');
const {assertNotificationAuthCurrent:check}=require('../functions/notificationServerSession');
(async()=>{
 let reads=0; const auth={getUser:async uid=>{reads++;return {uid,disabled:false,tokensValidAfterTime:new Date(0).toISOString()};}};
 const context={auth:{uid:'synthetic-A',token:{auth_time:100}}};
 for(const ctx of [undefined,{}, {auth:{uid:'synthetic-A',token:{firebase:{tenant:'foreign'}}}}]) await assert.rejects(check(auth,ctx),e=>e.code==='permission-denied');
 assert.equal(reads,0);await check(auth,context);assert.equal(reads,1);
 await assert.rejects(check({getUser:async uid=>({uid,disabled:true})},context),e=>e.code==='permission-denied');
 await assert.rejects(check({getUser:async uid=>({uid,tokensValidAfterTime:new Date(200000).toISOString()})},context),e=>e.code==='permission-denied');
 await assert.rejects(check({getUser:async()=>({uid:'foreign'})},context),e=>e.code==='permission-denied');
 console.log('PASS notification session: missing auth, tenant rejection, valid session, disabled account, revocation, foreign UID; no Firebase operations');
})().catch(e=>{console.error(e);process.exitCode=1;});
