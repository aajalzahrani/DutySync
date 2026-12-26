import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { deleteApp, initializeApp } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth } from 'firebase/auth';
import { connectFirestoreEmulator, doc, getDocFromServer, getFirestore, setDoc } from 'firebase/firestore';
import { openScheduleReadForCurrentMode } from '../app/versionedScheduleReader';

async function main() {
  const projectId = process.env.GCLOUD_PROJECT;
  const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
  assert.ok(projectId?.startsWith('demo-') && authHost?.startsWith('127.0.0.1:') &&
    firestoreHost?.startsWith('127.0.0.1:'), 'Use isolated local emulators.');
  const admin = createRequire(__filename)('../functions/node_modules/firebase-admin');
  const server = admin.initializeApp({ projectId });
  const adminDb = server.firestore();
  const app = initializeApp({ projectId, apiKey: 'demo-key' });
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${authHost}`, { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', Number(firestoreHost.split(':')[1]));
  const committed = '80000000-0000-4000-8000-000000000001';
  const unpublished = '80000000-0000-4000-8000-000000000002';
  const employee = 'E100';
  const legacy = doc(db, 'employeeRosters', employee);
  const cutover = adminDb.doc('scheduleImportCutover/current');
  const clientMode = adminDb.doc('scheduleImportClientMode/current');
  const permissionDenied = { code: 'permission-denied' };
  try {
    const { user } = await createUserWithEmailAndPassword(auth, 'operator@example.test', 'isolated-password');
    await Promise.all([
      adminDb.doc(`employeeAccessPrincipals/${user.uid}`).set({
        uid: user.uid, role: 'operation', employeeId: employee, isActive: true, accessApproved: true,
        sourceAccessRequired: false, legacyAccessAllowed: true,
      }),
      clientMode.set({ mode: 'legacy' }),
      adminDb.doc(`scheduleDatasets/${committed}`).set({ family: 'roster', status: 'committed' }),
      adminDb.doc(`scheduleDatasets/${unpublished}`).set({ family: 'roster', status: 'seeded' }),
      adminDb.doc(`scheduleDatasets/${committed}/employeeRosters/${employee}`).set({ marker: 'committed' }),
      adminDb.doc(`scheduleDatasets/${unpublished}/employeeRosters/${employee}`).set({ marker: 'unpublished' }),
      adminDb.doc('scheduleImportClientViews/current').set({ schema: 1, sequence: 1, versions: { roster: committed } }),
    ]);
    const setMode = async (mode: string) => {
      const batch = adminDb.batch();
      batch.set(cutover, { mode });
      batch.set(clientMode, { mode });
      await batch.commit();
    };
    await setDoc(legacy, { employeeIdNormalized: employee, marker: 'legacy' });
    const priorReads = await openScheduleReadForCurrentMode(db);
    assert.equal((await priorReads.readDocument('employeeRosters', employee)).data()?.marker, 'legacy');
    await assert.rejects(getDocFromServer(doc(db, 'scheduleImportClientViews', 'current')), permissionDenied);
    await setMode('draining');
    assert.equal((await (await openScheduleReadForCurrentMode(db)).readDocument('employeeRosters', employee)).data()?.marker, 'legacy');
    await assert.rejects(setDoc(legacy, { marker: 'delayed write' }), permissionDenied);
    await setMode('versioned');
    await assert.rejects(getDocFromServer(legacy), permissionDenied);
    await assert.rejects(setDoc(legacy, { marker: 'obsolete write' }), permissionDenied);
    const reads = await openScheduleReadForCurrentMode(db);
    assert.equal(reads.pin?.sequence, 1);
    assert.equal((await reads.readDocument('employeeRosters', employee)).data()?.marker, 'committed');
    await assert.rejects(getDocFromServer(doc(db, 'scheduleDatasets', unpublished, 'employeeRosters', employee)), permissionDenied);
    await assert.rejects(setDoc(reads.documentReference('employeeRosters', employee), { marker: 'overwrite' }), permissionDenied);
    await adminDb.doc(`employeeAccessPrincipals/${user.uid}`).update({ isActive: false });
    await assert.rejects(reads.readDocument('employeeRosters', employee), permissionDenied);
    console.log('PASS: legacy, draining, committed publication, stale writes, unpublished content and access revocation.');
  } finally {
    await deleteApp(app);
    await server.delete();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
