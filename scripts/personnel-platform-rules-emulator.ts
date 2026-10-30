import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';

import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth } from 'firebase/auth';
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc, type Firestore } from 'firebase/firestore';
import { connectStorageEmulator, getStorage, ref, uploadBytes } from 'firebase/storage';

const requireFromScript = createRequire(__filename);
const admin = requireFromScript(path.resolve(__dirname, '..', 'functions', 'node_modules', 'firebase-admin'));
const projectId = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || 'demo-dutysync-personnel';
const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const storageHost = process.env.FIREBASE_STORAGE_EMULATOR_HOST;
if (!firestoreHost || !authHost || !storageHost) throw new Error('Run with Firestore, Auth, and Storage emulators.');
const [firestoreHostname, firestorePortText] = firestoreHost.split(':');
const [authHostname, authPortText] = authHost.split(':');
const [storageHostname, storagePortText] = storageHost.split(':');
const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;

type Role = 'employee' | 'supervisor' | 'line_manager' | 'operation' | 'owner';
type Client = { app: FirebaseApp; db: Firestore; uid: string; employeeId: string; role: Role };
let assertions = 0;

async function allowed(operation: Promise<unknown>, message: string) {
  await operation;
  assertions += 1;
  assert.ok(true, message);
}

async function denied(operation: Promise<unknown>, message: string) {
  let blocked = false;
  try {
    await operation;
  } catch (error: any) {
    const code = String(error?.code || error?.message || '').toLowerCase();
    blocked = code.includes('permission-denied') || code.includes('unauthorized') || code.includes('storage/unauthorized');
  }
  assertions += 1;
  assert.equal(blocked, true, message);
}

async function createClient(adminDb: any, role: Role, employeeId: string): Promise<Client> {
  const app = initializeApp({ apiKey: 'demo-key', authDomain: `${projectId}.firebaseapp.com`, projectId, storageBucket: `${projectId}.appspot.com` }, `personnel-${role}-${suffix}`);
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${authHostname}:${Number(authPortText)}`, { disableWarnings: true });
  const credential = await createUserWithEmailAndPassword(auth, `${role}-${suffix}@example.test`, 'RulesSmoke123!');
  const db = getFirestore(app);
  connectFirestoreEmulator(db, firestoreHostname, Number(firestorePortText));
  const storage = getStorage(app);
  connectStorageEmulator(storage, storageHostname, Number(storagePortText));
  await adminDb.collection('employeeAccessPrincipals').doc(credential.user.uid).set({
    uid: credential.user.uid,
    employeeId,
    role,
    isActive: true,
    accessApproved: true,
    manuallyDisabled: false,
    sourceAccessRequired: false,
    legacyAccessAllowed: true,
  });
  return { app, db, uid: credential.user.uid, employeeId, role };
}

async function main() {
  process.env.FIRESTORE_EMULATOR_HOST = firestoreHost;
  process.env.FIREBASE_AUTH_EMULATOR_HOST = authHost;
  process.env.FIREBASE_STORAGE_EMULATOR_HOST = storageHost;
  if (!admin.apps.length) admin.initializeApp({ projectId, storageBucket: `${projectId}.appspot.com` });
  const adminDb = admin.firestore();
  const clients: Client[] = [];

  try {
    const employee = await createClient(adminDb, 'employee', 'EEMP'); clients.push(employee);
    const supervisor = await createClient(adminDb, 'supervisor', 'ESUP'); clients.push(supervisor);
    const manager = await createClient(adminDb, 'line_manager', 'ELM'); clients.push(manager);
    const operation = await createClient(adminDb, 'operation', 'EOP'); clients.push(operation);
    const owner = await createClient(adminDb, 'owner', 'EOWN'); clients.push(owner);

    await Promise.all([
      adminDb.collection('personnelFiles').doc('EEMP').set({ employeeId: 'EEMP' }),
      adminDb.collection('personnelFiles').doc('EOUT').set({ employeeId: 'EOUT' }),
      adminDb.collection('personnelFiles').doc('EIN').set({ employeeId: 'EIN' }),
      adminDb.collection('employeeAccessScopes').doc('EIN').set({ managerIds: ['ELM'] }),
      adminDb.collection('employeeAccessScopes').doc('EOUT').set({ managerIds: [] }),
      adminDb.collection('settings').doc('personnelFile').set({ enabled: true, legacyImportEnabled: true }),
      adminDb.collection('personnelRequirementCatalog').doc('bls_certificate').set({ key: 'bls_certificate' }),
      adminDb.collection('personnelRequirementAssignments').doc('EEMP').set({ employeeId: 'EEMP' }),
      adminDb.collection('personnelAuditEvents').doc('audit').set({ action: 'test' }),
    ]);

    await allowed(getDoc(doc(employee.db, 'personnelFiles', 'EEMP')), 'Employee can read own Personnel File.');
    await denied(getDoc(doc(employee.db, 'personnelFiles', 'EOUT')), 'Employee cannot read another Personnel File.');
    await denied(getDoc(doc(supervisor.db, 'personnelFiles', 'EOUT')), 'Supervisor does not gain Personnel Control Center access.');
    await denied(getDoc(doc(manager.db, 'personnelFiles', 'EOUT')), 'Line Manager cannot read an out-of-scope Personnel File.');
    await allowed(getDoc(doc(manager.db, 'personnelFiles', 'EIN')), 'Line Manager retains in-scope Personnel File access.');
    await allowed(getDoc(doc(operation.db, 'personnelFiles', 'EOUT')), 'Operation has full Personnel File read access.');
    await allowed(getDoc(doc(owner.db, 'personnelFiles', 'EOUT')), 'Owner has full Personnel File read access.');

    for (const client of clients) {
      await denied(setDoc(doc(client.db, 'personnelFiles', `direct-${client.role}`), { employeeId: client.employeeId }), `${client.role} cannot directly write canonical Personnel File data.`);
    }
    await allowed(getDoc(doc(employee.db, 'settings', 'personnelFile')), 'Personnel settings remain readable for current employee client behavior.');
    await denied(setDoc(doc(owner.db, 'settings', 'personnelFile'), { enabled: false }), 'Even Owner cannot directly write sensitive Personnel settings.');
    await denied(getDoc(doc(owner.db, 'personnelRequirementCatalog', 'bls_certificate')), 'Requirement Catalog is server-mediated.');
    await denied(getDoc(doc(owner.db, 'personnelRequirementAssignments', 'EEMP')), 'Requirement assignments are server-mediated.');
    await denied(getDoc(doc(owner.db, 'personnelAuditEvents', 'audit')), 'Personnel audit is server-mediated.');

    const ownerStorage = getStorage(owner.app);
    await denied(
      uploadBytes(ref(ownerStorage, `personnel-submissions/${owner.uid}/test/document.pdf`), new Uint8Array([0x25, 0x50, 0x44, 0x46]), { contentType: 'application/pdf' }),
      'Patch 1 Personnel Storage remains fail-closed until the Patch 2 submission contract exists.',
    );

    console.log(`PASS Personnel Platform rules emulator: ${assertions} assertions`);
  } finally {
    await Promise.all(clients.map((client) => deleteApp(client.app).catch(() => undefined)));
    if (admin.apps.length) await admin.app().delete().catch(() => undefined);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
