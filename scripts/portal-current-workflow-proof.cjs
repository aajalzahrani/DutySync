'use strict';
const assert=require('node:assert/strict');
const {productionFunction,productionModule}=require('./helpers/production-source-harness.cjs');
async function main(){
  const calls=[],writes=[];
  const callable=(_functions,name)=>async payload=>{calls.push({name,payload});return {data:{ok:true,updated:1,eventId:'synthetic-event',revision:1,event:{},records:[]}};};
  const directory=productionModule('app/employeeAuthorityService.ts',{
    './firebaseConfig':{auth:{currentUser:null},cloudFunctions:{}},
    './viewAs/guardedFunctions':{httpsCallable:callable},
  });
  await directory.upsertEmployeeAuthorityRecords([{documentId:'SYNTHETIC-001',create:false,fields:{fullName:'Synthetic Employee'}}]);
  assert.equal(calls[0].name,'mutateEmployeeDirectory');
  assert.equal(calls[0].payload.action,'upsert_records');
  assert.equal(calls[0].payload.records[0].documentId,'SYNTHETIC-001');
  await directory.searchEmployeeAuthorityRecords('Synthetic');
  assert.equal(calls[1].name,'readEmployeeDirectory');
  assert.equal(calls[1].payload.action,'search_records');
  const acceptPolicy=productionFunction('app/PrivacyPolicyScreen.tsx','acceptPolicy',{
    user:{id:'SYNTHETIC-001',employeeId:'001'},POLICY_VERSION:'synthetic-policy',setSaving:()=>{},
    db:{},doc:(_db,collection,id)=>({collection,id}),serverTimestamp:()=>({syntheticTimestamp:true}),
    setDoc:async(reference,payload,options)=>writes.push({reference,payload,options}),
    setSessionUser:async()=>{},onAccept:()=>{},Alert:{alert:()=>assert.fail('Policy acceptance unexpectedly failed')},navigation:{},
  });
  await acceptPolicy();
  assert.equal(writes.length,1);
  assert.equal(writes[0].reference.collection,'employees');
  assert.equal(writes[0].reference.id,'SYNTHETIC-001');
  assert.deepEqual(Object.keys(writes[0].payload).sort(),['policyAcceptedAt','policyAcceptedVersion','privacyAcceptedVersion']);
  assert.equal(writes[0].options.merge,true);
  assert.equal(writes[0].payload.policyAcceptedVersion,'synthetic-policy');
  const events=productionModule('app/events/shiftEventMutation.ts',{
    '../firebaseConfig':{cloudFunctions:{}},'../viewAs/guardedFunctions':{httpsCallable:callable},
  });
  await events.createOperationalShiftEvent({employeeId:'SYNTHETIC-001'},false,'SYNTHETIC-ACTING');
  assert.equal(calls[2].name,'mutateShiftEventOperational');
  assert.equal(calls[2].payload.action,'create');
  assert.equal(calls[2].payload.manpowerActingEmployeeDocumentId,'SYNTHETIC-ACTING');
  await events.amendOperationalShiftEvent({eventId:'synthetic-event',expectedRevision:2,event:{employeeId:'SYNTHETIC-001'}});
  assert.equal(calls[3].name,'mutateShiftEventOperational');
  assert.equal(calls[3].payload.action,'amend');
  assert.equal(calls[3].payload.expectedRevision,2);
  console.log('Current portal workflow proof: 17 assertions PASS. Direct employee/Event management and policyAccepted expectations are not current mutation contracts; original Rules expectations were not relaxed.');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
