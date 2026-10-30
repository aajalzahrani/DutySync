'use strict';
// Source-backed Firestore trigger simulation, no Firebase connectivity.
const assert = require('node:assert/strict');
const Module = require('node:module');
const prior = Module._load;
Module._load = function(name,parent,isMain){
 if(name==='firebase-admin/firestore')return {
  FieldValue:{increment:n=>({__increment:n}),serverTimestamp:()=>({__serverTime:true})},
  Timestamp:{fromMillis:n=>({__timestamp:n})},
 };
 return prior.call(this,name,parent,isMain);
};
const {createDashboardCoverageInvalidator}=require('../functions/dashboardCoverageInvalidation.js');
Module._load=prior;
const docs=new Map();
let checks=0;
function eq(a,b,msg){assert.deepEqual(a,b,msg);checks++;}
function ok(a,msg){assert.ok(a,msg);checks++;}
function ref(collection,id){return {path:collection+'/'+id,collection,id};}
const db={
 collection(name){return {doc(id){return ref(name,id);}};},
 async runTransaction(fn){
  const ops=[];
  const tx={
   async get(r){const value=docs.get(r.path);return {exists:!!value,data:()=>value};},
   create(r,data){ops.push({type:'create',ref:r,data});},
   set(r,data,opts){ops.push({type:'set',ref:r,data,opts});},
  };
  await fn(tx);
  for(const op of ops){
   if(op.type==='create' && docs.has(op.ref.path))throw new Error('duplicate receipt');
   const old=docs.get(op.ref.path)||{};
   const next={...old,...op.data};
   if(op.data.revision?.__increment)next.revision=(old.revision||0)+op.data.revision.__increment;
   docs.set(op.ref.path,next);
  }
 },
};
const now=new Date('2026-10-28T10:00:00.000Z');
const handler=createDashboardCoverageInvalidator({db,admin:{},now:()=>now});
function change(status){
 const r=ref('shiftEvents','same-event-doc');
 return {before:{exists:true,ref:r,data:()=>({startDate:'2026-10-28',endDate:'2026-10-28',status:'pending_operation_review'})},after:{exists:true,ref:r,data:()=>({startDate:'2026-10-28',endDate:'2026-10-28',status})}};
}
(async()=>{
 await handler(change('approved_schedule_pending_update'),{eventId:'firebase-write-delivery-1',params:{eventId:'same-event-doc'}});
 eq(docs.get('dashboardCoverageRevisions/2026-10-28')?.revision,1,'one Event mutation invalidates once');
 await handler(change('approved_schedule_pending_update'),{eventId:'firebase-write-delivery-1',params:{eventId:'same-event-doc'}});
 eq(docs.get('dashboardCoverageRevisions/2026-10-28')?.revision,1,'retry same Firebase delivery is deduplicated');
 await handler(change('operation_closed'),{eventId:'firebase-write-delivery-2',params:{eventId:'same-event-doc'}});
 eq(docs.get('dashboardCoverageRevisions/2026-10-28')?.revision,2,'second Firebase delivery on same document invalidates again');
 eq([...docs.keys()].filter(k=>k.startsWith('dashboardCoverageSignalReceipts/')).length,2,'one receipt per delivery, not one per Event document');
 ok(![...docs.keys()].some(k=>k.startsWith('shiftEvents/')),'invalidation simulation never writes actual Event documents');
 console.log(`EVENTS PREMIUM R3 DASHBOARD TRIGGER: ${checks} synthetic assertions PASS (not Firestore Emulator)`);
})().catch(err=>{console.error(err);process.exitCode=1;});
