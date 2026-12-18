'use strict';
// Current UID-only contract. A unique alias is never per-row ownership proof.
const assert=require('node:assert/strict'),p=require('node:path');
const projectId=process.env.GCLOUD_PROJECT;
if(!projectId?.startsWith('demo-')||![process.env.FIRESTORE_EMULATOR_HOST,process.env.FIREBASE_AUTH_EMULATOR_HOST].every(h=>/^127\.0\.0\.1:\d+$/.test(h||'')))throw Error('Loopback demo Auth and Firestore required; no Production access');
const admin=require(p.resolve(__dirname,'../functions/node_modules/firebase-admin'));
const {repairIdentity}=require('../functions/notificationIdentityRepair');
const {createNotificationOnce}=require('../functions/notificationReliability');
const {loadInboxReader,ownsInboxNotification}=require('../functions/notificationInboxAccess');
const apps=require('firebase/app'),authSdk=require('firebase/auth'),sdk=require('firebase/firestore');
const app=admin.initializeApp({projectId},'identity-repair'),db=app.firestore(),clients=[],results=[];
require('./helpers/firestore-production-settings.cjs')(db);
async function test(name,fn){await fn();results.push({name,status:'PASS'});console.log('PASS '+name);}
async function client(label){const clientApp=apps.initializeApp({projectId,apiKey:'synthetic'},'identity-'+label+'-'+process.pid);clients.push(clientApp);const auth=authSdk.getAuth(clientApp);authSdk.connectAuthEmulator(auth,'http://'+process.env.FIREBASE_AUTH_EMULATOR_HOST,{disableWarnings:true});const user=(await authSdk.createUserWithEmailAndPassword(auth,label+'-'+process.pid+'@example.test','SyntheticOnly123!')).user;const token=await user.getIdToken();assert.equal((await app.auth().verifyIdToken(token)).uid,user.uid);const store=sdk.getFirestore(clientApp);const [host,port]=process.env.FIRESTORE_EMULATOR_HOST.split(':');sdk.connectFirestoreEmulator(store,host,Number(port));return{uid:user.uid,store};}
async function main(){
 const owner=await client('owner'),reader=await client('reader'),other=await client('other');
 const principal=(uid,doc,patch={})=>({uid,employeeDocumentId:doc,employeeId:'701',employeeIdExact:'000701',role:'employee',isActive:true,accessApproved:true,sourceAccessRequired:false,legacyAccessAllowed:true,...patch});
 await db.doc('employeeAccessPrincipals/'+owner.uid).set(principal(owner.uid,'owner',{employeeId:'OWNER',employeeIdExact:'OWNER',role:'owner'}));
 await db.doc('employeeAccessPrincipals/'+reader.uid).set(principal(reader.uid,'raw-document'));
 await db.doc('employeeAccessPrincipals/'+other.uid).set(principal(other.uid,'other-document',{employeeId:'702',employeeIdExact:'000702'}));
 await db.doc('employees/raw-document').set({authUid:reader.uid,employeeId:'000701',employeeIdExact:'000701',employeeIdNormalized:'701',isActive:true,accessApproved:true});
 await db.doc('employeeNotificationIdentities/raw-document').set({employeeIdNormalized:'701',employeeIdExact:'000701',staffActive:true,isActive:true,accessApproved:true});
 const row={userId:'701',createdAt:admin.firestore.FieldValue.serverTimestamp(),isRead:false,body:'SYNTHETIC ONLY',type:'booking'};
 await db.doc('notifications/legacy').set(row);row.createdAt=(await db.doc('notifications/legacy').get()).data().createdAt;
 const run=async(id,options={})=>{const valid=typeof id==='string'&&id&&!id.includes('/')&&!['.','..'].includes(id);const snap=valid?await db.doc('notifications/'+id).get():null;const now=Math.max(Date.now(),Math.ceil(snap?.createTime?.toMillis()||0))+1;return repairIdentity({db,admin,notificationId:id,actorUid:owner.uid,now,...options});};
 const noRepairAudit=async()=>assert.equal((await db.collection('notificationIdentityRepairLogs').get()).size,0);
 await db.doc('notifications/old-scope').set({...row,createdAt:admin.firestore.Timestamp.fromMillis(1000)});
 await test('1970 legacy record stays unchanged and cannot be bound outside seven days',async()=>{const r=await run('old-scope',{dryRun:false});assert.equal(r.state,'quarantined_legacy_window_unproven');assert.equal(r.writes,0);const d=(await db.doc('notifications/old-scope').get()).data();assert.equal(d.createdAt.toMillis(),1000);assert.equal(d.recipientAuthUid,undefined);await noRepairAudit();});
 await test('Recent UID-less alias has no ownership provenance and dry run cannot bind it',async()=>{const r=await run('legacy');assert.equal(r.state,'quarantined_unproven');assert.equal(r.writes,0);assert.equal((await db.doc('notifications/legacy').get()).data().recipientAuthUid,undefined);await noRepairAudit();});
 await test('Concurrent real transactions quarantine both attempts without write or repair audit',async()=>{const before=await db.doc('notifications/legacy').get();const r=await Promise.all([run('legacy',{dryRun:false}),run('legacy',{dryRun:false})]);assert(r.every(x=>x.state==='quarantined_unproven'&&x.writes===0));assert((await db.doc('notifications/legacy').get()).updateTime.isEqual(before.updateTime));await noRepairAudit();});
 await test('Quarantine preserves content unread state creation timestamp and retry has zero writes',async()=>{const d=(await db.doc('notifications/legacy').get()).data();assert.equal(d.body,row.body);assert.equal(d.isRead,false);assert(d.createdAt.isEqual(row.createdAt));assert.equal(d.recipientAuthUid,undefined);assert.equal((await run('legacy',{dryRun:false})).writes,0);await noRepairAudit();});
 await db.doc('notifications/ambiguous').set(row);await db.doc('employeeNotificationIdentities/other-alias').set({employeeIdNormalized:'701',employeeIdExact:'000701',staffActive:true});
 await test('Duplicate alias is quarantined never guessed',async()=>{const r=await run('ambiguous',{dryRun:false});assert.equal(r.state,'quarantined_ambiguous');assert.equal(r.writes,0);assert.equal((await db.doc('notifications/ambiguous').get()).data().recipientAuthUid,undefined);});
 await db.doc('employeeNotificationIdentities/other-alias').delete();
 await db.doc('notifications/conflict').set({...row,recipientAuthUid:reader.uid,recipientEmployeeDocumentId:'other-document'});
 await test('Conflicting authoritative identity is never overwritten',async()=>{const r=await run('conflict',{dryRun:false});assert.equal(r.state,'quarantined_conflict');assert.equal(r.writes,0);assert.equal((await db.doc('notifications/conflict').get()).data().recipientEmployeeDocumentId,'other-document');});
 let boundId;
 await test('Current server producer binds a new notification from verified UID employee and principal',async()=>{const r=await createNotificationOnce({db,admin,eventKey:'identity-emulator-server-bound',recipientEmployeeId:'701',type:'trainer_updated',title:'Synthetic',body:'Synthetic'});assert.equal(r.created,true);boundId=r.id;const row=(await db.doc('notifications/'+boundId).get()).data();assert.equal(row.recipientAuthUid,reader.uid);assert.equal(row.recipientEmployeeDocumentId,'raw-document');assert.equal(row.recipientEmployeeIdExact,'000701');});
 await test('Already-bound trusted row remains owned and does not permit legacy rebinding',async()=>{const before=await db.doc('notifications/'+boundId).get();const r=await run(boundId,{dryRun:false});assert.equal(r.state,'already_bound');assert.equal(r.writes,0);const owner=await loadInboxReader(db,reader.uid);assert(ownsInboxNotification(before.data(),owner));assert(!ownsInboxNotification((await db.doc('notifications/legacy').get()).data(),owner));assert((await db.doc('notifications/'+boundId).get()).updateTime.isEqual(before.updateTime));await noRepairAudit();});
 await test('Actual authenticated client can GET its bound row but not UID-less or conflicting rows',async()=>{assert((await sdk.getDocFromServer(sdk.doc(reader.store,'notifications',boundId))).exists());for(const id of ['legacy','conflict'])await assert.rejects(()=>sdk.getDocFromServer(sdk.doc(reader.store,'notifications',id)),e=>e.code==='permission-denied');});
 await test('Other authenticated account cannot read or mark another UID notification',async()=>{await assert.rejects(()=>sdk.getDocFromServer(sdk.doc(other.store,'notifications',boundId)),e=>e.code==='permission-denied');await assert.rejects(()=>sdk.updateDoc(sdk.doc(other.store,'notifications',boundId),{isRead:true}),e=>e.code==='permission-denied');});
 await test('Owner of UID notification can acknowledge through the existing Rules path only',async()=>{await sdk.updateDoc(sdk.doc(reader.store,'notifications',boundId),{isRead:true,readAt:sdk.serverTimestamp()});assert.equal((await db.doc('notifications/'+boundId).get()).data().isRead,true);await assert.rejects(()=>sdk.updateDoc(sdk.doc(reader.store,'notifications',boundId),{recipientAuthUid:other.uid}),e=>e.code==='permission-denied');});
 await db.doc('employeeAccessPrincipals/'+reader.uid).update({accessEndsAt:admin.firestore.Timestamp.fromMillis(Date.now()-1000)});
 await test('Principal expiry prevents any repair and client read',async()=>{for(const id of ['ambiguous',boundId]){const r=await run(id,{dryRun:false});assert.equal(r.state,'quarantined_revoked');assert.equal(r.writes,0);}await assert.rejects(()=>sdk.getDocFromServer(sdk.doc(reader.store,'notifications',boundId)),e=>e.code==='permission-denied');});
 await test('Non-owner cannot run even a dry-run',async()=>assert.rejects(()=>run('legacy',{actorUid:other.uid}),e=>e.code==='permission-denied'));
 await test('Path injection is rejected before notification reads',async()=>assert.rejects(()=>run('parent/child'),e=>e.code==='invalid-argument'));
 await test('All rejected historical repairs left zero audit documents and no new recipient UID',async()=>{await noRepairAudit();assert.equal((await db.doc('notifications/legacy').get()).data().recipientAuthUid,undefined);});
 console.log(`Notification repair UID-only: ${results.length}/${results.length} PASS; demo Auth/Firestore only; no Production mutation`);
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{for(const client of clients)await apps.deleteApp(client);await app.delete();});
