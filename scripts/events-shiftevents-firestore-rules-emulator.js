'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { initializeApp, deleteApp } = require('firebase/app');
const { getAuth, connectAuthEmulator, createUserWithEmailAndPassword } = require('firebase/auth');
const {
  getFirestore,
  connectFirestoreEmulator,
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  limit,
  setDoc,
  updateDoc,
  deleteDoc,
} = require('firebase/firestore');

const admin = require(path.resolve(__dirname, '..', 'functions', 'node_modules', 'firebase-admin'));

const projectId = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || 'demo-dutysync-events-rules';
const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
if (!firestoreHost || !authHost) {
  throw new Error('Run with both Firestore and Auth emulators.');
}

const [firestoreHostname, firestorePortText] = firestoreHost.split(':');
const [authHostname, authPortText] = authHost.split(':');
const firestorePort = Number(firestorePortText);
const authPort = Number(authPortText);
const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
let assertions = 0;

async function allowed(operation, message) {
  await operation;
  assertions += 1;
  console.log(`PASS ${String(assertions).padStart(2, '0')} ${message}`);
}

async function denied(operation, message) {
  let caught = null;
  try {
    await operation;
  } catch (error) {
    caught = error;
  }
  assert.ok(caught, `${message} - unexpectedly allowed`);
  const signature = String(caught && (caught.code || caught.message || caught));
  assert.match(signature, /permission-denied|PERMISSION_DENIED/i, `${message} - unexpected error: ${signature}`);
  assertions += 1;
  console.log(`PASS ${String(assertions).padStart(2, '0')} ${message}`);
}

async function createAuthenticatedClient(adminDb, label, principalRole) {
  const app = initializeApp(
    { apiKey: 'demo-key', authDomain: `${projectId}.firebaseapp.com`, projectId },
    `shift-events-${label}-${suffix}`,
  );
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${authHostname}:${authPort}`, { disableWarnings: true });
  const credential = await createUserWithEmailAndPassword(
    auth,
    `${label}-${suffix}@example.test`,
    'RulesSmoke123!',
  );
  const db = getFirestore(app);
  connectFirestoreEmulator(db, firestoreHostname, firestorePort);

  const employeeId = `RULES-${label.toUpperCase().replace(/[^A-Z0-9]/g, '-')}`;
  await adminDb.collection('employeeAccessPrincipals').doc(credential.user.uid).set({
    schemaVersion: 1,
    uid: credential.user.uid,
    employeeId,
    employeeDocumentId: `${employeeId}-DOC`,
    role: principalRole,
    isActive: true,
    accessApproved: true,
    manuallyDisabled: false,
    legacyAccessAllowed: true,
    sourceAccessRequired: false,
    sourceRecordEligible: false,
    accessStartsAt: null,
    accessEndsAt: null,
    actingSupervisor: label === 'acting_supervisor',
  });

  return { label, principalRole, app, db, uid: credential.user.uid, employeeId };
}

async function main() {
  const adminApp = admin.initializeApp({ projectId }, `shift-events-rules-admin-${suffix}`);
  const adminDb = admin.firestore(adminApp);
  const clients = [];
  let unauthenticatedApp = null;

  try {
    await adminDb.collection('shiftEvents').doc('seed-event').set({
      employeeId: 'SEED',
      status: 'pending_operation_review',
      revision: 3,
      affectedDates: ['2026-09-27'],
    });
    await adminDb.collection('shiftEvents').doc('seed-event').collection('revisions').doc('3').set({
      revision: 3,
      action: 'seed',
    });

    const roles = [
      ['owner', 'owner'],
      ['operation', 'operation'],
      ['line_manager', 'line_manager'],
      ['supervisor', 'supervisor'],
      ['acting_supervisor', 'supervisor'],
      ['employee', 'employee'],
      ['orientee', 'orientee'],
    ];

    for (const [label, principalRole] of roles) {
      clients.push(await createAuthenticatedClient(adminDb, label, principalRole));
    }

    unauthenticatedApp = initializeApp(
      { apiKey: 'demo-key', authDomain: `${projectId}.firebaseapp.com`, projectId },
      `shift-events-unauthenticated-${suffix}`,
    );
    const unauthenticatedDb = getFirestore(unauthenticatedApp);
    connectFirestoreEmulator(unauthenticatedDb, firestoreHostname, firestorePort);

    await denied(
      getDoc(doc(unauthenticatedDb, 'shiftEvents', 'seed-event')),
      'Unauthenticated client cannot read shiftEvents.',
    );

    for (const client of clients) {
      const prefix = `${client.label}`;
      const canReadOperationalQueue = ['owner', 'operation', 'supervisor', 'acting_supervisor'].includes(client.label);
      const assertQueueRead = canReadOperationalQueue ? allowed : denied;
      await assertQueueRead(
        getDoc(doc(client.db, 'shiftEvents', 'seed-event')),
        `${prefix} ${canReadOperationalQueue ? 'retains' : 'cannot use'} operational shiftEvents document access.`,
      );
      await assertQueueRead(
        getDocs(query(collection(client.db, 'shiftEvents'), where('status', '==', 'pending_operation_review'), limit(10))),
        `${prefix} ${canReadOperationalQueue ? 'retains' : 'cannot use'} the operational shiftEvents queue query.`,
      );
      await denied(
        getDoc(doc(client.db, 'shiftEvents', 'seed-event', 'revisions', '3')),
        `${prefix} cannot read backend-only Event revisions.`,
      );

      await denied(
        setDoc(doc(client.db, 'shiftEvents', `direct-create-${client.label}`), {
          employeeId: client.employeeId,
          status: 'pending_operation_review',
        }),
        `${prefix} direct Event create is denied.`,
      );
      await denied(
        updateDoc(doc(client.db, 'shiftEvents', 'seed-event'), { status: 'operation_closed' }),
        `${prefix} direct Event update is denied.`,
      );
      await denied(
        deleteDoc(doc(client.db, 'shiftEvents', 'seed-event')),
        `${prefix} direct Event delete is denied.`,
      );
      await denied(
        setDoc(doc(client.db, 'shiftEvents', 'seed-event', 'revisions', `direct-${client.label}`), {
          revision: 99,
          action: 'tamper',
        }),
        `${prefix} direct Event revision create is denied.`,
      );
      await denied(
        updateDoc(doc(client.db, 'shiftEvents', 'seed-event', 'revisions', '3'), { action: 'tamper' }),
        `${prefix} direct Event revision update is denied.`,
      );
      await denied(
        deleteDoc(doc(client.db, 'shiftEvents', 'seed-event', 'revisions', '3')),
        `${prefix} direct Event revision delete is denied.`,
      );
    }

    assert.equal(assertions, 64, `Expected 64 assertions, received ${assertions}`);
    console.log('');
    console.log('SHIFT EVENTS FIRESTORE DIRECT-WRITE BOUNDARY: 64 PASS, 0 FAIL');
  } finally {
    for (const client of clients) {
      try { await deleteApp(client.app); } catch { /* Best-effort teardown: do not mask the original test outcome. */ }
    }
    if (unauthenticatedApp) {
      try { await deleteApp(unauthenticatedApp); } catch { /* Best-effort teardown: do not mask the original test outcome. */ }
    }
    try { await adminApp.delete(); } catch { /* Best-effort teardown: do not mask the original test outcome. */ }
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
