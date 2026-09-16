import assert from 'node:assert/strict';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const requireFromScript = createRequire(__filename);
const projectRoot = path.resolve(__dirname, '..');
const admin = requireFromScript(path.join(projectRoot, 'functions', 'node_modules', 'firebase-admin'));
const { canonicalEmployeeId } = requireFromScript(path.join(projectRoot, 'functions', 'employeeIdentity'));
const {
  EMPLOYEE_AUTH_UID_BINDINGS_COLLECTION,
  claimEmployeeAuthUidBinding,
} = requireFromScript(path.join(projectRoot, 'functions', 'employeeAuthUidBinding'));
const ownerRepair = requireFromScript(path.join(projectRoot, 'scripts', 'repair-primary-owner-auth-uid-binding'));

const projectId = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || 'demo-dutysync-p0a';
if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST || !projectId.startsWith('demo-')) {
  throw new Error('This smoke test requires local Auth/Firestore emulators and a demo-* project ID.');
}

const app = admin.initializeApp({ projectId }, `uid-binding-smoke-${Date.now()}`);
const db = admin.firestore(app);
const auth = admin.auth(app);
const functionsIndex = requireFromScript(path.join(projectRoot, 'functions', 'index'));
let assertions = 0;

function pass(condition: unknown, message: string) {
  assert.ok(condition, message);
  assertions += 1;
  console.log(`PASS ${message}`);
}

async function rejectsCode(operation: Promise<unknown>, codePattern: RegExp, message: string) {
  await assert.rejects(operation, (error: any) => codePattern.test(String(error?.code || error?.message || error)), message);
  assertions += 1;
  console.log(`PASS ${message}`);
}

function employeeData(employeeId: string, overrides: Record<string, unknown> = {}) {
  return {
    employeeId,
    employeeIdNormalized: employeeId,
    fullName: `Fixture ${employeeId}`,
    email: `${employeeId.toLowerCase()}@example.test`,
    role: 'employee',
    isActive: true,
    accessApproved: true,
    manuallyDisabled: false,
    accountStatus: 'not_activated',
    ...overrides,
  };
}

async function clearCollection(name: string) {
  const snapshot = await db.collection(name).get();
  if (snapshot.empty) return;
  const batch = db.batch();
  snapshot.docs.forEach((document: any) => batch.delete(document.ref));
  await batch.commit();
}

async function clearAuth() {
  let pageToken: string | undefined;
  do {
    const page = await auth.listUsers(1000, pageToken);
    if (page.users.length) await auth.deleteUsers(page.users.map((user: any) => user.uid));
    pageToken = page.pageToken;
  } while (pageToken);
}

async function resetState() {
  await Promise.all([
    clearCollection('employeeAccessPrincipals'),
    clearCollection('employeeAccessScopes'),
    clearCollection(EMPLOYEE_AUTH_UID_BINDINGS_COLLECTION),
    clearCollection('employees'),
  ]);
  await clearAuth();
}

function claim(uid: string, employeeDocumentId: string, validateEmployee?: (value: any) => void) {
  return claimEmployeeAuthUidBinding({
    db,
    admin,
    uid,
    employeeDocumentId,
    canonicalEmployeeId,
    validateEmployee,
  });
}

async function assertOneOwner(uid: string, candidates: string[]) {
  const [registry, matches, ...employees] = await Promise.all([
    db.collection(EMPLOYEE_AUTH_UID_BINDINGS_COLLECTION).doc(uid).get(),
    db.collection('employees').where('authUid', '==', uid).limit(3).get(),
    ...candidates.map((id) => db.collection('employees').doc(id).get()),
  ]);
  pass(registry.exists, 'race registry exists');
  pass(matches.size === 1, 'race leaves exactly one employee UID match');
  const registryOwner = registry.data()?.employeeDocumentId;
  pass(candidates.includes(registryOwner), 'race registry owner is one candidate');
  pass(matches.docs[0].id === registryOwner, 'registry and employee binding agree');
  pass(employees.filter((snapshot: any) => snapshot.data()?.authUid === uid).length === 1, 'exactly one candidate stores the UID');
}

async function runFiftyClaimRaces() {
  for (let index = 0; index < 50; index += 1) {
    const uid = `uid-race-${index}`;
    const first = `A${index}`;
    const second = `B${index}`;
    await Promise.all([
      db.collection('employees').doc(first).set(employeeData(first)),
      db.collection('employees').doc(second).set(employeeData(second)),
    ]);
    const results = await Promise.allSettled([claim(uid, first), claim(uid, second)]);
    pass(results.filter((result) => result.status === 'fulfilled').length === 1, `race ${index + 1}/50 has exactly one successful claimant`);
    pass(results.filter((result) => result.status === 'rejected').length === 1, `race ${index + 1}/50 rejects the competing claimant`);
    await assertOneOwner(uid, [first, second]);
  }
}

async function runNegativeMatrix() {
  await resetState();
  await Promise.all([
    db.collection('employees').doc('1001').set(employeeData('1001')),
    db.collection('employees').doc('1002').set(employeeData('1002')),
  ]);
  await claim('uid-negative', '1001');
  await rejectsCode(claim('uid-negative', '1002'), /already-exists/, 'registry owned by another employee is denied');

  await db.collection('employees').doc('1002').set({ authUid: 'uid-other' }, { merge: true });
  await rejectsCode(claim('uid-new', '1002'), /failed-precondition/, 'employee with another UID is denied');

  await db.collection(EMPLOYEE_AUTH_UID_BINDINGS_COLLECTION).doc('uid-legacy').delete();
  await db.collection('employees').doc('legacy-owner').set(employeeData('L1', { authUid: 'uid-legacy' }));
  await db.collection('employees').doc('legacy-target').set(employeeData('L2'));
  await rejectsCode(claim('uid-legacy', 'legacy-target'), /already-exists/, 'legacy UID owned by another employee is denied');

  await db.collection('employees').doc('legacy-owner-2').set(employeeData('L3', { authUid: 'uid-legacy' }));
  await rejectsCode(claim('uid-legacy', 'legacy-owner'), /already-exists/, 'duplicate legacy UID rows are denied');

  await db.collection('employees').doc('legacy-only').set(employeeData('LEGACY', { authUid: 'uid-adopt' }));
  const adopted = await claim('uid-adopt', 'legacy-only');
  pass(adopted.status === 'adopted', 'unique legacy employee binding is adopted atomically');

  await db.collection('employees').doc('001306').set(employeeData('1306', {
    employeeIdRaw: '001306',
    authUid: 'uid-leading-zero',
  }));
  const leadingZeroAdoption = await claim('uid-leading-zero', '001306');
  pass(leadingZeroAdoption.employeeDocumentId === '001306' && leadingZeroAdoption.employeeId === '1306', 'legacy raw document ID preserves canonical employee identity');

  await rejectsCode(claim('uid-missing', 'missing'), /not-found/, 'missing employee is denied');

  await db.collection('employees').doc('same').set(employeeData('SAME'));
  const sameResults = await Promise.allSettled([claim('uid-same', 'same'), claim('uid-same', 'same')]);
  pass(sameResults.every((result) => result.status === 'fulfilled'), 'same UID and same employee claims are idempotent');

  await db.collection('employees').doc('deleted-owner').set(employeeData('DEL'));
  await claim('uid-reserved', 'deleted-owner');
  await db.collection('employees').doc('deleted-owner').delete();
  await db.collection('employees').doc('replacement').set(employeeData('NEW'));
  await rejectsCode(claim('uid-reserved', 'replacement'), /already-exists/, 'deleted-account UID remains permanently reserved');
}

async function invokeCallable(callable: any, payload: Record<string, unknown>, context: Record<string, unknown> = {}) {
  if (typeof callable?.run !== 'function') throw new Error('Callable test hook is unavailable.');
  return callable.run(payload, context);
}

async function seedManagementOwner(uid: string) {
  await db.collection('employees').doc('7000').set(employeeData('7000', {
    authUid: uid,
    role: 'owner',
    accountStatus: 'activated',
  }));
  await claim(uid, '7000');
}

async function runWriterMatrix() {
  await resetState();
  const ownerUid = 'uid-management-owner';
  await auth.createUser({ uid: ownerUid, email: 'manager@example.test', password: 'Manager123!', disabled: false });
  await seedManagementOwner(ownerUid);

  const activationUid = 'uid-shared-activation';
  const sharedEmail = 'shared-activation@example.test';
  await auth.createUser({ uid: activationUid, email: sharedEmail, password: 'Original123!', disabled: false });
  await Promise.all([
    db.collection('employees').doc('8001').set(employeeData('8001', { email: sharedEmail })),
    db.collection('employees').doc('8002').set(employeeData('8002', { email: sharedEmail })),
  ]);
  const activationRace = await Promise.allSettled([
    invokeCallable(functionsIndex.activateEmployeeAccount, { employeeId: '8001', email: sharedEmail, password: 'Changed123!' }),
    invokeCallable(functionsIndex.activateEmployeeAccount, { employeeId: '8002', email: sharedEmail, password: 'Changed123!' }),
  ]);
  pass(activationRace.filter((result) => result.status === 'fulfilled').length === 1, 'activation vs activation permits exactly one employee');
  await assertOneOwner(activationUid, ['8001', '8002']);

  const resetUid = 'uid-shared-reset';
  const resetEmail = 'shared-reset@example.test';
  await auth.createUser({ uid: resetUid, email: resetEmail, password: 'Original123!', disabled: false });
  await Promise.all([
    db.collection('employees').doc('8101').set(employeeData('8101', { email: resetEmail })),
    db.collection('employees').doc('8102').set(employeeData('8102', { email: resetEmail })),
  ]);
  const repairVsReset = await Promise.allSettled([
    claim(resetUid, '8101'),
    invokeCallable(functionsIndex.resetEmployeeTemporaryPassword, {
      employeeIdOrEmail: '8102',
      temporaryPassword: 'Reset123!',
    }, { auth: { uid: ownerUid, token: { email: 'manager@example.test' } } }),
  ]);
  pass(repairVsReset.filter((result) => result.status === 'fulfilled').length === 1, 'repair vs reset permits exactly one employee');
  await assertOneOwner(resetUid, ['8101', '8102']);

  const mixedUid = 'uid-reset-activation';
  const mixedEmail = 'mixed@example.test';
  await auth.createUser({ uid: mixedUid, email: mixedEmail, password: 'Original123!', disabled: false });
  await Promise.all([
    db.collection('employees').doc('8201').set(employeeData('8201', { email: mixedEmail })),
    db.collection('employees').doc('8202').set(employeeData('8202', { email: mixedEmail })),
  ]);
  const resetVsActivation = await Promise.allSettled([
    invokeCallable(functionsIndex.resetEmployeeTemporaryPassword, {
      employeeIdOrEmail: '8201',
      temporaryPassword: 'Reset123!',
    }, { auth: { uid: ownerUid, token: { email: 'manager@example.test' } } }),
    invokeCallable(functionsIndex.activateEmployeeAccount, { employeeId: '8202', email: mixedEmail, password: 'Changed123!' }),
  ]);
  pass(resetVsActivation.filter((result) => result.status === 'fulfilled').length === 1, 'reset vs activation permits exactly one employee');
  await assertOneOwner(mixedUid, ['8201', '8202']);

  const repairActivationUid = 'uid-repair-activation';
  const repairActivationEmail = 'repair-activation@example.test';
  await auth.createUser({ uid: repairActivationUid, email: repairActivationEmail, password: 'Original123!', disabled: false });
  await Promise.all([
    db.collection('employees').doc('8301').set(employeeData('8301', { email: repairActivationEmail })),
    db.collection('employees').doc('8302').set(employeeData('8302', { email: repairActivationEmail })),
  ]);
  const repairVsActivation = await Promise.allSettled([
    claim(repairActivationUid, '8301'),
    invokeCallable(functionsIndex.activateEmployeeAccount, { employeeId: '8302', email: repairActivationEmail, password: 'Changed123!' }),
  ]);
  pass(repairVsActivation.filter((result) => result.status === 'fulfilled').length === 1, 'repair vs activation permits exactly one employee');
  await assertOneOwner(repairActivationUid, ['8301', '8302']);

  await db.collection('employees').doc('8401').set(employeeData('8401', { email: 'manager@example.test' }));
  await rejectsCode(
    invokeCallable(functionsIndex.deleteEmployeeAccount, { employeeId: '8401' }, {
      auth: { uid: ownerUid, token: { email: 'manager@example.test' } },
    }),
    /already-exists/,
    'administrative delete cannot delete an Auth account reserved for another employee',
  );
  pass(Boolean(await auth.getUser(ownerUid)), 'failed administrative delete preserves the reserved Auth user');
  pass((await db.collection('employees').doc('8401').get()).exists, 'failed administrative delete preserves the target employee');

  const selfDeleteUid = 'uid-self-delete';
  await auth.createUser({ uid: selfDeleteUid, email: 'self-delete@example.test', password: 'Original123!', disabled: false });
  await db.collection('employees').doc('8501').set(employeeData('8501', {
    authUid: selfDeleteUid,
    email: 'self-delete@example.test',
    accountStatus: 'activated',
  }));
  await invokeCallable(functionsIndex.deleteMyAccount, {}, {
    auth: { uid: selfDeleteUid, token: { email: 'self-delete@example.test' } },
  });
  pass((await db.collection(EMPLOYEE_AUTH_UID_BINDINGS_COLLECTION).doc(selfDeleteUid).get()).exists, 'self-delete adopts and retains the UID reservation');
  pass(!(await db.collection('employees').doc('8501').get()).exists, 'self-delete removes the employee after reserving UID');
  await assert.rejects(auth.getUser(selfDeleteUid), /user-not-found|no user record/i);
  pass(true, 'self-delete removes Auth user without releasing UID reservation');

  const importSource = requireFromScript(path.join(projectRoot, 'functions', 'staffDirectorySync')).toString();
  const staffSourceText = require('node:fs').readFileSync(path.join(projectRoot, 'functions', 'staffDirectorySync.js'), 'utf8');
  pass(!/authUid\s*:/.test(staffSourceText), 'directory import payload has no direct authUid writer');
  pass(Boolean(importSource), 'directory import module remains loadable');
}

async function waitForDocument(collectionName: string, documentId: string, timeoutMs = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const snapshot = await db.collection(collectionName).doc(documentId).get();
    if (snapshot.exists) return snapshot;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Timed out waiting for ${collectionName}/${documentId}`);
}

function runOwnerRepair(args: string[]) {
  return spawnSync(process.execPath, [path.join(projectRoot, 'scripts', 'repair-primary-owner-auth-uid-binding.js'), ...args], {
    cwd: projectRoot,
    env: process.env,
    encoding: 'utf8',
  });
}

async function runOwnerRepairRehearsal() {
  await resetState();
  await auth.createUser({
    uid: ownerRepair.VERIFIED_UID,
    email: 'primary-owner@example.test',
    password: 'Owner123!',
    disabled: false,
  });
  await db.collection('employees').doc(ownerRepair.EMPLOYEE_DOCUMENT_ID).set(employeeData(ownerRepair.EMPLOYEE_ID, {
    email: 'primary-owner@example.test',
    role: 'owner',
  }));

  const dryRun = runOwnerRepair([]);
  pass(dryRun.status === 0 && dryRun.stdout.includes('"mode": "dry-run"'), 'Owner repair dry-run succeeds without writing');
  const before = await db.collection('employees').doc(ownerRepair.EMPLOYEE_DOCUMENT_ID).get();
  pass(!before.data()?.authUid, 'Owner repair dry-run leaves authUid missing');

  const apply = runOwnerRepair(['--apply']);
  pass(apply.status === 0, `Owner repair apply succeeds: ${apply.stderr}`);
  const [registry, employee, matches] = await Promise.all([
    db.collection(EMPLOYEE_AUTH_UID_BINDINGS_COLLECTION).doc(ownerRepair.VERIFIED_UID).get(),
    db.collection('employees').doc(ownerRepair.EMPLOYEE_DOCUMENT_ID).get(),
    db.collection('employees').where('authUid', '==', ownerRepair.VERIFIED_UID).limit(2).get(),
  ]);
  pass(registry.exists, 'Owner repair creates deterministic registry');
  pass(employee.data()?.authUid === ownerRepair.VERIFIED_UID, 'Owner repair binds verified UID');
  pass(matches.size === 1, 'Owner repair leaves one UID match');

  const principal = await waitForDocument('employeeAccessPrincipals', ownerRepair.VERIFIED_UID);
  const scope = await waitForDocument('employeeAccessScopes', ownerRepair.EMPLOYEE_ID);
  pass(principal.data()?.employeeDocumentId === ownerRepair.EMPLOYEE_DOCUMENT_ID, 'access-principal projection targets Owner');
  pass(principal.data()?.role === 'owner', 'access-principal projection preserves Owner role');
  pass(scope.data()?.employeeId === ownerRepair.EMPLOYEE_ID, 'access scope is created or refreshed');

  const secondApply = runOwnerRepair(['--apply']);
  pass(secondApply.status === 0 && secondApply.stdout.includes('already_bound'), 'Owner repair second run is idempotent');

  await invokeCallable(functionsIndex.mutateEmployeeDirectory, {
    action: 'upsert_records',
    records: [{ documentId: ownerRepair.EMPLOYEE_DOCUMENT_ID, create: false, fields: { fullName: 'Updated Fixture Owner' } }],
  }, { auth: { uid: ownerRepair.VERIFIED_UID } });
  const afterNameChange = await db.collection('employees').doc(ownerRepair.EMPLOYEE_DOCUMENT_ID).get();
  pass(afterNameChange.data()?.fullName === 'Updated Fixture Owner', 'name-only Employee Management mutation succeeds after binding');
  pass(afterNameChange.data()?.role === 'owner' && afterNameChange.data()?.authUid === ownerRepair.VERIFIED_UID, 'name-only mutation preserves protected Owner controls');

  await db.collection('employees').doc('99999').set(employeeData('99999', { email: 'primary-owner@example.test' }));
  await rejectsCode(
    invokeCallable(functionsIndex.activateEmployeeAccount, {
      employeeId: '99999',
      email: 'primary-owner@example.test',
      password: 'Duplicate123!',
    }),
    /already-exists/,
    'duplicate-email employee cannot claim Primary Owner UID',
  );
  const finalMatches = await db.collection('employees').where('authUid', '==', ownerRepair.VERIFIED_UID).limit(2).get();
  pass(finalMatches.size === 1 && finalMatches.docs[0].id === ownerRepair.EMPLOYEE_DOCUMENT_ID, 'Primary Owner UID remains uniquely bound');
}

async function runOwnerNegativeMatrix() {
  await resetState();
  await db.collection('employees').doc(ownerRepair.EMPLOYEE_DOCUMENT_ID).set(employeeData(ownerRepair.EMPLOYEE_ID, {
    email: 'owner-negative@example.test',
    role: 'owner',
  }));
  await assert.rejects(ownerRepair.inspectState(db, auth), /user-not-found|no user record/i);
  pass(true, 'Owner repair denies missing Auth user');

  await auth.createUser({ uid: ownerRepair.VERIFIED_UID, email: 'owner-negative@example.test', disabled: true });
  await assert.rejects(ownerRepair.inspectState(db, auth), /disabled/i);
  pass(true, 'Owner repair denies disabled Auth user');
  await auth.updateUser(ownerRepair.VERIFIED_UID, { disabled: false });

  for (const [patch, label] of [
    [{ isActive: false }, 'inactive Owner'],
    [{ manuallyDisabled: true }, 'manually disabled Owner'],
    [{ identitySyncVersion: 1, staffSourceActive: false, orienteeSourceActive: false, effectivePersonType: null }, 'expired Owner'],
    [{ role: 'employee' }, 'wrong role'],
  ] as Array<[Record<string, unknown>, string]>) {
    await db.collection('employees').doc(ownerRepair.EMPLOYEE_DOCUMENT_ID).set(employeeData(ownerRepair.EMPLOYEE_ID, {
      email: 'owner-negative@example.test', role: 'owner', ...patch,
    }));
    await assert.rejects(ownerRepair.inspectState(db, auth));
    pass(true, `Owner repair denies ${label}`);
  }

  await db.collection('employees').doc(ownerRepair.EMPLOYEE_DOCUMENT_ID).set(employeeData('99999', {
    email: 'owner-negative@example.test',
    role: 'owner',
  }));
  await assert.rejects(ownerRepair.inspectState(db, auth), /identity mismatch/i);
  pass(true, 'Owner repair denies wrong employee identity');
}

async function main() {
  const mode = process.env.P0A_UID_TEST_MODE || 'all';
  try {
    if (mode === 'all' || mode === 'core') {
      await resetState();
      await runFiftyClaimRaces();
      await runNegativeMatrix();
      await runWriterMatrix();
    }
    if (mode === 'writer') {
      await runNegativeMatrix();
      await runWriterMatrix();
    }
    if (mode === 'all' || mode === 'core' || mode === 'negative') await runOwnerNegativeMatrix();
    if (mode === 'all' || mode === 'projection') {
      await runOwnerRepairRehearsal();
    }
    console.log(`P0-A UID binding emulator smoke passed: ${assertions} assertions.`);
  } finally {
    await resetState();
    await app.delete();
  }
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
