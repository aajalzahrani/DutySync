import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const { createSelfDeleteAccountHandler } = require('../functions/selfDeleteAccount');

type Row = Record<string, any>;
type FailurePlan = {
  queryFailureAt?: number;
  privateDeleteQueueFailureAt?: number;
  privateDeleteFailureAfter?: number;
  privateDeleteCloseFailure?: boolean;
  employeeDeleteFailure?: boolean;
  restoreFailureAfter?: number;
};

class FakeRef {
  constructor(public db: FakeDb, public path: string) {}
  get id() { return this.path.split('/').pop() || ''; }
}

class FakeDoc {
  ref: FakeRef;
  constructor(private db: FakeDb, public path: string, private row?: Row) {
    this.ref = new FakeRef(db, path);
  }
  get id() { return this.ref.id; }
  get exists() { return this.row !== undefined; }
  data() { return this.row === undefined ? undefined : structuredClone(this.row); }
}

class FakeQuery {
  private filters: Array<{ field: string; value: any }> = [];
  private maximum = Number.POSITIVE_INFINITY;
  constructor(private db: FakeDb, private name: string) {}
  where(field: string, operator: string, value: any) {
    assert.equal(operator, '==');
    this.filters.push({ field, value });
    return this;
  }
  limit(value: number) {
    this.maximum = value;
    return this;
  }
  async get() {
    this.db.queryCalls += 1;
    if (this.db.failures.queryFailureAt === this.db.queryCalls) throw codedError('firestore/unavailable');
    const prefix = `${this.name}/`;
    const docs = Array.from(this.db.rows.entries())
      .filter(([documentPath]) => documentPath.startsWith(prefix) && !documentPath.slice(prefix.length).includes('/'))
      .filter(([, row]) => this.filters.every((filter) => row?.[filter.field] === filter.value))
      .slice(0, this.maximum)
      .map(([documentPath, row]) => new FakeDoc(this.db, documentPath, row));
    this.db.documentReads += docs.length;
    return { docs, size: docs.length, empty: docs.length === 0 };
  }
}

class FakeCollection extends FakeQuery {
  constructor(private database: FakeDb, private collectionName: string) {
    super(database, collectionName);
  }
  doc(id: string) {
    return new FakeRef(this.database, `${this.collectionName}/${id}`);
  }
}

class FakeBatch {
  operations: Array<{ kind: 'delete' | 'set'; ref: FakeRef; data?: Row }> = [];
  constructor(private db: FakeDb) {}
  delete(ref: FakeRef) {
    this.operations.push({ kind: 'delete', ref });
    return this;
  }
  set(ref: FakeRef, data: Row) {
    this.operations.push({ kind: 'set', ref, data: structuredClone(data) });
    return this;
  }
  async commit() {
    if (this.db.failures.employeeDeleteFailure && this.operations.some((operation) => operation.ref.path.startsWith('employees/'))) {
      this.db.failures.employeeDeleteFailure = false;
      throw codedError('firestore/employee-delete-failed');
    }
    this.operations.forEach((operation) => {
      if (operation.kind === 'delete') {
        this.db.rows.delete(operation.ref.path);
        this.db.employeeDeletesApplied += 1;
      } else {
        this.db.rows.set(operation.ref.path, structuredClone(operation.data || {}));
      }
    });
  }
}

class FakeBulkWriter {
  private operations: Array<{
    kind: 'delete' | 'set';
    ref: FakeRef;
    data?: Row;
    promise: Promise<void>;
    resolve: () => void;
    reject: (error: unknown) => void;
  }> = [];
  constructor(private db: FakeDb) {}
  private enqueue(kind: 'delete' | 'set', ref: FakeRef, data?: Row) {
    let resolve: () => void = () => undefined;
    let reject: (error: unknown) => void = () => undefined;
    const promise = new Promise<void>((resolvePromise, rejectPromise) => {
      resolve = resolvePromise;
      reject = rejectPromise;
    });
    this.operations.push({ kind, ref, data: data === undefined ? undefined : structuredClone(data), promise, resolve, reject });
    return promise;
  }
  delete(ref: FakeRef) {
    const deleteIndex = this.operations.filter((operation) => operation.kind === 'delete').length + 1;
    if (this.db.failures.privateDeleteQueueFailureAt === deleteIndex) {
      this.db.failures.privateDeleteQueueFailureAt = undefined;
      throw codedError('firestore/private-delete-queue-failed');
    }
    return this.enqueue('delete', ref);
  }
  set(ref: FakeRef, data: Row) {
    return this.enqueue('set', ref, data);
  }
  async close() {
    const deleting = this.operations.some((operation) => operation.kind === 'delete');
    if (deleting) {
      const failureAt = this.db.failures.privateDeleteFailureAfter;
      this.db.failures.privateDeleteFailureAfter = undefined;
      for (const [index, operation] of this.operations.entries()) {
        if (failureAt !== undefined && index + 1 === Math.max(1, failureAt)) {
          operation.reject(codedError('firestore/private-delete-failed'));
          continue;
        }
        this.db.rows.delete(operation.ref.path);
        this.db.privateDeletesApplied += 1;
        operation.resolve();
      }
      if (this.db.failures.privateDeleteCloseFailure) {
        this.db.failures.privateDeleteCloseFailure = false;
        throw codedError('firestore/bulk-close-failed');
      }
      return;
    }

    const failureAt = this.db.failures.restoreFailureAfter;
    this.db.failures.restoreFailureAfter = undefined;
    for (const [index, operation] of this.operations.entries()) {
      if (failureAt !== undefined && index + 1 === Math.max(1, failureAt)) {
        operation.reject(codedError('firestore/restore-failed'));
        continue;
      }
      this.db.rows.set(operation.ref.path, structuredClone(operation.data || {}));
      this.db.restoreSetsApplied += 1;
      operation.resolve();
    }
  }
}

class FakeDb {
  rows = new Map<string, Row>();
  failures: FailurePlan;
  queryCalls = 0;
  documentReads = 0;
  getAllCalls = 0;
  privateDeletesApplied = 0;
  employeeDeletesApplied = 0;
  restoreSetsApplied = 0;

  constructor(seedRows: Record<string, Row>, failures: FailurePlan = {}) {
    Object.entries(seedRows).forEach(([documentPath, row]) => this.rows.set(documentPath, structuredClone(row)));
    this.failures = { ...failures };
  }
  collection(name: string) { return new FakeCollection(this, name); }
  batch() { return new FakeBatch(this); }
  bulkWriter() { return new FakeBulkWriter(this); }
  async getAll(...refs: FakeRef[]) {
    this.getAllCalls += 1;
    const docs = refs.map((ref) => new FakeDoc(this, ref.path, this.rows.get(ref.path)));
    this.documentReads += docs.filter((doc) => doc.exists).length;
    return docs;
  }
  snapshot() {
    return Object.fromEntries(
      Array.from(this.rows.entries())
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([documentPath, row]) => [documentPath, structuredClone(row)]),
    );
  }
}

class FakeAuth {
  users = new Set(['uid-a', 'uid-b']);
  deleteCalls: string[] = [];
  failureCode = '';
  async deleteUser(uid: string) {
    this.deleteCalls.push(uid);
    if (this.failureCode) {
      const code = this.failureCode;
      this.failureCode = '';
      throw codedError(code);
    }
    if (!this.users.has(uid)) throw codedError('auth/user-not-found');
    this.users.delete(uid);
  }
}

class FakeLogger {
  warnings: Array<{ message: string; details: Row }> = [];
  errors: Array<{ message: string; details: Row }> = [];
  warn(message: string, details: Row) { this.warnings.push({ message, details: structuredClone(details) }); }
  error(message: string, details: Row) { this.errors.push({ message, details: structuredClone(details) }); }
}

class FakeHttpsError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

const fakeFunctions = { https: { HttpsError: FakeHttpsError } };
let passed = 0;

function codedError(code: string) {
  const error: any = new Error(code);
  error.code = code;
  return error;
}

function seed() {
  return {
    'employees/001306': {
      authUid: 'uid-a', employeeId: '1306', employeeIdNormalized: '1306', employeeIdRaw: '001306',
      email: 'a@example.test', fullName: 'Employee A', updatedAt: { seconds: 123, nanoseconds: 456 },
    },
    'employees/9999': { authUid: 'uid-b', employeeId: '9999', employeeIdNormalized: '9999', email: 'b@example.test', fullName: 'Employee B' },
    'notificationDevices/device-a': { authUid: 'uid-a', employeeId: '1306', expoPushToken: 'ExponentPushToken[a]', enabled: true },
    'notificationDevices/device-b': { authUid: 'uid-b', employeeId: '9999', expoPushToken: 'ExponentPushToken[b]' },
    'notificationDevices/device-cross-link': { authUid: 'uid-b', employeeId: '1306', expoPushToken: 'ExponentPushToken[cross]' },
    'notifications/notice-a': { recipientEmployeeId: '1306', body: 'A', metadata: { source: 'fixture' } },
    'notifications/notice-b': { recipientEmployeeId: '9999', body: 'B' },
    'notificationSummaries/1306': { unreadCount: 1, updatedAt: { seconds: 100 } },
    'notificationSummaries/9999': { unreadCount: 1 },
    'pushDeliveryReceipts/receipt-a': { recipientEmployeeId: '1306', tokenHash: 'hash-a', attemptCount: 1 },
    'pushDeliveryReceipts/receipt-b': { recipientEmployeeId: '9999', tokenHash: 'hash-b' },
    'employeeRosters/cc_1306_2026_p5': { employeeIdNormalized: '1306', rosterType: 'cc', shifts: { '2026-07-18': { code: 'D1' } } },
    'employeeRosters/gc_1306_2026_p5': { employeeIdNormalized: '1306', rosterType: 'gc', shifts: { '2026-07-18': { code: 'D11' } } },
    'rosterDailyCoverage/2026-07-18_cc': { total: 37 },
    'rosterDailyCoverage/2026-07-18_gc': { total: 34 },
    'scheduleVersions/version-1': { status: 'published' },
    'requests/request-a': { employeeId: '1306', status: 'Approved' },
    'bookings/booking-a': { employeeId: '1306', status: 'Approved' },
    'swaps/swap-a': { fromUserId: '1306', toUserId: '9999', status: 'approved' },
    'personnelFiles/1306': { employeeIdNormalized: '1306', certificateCount: 2 },
    'orienteeDirectory/1306': { orienteeIdNormalized: '1306', displayName: 'Organization directory record' },
  };
}

function handlerFor(db: FakeDb, auth = new FakeAuth(), logger = new FakeLogger()) {
  const claims: Array<{ uid: string; employeeDocumentId: string }> = [];
  return {
    auth,
    logger,
    claims,
    handler: createSelfDeleteAccountHandler({
      db,
      auth,
      functions: fakeFunctions,
      admin: {},
      canonicalEmployeeId: (value: unknown) => String(value || '').trim(),
      claimEmployeeAuthUidBinding: async ({ uid, employeeDocumentId }: { uid: string; employeeDocumentId: string }) => {
        claims.push({ uid, employeeDocumentId });
        return { status: 'adopted' };
      },
      logger,
    }),
  };
}

function context(uid = 'uid-a') {
  return { auth: { uid, token: { email: uid === 'uid-a' ? 'a@example.test' : 'b@example.test', role: 'employee' } } };
}

async function expectReject(promise: Promise<any>, code: string) {
  await assert.rejects(promise, (error: any) => error?.code === code);
}

async function test(name: string, run: () => void | Promise<void>) {
  await run();
  passed += 1;
  console.log(`PASS ${name}`);
}

const ownedPaths = [
  'employees/001306',
  'notificationDevices/device-a',
  'notifications/notice-a',
  'notificationSummaries/1306',
  'pushDeliveryReceipts/receipt-a',
];

const otherUserPaths = [
  'employees/9999',
  'notificationDevices/device-b',
  'notificationDevices/device-cross-link',
  'notifications/notice-b',
  'notificationSummaries/9999',
  'pushDeliveryReceipts/receipt-b',
];

const sharedPaths = [
  'employeeRosters/cc_1306_2026_p5',
  'employeeRosters/gc_1306_2026_p5',
  'rosterDailyCoverage/2026-07-18_cc',
  'rosterDailyCoverage/2026-07-18_gc',
  'scheduleVersions/version-1',
  'requests/request-a',
  'bookings/booking-a',
  'swaps/swap-a',
  'personnelFiles/1306',
  'orienteeDirectory/1306',
];

function assertExactRollback(db: FakeDb, before: Record<string, Row>) {
  assert.deepEqual(db.snapshot(), before, 'Rollback must restore complete original document IDs and data.');
}

function assertSafeLogs(logger: FakeLogger) {
  const serialized = JSON.stringify({ warnings: logger.warnings, errors: logger.errors });
  assert.doesNotMatch(serialized, /uid-a|a@example\.test|ExponentPushToken|"body"|Employee A/);
}

async function runBackendTests() {
  await test('unauthenticated caller is rejected before reads or deletion', async () => {
    const db = new FakeDb(seed());
    const { auth, handler } = handlerFor(db);
    await expectReject(handler({}, {}), 'unauthenticated');
    assert.equal(db.queryCalls, 0);
    assert.equal(auth.deleteCalls.length, 0);
  });

  await test('client UID and employee ID are ignored and cannot target another employee', async () => {
    const db = new FakeDb(seed());
    const { auth, handler } = handlerFor(db);
    const response = await handler({ uid: 'uid-b', employeeId: '9999', data: { uid: 'uid-b', employeeId: '9999' } }, context());
    assert.deepEqual(response, { ok: true, deleted: true });
    assert.deepEqual(auth.deleteCalls, ['uid-a']);
    otherUserPaths.forEach((documentPath) => assert.equal(db.rows.has(documentPath), true, `${documentPath} must remain.`));
  });

  await test('normal success deletes only approved account-owned records and Auth user', async () => {
    const db = new FakeDb(seed());
    const { auth, handler } = handlerFor(db);
    const response = await handler({}, context());
    assert.deepEqual(response, { ok: true, deleted: true });
    ownedPaths.forEach((documentPath) => assert.equal(db.rows.has(documentPath), false, `${documentPath} should be deleted.`));
    otherUserPaths.forEach((documentPath) => assert.equal(db.rows.has(documentPath), true, `${documentPath} belongs to another user.`));
    sharedPaths.forEach((documentPath) => assert.equal(db.rows.has(documentPath), true, `${documentPath} is organization-owned.`));
    assert.equal(auth.users.has('uid-a'), false);
    assert.equal(auth.users.has('uid-b'), true);
  });

  await test('normal success operation counts and response remain unchanged', async () => {
    const db = new FakeDb(seed());
    const { auth, handler } = handlerFor(db);
    const response = await handler({}, context());
    assert.deepEqual(response, { ok: true, deleted: true });
    assert.equal(db.queryCalls, 28);
    assert.equal(db.getAllCalls, 1);
    assert.equal(db.privateDeletesApplied, 4);
    assert.equal(db.employeeDeletesApplied, 1);
    assert.equal(db.restoreSetsApplied, 0);
    assert.deepEqual(auth.deleteCalls, ['uid-a']);
  });

  await test('failure before destructive cleanup leaves all data unchanged and performs no rollback', async () => {
    const db = new FakeDb(seed(), { queryFailureAt: 2 });
    const before = db.snapshot();
    const { auth, logger, handler } = handlerFor(db);
    await assert.rejects(handler({}, context()));
    assertExactRollback(db, before);
    assert.equal(db.restoreSetsApplied, 0);
    assert.equal(auth.deleteCalls.length, 0);
    assert.equal(logger.warnings.length, 0);
  });

  for (const [label, failurePlan] of [
    ['synchronous private delete queue failure', { privateDeleteQueueFailureAt: 2 }],
    ['first private document deletion', { privateDeleteFailureAfter: 1 }],
    ['partial private cleanup', { privateDeleteFailureAfter: 2 }],
    ['BulkWriter close after all private deletes', { privateDeleteCloseFailure: true }],
  ] as const) {
    await test(`${label} restores every captured document exactly`, async () => {
      const db = new FakeDb(seed(), failurePlan);
      const before = db.snapshot();
      const { auth, logger, handler } = handlerFor(db);
      await expectReject(handler({}, context()), 'unavailable');
      assertExactRollback(db, before);
      assert.equal(auth.users.has('uid-a'), true);
      assert.equal(auth.deleteCalls.length, 0);
      assert.equal(logger.warnings[0]?.details.stage, 'private_cleanup');
      assert.equal(logger.errors.length, 0);
      assertSafeLogs(logger);
    });
  }

  await test('employee document deletion failure restores all prior private deletions', async () => {
    const db = new FakeDb(seed(), { employeeDeleteFailure: true });
    const before = db.snapshot();
    const { auth, logger, handler } = handlerFor(db);
    await expectReject(handler({}, context()), 'unavailable');
    assertExactRollback(db, before);
    assert.equal(auth.users.has('uid-a'), true);
    assert.equal(auth.deleteCalls.length, 0);
    assert.equal(logger.warnings[0]?.details.stage, 'employee_delete');
  });

  await test('Auth deletion failure restores employee and all private records', async () => {
    const db = new FakeDb(seed());
    const before = db.snapshot();
    const auth = new FakeAuth();
    auth.failureCode = 'auth/internal-error';
    const logger = new FakeLogger();
    const { handler } = handlerFor(db, auth, logger);
    await expectReject(handler({}, context()), 'unavailable');
    assertExactRollback(db, before);
    assert.equal(auth.users.has('uid-a'), true);
    assert.deepEqual(auth.deleteCalls, ['uid-a']);
    assert.equal(logger.warnings[0]?.details.stage, 'auth_delete');
    assert.equal(logger.errors.length, 0);
    assertSafeLogs(logger);
  });

  await test('rollback restores complete employee device notification summary and receipt data', async () => {
    const seeded = seed();
    const db = new FakeDb(seeded);
    const auth = new FakeAuth();
    auth.failureCode = 'auth/internal-error';
    const { handler } = handlerFor(db, auth);
    await expectReject(handler({}, context()), 'unavailable');
    ownedPaths.forEach((documentPath) => assert.deepEqual(db.snapshot()[documentPath], seeded[documentPath]));
  });

  await test('rollback never changes another user or shared organizational collections', async () => {
    const seeded = seed();
    const db = new FakeDb(seeded, { privateDeleteFailureAfter: 2 });
    const { handler } = handlerFor(db);
    await expectReject(handler({}, context()), 'unavailable');
    [...otherUserPaths, ...sharedPaths].forEach((documentPath) => assert.deepEqual(db.snapshot()[documentPath], seeded[documentPath]));
  });

  await test('rollback failure is logged safely and never returns success', async () => {
    const db = new FakeDb(seed(), { privateDeleteFailureAfter: 1, restoreFailureAfter: 0 });
    const { auth, logger, handler } = handlerFor(db);
    await expectReject(handler({}, context()), 'unavailable');
    assert.equal(auth.users.has('uid-a'), true);
    assert.equal(auth.deleteCalls.length, 0);
    assert.equal(logger.errors.length, 1);
    assert.equal(logger.errors[0].details.stage, 'private_cleanup');
    assertSafeLogs(logger);
  });

  await test('auth user-not-found remains idempotent success without rollback', async () => {
    const db = new FakeDb(seed());
    const auth = new FakeAuth();
    auth.users.delete('uid-a');
    const logger = new FakeLogger();
    const { handler } = handlerFor(db, auth, logger);
    const response = await handler({}, context());
    assert.deepEqual(response, { ok: true, deleted: true });
    assert.equal(db.restoreSetsApplied, 0);
    assert.equal(logger.warnings.length, 0);
    ownedPaths.forEach((documentPath) => assert.equal(db.rows.has(documentPath), false));
  });

  await test('duplicate invocation after completed deletion remains safe', async () => {
    const db = new FakeDb(seed());
    const auth = new FakeAuth();
    const { handler } = handlerFor(db, auth);
    assert.deepEqual(await handler({}, context()), { ok: true, deleted: true });
    assert.deepEqual(await handler({}, context()), { ok: true, deleted: true });
    assert.deepEqual(auth.deleteCalls, ['uid-a', 'uid-a']);
    otherUserPaths.forEach((documentPath) => assert.equal(db.rows.has(documentPath), true));
    sharedPaths.forEach((documentPath) => assert.equal(db.rows.has(documentPath), true));
  });

  await test('definite Auth deletion success never invokes rollback', async () => {
    const db = new FakeDb(seed());
    const { auth, logger, handler } = handlerFor(db);
    await handler({}, context());
    assert.equal(auth.users.has('uid-a'), false);
    assert.equal(db.restoreSetsApplied, 0);
    assert.equal(logger.warnings.length, 0);
    assert.equal(logger.errors.length, 0);
  });

  await test('trusted identity conflicts fail before destructive cleanup', async () => {
    const seeded = seed();
    seeded['employees/conflict'] = { authUid: 'uid-b', employeeId: '1306', employeeIdNormalized: 'conflict' };
    const db = new FakeDb(seeded);
    const before = db.snapshot();
    const { auth, handler } = handlerFor(db);
    await expectReject(handler({}, context()), 'failed-precondition');
    assertExactRollback(db, before);
    assert.equal(auth.deleteCalls.length, 0);
  });
}

function read(relativePath: string) {
  return fs.readFileSync(path.join(process.cwd(), relativePath), 'utf8');
}

async function runSourceBoundaryTests() {
  await test('administrative delete remains separate and Owner-protected', () => {
    const functionsIndex = read('functions/index.js');
    assert(functionsIndex.includes("exports.deleteMyAccount = functions.https.onCall(createSelfDeleteAccountHandler"));
    assert(functionsIndex.includes("exports.deleteEmployeeAccount = functions.https.onCall"));
    const adminDelete = functionsIndex.slice(functionsIndex.indexOf('exports.deleteEmployeeAccount'), functionsIndex.indexOf('exports.deleteMyAccount'));
    assert(adminDelete.includes('await assertOwner(context, payload)'));
    assert(adminDelete.includes('payload.employeeId'));
    assert(adminDelete.includes('claimEmployeeAuthUidBinding'));
    const selfDelete = read('functions/selfDeleteAccount.js');
    assert(selfDelete.includes('await claimEmployeeAuthUidBinding({'));
  });

  await test('My Profile confirmations loading state and Login reset remain unchanged', () => {
    const profile = read('app/ProfileGroupDetailScreen.tsx');
    ['Employee ID', 'Line Manager', 'App Version', 'Account', 'Delete Account'].forEach((label) => assert(profile.includes(label)));
    assert(profile.includes('testID="my-profile-delete-account"'));
    assert(profile.includes('Delete Account?'));
    assert(profile.includes('Permanently Delete Account?'));
    assert(profile.includes("style: 'destructive'"));
    assert(profile.includes('accountDeletionInFlightRef.current'));
    assert(profile.includes('Deleting Account...'));
    assert(profile.includes("navigation.reset({ index: 0, routes: [{ name: 'Login' }] })"));
    const firstConfirmation = profile.slice(profile.indexOf('function beginAccountDeletion()'), profile.indexOf('async function submitAccountDeletion()'));
    assert(!firstConfirmation.includes('requestPermanentAccountDeletion'));
    assert(firstConfirmation.includes('confirmPermanentAccountDeletion'));
  });

  await test('client sends no identity and preserves interrupted-response verification', () => {
    const service = read('app/accountDeletionService.ts');
    assert(service.includes("httpsCallable(cloudFunctions, ACCOUNT_DELETION_FUNCTION)"));
    assert(service.includes('callable({})'));
    assert(!service.includes('callable({ uid'));
    assert(!service.includes('callable({ employeeId'));
    assert(service.includes('await currentUser.reload()'));
    assert(service.includes("reloadCode.includes('user-not-found')"));
    assert(service.includes("reloadCode.includes('user-disabled')"));
  });

  await test('client local cleanup and signed-out session behavior remain unchanged', () => {
    const service = read('app/accountDeletionService.ts');
    const session = read('app/session/AppSessionContext.tsx');
    assert(service.includes('clearDeletedAccountLocalData'));
    assert(service.includes('AsyncStorage.multiRemove'));
    assert(session.includes('completeAccountDeletionLocally'));
    assert(session.includes('clearDeletedAccountLocalData'));
    assert(session.includes("setSessionUser(null, 'signed_out')"));
  });

  await test('self-delete scope excludes shared schedule and operational collections', () => {
    const backend = read('functions/selfDeleteAccount.js');
    assert(backend.includes('context?.auth?.uid'));
    assert(!backend.includes('_data.uid'));
    assert(!backend.includes('_data.employeeId'));
    [
      'employeeRosters', 'rosterDailyCoverage', 'rosterUploads', 'swapAvailabilityIndex', 'onCallDaily',
      'scheduleVersions', 'requests', 'bookings', 'swaps', 'personnelFiles', 'orienteeDirectory',
    ].forEach((collectionName) => assert(!backend.includes(`collection('${collectionName}')`)));
  });
}

async function main() {
  await runBackendTests();
  await runSourceBoundaryTests();
  console.log(`\nApple account deletion rollback smoke: ${passed}/${passed} cases passed.`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
