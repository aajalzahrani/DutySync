'use strict';
const assert = require('node:assert/strict');
const { inspect, audit } = require('./education-quality-provenance-inventory.cjs');
const row = { directoryId: 'SYNTHETIC', recordId: 'record', createTime: { seconds: 1, nanoseconds: 2 },
  data: { orienteeId: 'TEST', dateKey: '2026-10-01', createdAtMs: 1000 },
  policy: { schemaVersion: 1, directoryId: 'SYNTHETIC', recordId: 'record', state: 'active', revision: 1,
    initialVersion: 1, minimumVersion: 1, source: 'reviewed_historical_import', evidenceSha256: 'a'.repeat(64) },
  evidence: { schemaVersion: 1, state: 'reviewed', directoryId: 'SYNTHETIC', recordId: 'record', orienteeId: 'TEST',
    dateKey: '2026-10-01', createdAtMs: 1000, contractVersion: 1, recordCreateTimeSeconds: 1, recordCreateTimeNanos: 2,
    releaseSourceSha256: 'b'.repeat(64), snapshotSha256: 'c'.repeat(64) } };
let count = 0;
function test(name, fn) { fn(); count++; console.log('PASS ' + name); }
test('Dates and missing quality never imply legacy', () => assert.equal(inspect({ ...row, policy: null }).classification, 'UNPROVEN_HOLD'));
test('Well-formed synthetic proof does not authorize import', () => { const r = inspect(row); assert.equal(r.classification, 'HISTORICAL_CANDIDATE_REQUIRES_INDEPENDENT_REVIEW'); assert.equal(r.legacyAuthorized, false); });
test('Recreated record does not inherit evidence', () => assert.equal(inspect({ ...row, createTime: { seconds: 2, nanoseconds: 2 } }).classification, 'UNPROVEN_HOLD'));
test('Floor cannot decrease', () => assert.equal(inspect({ ...row, policy: { ...row.policy, initialVersion: 3 } }).classification, 'CONTRADICTORY_HOLD'));
test('New record remains v3-only', () => assert.equal(inspect({ ...row, data: { approvalContractNonce: 'x'.repeat(64) }, policy: { ...row.policy, source: 'server_assessment_creation', initialVersion: 3, minimumVersion: 3, assessmentNonce: 'x'.repeat(64) } }).classification, 'V3_ONLY_CANDIDATE'));
test('Nonce mismatch fails closed', () => assert.equal(inspect({ ...row, policy: { ...row.policy, source: 'server_assessment_creation', initialVersion: 3, minimumVersion: 3 } }).classification, 'CONTRADICTORY_HOLD'));
test('Terminal policy cannot authorize', () => assert.equal(inspect({ ...row, policy: { ...row.policy, state: 'cancelled' } }).classification, 'TERMINAL_NO_APPROVAL'));
test('Duplicate identities rejected', () => assert.throws(() => audit(Buffer.from(JSON.stringify({ schemaVersion: 1, records: [row, row] }))), /Duplicate/));
test('Report contains no assessment data or network access', () => { const r = audit(Buffer.from(JSON.stringify({ schemaVersion: 1, records: [row] }))); assert.equal(r.productionReads, 0); assert.equal(r.productionWrites, 0); assert.equal(JSON.stringify(r).includes('createdAtMs'), false); });
test('Invalid schema rejected', () => assert.throws(() => audit(Buffer.from('{}')), /schemaVersion/));
console.log(`${count} inventory tests PASS`);
