import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { deleteApp, initializeApp } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signOut } from 'firebase/auth';
import {
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';

const requireFromScript = createRequire(__filename);
const admin = requireFromScript(path.resolve(__dirname, '..', 'functions', 'node_modules', 'firebase-admin'));
const projectId = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || 'demo-dutysync-p0b-wavea';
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
  const adminApp = admin.initializeApp({ projectId }, `p0b-wavea-admin-${suffix}`);
  const adminDb = admin.firestore(adminApp);
  const clientApp = initializeApp(
    { apiKey: 'demo-key', authDomain: `${projectId}.firebaseapp.com`, projectId },
    `p0b-wavea-client-${suffix}`,
  );
  const clientAuth = getAuth(clientApp);
  connectAuthEmulator(clientAuth, `http://${authHostname}:${Number(authPortText)}`, { disableWarnings: true });
  const clientDb = getFirestore(clientApp);
  connectFirestoreEmulator(clientDb, firestoreHostname, Number(firestorePortText));

  const directoryRef = doc(clientDb, 'employeeDirectory', 'employee-other');
  const employeeRef = doc(clientDb, 'employees', 'employee-other');

  try {
    await createUserWithEmailAndPassword(clientAuth, `p0b-wavea-${suffix}@example.test`, 'RulesSmoke123!');
    await Promise.all([
      adminDb.collection('employeeDirectory').doc('employee-other').set({
        schemaVersion: 1,
        employeeId: '2002',
        employeeIdNormalized: '2002',
        employeeIdExact: '002002',
        fullName: 'Safe Directory Employee',
        employeeName: 'Safe Directory Employee',
        fullNameKey: 'safe directory employee',
        role: 'employee',
        department: 'RCA',
        lineManagerEmployeeId: '45',
        lineManagerId: '45',
        lineManagerName: 'Manager Person',
        isActive: true,
        personType: 'staff',
        searchTokens: ['2002', 'safe', 'directory', 'employee'],
      }),
      adminDb.collection('employees').doc('employee-other').set({
        authUid: `other-${suffix}`,
        employeeId: '2002',
        employeeIdNormalized: '2002',
        fullName: 'Private Employee',
        email: 'private@example.test',
        role: 'employee',
        isActive: true,
      }),
    ]);

    await allowed(getDoc(directoryRef), 'signed-in users can read a safe directory document');
    await allowed(getDocs(query(collection(clientDb, 'employeeDirectory'), where('isActive', '==', true))), 'signed-in users can query the safe directory');
    await denied(setDoc(doc(clientDb, 'employeeDirectory', 'forged'), { employeeId: '9999' }), 'clients cannot create safe directory documents');
    await denied(updateDoc(directoryRef, { role: 'owner' }), 'clients cannot update safe directory documents');
    await denied(deleteDoc(directoryRef), 'clients cannot delete safe directory documents');
    await denied(getDoc(employeeRef), 'safe directory access does not reopen private cross-employee records');

    await signOut(clientAuth);
    await denied(getDoc(directoryRef), 'signed-out users cannot read safe directory documents');
  } finally {
    await Promise.all([deleteApp(clientApp), adminApp.delete()]);
  }

  console.log(`P0-B Wave A directory rules smoke passed: ${assertions} assertions.`);
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
