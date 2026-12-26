'use strict';
const assert=require('node:assert/strict'),p=require('node:path');
const projectId=process.env.GCLOUD_PROJECT;
if(!projectId?.startsWith('demo-')||!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST||''))throw Error('Local demo Emulator only');
const admin=require(p.resolve(__dirname,'../functions/node_modules/firebase-admin'));
const {productionFunction}=require('./helpers/production-source-harness.cjs');
const swaps=require('../functions/swapDecision');
const {createEmployeeAuthorityMutationHandler}=require('../functions/employeeAuthorityMutation');
const {createShiftEventMutationHandler}=require('../functions/shiftEventMutation');
const identity=require('../functions/employeeIdentity');
const app=admin.initializeApp({projectId},'business-real'),db=app.firestore(),results=[];
// Use the actual production streaming/transaction settings, not SDK defaults.
require('./helpers/firestore-production-settings.cjs')(db);
class HttpsError extends Error{constructor(code,message){super(message);this.code=code;}}
async function test(name,fn){await fn();results.push({name,pass:true});console.log('PASS '+name);}
async function main(){
  const fixture='scripts/swap-auto-approval-smoke.js';
  const shift=productionFunction(fixture,'shift',{}),roster=productionFunction(fixture,'roster',{shift});
  const coverageMember=productionFunction(fixture,'coverageMember',{}),coverageSummary=productionFunction(fixture,'coverageSummary',{coverageMember});
  const seedVerifiedNotificationPrincipal=productionFunction(fixture,'seedVerifiedNotificationPrincipal',{assert});
  const baseSeed=productionFunction(fixture,'baseSeed',{roster,coverageSummary,seedVerifiedNotificationPrincipal});
  const seed=JSON.parse(JSON.stringify(baseSeed(false)));for(const [path,data]of Object.entries(seed))await db.doc(path).set(data);
  const actor=async id=>{const snap=await db.doc('employees/'+id).get();return{id,callerUid:'uid_'+id,data:snap.data()};};
  const now=new Date('2026-08-05T12:00:00Z');let created;
  await test('Actual Swap server transaction creates legitimate request and notification atomically',async()=>{created=await swaps.createSwapRequestTransaction({db,admin,actor:await actor('1001'),payload:{toUserId:'1002',yourShiftDate:'2026-08-10',colleagueShiftDate:'2026-08-13',requestMode:'manual'},now});assert.equal((await db.doc('swaps/'+created.swapId).get()).data().status,'pending_b');assert((await db.collection('notifications').get()).size>0);});
  await test('Wrong participant cannot respond or partially write',async()=>{const before=(await db.doc('swaps/'+created.swapId).get()).data();await assert.rejects(()=>swaps.respondToSwapTransaction({db,admin,actor:{id:'1003',callerUid:'uid_1003',data:{employeeId:'1003',role:'employee',isActive:true}},swapId:created.swapId,response:'accept',now}),e=>e.code==='permission-denied');assert.deepEqual((await db.doc('swaps/'+created.swapId).get()).data(),before);});
  await test('Concurrent same-user Swap acceptance is idempotent on real Firestore',async()=>{const b=await actor('1002');const r=await Promise.all([0,1].map(()=>swaps.respondToSwapTransaction({db,admin,actor:b,swapId:created.swapId,response:'accept',now})));assert(r.some(x=>x.idempotent===true));assert.equal((await db.doc('swaps/'+created.swapId).get()).data().status,'pending_supervisor');});
  await test('Operation finalizes the legitimate Swap through actual server code',async()=>{await swaps.finalizeSwapDecisionTransaction({db,admin,actor:await actor('9001'),swapId:created.swapId,decision:'approved',now});assert.equal((await db.doc('swaps/'+created.swapId).get()).data().status,'approved');});
  for(const [id,role]of [['8000','operation'],['7838','owner'],['3003','owner']])await db.doc('employees/'+id).set({employeeId:id,employeeIdNormalized:id,fullName:'Synthetic '+role,role,isActive:true,authUid:'uid_'+id});
  const mutate=createEmployeeAuthorityMutationHandler({admin,db,canonicalEmployeeId:identity.canonicalEmployeeId,normalizeRole:v=>String(v),evaluateEmployeeAccess:identity.evaluateEmployeeAccess,todayIsoRiyadh:()=> '2026-10-16',HttpsError});
  await test('Operation edits ordinary employee through server-authoritative transaction',async()=>{await mutate({action:'upsert_records',records:[{documentId:'1001',create:false,fields:{fullName:'Synthetic updated'}}]},{auth:{uid:'uid_8000'}});assert.equal((await db.doc('employees/1001').get()).data().updatedBy,'8000');});
  await test('Operation cannot edit protected Owner or grant elevated role',async()=>{await assert.rejects(()=>mutate({action:'upsert_records',records:[{documentId:'3003',create:false,fields:{fullName:'forged'}}]},{auth:{uid:'uid_8000'}}),e=>e.code==='permission-denied');await assert.rejects(()=>mutate({action:'upsert_records',records:[{documentId:'1001',create:false,fields:{role:'owner'}}]},{auth:{uid:'uid_8000'}}),e=>e.code==='permission-denied');});
  await test('Primary Owner retains privileged employee administration',async()=>{await mutate({action:'upsert_records',records:[{documentId:'3003',create:false,fields:{fullName:'Synthetic owner updated'}}]},{auth:{uid:'uid_7838'}});assert.equal((await db.doc('employees/3003').get()).data().fullName,'Synthetic owner updated');});
  const date='2026-10-20';
  await db.doc('employeeRosters/cc_1001_2026_p10').set({employeeId:'1001',employeeIdNormalized:'1001',rosterType:'cc',shifts:{[date]:{code:'N12',rosterType:'cc',year:2026,period:10}}});
  await db.doc('rosterDailyCoverage/'+date+'_cc').set({date,rosterType:'cc',onDutyStaffNight:[{employeeId:'1001',employeeIdNormalized:'1001',shiftCode:'N12',shift:'night',area:'cc',rosterType:'cc'}]});
  const events=createShiftEventMutationHandler({functions:{https:{HttpsError}},admin,db,normalizeRole:v=>String(v),canonicalEmployeeId:identity.canonicalEmployeeId,
    resolveAuthenticatedEmployee:async context=>{const snap=await db.doc('employees/'+context.auth.uid.replace('uid_','')).get();if(!snap.exists)throw new HttpsError('permission-denied','Synthetic identity missing');return{id:snap.id,data:snap.data(),callerUid:context.auth.uid};}});
  await test('Actual Event handler creates a legitimate operational Event with audit',async()=>{const r=await events({action:'create',event:{employeeId:'1001',employeeName:'Synthetic employee',eventType:'sick_leave',startDate:date,endDate:date,affectedDates:[date],durationDays:1,shift:'night',area:'cc',reason:'Synthetic test',notes:''}},{auth:{uid:'uid_7838'}});assert.equal(r.ok,true);assert((await db.collection('shiftEvents').get()).size>0);});
  console.log(`Actual business Emulator journeys: ${results.length}/${results.length} PASS`);
  return results;
}
async function run(){try{return await main();}finally{await app.delete();}}
if(require.main===module)run().catch(e=>{console.error(e);process.exitCode=1;});
module.exports={run};
