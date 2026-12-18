'use strict';
const assert=require('node:assert/strict'),p=require('node:path');
const projectId=process.env.GCLOUD_PROJECT;
if(!projectId?.startsWith('demo-')||!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST||''))throw Error('Local demo Firestore only');
const admin=require(p.resolve(__dirname,'../functions/node_modules/firebase-admin'));
const stats=require('../functions/loadStatsMutation'),readModel=require('../functions/manpowerOperationalReadModel');
const policy=require('../functions/shared/domain/manpowerNeededPolicy'),roster=require('../functions/shared/domain/manpowerRosterAuthority');
const app=admin.initializeApp({projectId},'stats-authority'),db=app.firestore(),date='2026-10-16',now=new Date(date+'T13:30:00+03:00');
require('./helpers/firestore-production-settings.cjs')(db);
const results=[];async function test(name,fn){const started=Date.now();await fn();results.push({name,pass:true,ms:Date.now()-started});console.log('PASS '+name);}
const uid=id=>'uid_'+id;
async function seed(id,role){await db.doc('employees/'+id).set({employeeId:id,employeeIdNormalized:id,role,fullName:'Synthetic '+role,isActive:true,accessApproved:true,staffActive:true,authUid:uid(id)});await db.doc('employeeAccessPrincipals/'+uid(id)).set({uid:uid(id),employeeId:id,employeeDocumentId:id,role,isActive:true,accessApproved:true,sourceAccessRequired:false,legacyAccessAllowed:true});}
function payload(group='er',areas={ER:{hours:34,requiredStaff:9999,operationalStatus:'active'}},revision=0,shift='DAY',targetDate=date){return{documentId:targetDate+'_'+shift+'_'+group.toUpperCase(),expectedRevision:revision,data:{date:targetDate,shift,group,areas,submissionStatus:'complete',updatedBy:'forged',serverAuthorized:true}};}
const save=(body,id='7838',database=db)=>stats.saveLoadStatsShift({db:database,admin,payload:body,context:{auth:{uid:uid(id)}},clock:()=>now});
async function main(){
  for(const [id,role]of [['7838','owner'],['8000','operation'],['8001','line_manager'],['8002','supervisor'],['9000','employee']])await seed(id,role);
  await db.doc('settings/coverage').set({erArea:{idealHours:17,minDay:2,minNight:2}});
  await test('Authorized save recomputes idealHours workload and stamps protected proof',async()=>{const r=await save(payload());assert.equal(r.revision,1);const data=(await db.doc('loadStatsShifts/'+payload().documentId).get()).data();assert.equal(data.areas.ER.requiredStaff,2);assert.equal(data.updatedBy,'7838');assert.equal(stats.verifiedStats(data,(await db.doc(stats.ATTESTATIONS+'/'+payload().documentId).get()).data(),payload().documentId),true);});
  await test('Identical concurrent retries produce one revision and audit',async()=>{const a=payload('er',{ER:{hours:51,operationalStatus:'active'}},1);const r=await Promise.all([save(a),save(a)]);assert.equal(r.filter(x=>!x.idempotent).length,1);assert.equal((await db.doc('loadStatsShifts/'+a.documentId).get()).data().revision,2);});
  await test('Stale different content is rejected without partial writes',async()=>{const a=payload('er',{ER:{hours:68,operationalStatus:'active'}},1);const before=(await db.doc('loadStatsShifts/'+a.documentId).get()).data();await assert.rejects(()=>save(a),e=>e.code==='aborted');assert.deepEqual((await db.doc('loadStatsShifts/'+a.documentId).get()).data(),before);});
  await test('Operation, Line Manager and Supervisor retain real save capability',async()=>{for(const [i,id]of ['8000','8001','8002'].entries())await save(payload('er',{ER:{hours:34+i,operationalStatus:'active'}},2+i),id);});
  await test('Unassigned employee cannot turn a client role claim into write authority',async()=>{await assert.rejects(()=>save({...payload(),role:'owner',actingSupervisor:true},'9000'),e=>e.code==='permission-denied');});
  const clinicPartial=payload('clinics',{PFT:{patientCount:0},PR:{patientCount:0}},0,'CLINIC');
  await test('Missing Bronchoscopy remains incomplete rather than fabricated zero',async()=>{await save(clinicPartial);const data=(await db.doc('loadStatsShifts/'+clinicPartial.documentId).get()).data();assert.equal(data.submissionStatus,'in_progress');assert.equal(data.areas.BRONCH,undefined);assert.equal(policy.validateLoadStats(policy.createTarget({service:'ambulatory_clinics',dateKey:date,shift:'CLINIC'}),data).valid,false);});
  await test('Explicit three-clinic zeros are complete; malformed numeric input rejects',async()=>{await save(payload('clinics',{PFT:{patientCount:0},PR:{patientCount:0},BRONCH:{patientCount:0}},1,'CLINIC'));const data=(await db.doc('loadStatsShifts/'+clinicPartial.documentId).get()).data();assert.equal(data.submissionStatus,'complete');assert.equal(policy.validateLoadStats(policy.createTarget({service:'ambulatory_clinics',dateKey:date,shift:'CLINIC'}),data).staff,0);await assert.rejects(()=>save(payload('clinics',{PFT:{patientCount:''}},2,'CLINIC')),e=>e.code==='invalid-argument');});
  const ccAreas=Object.fromEntries(policy.AREA_ORDER.cc.map(a=>[a,{hours:0,operationalStatus:'closed'}]));
  const coverage={date,rosterType:'cc',onDutyStaffDay:[{employeeIdNormalized:'9000',shift:'day',shiftCode:'DS'}],coverageStaff:[]};
  await db.doc('rosterDailyCoverage/'+date+'_cc').set(coverage);await db.doc(roster.COLLECTION+'/'+date+'_cc').set(roster.attestationForRoster(coverage,date+'_cc','synthetic-server-import'));
  await test('Acting Supervisor can save only the trusted assigned area/slot',async()=>{await save(payload('cc',ccAreas),'9000');await assert.rejects(()=>save(payload('er',undefined,5),'9000'),e=>e.code==='permission-denied');});
  await db.doc('rosterDailyCoverage/'+date+'_cc').update({onDutyStaffDay:[{employeeIdNormalized:'9000',shift:'day',shiftCode:'GDS'}]});
  await test('Roster tampering without a matching protected digest revokes Acting access',async()=>{await assert.rejects(()=>save(payload('cc',ccAreas,1),'9000'),e=>e.code==='permission-denied');});
  const gc=Object.fromEntries(policy.AREA_ORDER.gc.map(a=>[a,{hours:0,operationalStatus:'closed'}]));await save(payload('gc',gc));
  await db.doc('manpowerOfficialCalendar/current').set({schemaVersion:1,status:'approved',revision:1,approvedByAuthUid:uid('7838'),days:{[date]:'workday'}});
  await test('DAY projection reads exactly 10 documents: 2 identity + 6 stats/proofs + 2 clinic, no manual departmental entries',async()=>{let reads=0;const measured={collection:name=>({doc:id=>({get:async()=>{reads++;return db.doc(name+'/'+id).get();}})})};const r=await readModel.runRead({db:measured,payload:{dateKey:date,shift:'DAY'},context:{auth:{uid:uid('7838')}},now});assert.equal(reads,10);assert.equal(r.areas.gc.value,2,'Adult+Peds CCRT floor is combined, not doubled');assert.equal(r.areas.er.source,'load_stats');});
  await test('Unattested complete legacy statistics cannot become fallback authority',async()=>{await db.doc('loadStatsShifts/'+date+'_DAY_ER').update({areas:{ER:{hours:3400,requiredStaff:999,operationalStatus:'active'}},serverAuthorized:true});const r=await readModel.runRead({db,payload:{dateKey:date,shift:'DAY'},context:{auth:{uid:uid('7838')}},now});assert.equal(r.areas.er.state,'incomplete');});
  await test('Friday NIGHT has 11 exact reads: 2 identity + 6 stats/proofs + 3 direct, no 13:00 requests',async()=>{
    assert.equal(date,'2026-10-16');
    let reads=0;const measured={collection:name=>({doc:id=>({get:async()=>{reads++;return db.doc(name+'/'+id).get();}})})};
    await readModel.runRead({db:measured,payload:{dateKey:date,shift:'NIGHT'},context:{auth:{uid:uid('7838')}},now});
    assert.equal(reads,11);
  });
  await test('Wednesday NIGHT has 14 exact reads: 2 identity + 6 stats/proofs + 3 requests + 3 direct',async()=>{
    const workday='2026-10-14';
    let reads=0;const measured={collection:name=>({doc:id=>({get:async()=>{reads++;return db.doc(name+'/'+id).get();}})})};
    await readModel.runRead({db:measured,payload:{dateKey:workday,shift:'NIGHT'},context:{auth:{uid:uid('7838')}},now});
    assert.equal(reads,14);
  });
  await test('Revocation and View As fail closed',async()=>{await db.doc('employeeAccessPrincipals/'+uid('8000')).update({manuallyDisabled:true});await assert.rejects(()=>save(payload('er',undefined,5),'8000'),e=>e.code==='permission-denied');await assert.rejects(()=>save({...payload(),viewAsPreview:{employeeId:'7838'}}),e=>e.code==='invalid-argument');});
  await test('Injected precommit failure leaves no stats, proof or audit',async()=>{const body=payload('er',undefined,0,'DAY','2026-10-18');const failing={collection:name=>db.collection(name),runTransaction:fn=>db.runTransaction(async tx=>{await fn(tx);throw Error('synthetic_precommit_failure');})};await assert.rejects(()=>save(body,'7838',failing),/synthetic_precommit_failure/);assert.equal((await db.doc('loadStatsShifts/'+body.documentId).get()).exists,false);assert.equal((await db.doc(stats.ATTESTATIONS+'/'+body.documentId).get()).exists,false);});
  console.log(`Load Stats authority real Emulator: ${results.length}/${results.length} PASS`);
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>app.delete());
