'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
if(!/^demo-/.test(process.env.GCLOUD_PROJECT||'')||!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST||''))throw Error('Loopback demo Emulator only');
const admin=require('../functions/node_modules/firebase-admin'),identity=require('../functions/employeeIdentity'),{createShiftEventMutationHandler}=require('../functions/shiftEventMutation'),app=admin.initializeApp({projectId:process.env.GCLOUD_PROJECT},'manager-scope-proof'),db=app.firestore(),results=[];
class HttpsError extends Error{constructor(code,message,details){super(message);this.code=code;this.details=details;}}
const context={auth:{uid:'synthetic-manager'}},date='2026-10-20',managerId='9001',inId='701',outId='702';
const makeHandler=(database,resolver=async ctx=>{assert.equal(ctx.auth.uid,context.auth.uid);const snap=await db.doc('employees/'+managerId).get();return{id:snap.id,data:snap.data(),callerUid:context.auth.uid};})=>createShiftEventMutationHandler({functions:{https:{HttpsError}},admin,db:database,normalizeRole:value=>String(value),canonicalEmployeeId:identity.canonicalEmployeeId,resolveAuthenticatedEmployee:resolver});
const handler=makeHandler(db);
async function test(name,fn){try{await fn();results.push({name,pass:true});console.log('PASS '+name);}catch(error){results.push({name,pass:false,code:String(error.code||'ASSERTION'),message:error.message});console.error('FAIL '+name+': '+error.message);}}
async function main(){
 for(const [id,role,manager]of [[managerId,'line_manager',''],[inId,'employee',managerId],[outId,'employee','9002']]){
  await db.doc('employees/'+id).set({employeeId:id,employeeIdNormalized:id,fullName:'Synthetic '+id,role,isActive:true,authUid:id===managerId?context.auth.uid:'synthetic-'+id,lineManagerId:manager});
  if(id===managerId)await db.doc('employeeAccessPrincipals/'+context.auth.uid).set({uid:context.auth.uid,employeeId:id,employeeIdExact:id,employeeIdNormalized:id,employeeDocumentId:id,role,isActive:true,accessApproved:true,sourceAccessRequired:false,legacyAccessAllowed:true});
  if(role==='employee'){await db.doc('employeeRosters/cc_'+id+'_2026_p10').set({employeeId:id,employeeIdNormalized:id,rosterType:'cc',shifts:{[date]:{code:'N12',rosterType:'cc',year:2026,period:10}}});}
 }
 const payload=id=>({action:'create',event:{employeeId:id,employeeName:'Synthetic employee',eventType:'sick_leave',startDate:date,endDate:date,affectedDates:[date],durationDays:1,shift:'night',area:'cc',reason:'Synthetic test',notes:''}});
 // A complete authoritative daily roster is required by the production
 // trainee-coverage fail-closed reader, even when this synthetic day has no
 // orientees. Personal employeeRosters alone do not establish daily coverage.
 const rosterTypes=['admin','cc','gc','ambulatory'];
 const dailyCoverage=(type)=>({
  date,rosterType:type,sourceFile:'SYNTHETIC-SECURITY-TEST',importId:'b137-synthetic-only',
  onDutyStaffDay:[],coverageStaff:[],
  onDutyStaffNight:type==='cc'?[inId,outId].map(id=>({employeeId:id,employeeIdNormalized:id,
   employeeName:'Synthetic '+id,rosterType:'cc',area:'cc',shift:'night',shiftCode:'N12'})):[],
 });
 // Deliberately leave out one roster first: production must reject the
 // operation without writing even when the manager and employee are valid.
 for(const type of rosterTypes.slice(0,-1))await db.doc('rosterDailyCoverage/'+date+'_'+type).set(dailyCoverage(type));
 await test('Missing ambulatory daily coverage blocks manager create without writes',async()=>{
  const before=await db.collection('shiftEvents').get();
  await assert.rejects(()=>handler(payload(inId),context),e=>e.code==='failed-precondition'
   &&e.details?.mutationCode==='trainee_coverage_roster_missing'
   &&e.details?.missingRosterTypes?.includes('ambulatory'));
  const after=await db.collection('shiftEvents').get();
  assert.equal(after.size,before.size);
 });
 await db.doc('rosterDailyCoverage/'+date+'_ambulatory').set(dailyCoverage('ambulatory'));
 await test('Manager create is allowed for an actual managed employee',async()=>assert.equal((await handler(payload(inId),context)).ok,true));
 await test('Documented global manager initiation remains allowed, without granting decision scope',async()=>assert.equal((await handler(payload(outId),context)).ok,true));
 const closure={employeeId:inId,employeeIdNormalized:inId,employeeName:'Synthetic employee',eventType:'early_leave',status:'schedule_updated_pending_line_manager_closure',operationalRevision:1,startDate:date,endDate:date,affectedDates:[date],shift:'night',area:'cc',durationDays:1};
 await db.doc('shiftEvents/synthetic-followup').set(closure);
 await test('Line Manager cannot complete approval/closure restricted to Owner or Operation',async()=>{const ref=db.doc('shiftEvents/synthetic-followup'),before=(await ref.get()).data();await assert.rejects(()=>handler({action:'follow_up_complete',eventId:ref.id,expectedRevision:1},context),e=>e.code==='permission-denied');assert.deepEqual((await ref.get()).data(),before);assert.equal((await ref.collection('revisions').doc('000002').get()).exists,false);});
 await db.doc('shiftEvents/synthetic-foreign-followup').set({...closure,employeeId:outId,employeeIdNormalized:outId});
 await test('Out-of-scope manager follow-up is denied without writes',async()=>{const ref=db.doc('shiftEvents/synthetic-foreign-followup'),before=(await ref.get()).data();await assert.rejects(()=>handler({action:'follow_up_complete',eventId:ref.id,expectedRevision:1},context),e=>e.code==='permission-denied');assert.deepEqual((await ref.get()).data(),before);});
 await test('Stale revision is rejected for manager follow-up',async()=>{await db.doc('shiftEvents/synthetic-stale').set(closure);await assert.rejects(()=>handler({action:'follow_up_complete',eventId:'synthetic-stale',expectedRevision:2},context),e=>e.details?.mutationCode==='stale_revision');});
 const verifiedResolver=require('./helpers/production-source-harness.cjs').productionFunction('functions/index.js','resolveAuthenticatedEmployee',{
  db,functions:{https:{HttpsError}},normalizeEmail:v=>String(v||'').trim().toLowerCase(),getEmployeeByEmail:async()=>null,
  auth:{verifyIdToken:async token=>{if(token!=='synthetic-verified-legacy-token')throw Error('synthetic-invalid-token');return{uid:context.auth.uid};}},console:{log:()=>{}},
 });
 const legacyHandler=makeHandler(db,verifiedResolver);
 for(const tokenField of ['idToken','authToken'])await test('Verified legacy '+tokenField+' cannot elevate manager into decision authority',async()=>{const ref=db.doc('shiftEvents/synthetic-'+tokenField);await ref.set(closure);const before=(await ref.get()).data();await assert.rejects(()=>legacyHandler({action:'follow_up_complete',eventId:ref.id,expectedRevision:1,[tokenField]:'synthetic-verified-legacy-token',callerUid:'forged-client-field'},{}),e=>e.code==='permission-denied');assert.deepEqual((await ref.get()).data(),before);});
 await test('Unverified legacy token cannot forge a Manager identity',async()=>{const ref=db.doc('shiftEvents/synthetic-invalid-token');await ref.set(closure);await assert.rejects(()=>legacyHandler({action:'follow_up_complete',eventId:ref.id,expectedRevision:1,idToken:'synthetic-invalid',callerUid:context.auth.uid},{}),e=>e.code==='unauthenticated');assert.equal((await ref.get()).data().status,closure.status);});
 for(const mutation of ['actor-revoked','target-reassigned'])await test('Commit rechecks '+mutation+' after preflight authentication',async()=>{
  const target=mutation==='actor-revoked'?db.doc('employees/'+managerId):db.doc('employees/'+inId),patch=mutation==='actor-revoked'?{isActive:false}:{lineManagerId:'9002'},restore=mutation==='actor-revoked'?{isActive:true}:{lineManagerId:managerId};
  await db.doc('shiftEvents/synthetic-race').set(closure);const before=(await db.doc('shiftEvents/synthetic-race').get()).data();
  const raced=makeHandler({collection:name=>db.collection(name),runTransaction:async callback=>{await target.update(patch);return db.runTransaction(callback);}});
  try{await assert.rejects(()=>raced({action:'follow_up_complete',eventId:'synthetic-race',expectedRevision:1},context),e=>e.code==='permission-denied');assert.deepEqual((await db.doc('shiftEvents/synthetic-race').get()).data(),before);}finally{await target.update(restore);}
 });
 await test('Oversized manager cannot elevate restricted decision authority',async()=>{
  for(let start=0;start<2001;start+=400){const batch=db.batch();for(let i=start;i<Math.min(2001,start+400);i++)batch.set(db.doc('employees/synthetic-scope-'+i),{employeeId:String(800000+i),isActive:true,lineManagerId:managerId});await batch.commit();}
  await db.doc('shiftEvents/synthetic-large-scope').set(closure);const before=(await db.doc('shiftEvents/synthetic-large-scope').get()).data();await assert.rejects(()=>handler({action:'follow_up_complete',eventId:'synthetic-large-scope',expectedRevision:1},context),e=>e.code==='permission-denied');assert.deepEqual((await db.doc('shiftEvents/synthetic-large-scope').get()).data(),before);
 });
 const receipt={results,passed:results.filter(x=>x.pass).length,failed:results.filter(x=>!x.pass).length,syntheticOnly:true,productionReads:0,productionWrites:0};if(process.env.DUTYSYNC_SCOPE_EVIDENCE)fs.writeFileSync(process.env.DUTYSYNC_SCOPE_EVIDENCE,JSON.stringify(receipt,null,2));if(receipt.failed)process.exitCode=1;
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>app.delete());
