'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const projectId=process.env.GCLOUD_PROJECT;assert(/^demo-/.test(projectId||''));assert(/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST||''));
const admin=require('../functions/node_modules/firebase-admin'),read=require('../functions/manpowerOperationalReadModel'),stats=require('../functions/loadStatsMutation'),policy=require('../functions/shared/domain/manpowerNeededPolicy'),cycle=require('../functions/shared/domain/manpowerOperationalCycle');
const {createOperationsPulseReadModel}=require('../functions/operationsPulseReadModel');
const {normalizeCallableInvocation}=require('../functions/callableInvocation');
const app=admin.initializeApp({projectId},'coverage-final'),db=app.firestore();require('./helpers/firestore-production-settings.cjs')(db);
const date='2026-10-22',now=new Date(date+'T13:30:00+03:00'),uid='synthetic-owner',context={auth:{uid}},results=[];
async function test(name,fn){await fn();results.push({name,pass:true});console.log('PASS '+name);}
async function main(){
 // Genuine linked synthetic identity records are necessary for the server-side
 // identity boundary: a principal alone is not an authorized employee.
 for(const[authUid,role,id]of [[uid,'owner','SYNOWN1'],['synthetic-operation','operation','SYNOPER1'],['synthetic-employee','employee','SYNEMP1']]) {
   await db.doc('employees/'+id).set({employeeId:id,employeeIdNormalized:id,authUid,role,fullName:'Synthetic '+role,isActive:true,accessApproved:true,staffActive:true});
   await db.doc('employeeAccessPrincipals/'+authUid).set({uid:authUid,employeeId:id,employeeDocumentId:id,role,isActive:true,accessApproved:true,sourceAccessRequired:false,legacyAccessAllowed:true});
 }
 await db.doc(cycle.calendarCollection+'/'+cycle.calendarDocument).set({schemaVersion:1,status:'approved',revision:1,approvedByAuthUid:uid,days:{[date]:'workday'}});
 const target=policy.createTarget({service:'critical_care',dateKey:date,shift:'NIGHT'}),id=date+'_NIGHT_CC';
 const data={date,group:'cc',shift:'NIGHT',schemaVersion:2,revision:1,submissionStatus:'complete',verifiedInputAreas:policy.AREA_ORDER.cc.slice(),areas:Object.fromEntries(policy.AREA_ORDER.cc.map((area,i)=>[area,{hours:i===0?51:0,requiredStaff:i===0?3:0,operationalStatus:i===0?'active':'closed'}]))};
 await db.doc('loadStatsShifts/'+id).set(data);await db.doc(stats.ATTESTATIONS+'/'+id).set({schemaVersion:1,source:'authenticated_load_stats_save',documentId:id,revision:1,digest:stats.digest(data),actorUid:uid});
 let reads=0,writes=0;const measured={collection:name=>({doc:id=>({get:async()=>{reads++;return db.doc(name+'/'+id).get();}})}),runTransaction:()=>{writes++;throw Error('Unexpected write');}};
 await test('Waiting response returns attested hours provisionally within fourteen exact document reads',async()=>{reads=0;const r=await read.runRead({db:measured,payload:{dateKey:date,shift:'NIGHT'},context,now});assert.equal(r.areas.cc.state,'awaiting_reply');assert.equal(r.areas.cc.hoursValue,3);assert.equal(reads,14);});
 const request={schemaVersion:1,serverAuthorized:true,targetId:target.id,requestDate:date,state:'issued',recipientAuthUid:'synthetic-chair',verifiedRecipient:{source:'synthetic_server'},response:{state:'accepted',targetId:target.id,recipientAuthUid:'synthetic-chair',value:10,acceptedAtMillis:new Date(date+'T13:20:00+03:00').getTime()}};
 await db.doc(cycle.requestsCollection+'/'+target.id).set(request);
 await test('Accepted server-bound response outranks hours but preserves the hours figure',async()=>{const r=await read.runRead({db,payload:{dateKey:date,shift:'NIGHT'},context,now});assert.equal(r.areas.cc.value,10);assert.equal(r.areas.cc.source,'department_chairperson');assert.equal(r.areas.cc.hoursValue,3);});
 await test('A response at or after 16:00 cannot acquire acceptance',async()=>{await db.doc(cycle.requestsCollection+'/'+target.id).update({'response.acceptedAtMillis':new Date(date+'T16:00:00+03:00').getTime()});const r=await read.runRead({db,payload:{dateKey:date,shift:'NIGHT'},context,now:new Date(date+'T16:01:00+03:00')});assert.equal(r.areas.cc.source,'load_stats');assert.equal(r.areas.cc.value,3);});
 await test('A mismatched target or unverified recipient never produces Chair demand',async()=>{await db.doc(cycle.requestsCollection+'/'+target.id).update({targetId:'foreign',verifiedRecipient:null});const r=await read.runRead({db,payload:{dateKey:date,shift:'NIGHT'},context,now});assert.notEqual(r.areas.cc.source,'department_chairperson');});
 await test('Tampering or unproved historical completion removes hours authority',async()=>{await db.doc('loadStatsShifts/'+id).update({'areas.GICU.hours':1700});const r=await read.runRead({db,payload:{dateKey:date,shift:'NIGHT'},context,now});assert.equal(r.areas.cc.hoursValue,undefined);});
 await db.doc('loadStatsShifts/'+id).set(data);
 await test('Deleting a legacy calendar cannot revoke trusted imported workweek',async()=>{await db.doc(cycle.calendarCollection+'/'+cycle.calendarDocument).delete();reads=0;const r=await read.runRead({db:measured,payload:{dateKey:date,shift:'NIGHT'},context,now});assert.equal(r.calendarStatus,'workday');assert.notEqual(r.areas.cc.source,'department_chairperson');assert.equal(r.areas.cc.hoursValue,3);assert.equal(reads,14);});
 class HttpsError extends Error{constructor(code,message){super(message);this.code=code;}}
 const v1={runWith:()=>({https:{onCall:fn=>fn},firestore:{document:()=>({onWrite:fn=>fn})}})};
 const factory=createOperationsPulseReadModel({functions:{https:{HttpsError}},functionsV1:v1,admin,db:measured,normalizeRole:x=>x,evaluateEmployeeAccess:()=>({allowed:true}),todayIsoRiyadh:()=>date,normalizeCallableInvocation});
 const callable=factory.exports.loadOperationsPulseReadModel,payload={action:'operational_slot',dateKey:date,shift:'NIGHT'};
 await test('Existing Pulse callable exposes a read-only bounded action without period rebuild',async()=>{reads=0;const r=await callable(payload,context);assert.equal(r.dateKey,date);assert.equal(reads,14);assert.equal(writes,0);});
 await test('Owner and Operation can read; other role and role payload cannot',async()=>{await callable(payload,{auth:{uid:'synthetic-operation'}});await assert.rejects(()=>callable({...payload,role:'owner'},{auth:{uid:'synthetic-employee'}}),e=>e.code==='permission-denied');});
 await test('Forged V2 auth envelope in a V1 payload cannot override the real caller',async()=>{await assert.rejects(()=>callable({rawRequest:{},data:payload,auth:{uid}}, {auth:{uid:'synthetic-employee'}}),e=>e.code==='permission-denied');await assert.rejects(()=>callable({rawRequest:{},data:payload,auth:{uid}},{}),e=>e.code==='unauthenticated');});
 await test('Missing, tenant, View As, and Showcase sessions fail closed',async()=>{for(const[c,p]of [[{},payload],[{auth:{uid,token:{firebase:{tenant:'foreign'}}}},payload],[context,{...payload,viewAsPreview:{role:'owner'}}],[context,{...payload,showcase:true}]])await assert.rejects(()=>callable(p,c),e=>['permission-denied','unauthenticated','invalid-argument'].includes(e.code));});
 await test('Revoked and expired principals cannot read staffing needs',async()=>{await db.doc('employeeAccessPrincipals/'+uid).update({manuallyDisabled:true});await assert.rejects(()=>callable(payload,context),e=>e.code==='permission-denied');await db.doc('employeeAccessPrincipals/'+uid).update({manuallyDisabled:false,accessEndsAt:admin.firestore.Timestamp.fromMillis(1)});await assert.rejects(()=>callable(payload,context),e=>e.code==='permission-denied');});
 const result={passed:results.length,failed:0,results,maxMeasuredReads:14,legacyCalendarRemovedReads:14,writeAttempts:writes,productionReads:0,productionWrites:0,syntheticOnly:true};if(process.env.DUTYSYNC_COVERAGE_EMULATOR_EVIDENCE)fs.writeFileSync(process.env.DUTYSYNC_COVERAGE_EMULATOR_EVIDENCE,JSON.stringify(result,null,2));console.log(`Coverage final Emulator: ${results.length}/${results.length} PASS`);
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>app.delete());
