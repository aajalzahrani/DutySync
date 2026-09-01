'use strict';

const assert = require('node:assert/strict');
const backend = require('../functions/educatorHub');
const template = require('../functions/educatorHubTemplateV1');

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

function canonical(value) {
  const raw = String(value || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!/^[A-Z0-9]+$/.test(raw)) throw new Error('invalid');
  return /^\d+$/.test(raw) ? raw.replace(/^0+/, '') || '0' : raw;
}
function is9d(value) { return /^9D\d+$/.test(String(value || '').trim().toUpperCase()); }

check('template has exactly 62 checklist items', () => assert.equal(template.ALL_ITEM_IDS.length, 62));
check('date validation rejects impossible calendar dates', () => { assert.equal(backend.isValidIsoDate('2026-08-31'), true); assert.equal(backend.isValidIsoDate('2026-02-30'), false); assert.equal(backend.isValidIsoDate('31-08-2026'), false); });
check('Owner has permanent access', () => assert.deepEqual(backend.resolveAccessDecision({ actorRole: 'owner', actorEmployeeId: '1', education9DIds: new Set() }), { allowed: true, reason: 'owner' }));
check('employee 8994 has permanent access', () => assert.deepEqual(backend.resolveAccessDecision({ actorRole: 'employee', actorEmployeeId: '8994', education9DIds: new Set() }), { allowed: true, reason: 'employee_8994' }));
check('same-day 9D employee has access', () => assert.deepEqual(backend.resolveAccessDecision({ actorRole: 'employee', actorEmployeeId: '4567', education9DIds: new Set(['4567']) }), { allowed: true, reason: 'education_9d' }));
check('non-9D non-owner non-8994 is denied', () => assert.equal(backend.resolveAccessDecision({ actorRole: 'employee', actorEmployeeId: '4567', education9DIds: new Set() }).allowed, false));
check('coverage matcher accepts numbered 9D only', () => {
  const ids = backend.collectEducation9DIds([{ coverageStaff: [
    { employeeId: '004567', shiftCode: '9D2' },
    { employeeId: '009994', shiftCode: '9D' },
    { employeeId: 'ABC1', shiftCode: '9DA' },
  ] }], canonical, is9d);
  assert.deepEqual([...ids], ['4567']);
});
check('stable trainee key is deterministic and opaque', () => {
  const a = backend.stableTraineeKey('A001306');
  const b = backend.stableTraineeKey('A001306');
  assert.equal(a, b);
  assert.match(a, /^t_[a-f0-9]{40}$/);
  assert(!a.includes('A001306'));
});
check('Spot Check idempotency ID is deterministic per actor/request', () => {
  assert.equal(backend.deterministicSpotCheckId('uid-1', 'request-1'), backend.deterministicSpotCheckId('uid-1', 'request-1'));
  assert.notEqual(backend.deterministicSpotCheckId('uid-1', 'request-1'), backend.deterministicSpotCheckId('uid-1', 'request-2'));
});
check('history sort key is stable and collision-safe for equal milliseconds', () => {
  const first = backend.historySortKey(1725100000000, 'sc-a');
  const second = backend.historySortKey(1725100000000, 'sc-b');
  assert.notEqual(first, second);
  assert.match(first, /^\d{13}_sc-a$/);
});
check('submit fingerprint is canonical and changes when submitted content changes', () => {
  const validated = {
    directoryId: 'A001', clientRequestId: 'req-1', dateKey: '2026-08-31',
    responses: { 'general.activeSelfDirection': { state: 'done', note: '' } },
    decision: 'approved', workloadHandled: 1, workloadTotal: 1,
  };
  const first = backend.submitFingerprint(validated, { shift: 'Day', unit: 'ER' });
  const reordered = backend.submitFingerprint({ ...validated, responses: { 'general.activeSelfDirection': { note: '', state: 'done' } } }, { unit: 'ER', shift: 'Day' });
  const changed = backend.submitFingerprint(validated, { shift: 'Night', unit: 'ER' });
  assert.equal(first, reordered);
  assert.notEqual(first, changed);
});
check('unknown checklist items are dropped and known states normalized', () => {
  const result = backend.sanitizeResponses({
    'bloodGas.abgDirectPuncture': { state: 'done', note: 'ignored for done' },
    'medications.inoSystem': { state: 'review', note: 'repeat setup' },
    'fake.item': { state: 'done' },
  });
  assert.deepEqual(Object.keys(result).sort(), ['bloodGas.abgDirectPuncture', 'medications.inoSystem']);
  assert.equal(result['bloodGas.abgDirectPuncture'].note, '');
  assert.equal(result['medications.inoSystem'].note, 'repeat setup');
});
check('review state resolves to Done without rewriting historical input', () => {
  const first = backend.buildNextSummaryState({
    current: {},
    responses: { 'bloodGas.arterialLineInsertion': { state: 'review', note: 'practice' } },
    dateKey: '2026-08-30',
    spotCheckId: 'sc-1',
    observedAtMs: 100,
    workloadPercent: 60,
  });
  assert.equal(first.needsReviewCount, 1);
  const second = backend.buildNextSummaryState({
    current: first,
    responses: { 'bloodGas.arterialLineInsertion': { state: 'done', note: '' } },
    dateKey: '2026-08-31',
    spotCheckId: 'sc-2',
    observedAtMs: 200,
    workloadPercent: 80,
  });
  assert.equal(second.needsReviewCount, 0);
  assert.equal(second.latestItemStates['bloodGas.arterialLineInsertion'].spotCheckId, 'sc-2');
  assert.equal(first.latestItemStates['bloodGas.arterialLineInsertion'].state, 'review');
});
check('coverage is exposure, based on distinct latest observed items', () => {
  const state = backend.buildNextSummaryState({
    current: {},
    responses: {
      'general.activeSelfDirection': { state: 'done', note: '' },
      'bloodGas.abgDirectPuncture': { state: 'review', note: '' },
    },
    dateKey: '2026-08-31',
    spotCheckId: 'sc-x',
    observedAtMs: 1,
    workloadPercent: 50,
  });
  assert.equal(state.observedItemCount, 2);
  assert.equal(state.coveragePercent, Math.round((2 / 62) * 100));
  assert.equal(state.domainCoverage.general.observed, 1);
  assert.equal(state.domainCoverage.bloodGas.observed, 1);
});

console.log(`EDUCATOR HUB BACKEND SMOKE: ${passed} checks passed`);
