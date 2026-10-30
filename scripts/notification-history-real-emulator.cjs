'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {createRequire}=require('node:module');
const projectId=process.env.GCLOUD_PROJECT||'';
if(!/^demo-/.test(projectId)||!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST||''))throw Error('Local demo Firestore required');
const admin=require(require.resolve('firebase-admin',{paths:[path.resolve(__dirname,'../functions')]}));
const history=require('../functions/notificationHistory');
const {validateCursor}=history;
const {clockAfterCommittedFixture}=require('./helpers/emulator-fixture-clock.cjs');
const readHistory=options=>history.readHistory({...options,cursorKey:Buffer.alloc(32,11)});
const {productionTrigger}=require('./helpers/production-source-harness.cjs');
const {normalizeCallableInvocation}=require('../functions/callableInvocation');
const app=admin.initializeApp({projectId},'notification-history-integration'),db=admin.firestore(app);
const uid='synthetic-inbox-one',other='synthetic-inbox-two',id='A001',documentId='synthetic-employee-one';
const results=[];
class HttpsError extends Error {constructor(code,message){super(message);this.code=code;}}
function hostData(value){
  if(Array.isArray(value))return Array.from(value,hostData);
  if(value&&value.constructor?.name==='Object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,hostData(v)]));
  return value;
}
// Keep real SDK transactions; normalize the VM Promise/container realm only.
const callableDb={collection:n=>db.collection(n),runTransaction:callback=>db.runTransaction(async tx=>callback({
  get:r=>tx.get(r),update:(ref,data)=>tx.update(ref,hostData(data)),
}))};
const mark=productionTrigger('functions/index.js','markNotificationRead',{
  db:callableDb,admin,functions:{https:{HttpsError}},normalizeCallableInvocation,
  normalizeEmail:v=>String(v||'').trim().toLowerCase(),
  require:createRequire(path.resolve(__dirname,'../functions/index.js')),
});
async function test(name,fn){await fn();results.push({name,pass:true});console.log('PASS '+name);}
async function main(){
  const initial=await db.collection('notifications').get();
  for(let n=0;n<initial.docs.length;n+=400){const b=db.batch();for(const d of initial.docs.slice(n,n+400))b.delete(d.ref);await b.commit();}
  await db.doc('employeeAccessPrincipals/'+uid).set({uid,employeeId:id,employeeIdExact:id,employeeDocumentId:documentId,role:'employee',isActive:true,accessApproved:true,manuallyDisabled:false,sourceAccessRequired:false,legacyAccessAllowed:true});
  await db.doc('employeeNotificationIdentities/'+documentId).set({employeeIdNormalized:id,employeeIdExact:id,isActive:true,accessApproved:true,staffActive:true});
  const stamp=n=>admin.firestore.Timestamp.fromMillis(Date.UTC(2026,9,15,9)+n*1000);
  const seed=[];
  for(let n=0;n<3121;n++)seed.push([`history-${String(n).padStart(4,'0')}`,{
    [n%3===0?'recipientEmployeeId':n%3===1?'userId':'employeeId']:id,createdAt:stamp(n),type:'booking',bookingId:'synthetic-booking',isRead:false,
  }]);
  // Preserve every old UID-less fixture as quarantine evidence. Test pagination
  // independently using records with explicit authoritative UID ownership.
  for(let n=0;n<3121;n++)seed.push([`owned-${String(n).padStart(4,'0')}`,{
    recipientAuthUid:uid,recipientEmployeeId:id,createdAt:stamp(n),type:'booking',bookingId:'synthetic-booking',isRead:false,
  }]);
  seed.push(['own-uid',{recipientAuthUid:uid,recipientEmployeeId:id,createdAt:stamp(4000),isRead:false}]);
  seed.push(['own-uid-conflicting-alias',{recipientAuthUid:uid,recipientEmployeeId:'not-this-alias',createdAt:stamp(4005),isRead:false}]);
  seed.push(['foreign-uid-own-alias',{recipientAuthUid:other,recipientEmployeeId:id,createdAt:stamp(4001),isRead:false}]);
  seed.push(['foreign-doc-own-alias',{recipientEmployeeDocumentId:'not-this-document',userId:id,createdAt:stamp(4002),isRead:false}]);
  seed.push(['malformed-v2',{recipientIdentitySchemaVersion:2,userId:id,createdAt:stamp(4003),isRead:false}]);
  seed.push(['missing-identity',{createdAt:stamp(4004),isRead:false}]);
  for(let n=0;n<seed.length;n+=400){const b=db.batch();for(const [key,data]of seed.slice(n,n+400))b.set(db.doc('notifications/'+key),data);await b.commit();}
  const context={auth:{uid}},payload={version:1};
  await test('Missing authentication is denied',async()=>assert.rejects(()=>readHistory({db,context:{},payload}),e=>e.code==='unauthenticated'));
  await test('Missing cursor secret fails closed without any data access',async()=>assert.rejects(()=>history.readHistory({db:{},context,payload,cursorKey:''}),e=>e.code==='unavailable'));
  await test('Another Auth tenant cannot reuse the default-tenant UID authority',async()=>{
    const foreign={auth:{uid,token:{firebase:{tenant:'synthetic-other-tenant'}}}};
    await assert.rejects(()=>readHistory({db,context:foreign,payload}),e=>e.code==='permission-denied');
    await assert.rejects(()=>mark({notificationId:'history-0000'},foreign),e=>e.code==='permission-denied');
  });
  await test('Caller cannot select another identity or oversized limit',async()=>{
    for(const extra of [{employeeId:'another'},{authUid:other},{limit:5000},{viewAsPreview:true},{showcase:true}])await assert.rejects(()=>readHistory({db,context,payload:{...payload,...extra}}),e=>e.code==='invalid-argument');
  });
  await test('Valid legacy document IDs survive cursor validation; traversal is rejected',async()=>{
    assert.equal(validateCursor({seconds:1,nanoseconds:0,id:'legacy:period 1'}).id,'legacy:period 1');
    await assert.rejects(()=>readHistory({db,context,payload:{...payload,cursor:{seconds:1,nanoseconds:0,id:'../other'}}}),e=>e.code==='invalid-argument');
  });
  const found=new Map();let cursor=null,pages=0,first;
  await test('All 3121 UID-owned fixtures survive bounded pagination; all UID-less fixtures stay quarantined',async()=>{
    do{
      const page=await readHistory({db,context,payload:{...payload,cursor}});first ||= page;
      assert.ok(page.items.length<=50);assert.equal(page.legacyStatus,'unresolved');assert.equal(page.historyScope,'uid-only');assert.equal(page.unreadCountScope,'returned_page');
      for(const row of page.items){assert.ok(!found.has(row.id));found.set(row.id,row);}
      cursor=page.nextCursor;assert.ok(++pages<100);
    }while(cursor);
    assert.equal(found.size,3122);assert.equal([...found.keys()].filter(x=>x.startsWith('owned-')).length,3121);
    assert.equal([...found.keys()].filter(x=>x.startsWith('history-')).length,0);
    const point=await readHistory({db,context,payload:{version:2,notificationId:'history-0000'}});assert.equal(point.item,null);
    await assert.rejects(()=>mark({notificationId:'history-0000'},context),e=>e.code==='permission-denied');
  });
  await test('Foreign UID and document beat a matching legacy alias',async()=>{
    for(const key of ['foreign-uid-own-alias','foreign-doc-own-alias','malformed-v2','missing-identity','own-uid-conflicting-alias'])assert.equal(found.has(key),false);
    assert.equal(found.has('own-uid'),true);
  });
  await test('Opaque cursor conceals rejected record metadata, is authenticated, expires and is account-bound',async()=>{
    assert.equal(typeof first.nextCursor,'string');
    assert.equal(Buffer.from(first.nextCursor,'base64url').toString('utf8').includes('history-'),false);
    const bytes=Buffer.from(first.nextCursor,'base64url');bytes[bytes.length-1]^=1;
    await assert.rejects(()=>readHistory({db,context,payload:{...payload,cursor:bytes.toString('base64url')}}),e=>e.code==='invalid-argument');
    await assert.rejects(()=>readHistory({db,context,payload:{...payload,cursor:first.nextCursor},now:Date.now()+31*60*1000}),e=>e.code==='invalid-argument');
    await db.doc('employeeAccessPrincipals/'+other).set({uid:other,employeeId:'B001',employeeIdExact:'B001',employeeDocumentId:'synthetic-other-document',isActive:true,accessApproved:true,sourceAccessRequired:false,legacyAccessAllowed:true});
    await db.doc('employeeNotificationIdentities/synthetic-other-document').set({employeeIdNormalized:'B001',employeeIdExact:'B001',isActive:true,accessApproved:true,staffActive:true});
    await assert.rejects(()=>readHistory({db,context:{auth:{uid:other}},payload:{...payload,cursor:first.nextCursor}}),e=>e.code==='invalid-argument');
  });
  await test('Historical read acknowledgement uses the actual deployed export body',async()=>{
    const r=await mark({notificationId:'owned-0000'},context);assert.equal(r.ok,true);
    const row=(await db.doc('notifications/owned-0000').get()).data();assert.equal(row.isRead,true);assert.equal(row.read,true);
    assert.equal((await mark({notificationId:'owned-0000'},context)).skipped,true);
  });
  await test('Actual markRead cannot use alias to override conflicting UID',async()=>assert.rejects(()=>mark({notificationId:'foreign-uid-own-alias'},context),e=>e.code==='permission-denied'));
  await test('Retry page is deterministic and preserves routing content',async()=>{
    const r=await readHistory({db,context,payload});assert.deepEqual(r.items.map(x=>x.id),first.items.map(x=>x.id));
    const row=[...found.values()].find(x=>x.bookingId);assert.equal(row.bookingId,'synthetic-booking');
  });
  await db.doc('employeeNotificationIdentities/synthetic-duplicate').set({employeeIdNormalized:id,employeeIdExact:'OTHER-EXACT',isActive:true,accessApproved:true,staffActive:true});
  await test('Ambiguous legacy identity is fail-closed without losing UID-owned rows',async()=>{
    const r=await readHistory({db,context,payload});assert.equal(r.legacyStatus,'unresolved');assert.equal(r.items.length,49,'The conflicting UID-owned row consumes one scan slot, but must not be returned');assert.ok(r.nextCursor,'Filtering must never imply end of history');assert.ok(r.items.every(x=>x.id==='own-uid'||x.id.startsWith('owned-')));
    await assert.rejects(()=>mark({notificationId:'history-0001'},context),e=>e.code==='permission-denied');
    assert.equal((await mark({notificationId:'own-uid'},context)).ok,true);
  });
  await db.doc('employeeAccessPrincipals/'+uid).update({manuallyDisabled:true});
  await test('Revoked account cannot read history or acknowledge messages',async()=>{
    await assert.rejects(()=>readHistory({db,context,payload}),e=>e.code==='permission-denied');
    await assert.rejects(()=>mark({notificationId:'own-uid'},context),e=>e.code==='permission-denied');
  });
  await test('Leading-zero and canonical aliases require UID ownership; aliases alone remain quarantined',async()=>{
    const rawUid='synthetic-leading-zero',rawDoc='synthetic-leading-zero-document',raw='009876543210123',canonical='9876543210123';
    await db.doc('employeeAccessPrincipals/'+rawUid).set({uid:rawUid,employeeId:canonical,employeeIdExact:raw,employeeDocumentId:rawDoc,isActive:true,accessApproved:true,sourceAccessRequired:false,legacyAccessAllowed:true});
    await db.doc('employeeNotificationIdentities/'+rawDoc).set({employeeIdNormalized:canonical,employeeIdExact:raw,isActive:true,accessApproved:true,staffActive:true});
    await db.doc('notifications/raw-alias').set({userId:raw,createdAt:stamp(5000),isRead:false});
    await db.doc('notifications/canonical-alias').set({employeeId:canonical,createdAt:stamp(5001),isRead:false});
    await db.doc('notifications/owned-raw-alias').set({recipientAuthUid:rawUid,userId:raw,createdAt:stamp(5000),isRead:false});
    await db.doc('notifications/owned-canonical-alias').set({recipientAuthUid:rawUid,employeeId:canonical,createdAt:stamp(5001),isRead:false});
    await db.doc('notifications/raw-conflicting-uid').set({recipientAuthUid:other,userId:raw,createdAt:stamp(5002),isRead:false});
    const fixtureNow=clockAfterCommittedFixture(await db.doc('notifications/canonical-alias').get());
    const r=await readHistory({db,context:{auth:{uid:rawUid}},payload,now:fixtureNow});
    assert.equal(r.items.length,2);assert.ok(r.items.some(x=>x.id==='owned-raw-alias'));assert.ok(r.items.some(x=>x.id==='owned-canonical-alias'));
    assert.equal((await mark({notificationId:'owned-raw-alias'},{auth:{uid:rawUid}})).ok,true);
    for(const notificationId of ['raw-alias','canonical-alias','raw-conflicting-uid'])await assert.rejects(()=>mark({notificationId},{auth:{uid:rawUid}}),e=>e.code==='permission-denied');
  });
  assert.equal((await db.collection('notifications').where('recipientAuthUid','==',uid).get()).size,3123);
  assert.equal((await db.doc('notifications/history-0000').get()).data().isRead,false);
  console.log(`Notification history real Emulator: ${results.length} scenarios PASS; ${pages} bounded pages; 3121 UID-owned rows paginated; 3121 UID-less fixtures quarantined, not deleted.`);
}
main().catch(e=>{results.push({name:'failure',pass:false,code:String(e.code||'ASSERTION')});console.error(e);process.exitCode=1;}).finally(async()=>{
  if(process.env.DUTYSYNC_INBOX_EVIDENCE)fs.writeFileSync(process.env.DUTYSYNC_INBOX_EVIDENCE,JSON.stringify({projectId,syntheticOnly:true,results,productionReads:0,productionWrites:0},null,2));await app.delete();
});
