'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const projectId = process.env.GCLOUD_PROJECT || '';
if (!/^demo-/.test(projectId) || !/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || '')) throw new Error('Local demo Firestore Emulator required');
process.env.DUTYSYNC_MANPOWER_RELEASE = 'enabled';
const admin = require(require.resolve('firebase-admin', { paths: [path.resolve(__dirname, '../functions')] }));
const { productionFunction } = require('./helpers/production-source-harness.cjs');
const dispatch = require('../functions/manpowerOperationalDispatcher');
const response = require('../functions/manpowerOperationalResponse');
const rosterAuthority = require('../functions/shared/domain/manpowerRosterAuthority');
const { periodLabelForDate } = require('../functions/shiftEventMutation');
const { createManpowerVacationBookingMutationHandler } = require('../functions/manpowerVacationBookingMutation');
const { prepareEventActingMutation } = require('../functions/shared/domain/manpowerEventActingMutation');
const DATE = '2026-10-14';
const source = 'scripts/manpower-operational-transaction-smoke.js';
const employee = productionFunction(source, 'employee', {});
const principal = productionFunction(source, 'principal', {});
const roster = productionFunction(source, 'roster', { DATE });
const fixture = productionFunction(source, 'fixture', { DATE, employee, principal, roster, rosterAuthority, fakeDb: initial => ({ records: new Map(Object.entries(initial)) }) });
const injectBooking = productionFunction(source, 'injectBooking', { DATE, periodLabelForDate, rosterAuthority });
const app = admin.initializeApp({ projectId }, 'manpower-real-integration');
const raw = admin.firestore(app);
const clientSettingsSource = require('./helpers/firestore-production-settings.cjs')(raw);
const metrics = [];
const at = hour => new Date(`${DATE}T${hour}:00:00+03:00`);
const cc = `${DATE}_NIGHT_critical_care`;
let activeMetric;
let failBeforeCommit = false;
const db = {
  collection: name => raw.collection(name),
  async runTransaction(callback) {
    let committedWrites = 0;
    const result = await raw.runTransaction(async transaction => {
      activeMetric.attempts++;
      let staged = 0;
      const wrapped = { get: async ref => {
        const snapshot = await transaction.get(ref);
        activeMetric.returnedDocuments += Array.isArray(snapshot.docs) ? snapshot.docs.length : snapshot.exists ? 1 : 0;
        activeMetric.readOperations++;
        return snapshot;
      } };
      for (const method of ['create','set','update','delete']) wrapped[method] = (...args) => { staged++; return transaction[method](...args); };
      const output = await callback(wrapped);
      if (failBeforeCommit) throw new Error('Synthetic transport failure before commit');
      committedWrites = staged;
      return output;
    });
    activeMetric.committedWrites += committedWrites;
    return result;
  },
};
async function test(name, callback) {
  activeMetric = { name, attempts: 0, readOperations: 0, returnedDocuments: 0, committedWrites: 0 };
  await callback(); metrics.push(activeMetric); console.log('PASS '+JSON.stringify(activeMetric));
}
async function seed(records) {
  const batch = raw.batch();
  for(const [key,value] of records) batch.set(raw.doc(key),value);
  await batch.commit();
}
async function submit(uid, id, value, now=at('13')) {
  return response.submitResponse({ db, admin, context: { auth: { uid } }, payload: { requestId: id, value }, now, enabled: true });
}
async function main() {
  await seed(fixture().records);
  await test('Disabled dispatch performs zero operations', async () => { const r=await dispatch.issueRequests({db,admin,now:at('13'),enabled:false}); assert.equal(r.issued,0); assert.equal(activeMetric.readOperations,0); assert.equal(activeMetric.committedWrites,0); });
  await test('Concurrent issuance creates four requests and four notifications exactly once', async () => {
    const results=await Promise.all([1,2].map(()=>dispatch.issueRequests({db,admin,now:at('13'),enabled:true})));
    assert.equal(results.reduce((sum,r)=>sum+r.issued,0),4); assert.equal(activeMetric.committedWrites,8);
  });
  await test('Wrong authenticated recipient makes no writes',async()=>{await assert.rejects(()=>submit('uid201',cc,0),e=>e.code==='wrong_recipient');assert.equal(activeMetric.committedWrites,0);});
  await test('Concurrent identical zero replies commit one response and one audit',async()=>{
    const results=await Promise.all([1,2].map(()=>submit('uid101',cc,0)));
    assert.equal(results.filter(r=>r.changed).length,1);assert.equal(activeMetric.committedWrites,2);
    assert.equal((await raw.doc(`manpowerNeededRequests/${cc}`).get()).data().response.value,0);
  });
  await test('Conflicting reply cannot overwrite accepted response',async()=>{await assert.rejects(()=>submit('uid101',cc,7),e=>e.code==='response_already_recorded');assert.equal(activeMetric.committedWrites,0);});
  await test('16:00 is closed on real transaction path',async()=>{await assert.rejects(()=>submit('uid301',`${DATE}_NIGHT_ambulatory_er`,3,at('16')),e=>e.code==='response_window_closed');assert.equal(activeMetric.committedWrites,0);});
  await test('GC requires combined minimum two',async()=>{await assert.rejects(()=>submit('uid201',`${DATE}_NIGHT_general_care`,1),e=>e.code==='invalid_response');assert.equal(activeMetric.committedWrites,0);});
  await test('Incomplete Clinics reply does not persist zero defaults',async()=>{await assert.rejects(()=>submit('uid301','2026-10-15_CLINIC_ambulatory_clinics',{PFT:0,PR:0}),e=>e.code==='invalid_response');assert.equal(activeMetric.committedWrites,0);});
  const acting=fixture(); injectBooking(acting);
  await seed(acting.records);await raw.doc(`manpowerNeededRequests/${cc}`).delete();
  await test('Confirmation Sent routes to verified Acting',async()=>{await dispatch.issueRequests({db,admin,now:at('13'),enabled:true});assert.equal((await raw.doc(`manpowerNeededRequests/${cc}`).get()).data().recipientAuthUid,'uid401');});
  await raw.doc('bookings/b1').update({status:'Cancelled'});
  await test('Cancellation invalidates previously issued Acting authority',async()=>{await assert.rejects(()=>submit('uid401',cc,4),e=>e.code==='recipient_authority_changed');assert.equal(activeMetric.committedWrites,0);});
  const conflicting=fixture();injectBooking(conflicting);injectBooking(conflicting,'b2','402');await seed(conflicting.records);await raw.doc(`manpowerNeededRequests/${cc}`).delete();
  await test('Two conflicting Acting candidates block the affected request',async()=>{await dispatch.issueRequests({db,admin,now:at('13'),enabled:true});assert.equal((await raw.doc(`manpowerNeededRequests/${cc}`).get()).exists,false);});
  class HttpsError extends Error { constructor(code,message,details){super(message);this.code=code;this.details=details;} }
  await raw.doc('employeeAccessPrincipals/fixture-owner').set({uid:'fixture-owner',employeeId:'fixture-owner',role:'owner',isActive:true,accessApproved:true,sourceAccessRequired:false,legacyAccessAllowed:true});
  const booking = createManpowerVacationBookingMutationHandler({db,admin,functions:{https:{HttpsError}}});
  const context={auth:{uid:'fixture-owner'}};
  const input={employeeDocumentId:'doc101',segments:[{vacationType:'Annual Leave',from:DATE,to:DATE},{vacationType:'Annual Leave',from:'2026-10-15',to:'2026-10-15'}],actingEmployeeDocumentIds:['doc401','doc402'],officialSystemEntryDeadline:'2026-10-13'};
  let created;
  // Patch01 no longer writes an unbound legacy notification. This fixture's
  // valid target must include the protected exact document binding. Missing
  // and conflicting bindings are exercised separately by the UID integration
  // suite, where a booking must commit without fabricating a notification.
  await raw.doc('employeeAccessPrincipals/uid101').update({employeeDocumentId:'doc101'});
  await test('Protected Booking creation uses real atomic source and grants',async()=>{
    created=await booking({action:'create',...input},context);
    assert.equal(created.revision,1);assert.equal(activeMetric.committedWrites,4);
  });
  const amend={...input,action:'amend',bookingId:created.bookingId,expectedRevision:1,segments:input.segments.slice(0,1),actingEmployeeDocumentIds:['doc401']};
  await test('Concurrent Booking amendments allow one revision and remove obsolete segment grant',async()=>{
    const results=await Promise.allSettled([booking(amend,context),booking(amend,context)]);
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
    assert.equal(results.filter(r=>r.status==='rejected'&&r.reason.details?.mutationCode==='booking_revision_changed').length,1);
    const saved=(await raw.doc(`bookings/${created.bookingId}`).get()).data();assert.equal(saved.manpowerDelegationRevision,2);assert.equal(saved.segments.length,1);
    assert.equal((await raw.doc(`manpowerActingDelegations/booking_${created.bookingId}_1`).get()).exists,false);
    assert.equal((await raw.doc(`manpowerActingDelegations/booking_${created.bookingId}_0`).get()).data().sourceRevision,2);
  });
  await test('Revision two Booking remains confirmable and cancellable',async()=>{
    await booking({action:'confirm',bookingId:created.bookingId},context);
    await booking({action:'cancel',bookingId:created.bookingId},context);
    assert.equal((await raw.doc(`bookings/${created.bookingId}`).get()).data().status,'Cancelled');
    await assert.rejects(()=>booking({...amend,expectedRevision:2},context),e=>e.details?.mutationCode==='booking_not_actionable');
  });
  await raw.doc('bookings/fixture-legacy').set({employeeId:'101',status:'Confirmation Sent'});
  await test('Legacy untrusted Booking cannot acquire authority through amendment',async()=>{
    await assert.rejects(()=>booking({...amend,bookingId:'fixture-legacy'},context),e=>e.code==='permission-denied');assert.equal(activeMetric.committedWrites,0);
  });
  await test('View As and Showcase payloads fail closed',async()=>{
    for(const flag of ['viewAsPreview','showcase','simulated'])await assert.rejects(()=>booking({...input,action:'create',[flag]:true},context),e=>e.code==='permission-denied');assert.equal(activeMetric.committedWrites,0);
  });
  async function resetDispatch() {
    for (const collection of ['bookings','shiftEvents','manpowerActingDelegations','manpowerNeededRequests','manpowerNeededAuditLogs','notifications']) {
      const rows=await raw.collection(collection).get();const batch=raw.batch();for(const row of rows.docs)batch.delete(row.ref);await batch.commit();
    }
    await seed(fixture().records);
  }
  await resetDispatch();
  await test('12:59 dispatch performs zero reads and writes',async()=>{
    const r=await dispatch.issueRequests({db,admin,now:new Date(`${DATE}T12:59:00+03:00`),enabled:true});assert.equal(r.state,'outside_window');assert.equal(activeMetric.readOperations,0);assert.equal(activeMetric.committedWrites,0);
  });
  await test('13:00 dispatch is atomic and repeated launch does not duplicate',async()=>{
    const one=await dispatch.issueRequests({db,admin,now:at('13'),enabled:true});const two=await dispatch.issueRequests({db,admin,now:at('13'),enabled:true});assert.equal(one.issued,4);assert.equal(two.issued,0);assert.equal(activeMetric.committedWrites,8);
  });
  await test('12:59 response rejects before start without writes',async()=>{
    await assert.rejects(()=>submit('uid101',cc,0,new Date(`${DATE}T12:59:00+03:00`)),e=>e.code==='response_window_closed');assert.equal(activeMetric.committedWrites,0);
  });
  await test('15:59 explicit zero is accepted and retry remains idempotent',async()=>{
    const now=new Date(`${DATE}T15:59:00+03:00`);assert.equal((await submit('uid101',cc,0,now)).changed,true);assert.equal((await submit('uid101',cc,0,now)).changed,false);assert.equal(activeMetric.committedWrites,2);
  });
  await test('Session revocation after dispatch rejects the actual response',async()=>{
    await raw.doc('employeeAccessPrincipals/uid301').update({manuallyDisabled:true});await assert.rejects(()=>submit('uid301',`${DATE}_NIGHT_ambulatory_er`,3),e=>e.code==='inactive_recipient');assert.equal(activeMetric.committedWrites,0);
  });
  await test('Roster reimport invalidates stale recipient proof',async()=>{
    const rosterId=`${DATE}_gc`;
    const current=(await raw.doc(`rosterDailyCoverage/${rosterId}`).get()).data();
    // A verified OneDrive reimport removes the Chair code-9 evidence. Merely
    // clearing onDutyStaffDay (already empty) cannot revoke a coverageStaff code 9.
    const updated={...current,
      onDutyStaffDay:current.onDutyStaffDay.filter(row=>String(row.employeeIdNormalized)!=='201'),
      coverageStaff:current.coverageStaff.filter(row=>String(row.employeeIdNormalized)!=='201')};
    await raw.doc(`rosterDailyCoverage/${rosterId}`).set(updated);
    await raw.doc(`manpowerRosterAttestations/${rosterId}`).set(
      rosterAuthority.attestationForRoster(updated,rosterId,'synthetic-server-reimport'));
    await assert.rejects(()=>submit('uid201',`${DATE}_NIGHT_general_care`,2),
      e=>e.code==='recipient_authority_changed');
    assert.equal(activeMetric.committedWrites,0);
  });
  await resetDispatch();
  await test('Injected precommit failure leaves no partial request or notification',async()=>{
    failBeforeCommit=true;
    try {await assert.rejects(()=>dispatch.issueRequests({db,admin,now:at('13'),enabled:true}),/Synthetic transport failure/);}finally{failBeforeCommit=false;}
    assert.equal((await raw.collection('manpowerNeededRequests').get()).size,0);assert.equal((await raw.collection('notifications').get()).size,0);assert.equal(activeMetric.committedWrites,0);
  });
  await test('Recovery after precommit failure creates each request exactly once',async()=>{
    const r=await dispatch.issueRequests({db,admin,now:at('13'),enabled:true});assert.equal(r.issued,4);assert.equal((await raw.collection('notifications').get()).size,4);assert.equal(activeMetric.committedWrites,8);
  });
  await test('Repeated or overlapping Booking periods reject before transactions',async()=>{
    for(const segments of [[input.segments[0],input.segments[0]],[{vacationType:'Annual Leave',from:DATE,to:'2026-10-16'},input.segments[1]]]) {
      await assert.rejects(()=>booking({...input,action:'create',segments},context),e=>e.details?.mutationCode==='invalid_segment_overlap');
    }
    assert.equal(activeMetric.attempts,0);assert.equal(activeMetric.committedWrites,0);
  });
  await raw.doc('employeeAccessPrincipals/fixture-operation').set({uid:'fixture-operation',employeeId:'fixture-operation',role:'operation',isActive:true,accessApproved:true,sourceAccessRequired:false,legacyAccessAllowed:true});
  await test('Operation amendment preserves original creator and audits the editor',async()=>{
    const first=await booking({...input,action:'create'},context);
    await booking({...input,action:'amend',bookingId:first.bookingId,expectedRevision:1},{auth:{uid:'fixture-operation'}});
    const saved=(await raw.doc(`bookings/${first.bookingId}`).get()).data();
    assert.equal(saved.createdBy,'fixture-owner');assert.equal(saved.createdByAuthUid,'fixture-owner');assert.equal(saved.updatedByAuthUid,'fixture-operation');
    const audit=(await raw.doc(`manpowerNeededAuditLogs/booking_${first.bookingId}_revision_2`).get()).data();assert.equal(audit.actorAuthUid,'fixture-operation');
  });
  await resetDispatch();
  const eventRef=raw.doc('shiftEvents/fixture-event');
  async function saveEvent(action,payload,nextEvent,revision){
    return db.runTransaction(async transaction=>{
      const snap=await transaction.get(eventRef);
      const plan=await prepareEventActingMutation({transaction,db,action,role:'owner',context,payload,current:snap.exists?snap.data():null,nextEvent,eventId:eventRef.id,revision,
        fail:code=>{const e=Error(code);e.code=code;throw e;}});
      transaction.set(eventRef,plan.nextEvent);plan.apply(transaction);return plan.nextEvent;
    });
  }
  let event={employeeId:'101',employeeIdNormalized:'101',eventType:'sick_leave',status:'pending_operation_review',startDate:DATE,endDate:DATE,shift:'day',operationalRevision:1};
  const eventGrant=raw.doc('manpowerActingDelegations/event_fixture-event_0');
  await test('Actual Event Acting planner commits source and grant atomically',async()=>{
    event=await saveEvent('create',{manpowerActingEmployeeDocumentId:'doc401'},event,1);
    assert.equal((await eventGrant.get()).data().actingEmployeeId,'401');assert.equal(event.manpowerDelegationRevision,1);assert.equal(activeMetric.committedWrites,2);
  });
  await test('Actual Event amendment without renewed choice removes stale grant',async()=>{
    event=await saveEvent('amend',{}, {...event,operationalRevision:2},2);
    assert.equal(event.manpowerDelegationRevision,0);assert.equal((await eventGrant.get()).exists,false);assert.equal(activeMetric.committedWrites,2);
  });
  await test('Actual Event reappointment binds only the new employee and revision',async()=>{
    event=await saveEvent('amend',{manpowerActingEmployeeDocumentId:'doc402'},{...event,operationalRevision:3},3);
    const grant=(await eventGrant.get()).data();assert.equal(grant.actingEmployeeId,'402');assert.equal(grant.sourceRevision,3);assert.equal(activeMetric.committedWrites,2);
  });
  await test('Actual Event cancellation removes authority in the same transaction',async()=>{
    event=await saveEvent('cancel',{}, {...event,status:'cancelled',operationalRevision:4},4);
    assert.equal(event.manpowerDelegationRevision,0);assert.equal((await eventGrant.get()).exists,false);assert.equal(activeMetric.committedWrites,2);
  });
  console.log(`Real Manpower Firestore transactions: ${metrics.length}/${metrics.length} PASS`);
  if(process.env.DUTYSYNC_EMULATOR_METRICS_PATH) fs.writeFileSync(process.env.DUTYSYNC_EMULATOR_METRICS_PATH,JSON.stringify({projectId,clientSettingsSource,unit:'SDK transaction operations and returned documents; not Production billing',metrics},null,2));
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>app.delete());
