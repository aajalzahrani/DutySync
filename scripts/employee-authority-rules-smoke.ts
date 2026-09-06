import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { deleteApp, initializeApp } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signOut } from 'firebase/auth';
import {
  connectFirestoreEmulator,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  runTransaction,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';

const requireFromScript = createRequire(__filename);
const admin = requireFromScript(path.resolve(__dirname, '..', 'functions', 'node_modules', 'firebase-admin'));
const projectId = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || 'demo-dutysync-p0a';
const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
if (!firestoreHost || !authHost || !projectId.startsWith('demo-')) {
  throw new Error('This smoke test requires local Auth/Firestore emulators and a demo-* project ID.');
}

const [firestoreHostname, firestorePortText] = firestoreHost.split(':');
const [authHostname, authPortText] = authHost.split(':');
const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
let assertions = 0;

async function allowed(operation: Promise<unknown>, message: string) {
  await operation;
  assertions += 1;
  console.log(`PASS ${message}`);
}

async function denied(operation: Promise<unknown>, message: string) {
  try {
    await operation;
    assert.fail(message);
  } catch (error: any) {
    assert.match(String(error?.code || error?.message || error), /permission-denied|PERMISSION_DENIED/i, message);
    assertions += 1;
    console.log(`PASS ${message}`);
  }
}

async function main() {
  const adminApp = admin.initializeApp({ projectId }, `p0a-admin-${suffix}`);
  const adminDb = admin.firestore(adminApp);
  const clientApp = initializeApp({ apiKey: 'demo-key', authDomain: `${projectId}.firebaseapp.com`, projectId }, `p0a-client-${suffix}`);
  const clientAuth = getAuth(clientApp);
  connectAuthEmulator(clientAuth, `http://${authHostname}:${Number(authPortText)}`, { disableWarnings: true });
  const clientDb = getFirestore(clientApp);
  connectFirestoreEmulator(clientDb, firestoreHostname, Number(firestorePortText));

  const ownRef = doc(clientDb, 'employees', 'employee-own');
  const otherRef = doc(clientDb, 'employees', 'employee-other');
  try {
    const credential = await createUserWithEmailAndPassword(clientAuth, `p0a-${suffix}@example.test`, 'RulesSmoke123!');
    await Promise.all([
      adminDb.collection('employees').doc('employee-own').set({
        authUid: credential.user.uid,
        employeeId: '1001',
        employeeIdNormalized: '1001',
        role: 'employee',
        isActive: true,
        accessApproved: true,
        manuallyDisabled: false,
        effectiveAccessStartDate: null,
        effectiveAccessEndDate: null,
        lineManagerEmployeeId: '0007',
        manualOverrides: {},
      }),
      adminDb.collection('employees').doc('employee-other').set({
        authUid: `other-${suffix}`,
        employeeId: '2002',
        employeeIdNormalized: '2002',
        role: 'employee',
        isActive: true,
      }),
      adminDb.collection('employeeAccessPrincipals').doc(credential.user.uid).set({ uid: credential.user.uid, role: 'employee' }),
      adminDb.collection('employeeAccessScopes').doc('1001').set({ employeeId: '1001', managedEmployeeIds: [] }),
      adminDb.collection('employeeAuthUidBindings').doc(credential.user.uid).set({ uid: credential.user.uid, employeeDocumentId: 'employee-own', employeeId: '1001' }),
      adminDb.collection('shiftEventOperationalLocks').doc('lock').set({ employeeIdNormalized: '1001' }),
    ]);

    await allowed(getDoc(ownRef), 'employee read required for session remains allowed');
    await allowed(getDoc(otherRef), 'temporary cross-employee directory read remains allowed');

    await denied(updateDoc(ownRef, { role: 'owner' }), 'normal employee cannot change own role to owner');
    await denied(updateDoc(ownRef, { role: 'supervisor' }), 'normal employee cannot change own role to supervisor');
    await denied(updateDoc(ownRef, { authUid: `attacker-${suffix}` }), 'normal employee cannot change authUid');
    await denied(updateDoc(ownRef, { accessApproved: false }), 'normal employee cannot change accessApproved');
    await denied(updateDoc(ownRef, { effectiveAccessEndDate: '2099-12-31' }), 'normal employee cannot change access dates');
    await denied(updateDoc(ownRef, { employeeIdNormalized: '9999' }), 'normal employee cannot change identity');
    await denied(updateDoc(ownRef, { lineManagerEmployeeId: '9999' }), 'normal employee cannot change line-manager scope');
    const protectedFieldCases: Array<[string, unknown, string]> = [
      ['permissions', { manageEmployees: true }, 'legacy permissions'],
      ['owner', true, 'legacy Owner flag'],
      ['operation', true, 'legacy Operation flag'],
      ['line_manager', true, 'legacy Line Manager flag'],
      ['supervisor', true, 'legacy Supervisor flag'],
      ['employeeId', '9999', 'employee ID'],
      ['employeeIdExact', '009999', 'exact employee ID'],
      ['employeeIdRaw', '009999', 'raw employee ID'],
      ['email', 'forged@example.test', 'identity email'],
      ['isActive', false, 'active status'],
      ['manuallyDisabled', true, 'manual disable status'],
      ['staffActive', false, 'staff active status'],
      ['staffSourceActive', false, 'staff source status'],
      ['orienteeSourceActive', true, 'orientee source status'],
      ['effectivePersonType', 'orientee', 'effective person type'],
      ['effectiveAccessActive', false, 'effective access status'],
      ['identitySyncVersion', 999, 'identity sync version'],
      ['manualOverrides', { email: 'forged@example.test' }, 'manual overrides'],
      ['staffProfile', { email: 'forged@example.test' }, 'staff source profile'],
      ['orienteeProfileSummary', { startDate: '2099-01-01' }, 'orientee source profile'],
      ['lineManagerId', '9999', 'line manager ID'],
      ['lineManager', '9999', 'legacy line manager ID'],
      ['accountStatus', 'activated', 'account status'],
    ];
    for (const [field, value, label] of protectedFieldCases) {
      await denied(updateDoc(ownRef, { [field]: value }), `normal employee cannot change ${label}`);
    }
    await denied(updateDoc(otherRef, { role: 'owner' }), 'normal employee cannot change another employee authority');
    await denied(setDoc(doc(clientDb, 'employees', 'forged-owner'), { authUid: credential.user.uid, role: 'owner' }), 'normal employee cannot create owner employee document');
    await denied(deleteDoc(ownRef), 'normal employee cannot delete authority employee document');
    await denied(setDoc(ownRef, { policyAcceptedVersion: 'x' }), 'setDoc replacement cannot remove protected identity fields');
    await denied(setDoc(ownRef, { role: 'owner' }, { merge: true }), 'setDoc merge cannot bypass role protection');
    await denied(updateDoc(ownRef, { 'manualOverrides.fullName': 'Forged' }), 'nested update cannot bypass authority protection');

    const deniedBatch = writeBatch(clientDb);
    deniedBatch.update(ownRef, { role: 'owner' });
    await denied(deniedBatch.commit(), 'batch authority write is denied');
    await denied(runTransaction(clientDb, async (transaction) => {
      transaction.update(ownRef, { authUid: `transaction-${suffix}` });
    }), 'transaction authority write is denied');

    await allowed(updateDoc(ownRef, { policyAcceptedVersion: 'v1' }), 'own policy version update remains allowed');
    await allowed(updateDoc(ownRef, { privacyAcceptedVersion: 'v1', policyAcceptedAt: new Date() }), 'own privacy acceptance update remains allowed');
    await allowed(updateDoc(ownRef, { mustChangePassword: false, passwordChangedAt: new Date() }), 'own password workflow update remains allowed');
    await allowed(updateDoc(ownRef, { leaveBalances: { annual: { total: 21 } } }), 'own leave balance compatibility update remains allowed');
    await denied(updateDoc(otherRef, { policyAcceptedVersion: 'v1' }), 'self-service fields cannot be written to another employee');

    await allowed(getDoc(doc(clientDb, 'employeeAccessPrincipals', credential.user.uid)), 'access-principal reads remain compatible');
    await denied(setDoc(doc(clientDb, 'employeeAccessPrincipals', credential.user.uid), { role: 'owner' }, { merge: true }), 'access-principal client writes are denied');
    await allowed(getDoc(doc(clientDb, 'employeeAccessScopes', '1001')), 'access-scope reads remain compatible');
    await denied(setDoc(doc(clientDb, 'employeeAccessScopes', '1001'), { managedEmployeeIds: ['9999'] }, { merge: true }), 'access-scope client writes are denied');
    await denied(getDoc(doc(clientDb, 'employeeAuthUidBindings', credential.user.uid)), 'UID binding registry client reads are denied');
    await denied(getDocs(collection(clientDb, 'employeeAuthUidBindings')), 'UID binding registry client queries are denied');
    await denied(setDoc(doc(clientDb, 'employeeAuthUidBindings', 'forged'), { employeeDocumentId: 'employee-own', employeeId: '1001' }), 'UID binding registry client creates are denied');
    await denied(updateDoc(doc(clientDb, 'employeeAuthUidBindings', credential.user.uid), { employeeDocumentId: 'employee-other' }), 'UID binding registry client updates are denied');
    await denied(deleteDoc(doc(clientDb, 'employeeAuthUidBindings', credential.user.uid)), 'UID binding registry client deletes are denied');
    await allowed(getDoc(doc(clientDb, 'shiftEventOperationalLocks', 'lock')), 'operational-lock reads remain compatible');
    await denied(setDoc(doc(clientDb, 'shiftEventOperationalLocks', 'forged'), { code: 'DS' }), 'operational-lock client writes are denied');

    await signOut(clientAuth);
    await denied(getDoc(ownRef), 'signed-out employee reads remain denied');
  } finally {
    await Promise.all([deleteApp(clientApp), adminApp.delete()]);
  }
  console.log(`P0-A employee authority rules smoke passed: ${assertions} assertions.`);
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
