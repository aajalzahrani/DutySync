"use strict";
const assert = require("node:assert/strict");
const { prepareEventActingMutation, eventGrantId, sanitizeEventAuthorityFields } = require("../functions/shared/domain/manpowerEventActingMutation");
const { validateStoredDelegation, decideRecipient, EVENT } = require("../functions/shared/domain/manpowerActingAuthority");
const tests = [];
const test = (title, fn) => tests.push({ title, fn });
const baseConfig = {
  revision: 1,
  assignments: {
    critical_care: { employeeId: "301", employeeDocumentId: "chairCC", fullName: "CC Chairperson" },
    general_care: { employeeId: "302", employeeDocumentId: "chairGC", fullName: "GC Chairperson" },
    ambulatory: { employeeId: "303", employeeDocumentId: "chairAMB", fullName: "AMB Chairperson" },
  },
};
const activeActing = {
  employeeId: "800", employeeIdNormalized: "800", fullName: "Acting Staff",
  authUid: "uid-acting", isActive: true, staffActive: true, accessApproved: true,
  manuallyDisabled: false, effectiveAccessActive: true, effectivePersonType: "staff", role: "employee",
};
const baseEvent = {
  employeeId: "302", employeeIdNormalized: "302", eventType: "sick_leave",
  status: "pending_operation_review", startDate: "2026-10-15", endDate: "2026-10-18", shift: "day",
  operationalRevision: 1,
};
function harness(input = {}) {
  const writes = [];
  const reads = [];
  const config = input.config === undefined ? baseConfig : input.config;
  const acting = input.acting === undefined ? activeActing : input.acting;
  const snapshots = {
    'manpowerNeededChairpersons/current': { exists: config != null, id: 'current', data: () => config },
    'employees/emp800': { exists: acting != null, id: 'emp800', data: () => acting },
  };
  const db = { collection(coll) { return { doc(id) { return { path: `${coll}/${id}` }; } }; } };
  const transaction = {
    async get(ref) { reads.push(ref.path); return snapshots[ref.path] || { exists: false, id: ref.path.split('/').pop(), data: () => null }; },
    set(ref, data, opts) { writes.push({ kind: 'set', path: ref.path, data, opts }); },
    delete(ref) { writes.push({ kind: 'delete', path: ref.path }); },
  };
  const params = {
    db, transaction,
    action: 'create', role: 'owner', context: { auth: { uid: 'owner-uid' } },
    payload: { manpowerActingEmployeeDocumentId: 'emp800' },
    current: null, nextEvent: { ...baseEvent }, eventId: 'eventABC', revision: 1,
    fail: (code) => { const err = new Error(code); err.code = code; throw err; },
    ...input.params,
  };
  return { writes, reads, params };
}
async function run(input = {}) {
  const h = harness(input);
  const outcome = await prepareEventActingMutation(h.params);
  return { ...h, outcome };
}
async function expectFails(code, input) {
  let thrown;
  try { await run(input); } catch (e) { thrown = e; }
  assert.ok(thrown, `Expected error ${code}`);
  assert.equal(thrown.code || thrown.message, code);
}
test("deterministic event grant id", () => assert.equal(eventGrantId('ev123'), 'event_ev123_0'));
test("reject unsafe event path", () => assert.throws(() => eventGrantId('../pwn')));
test("sanitize client-supplied authority properties", () => {
  const clean = sanitizeEventAuthorityFields({ ...baseEvent, manpowerDelegationRevision: 777, manpowerActingEmployeeDocumentId: 'fake', manpowerActing: {} }, null);
  assert.ok(!('manpowerDelegationRevision' in clean));
  assert.ok(!('manpowerActing' in clean));
});
test("preserve server-proven revision, not client's revision", () => {
  const clean = sanitizeEventAuthorityFields({ ...baseEvent, manpowerDelegationRevision: 777 }, { manpowerDelegationRevision: 4 });
  assert.equal(clean.manpowerDelegationRevision, 4);
});
test("explicitly chosen Acting gets ONE scoped config and employee read", async () => {
  const { reads, outcome, writes } = await run();
  assert.deepEqual(reads, ['manpowerNeededChairpersons/current', 'employees/emp800']);
  assert.equal(outcome.writeCount, 1); assert.equal(writes.length, 0);
  outcome.apply({ set: (ref, data) => writes.push({ kind: 'set', path: ref.path, data }) });
  assert.equal(writes.length, 1);
  assert.equal(writes[0].path, 'manpowerActingDelegations/event_eventABC_0');
});
test("new saved Event has bound server revision", async () => {
  const { outcome } = await run(); assert.equal(outcome.nextEvent.manpowerDelegationRevision, 1);
  assert.equal(outcome.grant.sourceRevision, 1); assert.equal(outcome.grant.serverAuthorized, true);
  assert.equal(outcome.grant.createdByAuthUid, 'owner-uid');
});
test("B1 stored proof verifies against authoritative Event and source", async () => {
  const { outcome } = await run();
  const verified = validateStoredDelegation({ config: baseConfig, delegation: outcome.grant,
    source: outcome.nextEvent, sourceType: EVENT, sourceId: 'eventABC', targetDate: '2026-10-15', targetShift: 'day' });
  assert.ok(verified);
  const routed = decideRecipient({ config: baseConfig, department: 'general_care', targetDate: '2026-10-15',
    targetShift: 'day', primaryAvailability: 'unavailable', candidates: [verified] });
  assert.deepEqual(routed, { kind: 'acting', employeeId: '800' });
});
test("B1 proof unavailable outside selected shift", async () => {
  const { outcome } = await run();
  const verified = validateStoredDelegation({ config: baseConfig, delegation: outcome.grant,
    source: outcome.nextEvent, sourceType: EVENT, sourceId: 'eventABC', targetDate: '2026-10-15', targetShift: 'night' });
  assert.equal(verified, null);
});
test("B1 proof revoked on source revision mismatch", async () => {
  const { outcome } = await run();
  const verified = validateStoredDelegation({ config: baseConfig, delegation: outcome.grant,
    source: { ...outcome.nextEvent, manpowerDelegationRevision: 0 }, sourceType: EVENT,
    sourceId: 'eventABC', targetDate: '2026-10-15', targetShift: 'day' });
  assert.equal(verified, null);
});
test("ordinary Event no Acting means ZERO extra reads", async () => {
  const { reads, outcome } = await run({ params: { payload: {} } });
  assert.equal(reads.length, 0); assert.equal(outcome.writeCount, 0);
});
test("unauthorized Line Manager cannot assign Acting", async () => {
  await expectFails('not_allowed', { params: { role: 'line_manager' } });
});
test("unauthorized Supervisor cannot assign Acting", async () => {
  await expectFails('not_allowed', { params: { role: 'supervisor' } });
});
test("non-absence Event cannot create Acting", async () => {
  await expectFails('acting_not_absence', { params: { nextEvent: { ...baseEvent, eventType: 'code_change' } } });
});
test("cancelled Event cannot create Acting", async () => {
  await expectFails('acting_not_absence', { params: { nextEvent: { ...baseEvent, status: 'cancelled' } } });
});
test("missing chairperson assignment fails closed", async () => {
  await expectFails('acting_not_chairperson', { config: { revision: 0, assignments: {} } });
});
test("multiple assignments for same chairperson fail closed", async () => {
  await expectFails('acting_not_chairperson', { config: { revision: 0, assignments: {
    ...baseConfig.assignments,
    critical_care: { employeeId: '302', employeeDocumentId: 'x', fullName: 'Chair' },
  } } });
});
test("inactive selected Acting is rejected", async () => {
  await expectFails('acting_ineligible', { acting: { ...activeActing, isActive: false } });
});
test("orientee cannot serve as Acting", async () => {
  await expectFails('acting_ineligible', { acting: { ...activeActing, role: 'orientee' } });
});
test("unregistered employee cannot serve as Acting", async () => {
  await expectFails('acting_ineligible', { acting: { ...activeActing, authUid: '' } });
});
test("chairperson cannot appoint themselves", async () => {
  await expectFails('acting_ineligible', { acting: { ...activeActing, employeeId: '302', employeeIdNormalized: '302' } });
});
test("unrecognized employee document missing", async () => {
  await expectFails('acting_missing_employee', { acting: null });
});
test("invalid document id rejected before reads", async () => {
  await expectFails('acting_invalid_employee', { params: { payload: { manpowerActingEmployeeDocumentId: '../bad' } } });
});
test("source period is locked to the saved event", async () => {
  const { outcome } = await run();
  assert.equal(outcome.grant.startDate, '2026-10-15'); assert.equal(outcome.grant.endDate, '2026-10-18');
});
test("amendment without explicit Acting revokes previous grant", async () => {
  const h = await run({ params: { action: 'amend', payload: {}, current: { ...baseEvent, manpowerDelegationRevision: 1 },
    nextEvent: { ...baseEvent, operationalRevision: 2 }, revision: 2 } });
  assert.equal(h.outcome.nextEvent.manpowerDelegationRevision, 0);
  assert.equal(h.outcome.writeCount, 1);
  h.outcome.apply(h.params.transaction);
  assert.deepEqual(h.writes.map((x) => x.kind), ['delete']);
});
test("cancel decision deletes prior grant", async () => {
  const h = await run({ params: { action: 'decision', payload: {}, current: { ...baseEvent, manpowerDelegationRevision: 1 },
    nextEvent: { ...baseEvent, status: 'cancelled', operationalRevision: 2 }, revision: 2 } });
  assert.equal(h.outcome.nextEvent.manpowerDelegationRevision, 0);
  h.outcome.apply(h.params.transaction);
  assert.deepEqual(h.writes.map((x) => x.kind), ['delete']);
});
test("normal approved decision does not revoke Acting", async () => {
  const h = await run({ params: { action: 'decision', payload: {}, current: { ...baseEvent, manpowerDelegationRevision: 1 },
    nextEvent: { ...baseEvent, status: 'approved_schedule_pending_update', operationalRevision: 2 }, revision: 2 } });
  assert.equal(h.outcome.nextEvent.manpowerDelegationRevision, 1);
  assert.equal(h.outcome.writeCount, 0);
});
test("cannot submit Acting on a decision", async () => {
  await expectFails('acting_invalid_action', { params: { action: 'decision' } });
});
test("no authentication means no Acting", async () => {
  await expectFails('not_allowed', { params: { context: { auth: {} } } });
});
test("same source event but wrong document id is rejected by proof", async () => {
  const { outcome } = await run();
  assert.equal(validateStoredDelegation({ config: baseConfig, delegation: outcome.grant,
    source: outcome.nextEvent, sourceType: EVENT, sourceId: 'other', targetDate: '2026-10-15', targetShift: 'day' }), null);
});
test("wrong selected department is not guessed", async () => {
  await expectFails('acting_not_chairperson', { params: { nextEvent: { ...baseEvent, employeeId: '987', employeeIdNormalized: '987' } } });
});
test("second employee path never read for an ordinary Event", async () => {
  const h = await run({ params: { action: 'amend', payload: {}, current: null } });
  assert.deepEqual(h.reads, []); assert.equal(h.writes.length, 0);
});
(async () => {
  let passed = 0;
  for (const item of tests) {
    try { await item.fn(); passed++; console.log('PASS ' + item.title); }
    catch (e) { console.error('FAIL ' + item.title, e); process.exitCode = 1; }
  }
  console.log(`MANPOWER EVENT ACTING BRIDGE: ${passed}/${tests.length} ${passed === tests.length ? 'PASS' : 'FAIL'}`);
  if (passed !== tests.length) process.exitCode = 1;
})();
