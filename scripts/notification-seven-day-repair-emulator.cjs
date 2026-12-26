'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
if(!/^demo-/.test(process.env.GCLOUD_PROJECT||'')||!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST||''))throw Error('Disposable demo Emulator required');
const admin=require('../functions/node_modules/firebase-admin'),{repairIdentity}=require('../functions/notificationIdentityRepair'),app=admin.initializeApp({projectId:process.env.GCLOUD_PROJECT},'window-repair'),db=app.firestore(),results=[];
require('./helpers/firestore-production-settings.cjs')(db);
const W=7*24*60*60*1000,principal=(uid,doc,patch={})=>({uid,employeeDocumentId:doc,employeeId:'701',employeeIdExact:'000701',role:'employee',isActive:true,accessApproved:true,sourceAccessRequired:false,legacyAccessAllowed:true,...patch});
const {clockAfterCommittedFixture}=require('./helpers/emulator-fixture-clock.cjs');
const run=async(id,extra={})=>{
 const now=['kept: original ID','cancel'].includes(id)
  ? clockAfterCommittedFixture(await db.doc('notifications/'+id).get()) : Date.now();
 return repairIdentity({db,admin,notificationId:id,actorUid:'owner',now,...extra});
};
async function test(name,fn){try{await fn();results.push({name,pass:true});console.log('PASS '+name);}catch(e){results.push({name,pass:false,error:e.stack});console.log('FAIL '+name+' '+e.message);}}
async function main(){
 await db.doc('employeeAccessPrincipals/owner').set(principal('owner','owner',{role:'owner'}));await db.doc('employeeAccessPrincipals/reader').set(principal('reader','synthetic-doc'));
 await db.doc('employeeNotificationIdentities/synthetic-doc').set({employeeIdNormalized:'701',employeeIdExact:'000701',isActive:true,staffActive:true,accessApproved:true});
 const row={userId:'701',isRead:false,body:'SYNTHETIC',type:'booking'};
 for(const[id,patch]of Object.entries({old:{createdAt:admin.firestore.Timestamp.fromMillis(Date.now()-W-1)},missing:{},future:{createdAt:admin.firestore.Timestamp.fromMillis(Date.now()+W)},malformed:{createdAt:'today'}})){await db.doc('notifications/'+id).set({...row,...patch});await test('No binding/audit for '+id,async()=>{const before=JSON.stringify((await db.doc('notifications/'+id).get()).data());const r=await run(id,{dryRun:false});assert.equal(r.state,'quarantined_legacy_window_unproven');assert.equal(r.writes,0);assert.equal(JSON.stringify((await db.doc('notifications/'+id).get()).data()),before);});}
 await db.doc('notifications/kept: original ID').set({...row,createdAt:admin.firestore.FieldValue.serverTimestamp()});
 await test('Recent eligible dry run never writes',async()=>{assert.equal((await run('kept: original ID')).state,'eligible_dry_run');assert.equal((await db.doc('notifications/kept: original ID').get()).data().recipientAuthUid,undefined);assert.equal((await db.collection('notificationIdentityRepairLogs').get()).size,0);});
 await test('Non-owner cannot repair or invent binding',async()=>assert.rejects(()=>run('kept: original ID',{actorUid:'reader',dryRun:false}),e=>e.code==='permission-denied'));
 await db.doc('notifications/cancel').set({...row,createdAt:admin.firestore.FieldValue.serverTimestamp()});
 await test('Failure after reads has zero partial writes',async()=>{const cancelDb={collection:n=>db.collection(n),runTransaction:fn=>db.runTransaction(tx=>fn(new Proxy(tx,{get(t,k){if(k==='update')return()=>{const e=new Error('synthetic-cancel');e.code='synthetic-cancel';throw e;};return typeof t[k]==='function'?t[k].bind(t):t[k];}})))};await assert.rejects(()=>run('cancel',{db:cancelDb,dryRun:false}),e=>e.code==='synthetic-cancel');assert.equal((await db.doc('notifications/cancel').get()).data().recipientAuthUid,undefined);assert.equal((await db.collection('notificationIdentityRepairLogs').get()).size,0);});
 await test('12 concurrent verified recent operations bind/audit exactly once, stable ID/content/time',async()=>{const before=(await db.doc('notifications/kept: original ID').get()).data(),r=await Promise.all(Array.from({length:12},()=>run('kept: original ID',{dryRun:false})));assert.equal(r.filter(x=>x.state==='bound').length,1);assert.equal(r.filter(x=>x.state==='already_bound').length,11);assert.equal((await db.collection('notificationIdentityRepairLogs').get()).size,1);const after=(await db.doc('notifications/kept: original ID').get()).data();assert.equal(after.body,before.body);assert.equal(after.isRead,false);assert(after.createdAt.isEqual(before.createdAt));assert.equal(after.recipientAuthUid,'reader');assert.equal((await run('kept: original ID',{dryRun:false})).writes,0);});
 await db.doc('employeeAccessPrincipals/reader').update({manuallyDisabled:true});
 await test('Revoked current principal never receives new recent binding',async()=>assert.equal((await run('cancel',{dryRun:false})).state,'quarantined_revoked'));
}
main().catch(e=>{results.push({name:'fixture',pass:false,error:e.stack});}).finally(async()=>{const r={results,passed:results.filter(x=>x.pass).length,failed:results.filter(x=>!x.pass).length,syntheticOnly:true,productionReads:0,productionWrites:0};if(process.env.DUTYSYNC_WINDOW_REPAIR_EVIDENCE)fs.writeFileSync(process.env.DUTYSYNC_WINDOW_REPAIR_EVIDENCE,JSON.stringify(r,null,2));console.log(JSON.stringify({passed:r.passed,failed:r.failed}));await app.delete();if(r.failed)process.exitCode=1;});
