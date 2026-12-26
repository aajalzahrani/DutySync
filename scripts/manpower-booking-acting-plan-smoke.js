"use strict";
const assert = require("node:assert/strict");
const { bookingGrantId, prepareProtectedBookingActingCreate } = require("../functions/shared/domain/manpowerBookingActingPlan");
const { validateStoredDelegation, BOOKING } = require("../functions/shared/domain/manpowerActingAuthority");
const config = {
  revision: 1, assignments: {
    general_care: {employeeId:'302',employeeDocumentId:'chairGC',fullName:'GC Chair'},
    ambulatory: {employeeId:'303',employeeDocumentId:'chairAMB',fullName:'Amb Chair'},
    critical_care: {employeeId:'301',employeeDocumentId:'chairCC',fullName:'CC Chair'},
  }
};
const acting = id => ({ documentId: id, employeeId: id === 'employeeA' ? '811' : '812', fullName: 'Acting',
  authUid: 'uid-' + id, isActive: true, staffActive: true, accessApproved:true, manuallyDisabled:false,
  effectiveAccessActive:true, effectivePersonType:'staff', role:'employee' });
const segs = [{ vacationType: 'Annual Leave', from: '2026-10-16', to: '2026-10-18' },
  { vacationType: 'Annual Leave', from: '2026-10-22', to: '2026-10-23' }];
const booking = { employeeId: '302', segments: segs, status: 'Confirmation Sent' };
const cases = [];
const test = (n, fn) => cases.push({ n, fn });
function harness(overrides={}) {
  const reads=[], writes=[];
  const rows = {
    'manpowerNeededChairpersons/current': { exists: config!==null, id:'current', data:()=>config },
    'employees/employeeA': { exists:true, id:'employeeA', data:()=>acting('employeeA') },
    'employees/employeeB': { exists:true, id:'employeeB', data:()=>acting('employeeB') },
  };
  if (overrides.rows) Object.assign(rows, overrides.rows);
  const db = { collection(name){return {doc(id){return {id, path:`${name}/${id}`};}};} };
  const transaction = { async get(ref){reads.push(ref.path); return rows[ref.path] || {exists:false};},
    create(ref,data){writes.push({path:ref.path,data});} };
  const p = { db, transaction, bookingRef:db.collection('bookings').doc('booking123'), booking:{...booking},
    actingDocumentIds: ['employeeA','employeeA'], actor: {uid:'owneruid',role:'owner'}, ...(overrides.params||{}) };
  return { p, reads, writes };
}
async function run(overrides) { const h=harness(overrides); const outcome=await prepareProtectedBookingActingCreate(h.p); return {...h,outcome}; }
async function fails(code, overrides) { await assert.rejects(()=>run(overrides), (e)=>e.code===code); }
test('deterministic document id',()=>assert.equal(bookingGrantId('bk',1),'booking_bk_1'));
test('reject injection in booking id',()=>assert.throws(()=>bookingGrantId('../bk',0)));
test('reject out of range segment id',()=>assert.throws(()=>bookingGrantId('bk',24)));
test('two segments share one config + one Acting read',async()=>{ const h=await run(); assert.deepEqual(h.reads,['manpowerNeededChairpersons/current','employees/employeeA']); });
test('writes are delayed until authorized apply',async()=>{const h=await run(); assert.equal(h.writes.length,0); h.outcome.apply(h.p.transaction); assert.equal(h.writes.length,3);});
test('preserve exact segment dates',async()=>{const h=await run(); assert.equal(h.outcome.grants[0].startDate,'2026-10-16');assert.equal(h.outcome.grants[1].endDate,'2026-10-23');});
test('booking starts at Confirmation Sent, without Confirmed',async()=>{const h=await run();assert.equal(h.outcome.booking.status,'Confirmation Sent');});
test('server revision matches both grants',async()=>{const h=await run();assert.equal(h.outcome.booking.manpowerDelegationRevision,1);assert.deepEqual(h.outcome.grants.map(g=>g.sourceRevision),[1,1]);});
test('Booking B1 verifier accepts entered grant on first period',async()=>{const h=await run(); const v=validateStoredDelegation({config,delegation:h.outcome.grants[0],source:h.outcome.booking,sourceType:BOOKING,sourceId:'booking123',targetDate:'2026-10-17',targetShift:'night'});assert.ok(v);});
test('Booking B1 verifier does not apply first grant to second period',async()=>{const h=await run();const v=validateStoredDelegation({config,delegation:h.outcome.grants[0],source:h.outcome.booking,sourceType:BOOKING,sourceId:'booking123',targetDate:'2026-10-22',targetShift:'day'});assert.equal(v,null);});
test('cancelling Booking invalidates existing proof',async()=>{const h=await run();const v=validateStoredDelegation({config,delegation:h.outcome.grants[0],source:{...h.outcome.booking,status:'Cancelled'},sourceType:BOOKING,sourceId:'booking123',targetDate:'2026-10-17',targetShift:'day'});assert.equal(v,null);});
test('actor without owner/operation is denied before reads',async()=>{await fails('not_allowed',{params:{actor:{uid:'lm',role:'line_manager'}}});});
test('anonymous actor denied before reads',async()=>{await fails('not_allowed',{params:{actor:{uid:'',role:'owner'}}});});
test('missing assignment for employee denied',async()=>{await fails('not_chairperson',{params:{booking:{...booking,employeeId:'999'}}});});
test('missing segment Acting denied before reads',async()=>{await fails('missing_segment_acting',{params:{actingDocumentIds:['employeeA']}});});
test('invalid acting employee path denied before reads',async()=>{await fails('invalid_acting_id',{params:{actingDocumentIds:['../oops','employeeA']}});});
test('invalid time interval denied',async()=>{await fails('invalid_vacation_segments',{params:{booking:{...booking,segments:[{...segs[0],from:'2026-10-21',to:'2026-10-15'}]},actingDocumentIds:['employeeA']}});});
test('invalid date impossible date denied',async()=>{await fails('invalid_vacation_segments',{params:{booking:{...booking,segments:[{...segs[0],from:'2026-02-30',to:'2026-03-02'}]},actingDocumentIds:['employeeA']}});});
test('missing acting employee document denied',async()=>{await fails('missing_acting_employee',{rows:{'employees/employeeA':{exists:false}}});});
test('Acting not active denied',async()=>{await fails('ineligible_acting',{rows:{'employees/employeeA':{exists:true,id:'employeeA',data:()=>({...acting('employeeA'),isActive:false})}}});});
test('Acting cannot be orientee',async()=>{await fails('ineligible_acting',{rows:{'employees/employeeA':{exists:true,id:'employeeA',data:()=>({...acting('employeeA'),role:'orientee'})}}});});
test('different selected Acting per segment is preserved',async()=>{const h=await run({params:{actingDocumentIds:['employeeA','employeeB']}});assert.equal(h.reads.length,3);assert.deepEqual(h.outcome.grants.map(x=>x.actingEmployeeId),['811','812']);});
test('untrusted input fields are stripped',async()=>{const h=await run({params:{booking:{...booking,manpowerActing:'forged',manpowerActingEmployeeId:'forged',manpowerDelegationRevision:999}}});assert.ok(!('manpowerActing' in h.outcome.booking));assert.equal(h.outcome.booking.manpowerDelegationRevision,1);});
test('booking direct writes are NOT performed by helper',async()=>{const h=await run();assert.equal(h.writes.length,0);});
(async()=>{ let passed=0; for(const t of cases){try{await t.fn();passed++;console.log('PASS '+t.n)}catch(e){console.error('FAIL '+t.n,e);process.exitCode=1}}console.log(`MANPOWER BOOKING ATOMIC PLAN: ${passed}/${cases.length} ${passed===cases.length?'PASS':'FAIL'}`);if(passed!==cases.length)process.exitCode=1;})();
