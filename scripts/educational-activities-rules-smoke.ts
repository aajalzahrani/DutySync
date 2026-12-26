import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';

import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signOut } from 'firebase/auth';
import {
  connectFirestoreEmulator,
  doc,
  getDoc,
  getFirestore,
  setDoc,
} from 'firebase/firestore';
import { deleteApp, initializeApp } from 'firebase/app';

const requireFromScript = createRequire(__filename);
const admin = requireFromScript(path.resolve(__dirname, '..', 'functions', 'node_modules', 'firebase-admin'));
const projectId = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || 'demo-dutysync-educational';
const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;

if (!firestoreHost || !authHost) {
  throw new Error('Run this test with the Firestore and Auth emulators.');
}

const [firestoreHostname, firestorePortText] = firestoreHost.split(':');
const [authHostname, authPortText] = authHost.split(':');
const firestorePort = Number(firestorePortText);
const authPort = Number(authPortText);
const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const ownUid = `employee-${suffix}`;
const otherUid = `other-${suffix}`;
let assertions = 0;

async function expectAllowed(operation: Promise<unknown>, message: string) {
  await operation;
  assertions += 1;
}

async function expectDenied(operation: Promise<unknown>, message: string) {
  try {
    await operation;
    assert.fail(message);
  } catch (error: any) {
    assert.match(String(error?.code || error?.message || error), /permission-denied|PERMISSION_DENIED/i, message);
    assertions += 1;
  }
}

async function main() {
  const adminApp = admin.initializeApp({ projectId }, `educational-rules-admin-${suffix}`);
  const adminDb = admin.firestore(adminApp);
  await Promise.all([
    adminDb.collection('educationalActivities').doc('activity').set({ title: 'Activity' }),
    adminDb.collection('educationalActivitySessions').doc('session').set({ activityId: 'activity' }),
    adminDb.collection('educationalActivitySessionSecrets').doc('session').set({ qrToken: 'secret' }),
    adminDb.collection('educationalActivityBookings').doc('own-booking').set({ employeeAuthUid: ownUid }),
    adminDb.collection('educationalActivityBookings').doc('other-booking').set({ employeeAuthUid: otherUid }),
    adminDb.collection('educationalActivityAttendanceRequests').doc('own-request').set({ employeeAuthUid: ownUid }),
    adminDb.collection('educationalActivityAttendanceRequests').doc('other-request').set({ employeeAuthUid: otherUid }),
  ]);

  const clientApp = initializeApp({
    apiKey: 'demo-key',
    authDomain: `${projectId}.firebaseapp.com`,
    projectId,
  }, `educational-rules-client-${suffix}`);
  const clientAuth = getAuth(clientApp);
  connectAuthEmulator(clientAuth, `http://${authHostname}:${authPort}`, { disableWarnings: true });
  const clientDb = getFirestore(clientApp);
  connectFirestoreEmulator(clientDb, firestoreHostname, firestorePort);

  try {
    const credential = await createUserWithEmailAndPassword(
      clientAuth,
      `employee-${suffix}@example.test`,
      'RulesSmoke123!',
    );
    assert.equal(credential.user.uid.length > 0, true);
    await adminDb.collection('educationalActivityBookings').doc('own-booking').update({
      employeeAuthUid: credential.user.uid,
    });
    await adminDb.collection('educationalActivityAttendanceRequests').doc('own-request').update({
      employeeAuthUid: credential.user.uid,
    });
    await adminDb.collection('employeeAccessPrincipals').doc(credential.user.uid).set({
      schemaVersion: 1,
      uid: credential.user.uid,
      employeeId: 'EDUCATION1',
      role: 'employee',
      isActive: true,
      accessApproved: true,
      manuallyDisabled: false,
      legacyAccessAllowed: true,
      sourceAccessRequired: false,
      sourceRecordEligible: false,
      accessStartsAt: null,
      accessEndsAt: null,
    });

    await expectDenied(getDoc(doc(clientDb, 'educationalActivities', 'activity')), 'Activities must not be client-readable.');
    await expectDenied(getDoc(doc(clientDb, 'educationalActivitySessions', 'session')), 'Sessions must not be client-readable.');
    await expectDenied(getDoc(doc(clientDb, 'educationalActivitySessionSecrets', 'session')), 'QR secrets must not be client-readable.');
    await expectAllowed(getDoc(doc(clientDb, 'educationalActivityBookings', 'own-booking')), 'Employee can read own booking.');
    await expectDenied(getDoc(doc(clientDb, 'educationalActivityBookings', 'other-booking')), 'Employee cannot read another booking.');
    await expectAllowed(getDoc(doc(clientDb, 'educationalActivityAttendanceRequests', 'own-request')), 'Employee can read own request.');
    await expectDenied(getDoc(doc(clientDb, 'educationalActivityAttendanceRequests', 'other-request')), 'Employee cannot read another request.');
    await expectDenied(
      setDoc(doc(clientDb, 'educationalActivityBookings', 'client-write'), { employeeAuthUid: credential.user.uid }),
      'Client booking writes must be denied.',
    );
    await expectDenied(
      setDoc(doc(clientDb, 'educationalActivityAttendanceRequests', 'client-write'), { employeeAuthUid: credential.user.uid }),
      'Client request writes must be denied.',
    );

    await signOut(clientAuth);
    await expectDenied(getDoc(doc(clientDb, 'educationalActivityBookings', 'own-booking')), 'Signed-out users cannot read bookings.');
  } finally {
    await Promise.all([deleteApp(clientApp), adminApp.delete()]);
  }
  console.log(`Educational activities rules smoke passed: ${assertions} assertions.`);
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
