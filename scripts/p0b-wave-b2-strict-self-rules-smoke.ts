import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { deleteApp, initializeApp } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signOut } from 'firebase/auth';
import {
  collection,
  connectFirestoreEmulator,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  limit,
  query,
  updateDoc,
  where,
} from 'firebase/firestore';

const requireFromScript = createRequire(__filename);
const admin = requireFromScript(path.resolve(__dirname, '..', 'functions', 'node_modules', 'firebase-admin'));
const projectId = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || 'demo-dutysync-p0b-waveb2-strict';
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
  const adminApp = admin.initializeApp({ projectId }, `p0b-b2-admin-${suffix}`);
  const adminDb = admin.firestore(adminApp);
  const clientApp = initializeApp({ apiKey: 'demo-key', authDomain: `${projectId}.firebaseapp.com`, projectId }, `p0b-b2-client-${suffix}`);
  const clientAuth = getAuth(clientApp);
  connectAuthEmulator(clientAuth, `http://${authHostname}:${Number(authPortText)}`, { disableWarnings: true });
  const clientDb = getFirestore(clientApp);
  connectFirestoreEmulator(clientDb, firestoreHostname, Number(firestorePortText));

  try {
    const credential = await createUserWithEmailAndPassword(clientAuth, `p0b-b2-${suffix}@example.test`, 'RulesSmoke123!');
    const uid = credential.user.uid;
    const otherUid = `other-${suffix}`;

    await Promise.all([
      adminDb.collection('employees').doc('employee-own').set({
        authUid: uid,
        employeeId: '1001',
        employeeIdNormalized: '1001',
        email: `p0b-b2-${suffix}@example.test`,
        role: 'employee',
        isActive: true,
        accessApproved: true,
        manuallyDisabled: false,
      }),
      adminDb.collection('employees').doc('employee-other').set({
        authUid: otherUid,
        employeeId: '2002',
        employeeIdNormalized: '2002',
        email: `other-${suffix}@example.test`,
        role: 'employee',
        isActive: true,
      }),
    ]);

    await allowed(getDoc(doc(clientDb, 'employees', 'employee-own')), 'strict preview allows own employee document get');

    const ownQuery = query(collection(clientDb, 'employees'), where('authUid', '==', uid), limit(2));
    const ownSnapshot = await getDocs(ownQuery);
    assert.equal(ownSnapshot.size, 1, 'UID-bound self query must return exactly one employee');
    assertions += 1;
    console.log('PASS strict preview allows UID-bound self employee query');

    await denied(getDoc(doc(clientDb, 'employees', 'employee-other')), 'strict preview denies direct cross-employee read');
    await denied(getDocs(collection(clientDb, 'employees')), 'strict preview denies unfiltered employee collection query');
    await denied(getDocs(query(collection(clientDb, 'employees'), where('email', '==', `p0b-b2-${suffix}@example.test`), limit(1))), 'strict preview denies employee email query');
    await denied(getDocs(query(collection(clientDb, 'employees'), where('isActive', '==', true), limit(10))), 'strict preview denies broad active-employee query');
    await denied(getDocs(query(collection(clientDb, 'employees'), where('authUid', '==', otherUid), limit(2))), 'strict preview denies query for another UID');

    await allowed(updateDoc(doc(clientDb, 'employees', 'employee-own'), { policyAcceptedVersion: 'v1' }), 'strict preview preserves own self-service update');
    await denied(updateDoc(doc(clientDb, 'employees', 'employee-own'), { role: 'owner' }), 'strict preview continues to deny authority escalation');

    await signOut(clientAuth);
    await denied(getDoc(doc(clientDb, 'employees', 'employee-own')), 'strict preview denies signed-out employee read');
  } finally {
    await Promise.all([deleteApp(clientApp), adminApp.delete()]);
  }

  console.log(`P0-B Wave B2 strict self-only rules smoke passed: ${assertions} assertions.`);
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
