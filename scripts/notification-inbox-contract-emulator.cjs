'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),{createRequire}=require('node:module'),path=require('node:path');
if(!/^demo-/.test(process.env.GCLOUD_PROJECT||'')||!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST||''))throw Error('Local demo Emulator only');
const admin=require('../functions/node_modules/firebase-admin'),{readHistory}=require('../functions/notificationHistory'),{provision,createRealMark,makeSyntheticAuth}=require('./helpers/b137-secure-inbox-fixture.cjs'),app=admin.initializeApp({projectId:process.env.GCLOUD_PROJECT},'inbox-contract-closure'),db=app.firestore(),results=[];
class HttpsError extends Error{constructor(code,message){super(message);this.code=code;}}
const plain=x=>Array.isArray(x)?Array.from(x,plain):x&&x.constructor?.name==='Object'?Object.fromEntries(Object.entries(x).map(([k,v])=>[k,plain(v)])):x;
const transactionDb={collection:n=>db.collection(n),runTransaction:callback=>db.runTransaction(async tx=>callback({get:r=>tx.get(r),update:(ref,data)=>tx.update(ref,plain(data))}))};
const mark=createRealMark({db:transactionDb,admin,app});
async function test(name,fn){try{await fn();results.push({name,pass:true});console.log('PASS '+name);}catch(e){results.push({name,pass:false,code:String(e.code||'ASSERTION')});console.error(e);}}
async function main(){
 const uid='synthetic-inbox',context=await makeSyntheticAuth({admin,app,uid}),stamp=admin.firestore.Timestamp.now();
 const binding=await provision({db,uid,employeeId:'701',employeeIdExact:'000701',documentId:'synthetic-person'});
 const seed={consistent:{recipientEmployeeId:'701',userId:'000701'},mixed:{recipientEmployeeId:'701',userId:'999'},mixedLast:{userId:'701',employeeId:'999'},malformed:{recipientEmployeeId:'701',employeeId:999},orphan:{},uidAuthoritative:{...binding,userId:'701'},uidConflict:{recipientAuthUid:uid,userId:'999'},foreignUid:{recipientAuthUid:'foreign',userId:'701'}};
 for(const [id,row]of Object.entries(seed))await db.doc('notifications/'+id).set({...row,createdAt:stamp,isRead:false,type:'booking',bookingId:'synthetic-booking'});
 await test('History returns only UID-authoritative rows and quarantines UID-less aliases',async()=>{const r=await readHistory({db,context,payload:{version:1},cursorKey:Buffer.alloc(32,9)});assert.deepEqual(r.items.map(x=>x.id).sort(),['uidAuthoritative']);assert.equal(r.items[0].bookingId,'synthetic-booking');});
 for(const id of ['consistent','mixed','mixedLast','malformed','orphan','foreignUid','uidConflict'])await test('Read acknowledgement rejects '+id+' without partial writes',async()=>{const ref=db.doc('notifications/'+id),before=(await ref.get()).data();await assert.rejects(()=>mark({notificationId:id},context),e=>e.code==='permission-denied');assert.deepEqual((await ref.get()).data(),before);});
 await test('Historical alertId remains syntax-compatible but cannot authorize a UID-less row',async()=>{const ref=db.doc('notifications/consistent'),before=(await ref.get()).data();await assert.rejects(()=>mark({alertId:'consistent'},context),e=>e.code==='permission-denied');assert.deepEqual((await ref.get()).data(),before);});
 await test('New notificationId contract forbids caller-selected aliases and accepts verified UID binding',async()=>{await assert.rejects(()=>mark({notificationId:'uidAuthoritative',employeeId:'foreign',authUid:'foreign'},context),e=>e.code==='invalid-argument');assert.equal((await mark({notificationId:'uidAuthoritative'},context)).ok,true);});
 const receipt={results,passed:results.filter(x=>x.pass).length,failed:results.filter(x=>!x.pass).length,syntheticOnly:true,productionReads:0,productionWrites:0};if(process.env.DUTYSYNC_INBOX_CONTRACT_EVIDENCE)fs.writeFileSync(process.env.DUTYSYNC_INBOX_CONTRACT_EVIDENCE,JSON.stringify(receipt,null,2));if(receipt.failed)process.exitCode=1;
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>app.delete());
