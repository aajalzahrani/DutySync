'use strict';
// Offline-only, dependency-free, exact runtime-function contract smoke.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'functions/educatorHub.js'), 'utf8');
const start = source.indexOf('  async function readDailyProgressApprovalContract(');
const end = source.indexOf('\n  function dailyProgressRecordId(', start);
assert(start >= 0 && end > start, 'Canonical approval reader not found');
const body = source.slice(start, end).trim();
const ref = { path: 'policy' };
const evidenceRef = { path: 'evidence' };
class HttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
const load = new Function('dailyProgressApprovalContractRef', 'dailyProgressRoot', 'HttpsError',
  `return (${body});`)(() => ref, () => ({ collection: () => ({ doc: () => evidenceRef }) }), HttpsError);
const hex = 'a'.repeat(64);
const raw = { directoryId: 'private-test', orienteeId: 'A100', dateKey: '2026-10-13',
  createdAtMs: 12, revision: 86, trainerApprovedAtMs: 11 };
const policy = { schemaVersion: 1, source: 'reviewed_owner_revalidation', state: 'active',
  directoryId: 'private-test', recordId: 'rec', initialVersion: 3, minimumVersion: 3,
  revision: 1, evidenceSha256: hex };
const evidence = { schemaVersion: 1, state: 'reviewed', kind: 'owner_current_revalidation',
  directoryId: 'private-test', recordId: 'rec', orienteeId: 'A100', dateKey: '2026-10-13',
  createdAtMs: 12, recordCreateTimeSeconds: 1, recordCreateTimeNanos: 2,
  contractVersion: 3, reviewedRevision: 86, reviewReference: 'APPROVED-RECOVERY-001',
  reviewerAccountSha256: hex, snapshotSha256: hex };
async function execute(p = policy, e = evidence, r = raw, time = { seconds: 1, nanoseconds: 2 }) {
  const tx = { get: async (target) => target === ref
    ? { exists: !!p, data: () => p } : target === evidenceRef
      ? { exists: !!e, data: () => e } : (() => { throw Error('Unexpected reference'); })() };
  return load(tx, { data: () => r, createTime: time }, 'private-test', 'rec');
}
let count = 0;
async function test(label, action) { await action(); console.log('PASS ' + (++count) + ' ' + label); }
const fail = (p,e,r,t) => assert.rejects(() => execute(p,e,r,t), err => err.code === 'failed-precondition');
(async () => {
  await test('approved owner revalidation keeps current v3 floor', async () => {
    const result = await execute(); assert.equal(result.policy.minimumVersion,3);
  });
  await test('no existing contract fails closed', () => fail(null,evidence,raw));
  await test('unrelated or legacy contract versions fail closed', () => fail({ ...policy, initialVersion: 1 },evidence,raw));
  await test('missing audited evidence fails closed', () => fail(policy,null,raw));
  await test('mismatched review identity fails closed', () => fail(policy,{ ...evidence, recordId: 'wrong' },raw));
  await test('mismatched immutable creation fails closed', () => fail(policy,evidence,raw,{ seconds:1,nanoseconds:9 }));
  await test('an added nonce cannot be revalidated', () => fail(policy,evidence,{ ...raw,approvalContractNonce:hex }));
  await test('revision rolls back fails closed', () => fail(policy,evidence,{ ...raw,revision:85 }));
  await test('reviewer attestation hash must be present', () => fail(policy,{ ...evidence, reviewerAccountSha256: 'invalid' },raw));
  await test('review reference must not be empty', () => fail(policy,{ ...evidence, reviewReference: 'short' },raw));
  await test('evidence kind cannot be historic masquerade', () => fail(policy,{ ...evidence, kind: 'reviewed_historical_import' },raw));
  await test('misbound source and minimum floor fail', () => fail({ ...policy,source:'unknown',minimumVersion:1 },evidence,raw));
  await test('original v3 source contract remains supported', async () => {
    const r={ ...raw,approvalContractNonce:hex }; const p={ ...policy, source:'server_assessment_creation', assessmentNonce:hex };
    const result=await execute(p,null,r); assert.equal(result.policy.initialVersion,3);
  });
  console.log(`OWNER REVALIDATION CONTRACT: ${count}/${count} PASS`);
})().catch(error => { console.error(error.stack); process.exitCode=1; });
