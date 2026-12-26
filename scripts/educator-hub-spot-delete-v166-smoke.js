'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = process.env.DUTYSYNC_SPOT_DELETE_BUILD_ROOT || path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const hub = require(path.join(root, 'functions', 'educatorHub.js'));
const projection = require(path.join(root, 'functions', 'traineeReviewProjection.js'));
const viewAsConfig = require(path.join(root, 'functions', 'shared', 'viewAsConfig.json'));
const backend = read('functions/educatorHub.js');
const service = read('app/educatorHub/educatorHubService.ts');
const screen = read('app/EducatorSpotCheckDetailsScreen.tsx');
let passed = 0;
function check(name, fn) { fn(); passed += 1; console.log(`PASS ${name}`); }
async function checkAsync(name, fn) { await fn(); passed += 1; console.log(`PASS ${name}`); }
class FakeHttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
class FakeDocSnapshot {
  constructor(ref, data) { this.ref = ref; this.id = ref.id; this.exists = data !== undefined; this._data = data; }
  data() { return this._data; }
}
class FakeQuerySnapshot {
  constructor(docs) { this.docs = docs; this.size = docs.length; this.empty = docs.length === 0; }
}
class FakeDocumentRef {
  constructor(db, pathValue) { this.db = db; this.path = pathValue; this.id = pathValue.split('/').at(-1); }
  collection(name) { return new FakeCollectionRef(this.db, `${this.path}/${name}`); }
  async get() { return this.db.snapshot(this); }
}
class FakeQuery {
  constructor(db, collectionPath, filters = [], order = null, max = null) { this.db = db; this.collectionPath = collectionPath; this.filters = filters; this.order = order; this.max = max; }
  where(field, op, value) { assert.equal(op, '=='); return new FakeQuery(this.db, this.collectionPath, [...this.filters, [field, value]], this.order, this.max); }
  orderBy(field, dir = 'asc') { return new FakeQuery(this.db, this.collectionPath, this.filters, [field, dir], this.max); }
  limit(count) { return new FakeQuery(this.db, this.collectionPath, this.filters, this.order, count); }
  async get() { return this.db.query(this); }
}
class FakeCollectionRef extends FakeQuery {
  constructor(db, collectionPath) { super(db, collectionPath); this.path = collectionPath; }
  doc(id) { return new FakeDocumentRef(this.db, `${this.collectionPath}/${id}`); }
}
class FakeTransaction {
  constructor(db) { this.db = db; this.ops = []; }
  async get(ref) { return ref.get(); }
  async getAll(...refs) { return Promise.all(refs.map((ref) => this.get(ref))); }
  create(ref, value) { this.ops.push(['create', ref.path, value, {}]); }
  set(ref, value, options) { this.ops.push(['set', ref.path, value, options || {}]); }
  delete(ref) { this.ops.push(['delete', ref.path]); }
  commit() {
    for (const [kind, p] of this.ops) {
      if (kind === 'create' && this.db.store.has(p)) { const error = new Error(`Document already exists: ${p}`); error.code = 'already-exists'; throw error; }
    }
    for (const [kind, p, value, options] of this.ops) {
      if (kind === 'delete') this.db.store.delete(p);
      else if (kind === 'create') this.db.store.set(p, value);
      else if (options && options.merge) this.db.store.set(p, { ...(this.db.store.get(p) || {}), ...value });
      else this.db.store.set(p, value);
    }
  }
}
class FakeDb {
  constructor(entries = []) { this.store = new Map(entries); this.transactionCount = 0; this.failNextTransactionCommit = false; }
  collection(name) { return new FakeCollectionRef(this, name); }
  snapshot(ref) { return new FakeDocSnapshot(ref, this.store.get(ref.path)); }
  async query(query) {
    const prefix = `${query.collectionPath}/`;
    const depth = query.collectionPath.split('/').length + 1;
    let docs = [];
    for (const [p, data] of this.store.entries()) {
      if (!p.startsWith(prefix) || p.split('/').length !== depth) continue;
      if (!query.filters.every(([field, value]) => data && data[field] === value)) continue;
      docs.push(new FakeDocSnapshot(new FakeDocumentRef(this, p), data));
    }
    if (query.order) {
      const [field, dir] = query.order;
      docs.sort((a, b) => {
        const av = a.data()?.[field] ?? '', bv = b.data()?.[field] ?? '';
        const cmp = av < bv ? -1 : av > bv ? 1 : 0;
        return dir === 'desc' ? -cmp : cmp;
      });
    }
    if (Number.isFinite(query.max)) docs = docs.slice(0, query.max);
    return new FakeQuerySnapshot(docs);
  }
  async runTransaction(fn) {
    this.transactionCount += 1;
    const tx = new FakeTransaction(this);
    const result = await fn(tx);
    if (this.failNextTransactionCommit) { this.failNextTransactionCommit = false; const error = new Error('Injected transaction failure before commit'); error.code = 'aborted'; throw error; }
    tx.commit();
    return result;
  }
}
function canonicalEmployeeId(value) { return String(value || '').trim().replace(/^0+(?=\d)/, ''); }
function makeAdmin() {
  return { firestore: { Timestamp: { fromMillis: (ms) => ({ __timestampMs: ms }) }, FieldValue: { serverTimestamp: () => ({ __serverTimestamp: true }) } } };
}
function makeHandler(db) {
  return hub.createEducatorHubHandler({
    admin: makeAdmin(), db, HttpsError: FakeHttpsError, canonicalEmployeeId,
    normalizeRole: (v) => String(v || '').trim().toLowerCase(),
    evaluateEmployeeAccess: () => ({ allowed: true }), todayIsoRiyadh: () => '2026-09-13',
    isEducation9DCode: (v) => /^9D/i.test(String(v || '')),
    createNotification: async () => ({ created: true }),
  });
}
function spotPaths(directoryId, spotId, trainerId) {
  const stableKey = hub.stableTraineeKey(directoryId);
  const parent = `educatorHub/spotChecks/trainees/${stableKey}`;
  const spot = `${parent}/spotChecks/${spotId}`;
  const audit = `${parent}/deletedSpotChecks/${spotId}`;
  const projectionId = projection.trainerReviewProjectionId('spot_check', spotId);
  const trainerKey = projection.stableTrainerKey(canonicalEmployeeId(trainerId));
  const trainer = `educatorHub/trainerReviews/trainers/${trainerKey}/items/${projectionId}`;
  return { parent, spot, audit, trainer };
}
function employeeEntry(uid, role, employeeId, email = '') {
  return [`employees/${employeeId}`, { authUid: uid, role, employeeId, fullName: `${role}-${employeeId}`, email, isActive: true }];
}
function currentSpot(id, status, historySortKey, preceptorEmployeeId = '0042') {
  return { workflowVersion: 2, status, historySortKey, dateKey: '2026-09-13', submittedAtMs: Number(historySortKey.slice(0, 13)), updatedAtMs: Number(historySortKey.slice(0, 13)) + 1, preceptorEmployeeId, educatorEmployeeId: '7001', precepteeId: '8001', stableKey: 'stable', requestFingerprint: `fp-${id}`, educatorComments: 'SENSITIVE', traineeComment: 'SENSITIVE' };
}
check('Spot delete admin scope is exactly Owner or employee 8994', () => {
  assert.equal(hub.PRIVILEGED_EMPLOYEE_ID, '8994');
  assert.equal(hub.isSpotHubAdmin({ role: 'owner', employeeId: '1001' }), true);
  assert.equal(hub.isSpotHubAdmin({ role: 'employee', employeeId: '8994' }), true);
  assert.equal(hub.isSpotHubAdmin({ role: 'employee', employeeId: '8995' }), false);
  assert.match(backend, /Only Owner or employee 8994 can delete Spot Checks/);
});
check('delete_spot is backend authorized and never part of View As read actions', () => {
  assert.match(backend, /if \(!isSpotHubAdmin\(actor\)\) throw new HttpsError\('permission-denied'/);
  assert.match(backend, /if \(action === 'delete_spot'\) return handleDeleteSpot\(payload, actor\)/);
  const readSet = backend.match(/const VIEW_AS_READ_ACTIONS = new Set\(\[([\s\S]*?)\]\);/); assert.ok(readSet); assert.doesNotMatch(readSet[1], /delete_spot/);
});
check('details exposes server-authoritative canDelete and suppresses it in View As', () => {
  assert.match(backend, /canDelete: !actor\?\.viewAsPreview && isSpotHubAdmin\(actor\)/);
  assert.match(service, /canDelete: boolean/); assert.match(screen, /canDelete && !viewAsPreview/);
});
check('delete requires audited 10-4000 character reason', () => {
  assert.match(backend, /const reason = String\(payload\?\.reason \?\? ''\)\.trim\(\)/);
  assert.match(backend, /reason\.length < 10/); assert.match(backend, /reason\.length > MAX_TEXT/);
  assert.match(screen, /maxLength=\{4000\}/); assert.match(screen, /deleteReason\.length\}\/4000/); assert.match(screen, /Enter at least 10 characters\./);
});
check('delete audit tombstone is immutable and created transactionally', () => {
  assert.match(backend, /transaction\.create\(auditRef,/);
  assert.doesNotMatch(backend, /transaction\.set\(auditRef,/);
});
check('rebuild is bounded and fail closed', () => {
  assert.equal(hub.SPOT_DELETE_REBUILD_LIMIT, 500);
  assert.match(backend, /limit\(SPOT_DELETE_REBUILD_LIMIT \+ 1\)/); assert.match(backend, /allSnap\.size > SPOT_DELETE_REBUILD_LIMIT/);
  assert.match(backend, /parentCount !== allSnap\.size/); assert.match(backend, /resource-exhausted/);
});
check('workflow counters and latest pointers rebuild from remaining records', () => {
  const result = hub.rebuildSpotDerivedStateAfterDelete({}, [
    { id: 'sc_a', raw: { workflowVersion: 2, status: hub.SPOT_STATUS.PENDING_TRAINEE, historySortKey: '0000000000100_sc_a', dateKey: '2026-09-01', submittedAtMs: 100, updatedAtMs: 100 } },
    { id: 'sc_b', raw: { workflowVersion: 2, status: hub.SPOT_STATUS.PENDING_FINAL, historySortKey: '0000000000200_sc_b', dateKey: '2026-09-02', submittedAtMs: 200, updatedAtMs: 250 } },
    { id: 'sc_c', raw: { workflowVersion: 2, status: hub.SPOT_STATUS.FINALIZED, historySortKey: '0000000000300_sc_c', dateKey: '2026-09-03', submittedAtMs: 300, updatedAtMs: 360 } },
  ]);
  assert.deepEqual({ count: result.spotCheckCount, total: result.workflowV2SpotCheckCount, trainee: result.pendingTraineeReviewCount, approval: result.pendingFinalApprovalCount, finalized: result.finalizedCount, latest: result.latestSpotCheckId }, { count: 3, total: 3, trainee: 1, approval: 1, finalized: 1, latest: 'sc_c' });
});
check('legacy summary rebuild remains exact', () => {
  const result = hub.rebuildSpotDerivedStateAfterDelete({}, [{ id: 'legacy_1', raw: { workflowVersion: 1, historySortKey: '0000000000100_legacy_1', dateKey: '2026-08-01', submittedAtMs: 100, workloadHandled: 1, workloadTotal: 2, responses: { 'general.activeSelfDirection': { state: 'review', note: 'follow up' } } } }]);
  assert.equal(result.spotCheckCount, 1); assert.equal(result.workflowV2SpotCheckCount, 0); assert.equal(result.observedItemCount, 1); assert.equal(result.needsReviewCount, 1);
});
check('unsupported workflow status fails closed', () => {
  assert.throws(() => hub.rebuildSpotDerivedStateAfterDelete({}, [{ id: 'bad', raw: { workflowVersion: 2, status: 'mystery', historySortKey: '0000000000100_bad' } }]), /Unsupported Spot Check workflow status/);
});
check('client mutation is callable-only and cache invalidated', () => {
  assert.match(service, /callEducatorHub<\{ ok: true; deleted: true \}>\('delete_spot', \{ directoryId, spotCheckId, reason \}\)/);
  assert.match(service, /deleteEducatorSpotCheck[\s\S]*invalidateEducatorHubHomeCache\(\)/);
  assert.doesNotMatch(service, /setDoc\(|updateDoc\(|deleteDoc\(|firebase\/firestore/);
});
check('delete UI is confirmed destructive and safe-back', () => {
  assert.match(screen, /Alert\.alert\(/); assert.match(screen, /style: 'destructive'/); assert.match(screen, /Delete Spot Check/);
  assert.match(screen, /goBackOrFallback\(navigation, \{ name: 'EducatorTraineeProfile'/); assert.match(screen, /Enter a reason before deleting this Spot Check\./);
});
check('Spot delete adds no listeners polling or AppState loops', () => { assert.doesNotMatch(`${service}\n${screen}`, /onSnapshot|setInterval\(|AppState\.addEventListener/); });
async function transactionalSuite() {
  const directoryId = 'trainee-doc';
  const del = spotPaths(directoryId, 'sc_del', '0042');
  const keep = spotPaths(directoryId, 'sc_keep', '0042');
  const db = new FakeDb([
    employeeEntry('owner-uid', 'owner', '1001', String(viewAsConfig.ownerEmail || '').toLowerCase()),
    [del.parent, { spotCheckCount: 2, workflowV2SpotCheckCount: 2, pendingTraineeReviewCount: 0, pendingFinalApprovalCount: 1, finalizedCount: 1, latestSpotCheckId: 'sc_del' }],
    [del.spot, currentSpot('sc_del', hub.SPOT_STATUS.PENDING_FINAL, '0000000000200_sc_del')],
    [keep.spot, currentSpot('sc_keep', hub.SPOT_STATUS.FINALIZED, '0000000000100_sc_keep')],
    [del.trainer, { projectionId: 'exists', sourceId: 'sc_del' }],
  ]);
  const handler = makeHandler(db);
  const result = await handler({ action: 'delete_spot', directoryId, spotCheckId: 'sc_del', reason: 'Duplicate entry created during review.' }, { auth: { uid: 'owner-uid', token: { email: String(viewAsConfig.ownerEmail || '').toLowerCase() } } });
  assert.deepEqual(result, { ok: true, deleted: true });
  assert.equal(db.transactionCount, 1); assert.equal(db.store.has(del.spot), false); assert.equal(db.store.has(del.trainer), false); assert.equal(db.store.has(del.audit), true);
  const audit = db.store.get(del.audit); assert.equal(audit.recordType, 'spot_check_delete_tombstone'); assert.equal(audit.deletedByUid, 'owner-uid'); assert.equal(audit.deletedByEmployeeId, '1001'); assert.equal(audit.reason, 'Duplicate entry created during review.');
  assert.equal(audit.previousStatus, hub.SPOT_STATUS.PENDING_FINAL); assert.equal(audit.previousDateKey, '2026-09-13'); assert.equal(audit.previousWorkflowVersion, 2); assert.equal(audit.deletedAt.__timestampMs, audit.deletedAtMs);
  assert.equal('educatorComments' in audit, false); assert.equal('traineeComment' in audit, false);
  const parent = db.store.get(del.parent); assert.equal(parent.spotCheckCount, 1); assert.equal(parent.workflowV2SpotCheckCount, 1); assert.equal(parent.pendingFinalApprovalCount, 0); assert.equal(parent.finalizedCount, 1); assert.equal(parent.latestSpotCheckId, 'sc_keep');
}
async function employee8994Suite() {
  const directoryId = 'trainee-8994'; const p = spotPaths(directoryId, 'sc_only', '0042');
  const db = new FakeDb([
    employeeEntry('e8994-uid', 'employee', '8994'),
    [p.parent, { spotCheckCount: 1, workflowV2SpotCheckCount: 1, pendingTraineeReviewCount: 1, pendingFinalApprovalCount: 0, finalizedCount: 0 }],
    [p.spot, currentSpot('sc_only', hub.SPOT_STATUS.PENDING_TRAINEE, '0000000000100_sc_only')],
    [p.trainer, { projectionId: 'exists' }],
  ]);
  const result = await makeHandler(db)({ action: 'delete_spot', directoryId, spotCheckId: 'sc_only', reason: 'Invalid Spot Check entered in error.' }, { auth: { uid: 'e8994-uid', token: {} } });
  assert.equal(result.deleted, true); assert.equal(db.store.has(p.parent), false); assert.equal(db.store.has(p.spot), false); assert.equal(db.store.has(p.trainer), false); assert.equal(db.store.has(p.audit), true); assert.equal(db.store.get(p.audit).deletedByEmployeeId, '8994');
}
async function existingAuditFailsClosedSuite() {
  const directoryId = 'trainee-audit-conflict'; const p = spotPaths(directoryId, 'sc_repeat', '0042');
  const originalParent = { spotCheckCount: 1, workflowV2SpotCheckCount: 1, pendingTraineeReviewCount: 1, pendingFinalApprovalCount: 0, finalizedCount: 0, latestSpotCheckId: 'sc_repeat' };
  const originalSpot = currentSpot('sc_repeat', hub.SPOT_STATUS.PENDING_TRAINEE, '0000000000100_sc_repeat');
  const existingAudit = { recordType: 'spot_check_delete_tombstone', reason: 'First immutable audit.' };
  const db = new FakeDb([
    employeeEntry('owner-uid', 'owner', '1001', String(viewAsConfig.ownerEmail || '').toLowerCase()),
    [p.parent, originalParent], [p.spot, originalSpot], [p.audit, existingAudit], [p.trainer, { projectionId: 'exists' }],
  ]);
  await assert.rejects(() => makeHandler(db)({ action: 'delete_spot', directoryId, spotCheckId: 'sc_repeat', reason: 'Second deletion must not overwrite audit.' }, { auth: { uid: 'owner-uid', token: { email: String(viewAsConfig.ownerEmail || '').toLowerCase() } } }), (error) => error?.code === 'already-exists');
  assert.equal(db.store.has(p.spot), true); assert.equal(db.store.has(p.parent), true); assert.equal(db.store.has(p.trainer), true); assert.deepEqual(db.store.get(p.audit), existingAudit);
}
async function nonAdminDeniedSuite() {
  const directoryId = 'trainee-nonadmin'; const p = spotPaths(directoryId, 'sc_x', '0042');
  const db = new FakeDb([
    employeeEntry('e8995-uid', 'employee', '8995'),
    ['rosterDailyCoverage/2026-09-13_cc', { coverageStaff: [{ employeeId: '8995', shiftCode: '9D' }] }],
    [p.parent, { spotCheckCount: 1, workflowV2SpotCheckCount: 1, pendingTraineeReviewCount: 1, pendingFinalApprovalCount: 0, finalizedCount: 0 }],
    [p.spot, currentSpot('sc_x', hub.SPOT_STATUS.PENDING_TRAINEE, '0000000000100_sc_x')],
  ]);
  await assert.rejects(() => makeHandler(db)({ action: 'delete_spot', directoryId, spotCheckId: 'sc_x', reason: 'Unauthorized deletion should be rejected.' }, { auth: { uid: 'e8995-uid', token: {} } }), (error) => error?.code === 'permission-denied');
  assert.equal(db.transactionCount, 1); assert.equal(db.store.has(p.spot), true); assert.equal(db.store.has(p.audit), false);
}
async function viewAsDeniedSuite() {
  const db = new FakeDb([employeeEntry('owner-preview-uid', 'owner', '1001', String(viewAsConfig.ownerEmail || '').toLowerCase())]);
  await assert.rejects(() => makeHandler(db)({ action: 'delete_spot', directoryId: 'x', spotCheckId: 'y', reason: 'Preview cannot mutate records.', viewAsPreview: { mode: 'employee', employeeDocumentId: 'target' } }, { auth: { uid: 'owner-preview-uid', token: { email: String(viewAsConfig.ownerEmail || '').toLowerCase() } } }), (error) => error?.code === 'failed-precondition');
  assert.equal(db.transactionCount, 0);
}

async function reasonValidationSuite() {
  const directoryId = 'trainee-reason'; const p = spotPaths(directoryId, 'sc_reason', '0042');
  const baseEntries = () => [
    employeeEntry('owner-reason-uid', 'owner', '1001', String(viewAsConfig.ownerEmail || '').toLowerCase()),
    [p.parent, { spotCheckCount: 1, workflowV2SpotCheckCount: 1, pendingTraineeReviewCount: 1, pendingFinalApprovalCount: 0, finalizedCount: 0 }],
    [p.spot, currentSpot('sc_reason', hub.SPOT_STATUS.PENDING_TRAINEE, '0000000000100_sc_reason')],
  ];
  for (const reason of ['short', ' '.repeat(20), '123456789']) {
    const db = new FakeDb(baseEntries());
    await assert.rejects(() => makeHandler(db)({ action: 'delete_spot', directoryId, spotCheckId: 'sc_reason', reason }, { auth: { uid: 'owner-reason-uid', token: { email: String(viewAsConfig.ownerEmail || '').toLowerCase() } } }), (error) => error?.code === 'invalid-argument');
    assert.equal(db.transactionCount, 0); assert.equal(db.store.has(p.spot), true);
  }
  {
    const db = new FakeDb(baseEntries());
    await assert.rejects(() => makeHandler(db)({ action: 'delete_spot', directoryId, spotCheckId: 'sc_reason', reason: 'x'.repeat(4001) }, { auth: { uid: 'owner-reason-uid', token: { email: String(viewAsConfig.ownerEmail || '').toLowerCase() } } }), (error) => error?.code === 'invalid-argument');
    assert.equal(db.transactionCount, 0); assert.equal(db.store.has(p.spot), true);
  }
  {
    const db = new FakeDb(baseEntries());
    const result = await makeHandler(db)({ action: 'delete_spot', directoryId, spotCheckId: 'sc_reason', reason: 'x'.repeat(4000) }, { auth: { uid: 'owner-reason-uid', token: { email: String(viewAsConfig.ownerEmail || '').toLowerCase() } } });
    assert.equal(result.deleted, true); assert.equal(db.store.get(p.audit).reason.length, 4000);
  }
}
async function finalizedDeleteSuite() {
  const directoryId = 'trainee-finalized'; const p = spotPaths(directoryId, 'sc_finalized', '0042');
  const db = new FakeDb([
    employeeEntry('owner-finalized-uid', 'owner', '1001', String(viewAsConfig.ownerEmail || '').toLowerCase()),
    [p.parent, { spotCheckCount: 1, workflowV2SpotCheckCount: 1, pendingTraineeReviewCount: 0, pendingFinalApprovalCount: 0, finalizedCount: 1, latestSpotCheckId: 'sc_finalized' }],
    [p.spot, { ...currentSpot('sc_finalized', hub.SPOT_STATUS.FINALIZED, '0000000000100_sc_finalized'), finalizedAtMs: 110 }],
  ]);
  const result = await makeHandler(db)({ action: 'delete_spot', directoryId, spotCheckId: 'sc_finalized', reason: 'Finalized record entered in error.' }, { auth: { uid: 'owner-finalized-uid', token: { email: String(viewAsConfig.ownerEmail || '').toLowerCase() } } });
  assert.equal(result.deleted, true); assert.equal(db.store.has(p.spot), false); assert.equal(db.store.has(p.parent), false); assert.equal(db.store.get(p.audit).previousStatus, hub.SPOT_STATUS.FINALIZED);
}
async function olderDeleteKeepsLatestSuite() {
  const directoryId = 'trainee-older'; const old = spotPaths(directoryId, 'sc_old', '0042'); const latest = spotPaths(directoryId, 'sc_latest', '0042');
  const db = new FakeDb([
    employeeEntry('owner-older-uid', 'owner', '1001', String(viewAsConfig.ownerEmail || '').toLowerCase()),
    [old.parent, { spotCheckCount: 2, workflowV2SpotCheckCount: 2, pendingTraineeReviewCount: 1, pendingFinalApprovalCount: 0, finalizedCount: 1, latestSpotCheckId: 'sc_latest' }],
    [old.spot, currentSpot('sc_old', hub.SPOT_STATUS.PENDING_TRAINEE, '0000000000100_sc_old')],
    [latest.spot, currentSpot('sc_latest', hub.SPOT_STATUS.FINALIZED, '0000000000200_sc_latest')],
  ]);
  const result = await makeHandler(db)({ action: 'delete_spot', directoryId, spotCheckId: 'sc_old', reason: 'Older duplicate record should be removed.' }, { auth: { uid: 'owner-older-uid', token: { email: String(viewAsConfig.ownerEmail || '').toLowerCase() } } });
  assert.equal(result.deleted, true); const parent = db.store.get(old.parent); assert.equal(parent.spotCheckCount, 1); assert.equal(parent.latestSpotCheckId, 'sc_latest'); assert.equal(parent.finalizedCount, 1); assert.equal(parent.pendingTraineeReviewCount, 0);
}
async function missingProjectionSuite() {
  const directoryId = 'trainee-no-projection'; const p = spotPaths(directoryId, 'sc_np', '0042');
  const db = new FakeDb([
    employeeEntry('owner-np-uid', 'owner', '1001', String(viewAsConfig.ownerEmail || '').toLowerCase()),
    [p.parent, { spotCheckCount: 1, workflowV2SpotCheckCount: 1, pendingTraineeReviewCount: 0, pendingFinalApprovalCount: 1, finalizedCount: 0 }],
    [p.spot, currentSpot('sc_np', hub.SPOT_STATUS.PENDING_FINAL, '0000000000100_sc_np')],
  ]);
  const result = await makeHandler(db)({ action: 'delete_spot', directoryId, spotCheckId: 'sc_np', reason: 'Projection is absent but source is invalid.' }, { auth: { uid: 'owner-np-uid', token: { email: String(viewAsConfig.ownerEmail || '').toLowerCase() } } });
  assert.equal(result.deleted, true); assert.equal(db.store.has(p.audit), true);
}
async function retryAfterDeleteSuite() {
  const directoryId = 'trainee-retry'; const p = spotPaths(directoryId, 'sc_retry', '0042');
  const db = new FakeDb([
    employeeEntry('owner-retry-uid', 'owner', '1001', String(viewAsConfig.ownerEmail || '').toLowerCase()),
    [p.parent, { spotCheckCount: 1, workflowV2SpotCheckCount: 1, pendingTraineeReviewCount: 1, pendingFinalApprovalCount: 0, finalizedCount: 0 }],
    [p.spot, currentSpot('sc_retry', hub.SPOT_STATUS.PENDING_TRAINEE, '0000000000100_sc_retry')],
  ]);
  const handler = makeHandler(db); const ctx = { auth: { uid: 'owner-retry-uid', token: { email: String(viewAsConfig.ownerEmail || '').toLowerCase() } } };
  await handler({ action: 'delete_spot', directoryId, spotCheckId: 'sc_retry', reason: 'Delete once and preserve immutable audit.' }, ctx);
  const auditBefore = db.store.get(p.audit);
  await assert.rejects(() => handler({ action: 'delete_spot', directoryId, spotCheckId: 'sc_retry', reason: 'Second attempt should not recreate anything.' }, ctx), (error) => error?.code === 'not-found' || error?.code === 'failed-precondition');
  assert.deepEqual(db.store.get(p.audit), auditBefore); assert.equal(db.store.has(p.spot), false);
}
async function injectedTransactionFailureSuite() {
  const directoryId = 'trainee-abort'; const p = spotPaths(directoryId, 'sc_abort', '0042');
  const parent = { spotCheckCount: 1, workflowV2SpotCheckCount: 1, pendingTraineeReviewCount: 1, pendingFinalApprovalCount: 0, finalizedCount: 0, latestSpotCheckId: 'sc_abort' };
  const spot = currentSpot('sc_abort', hub.SPOT_STATUS.PENDING_TRAINEE, '0000000000100_sc_abort');
  const projectionValue = { projectionId: 'exists', sourceId: 'sc_abort' };
  const db = new FakeDb([
    employeeEntry('owner-abort-uid', 'owner', '1001', String(viewAsConfig.ownerEmail || '').toLowerCase()),
    [p.parent, parent], [p.spot, spot], [p.trainer, projectionValue],
  ]);
  db.failNextTransactionCommit = true;
  await assert.rejects(() => makeHandler(db)({ action: 'delete_spot', directoryId, spotCheckId: 'sc_abort', reason: 'Injected failure must leave no partial cleanup.' }, { auth: { uid: 'owner-abort-uid', token: { email: String(viewAsConfig.ownerEmail || '').toLowerCase() } } }), /Injected transaction failure/);
  assert.deepEqual(db.store.get(p.parent), parent); assert.deepEqual(db.store.get(p.spot), spot); assert.deepEqual(db.store.get(p.trainer), projectionValue); assert.equal(db.store.has(p.audit), false);
}
(async () => {
  await checkAsync('Owner delete executes one atomic transaction and removes source plus trainer projection while preserving audit', transactionalSuite);
  await checkAsync('employee 8994 can delete the only Spot Check and parent derived state is removed while audit remains', employee8994Suite);
  await checkAsync('pre-existing audit tombstone makes repeated deletion fail closed without mutating active records', existingAuditFailsClosedSuite);
  await checkAsync('eligible non-admin is denied before delete transaction and no data mutates', nonAdminDeniedSuite);
  await checkAsync('View As delete is rejected before any transaction', viewAsDeniedSuite);
  await checkAsync('delete reason rejects under 10 and over 4000 while accepting exactly 4000', reasonValidationSuite);
  await checkAsync('finalized Spot Check can be deleted by privileged admin', finalizedDeleteSuite);
  await checkAsync('deleting an older Spot Check preserves the correct latest pointer', olderDeleteKeepsLatestSuite);
  await checkAsync('delete succeeds when the trainer projection is already absent', missingProjectionSuite);
  await checkAsync('retry after successful delete does not overwrite the immutable audit', retryAfterDeleteSuite);
  await checkAsync('injected transaction failure leaves source parent projection and audit unchanged', injectedTransactionFailureSuite);
  console.log(`EDUCATOR HUB SPOT DELETE v1.6.6 SMOKE: ${passed} checks passed`);
})().catch((error) => { console.error(error?.stack || error); process.exit(1); });
