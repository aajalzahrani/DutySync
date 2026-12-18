'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.resolve(process.argv[2]);
const load = name => require(path.join(root, name));
const { build } = load('receiptRawAdapter.cjs');
const { combine } = load('protectedReceiptPrecheck.cjs');
const { createPortalReceiptSync, precheckReceiptEvent } = load('portalReceiptSync.cjs');
const { bindVersionedPortalReceipt } = load('versioned-b138/scheduleVersionedPortalReceipt.cjs');
const { MODE, CANONICAL } = load('canonicalInPlace.cjs');
const { scopeKey } = load('versioned-b138/versionedFreshnessFence.cjs');

async function run() {
  const id = 'a'.repeat(64);
  const name = 'projects/staff-request-app/databases/(default)/documents/scheduleWorkbookChannelReceipts/' + id;
  const context = { resource: name, eventType: 'google.firestore.document.write', timestamp: new Date().toISOString() };
  const scope = 'cc_2026_p9';
  const hash = 'f'.repeat(64);
  const releaseId = 'synthetic-release';
  const cut = { mode: 'versioned', revision: 5, releaseId, providerPolicy: 'google_only_v1' };
  const config = { providerPolicy: cut.providerPolicy, cutoverReadyReleaseId: releaseId,
    unifiedEnabled: true, automatic: true, officialScopes: { cc: scope } };
  const records = new Map([
    ['scheduleImportCutover/current', cut], ['scheduleImportFreshnessControl/current', config],
    ['settings/oneDriveScheduleSync', { enabled: false }], ['googleDriveScheduleSync/control', { autoEnabled: false }],
    ['scheduleImportFreshnessControl/workbookChannels', { web: true, driveStagingEnabled: true }],
    ['scheduleImportFreshness/' + scope, { lastCanonicalOrder: 5 }],
  ]);
  const doc = key => ({ get: async () => ({ exists: records.has(key), data: () => records.get(key) }) });
  const db = { doc, getAll: (...refs) => Promise.all(refs.map(ref => ref.get())) };
  let sync = 0, recover = 0, legacy = 0;
  const statuses = [];
  const syncVerified = createPortalReceiptSync({ db, loadRuntime: async () => ({ googleSync: async (type, expected) => {
    assert.equal(type, 'cc');
    assert.deepEqual(expected, { type: 'cc', year: 2026, period: 9 });
    sync++;
    return { status: 'unchanged' };
  } }) });
  const handle = bindVersionedPortalReceipt({ db, syncVerified, scopeKey, qualifyRelease: () => config,
    legacy: async () => { legacy++; return { status: 'legacy' }; },
    recovery: () => ({ readControl: async () => ({ cutover: cut }),
      runtimeFor: async () => ({ resumePrivateReceipt: async receivedId => {
        assert.equal(receivedId, id);
        recover++;
        return { status: 'DRIVE_VERIFIED' };
      } }) }),
  });
  const trigger = build({ precheck: combine(precheckReceiptEvent), handle, log: message => statuses.push(message) });
  function proto(row) {
    const fields = Object.fromEntries(Object.entries(row).map(([key, value]) =>
      [key, typeof value === 'object' ? { mapValue: { fields: proto(value).fields } }
        : typeof value === 'number' ? { integerValue: String(value) }
        : typeof value === 'boolean' ? { booleanValue: value } : { stringValue: value }]));
    return { name, fields };
  }
  const put = row => records.set('scheduleWorkbookChannelReceipts/' + id, row);
  const pending = { id, channel: 'web', source: 'google_drive', status: 'ACCEPTED_PRIVATE',
    type: 'cc', year: 2026, period: 9, pendingFence: true, acceptanceOrder: 5, sha256: hash };
  put(pending);
  cut.mode = 'legacy';
  await trigger({ value: proto(pending) }, context);
  assert.equal(legacy, 1);
  cut.mode = 'draining';
  await assert.rejects(() => trigger({ value: proto(pending) }, context), /GOOGLE_RECEIPT_RETRY/);
  assert.equal(recover, 0);
  cut.mode = 'versioned';
  const retry = { ...pending, recoveryAttempt: 1 };
  put(retry);
  await trigger({ oldValue: proto(pending), value: proto(retry) }, context);
  assert.equal(recover, 1);
  const verified = { ...pending, status: 'DRIVE_VERIFIED', canonicalReleaseId: releaseId,
    canonical: { mode: MODE, folderId: CANONICAL, receiptId: id, order: 5,
      fileId: 'fixture-content-file', revision: 'latest', sha256: 'e'.repeat(64),
      contentHash: hash, unchanged: true, scopeKey: scope } };
  put(verified);
  await trigger({ oldValue: proto(retry), value: proto(verified) }, context);
  assert.equal(sync, 1);
  records.set('scheduleImportFreshness/' + scope, { lastCanonicalOrder: 6 });
  await trigger({ oldValue: proto(retry), value: proto(verified) }, context);
  assert.equal(sync, 1);
  assert.equal(statuses.at(-1), 'B138_PORTAL_RECEIPT_SYNC superseded');
  console.log('PASS Gen1 raw receipt adapter: legacy, drain, durable recovery delivery, unchanged bytes and supersession');
}
run().catch(error => { console.error(error); process.exitCode = 1; });
