import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const { createSelfDeleteAccountHandler } = require('../functions/selfDeleteAccount');

type Row = Record<string, any>;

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
    const prefix = `${this.name}/`;
    const docs = Array.from(this.db.rows.entries())
      .filter(([documentPath]) => documentPath.startsWith(prefix) && !documentPath.slice(prefix.length).includes('/'))
      .filter(([, row]) => this.filters.every((filter) => row?.[filter.field] === filter.value))
      .slice(0, this.maximum)
      .map(([documentPath, row]) => new FakeDoc(this.db, documentPath, row));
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
    this.operations.forEach((operation) => {
      if (operation.kind === 'delete') this.db.rows.delete(operation.ref.path);
      else this.db.rows.set(operation.ref.path, structuredClone(operation.data || {}));
    });
  }
}

class FakeDb {
  rows = new Map<string, Row>();
  constructor(seed: Record<string, Row>) {
    Object.entries(seed).forEach(([documentPath, row]) => this.rows.set(documentPath, structuredClone(row)));
  }
  collection(name: string) { return new FakeCollection(this, name); }
  batch() { return new FakeBatch(this); }
  bulkWriter() {
    const batch = new FakeBatch(this);
    return {
      delete: (ref: FakeRef) => { batch.delete(ref); },
      set: (ref: FakeRef, data: Row) => { batch.set(ref, data); },
      close: async () => batch.commit(),
    };
  }
  async getAll(...refs: FakeRef[]) {
    return refs.map((ref) => new FakeDoc(this, ref.path, this.rows.get(ref.path)));
  }
}

class FakeHttpsError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

const fakeFunctions = { https: { HttpsError: FakeHttpsError } };

function seed() {
  return {
    'employees/001306': { authUid: 'uid-a', employeeId: '1306', employeeIdNormalized: '1306', employeeIdRaw: '001306', email: 'a@example.test' },
    'employees/9999': { authUid: 'uid-b', employeeId: '9999', employeeIdNormalized: '9999', email: 'b@example.test' },
    'notificationDevices/device-a': { authUid: 'uid-a', employeeId: '1306', expoPushToken: 'ExponentPushToken[a]' },
    'notificationDevices/device-b': { authUid: 'uid-b', employeeId: '9999', expoPushToken: 'ExponentPushToken[b]' },
    'notificationDevices/device-cross-link': { authUid: 'uid-b', employeeId: '1306', expoPushToken: 'ExponentPushToken[cross]' },
    'notifications/notice-a': { recipientEmployeeId: '1306', body: 'A' },
    'notifications/notice-b': { recipientEmployeeId: '9999', body: 'B' },
    'notificationSummaries/1306': { unreadCount: 1 },
    'notificationSummaries/9999': { unreadCount: 1 },
    'pushDeliveryReceipts/receipt-a': { recipientEmployeeId: '1306', tokenHash: 'hash-a' },
    'pushDeliveryReceipts/receipt-b': { recipientEmployeeId: '9999', tokenHash: 'hash-b' },
    'employeeRosters/1306_2026-07-18_CC': { employeeIdNormalized: '1306', code: 'D1' },
    'rosterDailyCoverage/2026-07-18_CC': { total: 37 },
    'scheduleVersions/version-1': { status: 'published' },
    'requests/request-a': { employeeId: '1306', status: 'Approved' },
    'bookings/booking-a': { employeeId: '1306', status: 'Approved' },
    'swaps/swap-a': { fromUserId: '1306', toUserId: '9999', status: 'approved' },
    'personnelFiles/1306': { employeeIdNormalized: '1306', certificateCount: 2 },
    'orienteeDirectory/1306': { orienteeIdNormalized: '1306', displayName: 'Organization directory record' },
  };
}

async function expectReject(promise: Promise<any>, code: string) {
  await assert.rejects(promise, (error: any) => error?.code === code);
}

async function runBackendTests() {
  const unauthDb = new FakeDb(seed());
  const unauthHandler = createSelfDeleteAccountHandler({
    db: unauthDb,
    auth: { deleteUser: async () => assert.fail('Unauthenticated caller reached Auth deletion.') },
    functions: fakeFunctions,
  });
  await expectReject(unauthHandler({}, {}), 'unauthenticated');

  const db = new FakeDb(seed());
  const deletedUids: string[] = [];
  const handler = createSelfDeleteAccountHandler({
    db,
    auth: { deleteUser: async (uid: string) => { deletedUids.push(uid); } },
    functions: fakeFunctions,
  });
  const response = await handler(
    { uid: 'uid-b', employeeId: '9999', data: { uid: 'uid-b', employeeId: '9999' } },
    { auth: { uid: 'uid-a', token: { email: 'a@example.test', role: 'employee' } } },
  );

  assert.deepEqual(response, { ok: true, deleted: true });
  assert.deepEqual(deletedUids, ['uid-a'], 'Auth deletion must use context.auth.uid only.');
  ['employees/001306', 'notificationDevices/device-a', 'notifications/notice-a', 'notificationSummaries/1306', 'pushDeliveryReceipts/receipt-a']
    .forEach((documentPath) => assert.equal(db.rows.has(documentPath), false, `${documentPath} should be deleted.`));
  ['employees/9999', 'notificationDevices/device-b', 'notificationDevices/device-cross-link', 'notifications/notice-b', 'notificationSummaries/9999', 'pushDeliveryReceipts/receipt-b']
    .forEach((documentPath) => assert.equal(db.rows.has(documentPath), true, `${documentPath} belongs to another user.`));
  [
    'employeeRosters/1306_2026-07-18_CC',
    'rosterDailyCoverage/2026-07-18_CC',
    'scheduleVersions/version-1',
    'requests/request-a',
    'bookings/booking-a',
    'swaps/swap-a',
    'personnelFiles/1306',
    'orienteeDirectory/1306',
  ].forEach((documentPath) => assert.equal(db.rows.has(documentPath), true, `${documentPath} is organization-owned and must remain.`));

  const rollbackDb = new FakeDb(seed());
  const rollbackHandler = createSelfDeleteAccountHandler({
    db: rollbackDb,
    auth: { deleteUser: async () => { const error: any = new Error('temporary failure'); error.code = 'auth/internal-error'; throw error; } },
    functions: fakeFunctions,
  });
  await expectReject(rollbackHandler({}, { auth: { uid: 'uid-a', token: { email: 'a@example.test' } } }), 'unavailable');
  ['employees/001306', 'notificationDevices/device-a', 'notifications/notice-a', 'notificationSummaries/1306', 'pushDeliveryReceipts/receipt-a']
    .forEach((documentPath) => assert.equal(rollbackDb.rows.has(documentPath), true, `${documentPath} should be restored when Auth deletion fails.`));

  const cleanupFailureDb = new FakeDb(seed());
  cleanupFailureDb.bulkWriter = () => ({
    delete: () => undefined,
    set: () => undefined,
    close: async () => { throw new Error('cleanup failed'); },
  });
  let authDeleteCalled = false;
  const cleanupFailureHandler = createSelfDeleteAccountHandler({
    db: cleanupFailureDb,
    auth: { deleteUser: async () => { authDeleteCalled = true; } },
    functions: fakeFunctions,
  });
  await expectReject(cleanupFailureHandler({}, { auth: { uid: 'uid-a', token: { email: 'a@example.test' } } }), 'unavailable');
  assert.equal(authDeleteCalled, false, 'Auth must remain active when private-data cleanup fails.');
  assert.equal(cleanupFailureDb.rows.has('employees/001306'), true, 'Account access must remain when cleanup fails.');
}

function read(relativePath: string) {
  return fs.readFileSync(path.join(process.cwd(), relativePath), 'utf8');
}

function runSourceBoundaryTests() {
  const profile = read('app/ProfileGroupDetailScreen.tsx');
  const service = read('app/accountDeletionService.ts');
  const session = read('app/session/AppSessionContext.tsx');
  const functionsIndex = read('functions/index.js');
  const backend = read('functions/selfDeleteAccount.js');

  ['Employee ID', 'Line Manager', 'App Version', 'Account', 'Delete Account'].forEach((label) => assert(profile.includes(label), `${label} must remain on My Profile.`));
  assert(profile.includes('testID="my-profile-delete-account"'));
  assert(profile.includes('Delete Account?'));
  assert(profile.includes('Permanently Delete Account?'));
  assert(profile.includes("style: 'destructive'"));
  assert(profile.includes('accountDeletionInFlightRef.current'));
  assert(profile.includes("navigation.reset({ index: 0, routes: [{ name: 'Login' }] })"));
  assert(profile.includes('<ScrollView'));
  assert(profile.includes("edges={['top', 'bottom']}"));
  assert(profile.includes('minWidth: 0'), 'Long profile content must be allowed to shrink/wrap.');

  const firstConfirmation = profile.slice(profile.indexOf('function beginAccountDeletion()'), profile.indexOf('async function submitAccountDeletion()'));
  assert(!firstConfirmation.includes('requestPermanentAccountDeletion'), 'The first confirmation must not delete.');
  assert(firstConfirmation.includes('confirmPermanentAccountDeletion'));

  assert(service.includes("httpsCallable(cloudFunctions, ACCOUNT_DELETION_FUNCTION)"));
  assert(service.includes('callable({})'), 'The client callable must send no identity fields.');
  assert(!service.includes('callable({ uid'));
  assert(!service.includes('callable({ employeeId'));
  assert(session.includes('completeAccountDeletionLocally'));
  assert(session.includes('clearDeletedAccountLocalData'));
  assert(session.includes("setSessionUser(null, 'signed_out')"));

  assert(functionsIndex.includes("exports.deleteMyAccount = functions.https.onCall(createSelfDeleteAccountHandler"));
  assert(functionsIndex.includes("exports.deleteEmployeeAccount = functions.https.onCall"));
  const adminDelete = functionsIndex.slice(functionsIndex.indexOf('exports.deleteEmployeeAccount'), functionsIndex.indexOf('exports.deleteMyAccount'));
  assert(adminDelete.includes('await assertOwner(context, payload)'));
  assert(adminDelete.includes("payload.employeeId"));
  assert(backend.includes('context?.auth?.uid'));
  assert(!backend.includes('_data.uid'));
  assert(!backend.includes('_data.employeeId'));
  assert(!backend.includes("collection('employeeRosters')"));
  assert(!backend.includes("collection('rosterDailyCoverage')"));
  assert(!backend.includes("collection('scheduleVersions')"));

  ['OperationsDashboardScreen', 'LoadStatsScreen', 'OnDutySupervisorsCard', 'DashboardContext']
    .forEach((name) => assert(!profile.includes(name) && !service.includes(name) && !backend.includes(name), `${name} must remain outside account deletion.`));
}

async function main() {
  await runBackendTests();
  runSourceBoundaryTests();
  console.log('Apple account deletion smoke: 30 checks passed.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
