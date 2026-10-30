'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{productionModule,productionHookCallback}=require('./helpers/production-source-harness.cjs');
const root=path.resolve(__dirname,'..'),results=[],backend=require('../functions/notificationInboxAccess'),identity={uid:'synthetic-reader',documentId:'synthetic-document',exactId:'000701',legacyId:'701',legacyUnique:true};
const queryModule=productionModule('app/notifications/notificationQuery.ts',{'firebase/firestore':{}}),cacheIdentity={authUid:identity.uid,employeeDocumentId:identity.documentId,employeeIdExact:identity.exactId,employeeIdLegacyNormalized:identity.legacyId,legacyUnique:true};
let policy={};if(fs.existsSync(path.join(root,'app/notifications/notificationCachePolicy.ts')))policy=productionModule('app/notifications/notificationCachePolicy.ts',{'./notificationQuery':queryModule});
async function test(name,fn){try{await fn();results.push({name,pass:true});console.log('PASS '+name);}catch(e){results.push({name,pass:false,error:e.message});console.error('FAIL '+name+': '+e.message);}}
async function cached(raw,status='verified'){
 let shown=[];const callback=productionHookCallback('app/notifications/NotificationProvider.tsx','useEffect',"'cache-read'",{
  canonicalRowsRef:{current:[]},canonicalReadyRef:{current:false},legacyRowsRef:{current:[]},historyHasMoreRef:{current:false},acknowledgedReadIdsRef:{current:new Set()},setNotifications:rows=>{shown=rows;},setPageLimit:()=>{},setError:()=>{},notificationEmployeeId:'701',isDemo:false,isViewAsActive:false,setLoading:()=>{},setCurrentDeviceState:()=>{},Notifications:{setBadgeCountAsync:()=>Promise.resolve()},
  startPerformancePhase:()=>({success:()=>{},failure:()=>{}}),AsyncStorage:{getItem:()=>Promise.resolve(JSON.stringify(raw)),removeItem:()=>Promise.resolve(),setItem:()=>Promise.resolve()},cacheKey:'synthetic-cache',normalizeNotification:(id,row)=>({id,...row}),PAGE_SIZE:50,identitySourceKey:'synthetic-identity',identityKeyRef:{current:'synthetic-identity'},notificationAuthUid:identity.uid,auth:{currentUser:{uid:identity.uid}},verificationStatus:status,cacheIdentity,...policy,
 });const cleanup=callback();await new Promise(r=>setImmediate(r));if(typeof cleanup==='function')cleanup();return shown;
}
async function main(){
 await test('UID routing never clears a conflicting historical binding',()=>{assert.equal(backend.ownsInboxNotification({recipientAuthUid:identity.uid,recipientEmployeeId:'999'},identity),false);assert.equal(backend.ownsInboxNotification({recipientAuthUid:'foreign',recipientEmployeeId:'701'},identity),false);});
 await test('Consistent UID-less legacy aliases are not current ownership proof',()=>assert.equal(backend.ownsInboxNotification({recipientEmployeeId:'701',userId:'000701',employeeId:'701'},identity),false));
 await test('Conflicting recipientEmployeeId/userId is not guessed',()=>assert.equal(backend.ownsInboxNotification({recipientEmployeeId:'701',userId:'999'},identity),false));
 await test('Conflicting userId/employeeId is not guessed',()=>assert.equal(backend.ownsInboxNotification({userId:'701',employeeId:'999'},identity),false));
 await test('Malformed non-string legacy reference is unresolved, not silently ignored',()=>assert.equal(backend.ownsInboxNotification({recipientEmployeeId:'701',employeeId:999},identity),false));
 await test('Missing identities remain unexposed',()=>assert.equal(backend.ownsInboxNotification({},identity),false));
 const client=productionModule('app/notifications/notificationQuery.ts',{'firebase/firestore':{}}),clientIdentity={authUid:identity.uid,employeeDocumentId:identity.documentId,employeeIdExact:identity.exactId,employeeIdLegacyNormalized:identity.legacyId,legacyUnique:true};
 await test('Current client filter requires UID authority even for consistent legacy references',()=>{assert.equal(client.notificationMatchesIdentity({recipientEmployeeId:'701',employeeId:'999'},clientIdentity),false);assert.equal(client.notificationMatchesIdentity({recipientEmployeeId:'000701',userId:'701'},clientIdentity),false);});
 const row={id:'synthetic-notification',recipientAuthUid:identity.uid};
 await test('Old unscoped cache cannot display a foreign notification',async()=>assert.equal((await cached({rows:[{...row,recipientAuthUid:'foreign'}],cachedAt:Date.now()})).length,0));
 await test('A prior principal identity cache cannot be reused after reassignment',async()=>assert.equal((await cached({version:policy.NOTIFICATION_CACHE_VERSION||3,readerAuthUid:identity.uid,readerIdentityKey:'prior-principal',rows:[row],cachedAt:Date.now()})).length,0));
 await test('Blocked sessions cannot display even a correctly scoped cache',async()=>assert.equal((await cached({version:policy.NOTIFICATION_CACHE_VERSION||3,readerAuthUid:identity.uid,readerIdentityKey:'synthetic-identity',rows:[row],cachedAt:Date.now()},'blocked')).length,0));
 if(policy.createNotificationCache){
  const envelope=policy.createNotificationCache([row],identity.uid,'synthetic-identity',false);
  await test('Verified offline session retains its own scoped cache',async()=>assert.equal((await cached(envelope,'stale_offline')).length,1));
  await test('Foreign UID is rejected even inside a matching envelope',()=>assert.equal(policy.readNotificationCache({...envelope,rows:[{...row,recipientAuthUid:'foreign'}]},identity.uid,'synthetic-identity').length,0));
  await test('Orphan cached rows are never presented as historical proof',()=>assert.equal(policy.readNotificationCache({...envelope,historyVerified:true,rows:[{id:'orphan'}]},identity.uid,'synthetic-identity').length,0));
  await test('UID-less history rows never become offline ownership proof',()=>{const history={id:'history',recipientEmployeeId:'701'};assert.equal(policy.readNotificationCache(policy.createNotificationCache([history],identity.uid,'synthetic-identity',true,Date.now(),cacheIdentity),identity.uid,'synthetic-identity',cacheIdentity).length,0);assert.equal(policy.readNotificationCache({rows:[history]},identity.uid,'synthetic-identity',cacheIdentity).length,0);});
 }
 const receipt={results,passed:results.filter(x=>x.pass).length,failed:results.filter(x=>!x.pass).length,syntheticOnly:true,productionReads:0,productionWrites:0};if(process.env.DUTYSYNC_OWNERSHIP_EVIDENCE)fs.writeFileSync(process.env.DUTYSYNC_OWNERSHIP_EVIDENCE,JSON.stringify(receipt,null,2));if(receipt.failed)process.exitCode=1;
}
main().catch(e=>{console.error(e);process.exitCode=1;});
