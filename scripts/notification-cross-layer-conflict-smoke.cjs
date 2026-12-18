'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const {productionModule}=require('./helpers/production-source-harness.cjs');
const query=productionModule('app/notifications/notificationQuery.ts',{'firebase/firestore':{}});
const cache=productionModule('app/notifications/notificationCachePolicy.ts',{'./notificationQuery':query});
const backend=require('../functions/notificationInboxAccess');
const r={uid:'synthetic-A',documentId:'synthetic-doc',exactId:'000701',legacyId:'701',legacyUnique:true};
const c={authUid:r.uid,employeeDocumentId:r.documentId,employeeIdExact:r.exactId,employeeIdLegacyNormalized:r.legacyId,legacyUnique:true};
const results=[];function test(name,fn){try{fn();results.push({name,pass:true});}catch(e){results.push({name,pass:false,error:e.message});}}
const cases=[
 ['valid UID only',{recipientAuthUid:r.uid},true],
 ['valid full binding',{recipientAuthUid:r.uid,recipientEmployeeDocumentId:r.documentId,recipientEmployeeIdExact:r.exactId,userId:r.legacyId},true],
 ['foreign UID',{recipientAuthUid:'synthetic-foreign',userId:r.legacyId},false],
 ...['recipientEmployeeDocumentId','recipientEmployeeIdExact','recipientEmployeeId','userId','employeeId','employeeDocId','receiverEmployeeId'].flatMap(field=>[
  ['conflicting '+field,{recipientAuthUid:r.uid,[field]:'synthetic-foreign'},false],
  ['malformed '+field,{recipientAuthUid:r.uid,[field]:701},false],
 ]),
 ['malformed UID',{recipientAuthUid:701,recipientEmployeeDocumentId:r.documentId},false],
 ['consistent historical push fallback fields',{recipientAuthUid:r.uid,employeeDocId:r.documentId,receiverEmployeeId:r.legacyId},true],
 ['consistent legacy aliases without UID remain quarantined',{recipientEmployeeId:r.legacyId,userId:r.exactId},false],
 ['consistent legacy aliases with authoritative UID',{recipientAuthUid:r.uid,recipientEmployeeId:r.legacyId,userId:r.exactId},true],
 ['foreign UID cannot inherit matching aliases',{recipientAuthUid:'synthetic-foreign',recipientEmployeeId:r.legacyId,userId:r.exactId},false],
 ['document-only history lacks immutable ownership',{recipientEmployeeDocumentId:r.documentId},false],
 ['exact-ID-only history lacks immutable ownership',{recipientEmployeeIdExact:r.exactId},false],
 ['contradictory legacy aliases',{recipientEmployeeId:r.legacyId,userId:'999'},false],
 ['orphan',{},false],
];
for(const[name,row,allowed]of cases){
 // Backend history requires immutable full binding; client/cache matching is
 // supplemental filtering of already server-authorized rows. Legacy aliases
 // and a UID alone never grant backend access.
 const backendAllowed=allowed && row.recipientAuthUid===r.uid
   && row.recipientEmployeeDocumentId===r.documentId && row.recipientEmployeeIdExact===r.exactId;
 test('Backend '+name,()=>assert.equal(backend.ownsInboxNotification(row,r),backendAllowed));
 test('Client '+name,()=>assert.equal(query.notificationMatchesIdentity(row,c),allowed));
 test('Cache '+name,()=>{const envelope=cache.createNotificationCache([{id:'synthetic-note',...row}],r.uid,'synthetic-key',true,Date.now(),c);assert.equal(cache.readNotificationCache(envelope,r.uid,'synthetic-key',c).length,Number(allowed));});
}
test('Persisted conflicting envelope is revalidated on read',()=>assert.equal(cache.readNotificationCache({version:2,readerAuthUid:r.uid,readerIdentityKey:'synthetic-key',cachedAt:Date.now(),historyVerified:true,rows:[{id:'synthetic-note',recipientAuthUid:r.uid,userId:'foreign'}]},r.uid,'synthetic-key',c).length,0));
test('Missing reader identity cannot validate supplemental cached fields',()=>assert.equal(cache.createNotificationCache([{id:'synthetic-note',recipientAuthUid:r.uid,userId:r.legacyId}],r.uid,'key',true).rows.length,0));
test('Changing account never exposes a previous cache',()=>{const envelope=cache.createNotificationCache([{id:'synthetic-note',recipientAuthUid:r.uid}],r.uid,'key',false,Date.now(),c);assert.equal(cache.readNotificationCache(envelope,'synthetic-B','key',c).length,0);});
const result={results,passed:results.filter(x=>x.pass).length,failed:results.filter(x=>!x.pass).length,syntheticOnly:true,productionReads:0,productionWrites:0};
if(process.env.DUTYSYNC_CROSS_LAYER_EVIDENCE)fs.writeFileSync(process.env.DUTYSYNC_CROSS_LAYER_EVIDENCE,JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));if(result.failed)process.exitCode=1;
