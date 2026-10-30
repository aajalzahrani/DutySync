'use strict';
const assert=require('node:assert/strict'),p=require('node:path');
const projectId=process.env.GCLOUD_PROJECT;
if(!projectId?.startsWith('demo-')||!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST||''))throw Error('Local demo Emulator required; no Production writes');
const admin=require(p.resolve(__dirname,'../functions/node_modules/firebase-admin'));
const {repairIdentity}=require('../functions/notificationIdentityRepair');
const app=admin.initializeApp({projectId},'identity-repair'),db=app.firestore();let passed=0;
require('./helpers/firestore-production-settings.cjs')(db);
async function test(name,fn){await fn();passed++;console.log('PASS '+name);}
async function main(){
  const principal=(uid,doc,patch={})=>({uid,employeeDocumentId:doc,employeeId:'701',employeeIdExact:'000701',role:'employee',isActive:true,accessApproved:true,sourceAccessRequired:false,legacyAccessAllowed:true,...patch});
  await db.doc('employeeAccessPrincipals/owner').set(principal('owner','owner',{role:'owner'}));
  await db.doc('employeeAccessPrincipals/reader').set(principal('reader','raw-document'));
  await db.doc('employeeNotificationIdentities/raw-document').set({employeeIdNormalized:'701',employeeIdExact:'000701',staffActive:true,isActive:true,accessApproved:true});
  // An eligible repair fixture must be recent; old data is tested as a denial,
  // not silently made eligible by changing the production seven-day policy.
  const row={userId:'701',createdAt:admin.firestore.FieldValue.serverTimestamp(),isRead:false,body:'SYNTHETIC ONLY',type:'booking'};
  await db.doc('notifications/legacy').set(row);
  const createdAt=(await db.doc('notifications/legacy').get()).data().createdAt;
  row.createdAt=createdAt;
  // Use a server-metadata-aligned fixture clock. Emulator createTime has
  // nanoseconds whereas Date.now() truncates milliseconds; an immediate call
  // can otherwise test a future fixture instead of the intended identity case.
  // This is test-only clock injection; production's future/window guard stays.
  const run=async(id,options={})=>{
    const validPath=typeof id==='string' && id && !id.includes('/') && !['.','..'].includes(id);
    const snapshot=validPath?await db.doc('notifications/'+id).get():null;
    const now=Math.max(Date.now(),Math.ceil(snapshot?.createTime?.toMillis()||0))+1;
    return repairIdentity({db,admin,notificationId:id,actorUid:'owner',now,...options});
  };
  await db.doc('notifications/old-scope').set({...row,createdAt:admin.firestore.Timestamp.fromMillis(1000)});
  await test('1970 legacy record stays unchanged and cannot be bound outside seven days',async()=>{const result=await run('old-scope',{dryRun:false});assert.equal(result.state,'quarantined_legacy_window_unproven');assert.equal(result.writes,0);const old=(await db.doc('notifications/old-scope').get()).data();assert.equal(old.createdAt.toMillis(),1000);assert.equal(old.recipientAuthUid,undefined);assert.equal((await db.collection('notificationIdentityRepairLogs').get()).size,0);});
  await test('Dry run does not mutate existing legacy data',async()=>{assert.equal((await run('legacy')).state,'eligible_dry_run');assert.equal((await db.doc('notifications/legacy').get()).data().recipientAuthUid,undefined);});
  await test('Concurrent repair binds and audits exactly once',async()=>{const r=await Promise.all([run('legacy',{dryRun:false}),run('legacy',{dryRun:false})]);assert.equal(r.filter(x=>x.state==='bound').length,1);assert.equal(r.filter(x=>x.state==='already_bound').length,1);assert.equal((await db.collection('notificationIdentityRepairLogs').get()).size,1);});
  await test('Repair preserves content, unread and sort time; retry has zero writes',async()=>{const d=(await db.doc('notifications/legacy').get()).data();assert.equal(d.body,row.body);assert.equal(d.isRead,false);assert(d.createdAt.isEqual(createdAt));assert.equal((await run('legacy',{dryRun:false})).writes,0);});
  await db.doc('notifications/ambiguous').set(row);await db.doc('employeeNotificationIdentities/other-document').set({employeeIdNormalized:'701',employeeIdExact:'000701',staffActive:true});
  await test('Duplicate exact alias is quarantined, never guessed',async()=>{assert.equal((await run('ambiguous',{dryRun:false})).state,'quarantined_ambiguous');assert.equal((await db.doc('notifications/ambiguous').get()).data().recipientAuthUid,undefined);});
  await db.doc('employeeNotificationIdentities/other-document').delete();
  await db.doc('notifications/conflict').set({...row,recipientAuthUid:'reader',recipientEmployeeDocumentId:'other'});
  await test('Conflicting authoritative identity is not overwritten',async()=>assert.equal((await run('conflict',{dryRun:false})).state,'quarantined_conflict'));
  await db.doc('employeeAccessPrincipals/reader').update({accessEndsAt:admin.firestore.Timestamp.fromMillis(Date.now()-1000)});
  await test('Legacy principal expiry prevents repair',async()=>assert.equal((await run('ambiguous',{dryRun:false})).state,'quarantined_revoked'));
  await test('Non-owner cannot run even a dry-run',async()=>assert.rejects(()=>run('legacy',{actorUid:'reader'}),e=>e.code==='permission-denied'));
  await test('Path injection is rejected before reads',async()=>assert.rejects(()=>run('parent/child'),e=>e.code==='invalid-argument'));
  console.log(`Notification repair: ${passed}/${passed} PASS; demo only; no Production mutation`);
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>app.delete());
