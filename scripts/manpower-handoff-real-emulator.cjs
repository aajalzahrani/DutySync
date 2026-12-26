'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const projectId=process.env.GCLOUD_PROJECT||'';
if(!/^demo-/.test(projectId)||!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST||''))throw Error('Local demo Firestore required');
process.env.DUTYSYNC_MANPOWER_RELEASE='enabled';
const admin=require(require.resolve('firebase-admin',{paths:[path.resolve(__dirname,'../functions')]}));
const {productionFunction}=require('./helpers/production-source-harness.cjs');
const dispatch=require('../functions/manpowerOperationalDispatcher'),response=require('../functions/manpowerOperationalResponse');
const handoff=require('../functions/manpowerRecipientHandoff');
const {createBookingHandoffTrigger}=require('../functions/manpowerBookingHandoffTrigger');
const rosterAuthority=require('../functions/shared/domain/manpowerRosterAuthority');
const {periodLabelForDate}=require('../functions/shiftEventMutation');
const DATE='2026-10-14',source='scripts/manpower-operational-transaction-smoke.js';
const employee=productionFunction(source,'employee',{}),principal=productionFunction(source,'principal',{}),roster=productionFunction(source,'roster',{DATE});
const fixture=productionFunction(source,'fixture',{DATE,employee,principal,roster,rosterAuthority,fakeDb:initial=>({records:new Map(Object.entries(initial))})});
const inject=productionFunction(source,'injectBooking',{DATE,periodLabelForDate,rosterAuthority});
const app=admin.initializeApp({projectId},'handoff-real-closure'),db=admin.firestore(app);
const requestId=DATE+'_NIGHT_critical_care',requestRef=db.doc('manpowerNeededRequests/'+requestId);
const clock=(h,m=0)=>new Date(`${DATE}T${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:00+03:00`);
const results=[];
async function test(name,fn){await fn();results.push({name,pass:true});console.log('PASS '+name);}
async function seed(records){const batch=db.batch();for(const [p,data]of records)batch.set(db.doc(p),data);await batch.commit();}
async function reset(){
  for(const name of ['bookings','shiftEvents','manpowerActingDelegations','manpowerNeededRequests','manpowerNeededAuditLogs','notifications']){
    const docs=await db.collection(name).get();const batch=db.batch();for(const doc of docs.docs)batch.delete(doc.ref);await batch.commit();
  }
  const x=fixture();await seed(x.records);await dispatch.issueRequests({db,admin,now:clock(13),enabled:true});return x;
}
const reconcile=(now=clock(14),override=db)=>handoff.reconcileRecipients({db:override,admin,now,enabled:true});
const submit=(uid,value=4)=>response.submitResponse({db,admin,context:{auth:{uid}},payload:{requestId,value},now:clock(14),enabled:true});
async function main(){
  await test('OFF performs no reads or writes',async()=>assert.equal((await handoff.reconcileRecipients({db:{},admin,enabled:false})).state,'disabled'));
  for(const [hour,minute]of [[12,59],[16,0]])await test(`${hour}:${minute} cannot extend response interval`,async()=>assert.equal((await reconcile(clock(hour,minute),{})).state,'outside_window'));
  let x=await reset();inject(x);await seed(x.records);
  await test('13-only dispatcher still refuses 14:00',async()=>assert.equal((await dispatch.issueRequests({db,admin,now:clock(14),enabled:true})).state,'outside_window'));
  await test('Ten concurrent handoffs commit exactly one transfer',async()=>{
    const rows=await Promise.all(Array.from({length:10},()=>reconcile()));
    assert.equal(rows.reduce((s,r)=>s+r.transferred,0),1);
    const saved=(await requestRef.get()).data();assert.equal(saved.recipientAuthUid,'uid401');assert.equal(saved.recipientRevision,1);
    assert.equal(saved.deadlineAtMillis,clock(16).getTime());assert.equal(saved.issuedAtMillis,clock(13).getTime());
    assert.equal((await db.collection('notifications').get()).size,5);
    assert.equal((await db.collection('manpowerNeededAuditLogs').get()).size,1);
  });
  await test('Repeated same source neither increments revision nor queues again',async()=>assert.equal((await reconcile()).transferred,0));
  await test('Configuration-only change retains recipient and sends no duplicate',async()=>{
    await db.doc('manpowerNeededChairpersons/current').update({revision:2});
    const r=await reconcile();assert.equal(r.transferred,0);assert.ok(r.revalidated>=1);
    assert.equal((await db.collection('notifications').get()).size,5);
    assert.equal((await requestRef.get()).data().configRevision,2);
  });
  await test('Former recipient cannot answer after transfer',async()=>assert.rejects(()=>submit('uid101'),e=>e.code==='wrong_recipient'));
  await test('Replacement replies and duplicate response is idempotent',async()=>{assert.equal((await submit('uid401')).changed,true);assert.equal((await submit('uid401')).changed,false);});
  await test('An accepted answer retains its original provenance on later change',async()=>{
    inject(x,'b1','402');await seed(x.records);assert.equal((await reconcile()).transferred,0);
    const saved=(await requestRef.get()).data();assert.equal(saved.recipientAuthUid,'uid401');assert.equal(saved.response.recipientAuthUid,'uid401');assert.equal(saved.response.value,4);
  });
  x=await reset();inject(x);await seed(x.records);await reconcile();
  await test('Consecutive replacement and handback each get one new revision',async()=>{
    inject(x,'b1','402');await seed(x.records);assert.equal((await reconcile()).transferred,1);
    await db.doc('bookings/b1').update({status:'Cancelled'});assert.equal((await reconcile()).transferred,1);
    const saved=(await requestRef.get()).data();assert.equal(saved.recipientAuthUid,'uid101');assert.equal(saved.recipientRevision,3);
    assert.equal((await db.collection('notifications').get()).size,7);
  });
  x=await reset();inject(x);await seed(x.records);
  await test('Replacement reply path repairs a missed mutation callback',async()=>{assert.equal((await submit('uid401')).changed,true);assert.equal((await requestRef.get()).data().recipientAuthUid,'uid401');});
  x=await reset();inject(x);inject(x,'b2','402');await seed(x.records);
  await test('Conflicting proven sources never guess a successor',async()=>{assert.equal((await reconcile()).transferred,0);await assert.rejects(()=>submit('uid101'),e=>e.code==='recipient_authority_changed');assert.equal((await db.collection('notifications').get()).size,4);});
  x=await reset();inject(x);x.records.get('employees/doc401').authUid='';await seed(x.records);
  await test('Unregistered successor cannot acquire request authority',async()=>{assert.equal((await reconcile()).transferred,0);assert.equal((await requestRef.get()).data().recipientAuthUid,'uid101');});
  x=await reset();inject(x);await seed(x.records);
  await test('Failure before commit leaves request, notification and audit unchanged',async()=>{
    const failing={collection:n=>db.collection(n),runTransaction:fn=>db.runTransaction(async tx=>{await fn(tx);throw Error('SYNTHETIC_BEFORE_COMMIT');})};
    await assert.rejects(()=>reconcile(clock(14),failing),/SYNTHETIC_BEFORE_COMMIT/);
    assert.equal((await requestRef.get()).data().recipientAuthUid,'uid101');assert.equal((await db.collection('notifications').get()).size,4);
    assert.equal((await db.collection('manpowerNeededAuditLogs').get()).size,0);
    assert.equal((await reconcile()).transferred,1);
  });
  x=await reset();inject(x);await seed(x.records);
  await test('Durable Booking event retries after callback failure and process recreation',async()=>{
    const change={before:{exists:false},after:await db.doc('bookings/b1').get()};
    const failed=createBookingHandoffTrigger({db,admin,enabled:()=>true,now:()=>clock(14),reconcile:async()=>{throw Error('SYNTHETIC_WORKER_CRASH');}});
    await assert.rejects(()=>failed(change),/SYNTHETIC_WORKER_CRASH/);
    assert.equal((await requestRef.get()).data().recipientAuthUid,'uid101');
    const restarted=createBookingHandoffTrigger({db,admin,enabled:()=>true,now:()=>clock(14)});
    assert.equal((await restarted(change)).transferred,1);
    assert.equal((await restarted(change)).transferred,0);
    assert.equal((await requestRef.get()).data().recipientAuthUid,'uid401');
    assert.equal((await db.collection('notifications').get()).size,5);
  });
  await test('Disabled or ordinary Booking events perform no reconciliation',async()=>{
    let calls=0;
    const reconcile=async()=>{calls++;throw Error('UNEXPECTED_RECONCILIATION');};
    const ordinary={before:{exists:false},after:{exists:true,data:()=>({status:'Confirmed'})}};
    await createBookingHandoffTrigger({db,admin,enabled:()=>true,reconcile})(ordinary);
    await createBookingHandoffTrigger({db,admin,enabled:()=>false,reconcile})({before:{exists:false},after:{exists:true,data:()=>({manpowerBookingManaged:true})}});
    assert.equal(calls,0);
  });
  await test('Out-of-order Booking events use latest cancellation, not stale payload authority',async()=>{
    const stale={before:{exists:false},after:await db.doc('bookings/b1').get()};
    await db.doc('bookings/b1').update({status:'Cancelled'});
    const trigger=createBookingHandoffTrigger({db,admin,enabled:()=>true,now:()=>clock(14)});
    assert.equal((await trigger(stale)).transferred,1);
    assert.equal((await requestRef.get()).data().recipientAuthUid,'uid101');
    assert.equal((await trigger(stale)).transferred,0);
  });
  x=await reset();inject(x);await seed(x.records);
  await test('Amended source outside today cannot transfer using stale grant',async()=>{
    await db.doc('bookings/b1').update({segments:[{from:'2026-10-15',to:'2026-10-15'}]});assert.equal((await reconcile()).transferred,0);
  });
  console.log(`Real Manpower handoff: ${results.length}/${results.length} scenarios PASS`);
}
main().catch(e=>{results.push({name:'failure',pass:false,code:String(e.code||'ASSERTION')});console.error(e);process.exitCode=1;}).finally(async()=>{
  if(process.env.DUTYSYNC_HANDOFF_EVIDENCE)fs.writeFileSync(process.env.DUTYSYNC_HANDOFF_EVIDENCE,JSON.stringify({projectId,realTransactions:true,syntheticOnly:true,productionMutations:0,results},null,2));
  await app.delete();
});
