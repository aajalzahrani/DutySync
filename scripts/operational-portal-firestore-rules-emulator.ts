import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';

import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth } from 'firebase/auth';
import {
  addDoc,
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Firestore,
} from 'firebase/firestore';

const requireFromScript = createRequire(__filename);
const admin = requireFromScript(path.resolve(__dirname, '..', 'functions', 'node_modules', 'firebase-admin'));
const projectId = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || 'demo-dutysync-portal';
const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
if (!firestoreHost || !authHost) throw new Error('Run with the Firestore and Auth emulators.');
const [firestoreHostname, firestorePortText] = firestoreHost.split(':');
const [authHostname, authPortText] = authHost.split(':');
const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;

type Role = 'employee' | 'orientee' | 'supervisor' | 'line_manager' | 'operation' | 'owner';
type Client = { app: FirebaseApp; db: Firestore; uid: string; employeeId: string; role: Role };
let assertions = 0;

async function allowed(operation: Promise<unknown>, message: string) {
  await operation;
  assertions += 1;
  assert.ok(true, message);
  console.log(`PASS ${String(assertions).padStart(3, '0')} ${message}`);
}

async function denied(operation: Promise<unknown>, message: string) {
  try {
    await operation;
    assert.fail(message);
  } catch (error: any) {
    assert.match(String(error?.code || error?.message || error), /permission-denied|PERMISSION_DENIED/i, message);
    assertions += 1;
    console.log(`PASS ${String(assertions).padStart(3, '0')} ${message}`);
  }
}

async function createClient(adminDb: any, role: Role, employeeId: string, principalPatch: Record<string, unknown> = {}) {
  const app = initializeApp({ apiKey: 'demo-key', authDomain: `${projectId}.firebaseapp.com`, projectId }, `portal-${role}-${employeeId}-${suffix}`);
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${authHostname}:${Number(authPortText)}`, { disableWarnings: true });
  const credential = await createUserWithEmailAndPassword(auth, `${role}-${employeeId}-${suffix}@example.test`, 'RulesSmoke123!');
  const db = getFirestore(app);
  connectFirestoreEmulator(db, firestoreHostname, Number(firestorePortText));
  const employeeDocumentId = `${employeeId}-DOC`;
  await adminDb.collection('employees').doc(employeeDocumentId).set({
    employeeId,
    employeeIdNormalized: employeeId,
    authUid: credential.user.uid,
    role,
    isActive: true,
    accessApproved: true,
  });
  await adminDb.collection('employeeAccessPrincipals').doc(credential.user.uid).set({
    schemaVersion: 1,
    uid: credential.user.uid,
    employeeDocumentId,
    employeeId,
    role,
    isActive: true,
    accessApproved: true,
    manuallyDisabled: false,
    legacyAccessAllowed: true,
    sourceAccessRequired: false,
    sourceRecordEligible: false,
    accessStartsAt: null,
    accessEndsAt: null,
    ...principalPatch,
  });
  return { app, db, uid: credential.user.uid, employeeId, role } as Client;
}

async function main() {
  const adminApp = admin.initializeApp({ projectId }, `portal-rules-admin-${suffix}`);
  const adminDb = admin.firestore(adminApp);
  const clients: Client[] = [];
  try {
    const employee = await createClient(adminDb, 'employee', 'EEMP'); clients.push(employee);
    const orientee = await createClient(adminDb, 'orientee', 'EORI'); clients.push(orientee);
    const supervisor = await createClient(adminDb, 'supervisor', 'ESUP'); clients.push(supervisor);
    const manager = await createClient(adminDb, 'line_manager', 'ELM'); clients.push(manager);
    const operation = await createClient(adminDb, 'operation', 'EOPS'); clients.push(operation);
    const owner = await createClient(adminDb, 'owner', 'EOWN'); clients.push(owner);
    const disabled = await createClient(adminDb, 'employee', 'EDIS', { manuallyDisabled: true }); clients.push(disabled);
    const expired = await createClient(adminDb, 'employee', 'EEXP', { accessEndsAt: admin.firestore.Timestamp.fromMillis(Date.now() - 60_000) }); clients.push(expired);
    const notStarted = await createClient(adminDb, 'employee', 'EFUT', { accessStartsAt: admin.firestore.Timestamp.fromMillis(Date.now() + 60_000) }); clients.push(notStarted);

    const unauthenticatedApp = initializeApp({ apiKey: 'demo-key', authDomain: `${projectId}.firebaseapp.com`, projectId }, `portal-unauthenticated-${suffix}`);
    const unauthenticated = { app: unauthenticatedApp, db: getFirestore(unauthenticatedApp), uid: '', employeeId: '', role: 'employee' } as Client;
    clients.push(unauthenticated);
    connectFirestoreEmulator(unauthenticated.db, firestoreHostname, Number(firestorePortText));

    const unverifiedApp = initializeApp({ apiKey: 'demo-key', authDomain: `${projectId}.firebaseapp.com`, projectId }, `portal-unverified-${suffix}`);
    const unverifiedAuth = getAuth(unverifiedApp);
    connectAuthEmulator(unverifiedAuth, `http://${authHostname}:${Number(authPortText)}`, { disableWarnings: true });
    const unverifiedCredential = await createUserWithEmailAndPassword(unverifiedAuth, `unverified-${suffix}@example.test`, 'RulesSmoke123!');
    const unverified = { app: unverifiedApp, db: getFirestore(unverifiedApp), uid: unverifiedCredential.user.uid, employeeId: '', role: 'employee' } as Client;
    clients.push(unverified);
    connectFirestoreEmulator(unverified.db, firestoreHostname, Number(firestorePortText));

    const activationApp = initializeApp({ apiKey: 'demo-key', authDomain: `${projectId}.firebaseapp.com`, projectId }, `portal-activation-${suffix}`);
    const activationAuth = getAuth(activationApp);
    connectAuthEmulator(activationAuth, `http://${authHostname}:${Number(authPortText)}`, { disableWarnings: true });
    const activationCredential = await createUserWithEmailAndPassword(activationAuth, `activation-${suffix}@example.test`, 'RulesSmoke123!');
    const activation = { app: activationApp, db: getFirestore(activationApp), uid: activationCredential.user.uid, employeeId: 'EACT', role: 'employee' } as Client;
    clients.push(activation);
    connectFirestoreEmulator(activation.db, firestoreHostname, Number(firestorePortText));

    await Promise.all([
      adminDb.collection('employees').doc('EIN-DOC').set({ employeeId: 'EIN', employeeIdNormalized: 'EIN', role: 'employee', isActive: true, authUid: 'in-scope-auth' }),
      adminDb.collection('employees').doc('EOUT-DOC').set({ employeeId: 'EOUT', employeeIdNormalized: 'EOUT', role: 'employee', isActive: true, authUid: 'out-scope-auth' }),
      adminDb.collection('employees').doc('OWNER-TARGET').set({ employeeId: 'OWNER2', employeeIdNormalized: 'OWNER2', role: 'owner', isActive: true, authUid: 'owner-target-auth' }),
      adminDb.collection('employees').doc('EACT-DOC').set({ employeeId: 'EACT', employeeIdNormalized: 'EACT', email: `activation-${suffix}@example.test`, role: 'employee', isActive: true, authUid: activation.uid }),
      adminDb.collection('employeeAccessScopes').doc('EIN').set({ schemaVersion: 1, employeeId: 'EIN', managerIds: ['ELM'] }),
      adminDb.collection('employeeAccessScopes').doc('EOUT').set({ schemaVersion: 1, employeeId: 'EOUT', managerIds: [] }),
      adminDb.collection('requests').doc('request-in').set({ employeeId: 'EIN', status: 'Pending', timeline: [] }),
      adminDb.collection('requests').doc('request-out').set({ employeeId: 'EOUT', status: 'Pending', timeline: [] }),
      adminDb.collection('requests').doc('request-own').set({ employeeId: 'EEMP', status: 'Pending', timeline: [] }),
      adminDb.collection('bookings').doc('booking-in').set({ employeeId: 'EIN', status: 'Confirmation Sent' }),
      adminDb.collection('bookings').doc('booking-out').set({ employeeId: 'EOUT', status: 'Confirmation Sent' }),
      adminDb.collection('bookings').doc('booking-own').set({ employeeId: 'EEMP', status: 'Confirmation Sent' }),
      adminDb.collection('swaps').doc('swap-in').set({ fromUserId: 'EIN', toUserId: 'EOUT', status: 'pending_b' }),
      adminDb.collection('swaps').doc('swap-own').set({ fromUserId: 'EEMP', toUserId: 'EOUT', status: 'pending_b' }),
      adminDb.collection('shiftEvents').doc('event-in').set({ employeeId: 'EIN', status: 'pending_operation_review' }),
      adminDb.collection('shiftEvents').doc('event-out').set({ employeeId: 'EOUT', status: 'pending_operation_review' }),
      adminDb.collection('employeeRosters').doc('roster-in').set({ employeeId: 'EIN', employeeIdNormalized: 'EIN' }),
      adminDb.collection('employeeRosters').doc('roster-out').set({ employeeId: 'EOUT', employeeIdNormalized: 'EOUT' }),
      adminDb.collection('employeeRosters').doc('roster-own').set({ employeeId: 'EEMP', employeeIdNormalized: 'EEMP' }),
      adminDb.collection('personnelFiles').doc('EIN').set({ employeeId: 'EIN' }),
      adminDb.collection('personnelFiles').doc('EOUT').set({ employeeId: 'EOUT' }),
      adminDb.collection('personnelFiles').doc('EEMP').set({ employeeId: 'EEMP' }),
      adminDb.collection('notifications').doc('notification-own').set({ recipientAuthUid: employee.uid, recipientEmployeeId: 'EEMP', isRead: false }),
      adminDb.collection('notifications').doc('notification-other').set({ recipientAuthUid: owner.uid, recipientEmployeeId: 'EOWN', isRead: false }),
      adminDb.collection('accessRequests').doc('access').set({ employeeId: 'EOUT', status: 'pending' }),
      adminDb.collection('summaries').doc('dashboard_current').set({ todayCoverage: {} }),
      adminDb.collection('settings').doc('coverage').set({ minimum: 1 }),
      adminDb.collection('resources').doc('codes').set({ rows: [] }),
      adminDb.collection('resources').doc('rcaDirectory').set({ rows: [] }),
      adminDb.collection('rosterDailyCoverage').doc('2026-08-03_CC').set({ date: '2026-08-03', rosterType: 'CC' }),
      adminDb.collection('educationalActivityBookings').doc('education-own').set({ employeeAuthUid: employee.uid }),
      adminDb.collection('educationalActivityBookings').doc('education-other').set({ employeeAuthUid: owner.uid }),
      adminDb.collection('appControlRuntime').doc('current').set({ status: 'published', mode: 'off', revision: 1 }),
      adminDb.collection('appControlDrafts').doc('releasePolicy').set({ status: 'draft', revision: 1 }),
      adminDb.collection('appControlAuditLogs').doc('audit').set({ action: 'publish', result: 'success' }),
      adminDb.collection('appControlAdvertisements').doc('employee-ad').set({ status: 'published', allowedRoles: ['employee'], priority: 1 }),
      adminDb.collection('appControlAdvertisements').doc('owner-ad').set({ status: 'published', allowedRoles: ['owner'], priority: 2 }),
      adminDb.collection('respiratoryDevices').doc('device-1').set({ assetTag: 'DEVICE-1', statusId: 'available' }),
      adminDb.collection('respiratoryDeviceLogs').doc('missing-log').set({ assetTag: 'DEVICE-1', action: 'status_change' }),
    ]);

    await denied(getDoc(doc(unauthenticated.db, 'settings', 'coverage')), 'Unauthenticated users cannot read protected settings.');
    await denied(getDoc(doc(unverified.db, 'settings', 'coverage')), 'Authenticated users without a verified employee principal cannot read protected settings.');
    await denied(getDoc(doc(unverified.db, 'employees', 'EOUT-DOC')), 'Unverified users cannot read another employee record.');
    await allowed(getDoc(doc(activation.db, 'employees', 'EACT-DOC')), 'Activation flow can read the matching identity document before principal synchronization.');
    await allowed(getDocs(query(collection(activation.db, 'employees'), where('authUid', '==', activation.uid), limit(2))), 'Activation flow can resolve the matching identity by authenticated UID.');
    await denied(getDocs(query(collection(activation.db, 'employees'), where('email', '==', `activation-${suffix}@example.test`), limit(1))), 'Email-only identity queries cannot bypass the authenticated UID boundary.');
    await denied(getDoc(doc(activation.db, 'settings', 'coverage')), 'Activation identity access does not grant application data access before principal synchronization.');
    await denied(getDoc(doc(disabled.db, 'settings', 'coverage')), 'Disabled accounts cannot read protected settings.');
    await denied(getDoc(doc(expired.db, 'settings', 'coverage')), 'Expired accounts are denied using the current request time.');
    await denied(getDoc(doc(notStarted.db, 'settings', 'coverage')), 'Accounts before their access start boundary are denied using the current request time.');
    await allowed(getDoc(doc(employee.db, 'employees', 'EEMP-DOC')), 'Authenticated account can read its identity document.');
    await allowed(getDocs(query(collection(employee.db, 'employees'), where('authUid', '==', employee.uid), limit(1))), 'Identity revalidation query remains available.');

    for (const client of [employee, orientee, supervisor, manager, operation, owner]) {
      await allowed(getDoc(doc(client.db, 'settings', 'coverage')), `${client.role} retains settings read access.`);
      await denied(getDoc(doc(client.db, 'resources', 'codes')), `${client.role} cannot read an unreviewed legacy resource document.`);
      await allowed(getDoc(doc(client.db, 'resources', 'rcaDirectory')), `${client.role} retains reviewed resource read access.`);
      await allowed(getDoc(doc(client.db, 'rosterDailyCoverage', '2026-08-03_CC')), `${client.role} retains coverage read access.`);
      await allowed(getDoc(doc(client.db, 'appControlRuntime', 'current')), `${client.role} can read safe published runtime policy.`);
      await denied(setDoc(doc(client.db, 'appControlDrafts', `direct-${client.role}`), { mode: 'off' }), `${client.role} cannot directly create App Control drafts.`);
      await denied(updateDoc(doc(client.db, 'appControlAuditLogs', 'audit'), { result: 'tampered' }), `${client.role} cannot mutate App Control audit logs.`);
    }

    await allowed(getDoc(doc(employee.db, 'requests', 'request-own')), 'Employee reads own request.');
    await denied(getDoc(doc(employee.db, 'requests', 'request-out')), 'Employee cannot read another request.');
    await allowed(addDoc(collection(employee.db, 'requests'), { employeeId: 'EEMP', status: 'Pending' }), 'Employee creates own pending request.');
    await denied(addDoc(collection(employee.db, 'requests'), { employeeId: 'EOUT', status: 'Pending' }), 'Employee cannot create another employee request.');
    await allowed(getDoc(doc(manager.db, 'requests', 'request-in')), 'Line Manager reads in-scope request.');
    await denied(getDoc(doc(manager.db, 'requests', 'request-out')), 'Line Manager cannot read out-of-scope request.');
    await allowed(getDocs(query(collection(manager.db, 'requests'), where('employeeId', '==', 'EIN'), limit(20))), 'Line Manager scoped request query succeeds.');
    await denied(getDocs(query(collection(manager.db, 'requests'), limit(20))), 'Line Manager global request query is denied.');
    await allowed(updateDoc(doc(operation.db, 'requests', 'request-in'), { status: 'Approved', decisionBy: 'Operation', decisionDate: '2026-08-03', updatedAt: '2026-08-03', timeline: [] }), 'Operation can complete approved request transition.');
    await denied(updateDoc(doc(manager.db, 'requests', 'request-out'), { status: 'Rejected' }), 'Line Manager cannot decide out-of-scope request.');

    await allowed(getDoc(doc(employee.db, 'bookings', 'booking-own')), 'Employee reads own booking.');
    await allowed(getDoc(doc(manager.db, 'bookings', 'booking-in')), 'Line Manager reads in-scope booking.');
    await denied(getDoc(doc(manager.db, 'bookings', 'booking-out')), 'Line Manager cannot read out-of-scope booking.');
    await allowed(addDoc(collection(manager.db, 'bookings'), { employeeId: 'EIN', status: 'Confirmation Sent' }), 'Line Manager creates in-scope booking.');
    await denied(addDoc(collection(manager.db, 'bookings'), { employeeId: 'EOUT', status: 'Confirmation Sent' }), 'Line Manager cannot create out-of-scope booking.');
    await allowed(updateDoc(doc(manager.db, 'bookings', 'booking-in'), { status: 'Confirmed' }), 'Line Manager updates in-scope booking.');
    await denied(updateDoc(doc(manager.db, 'bookings', 'booking-out'), { status: 'Confirmed' }), 'Line Manager cannot update out-of-scope booking.');

    await allowed(getDoc(doc(employee.db, 'swaps', 'swap-own')), 'Employee reads involved swap.');
    await denied(getDoc(doc(orientee.db, 'swaps', 'swap-own')), 'Uninvolved Orientee cannot read swap.');
    await allowed(getDoc(doc(supervisor.db, 'swaps', 'swap-in')), 'Supervisor retains approval queue read access.');
    await allowed(getDoc(doc(manager.db, 'swaps', 'swap-in')), 'Line Manager reads swap involving managed employee.');
    await denied(addDoc(collection(employee.db, 'swaps'), { fromUserId: 'EEMP', toUserId: 'EOUT', status: 'pending_b' }), 'Direct Swap creation cannot bypass server roster and coverage validation.');
    await denied(addDoc(collection(employee.db, 'swaps'), { fromUserId: 'EOUT', toUserId: 'EEMP', status: 'pending_b' }), 'Employee cannot impersonate swap requester.');
    await denied(updateDoc(doc(employee.db, 'swaps', 'swap-own'), { status: 'pending_supervisor' }), 'Direct Swap status mutation cannot bypass the decision transaction.');

    await allowed(getDoc(doc(manager.db, 'shiftEvents', 'event-in')), 'Line Manager reads in-scope event.');
    await denied(getDoc(doc(manager.db, 'shiftEvents', 'event-out')), 'Line Manager cannot read out-of-scope event.');
    await denied(addDoc(collection(manager.db, 'shiftEvents'), { employeeId: 'EIN', status: 'pending_operation_review' }), 'Direct Event creation cannot bypass server validation.');
    await denied(addDoc(collection(manager.db, 'shiftEvents'), { employeeId: 'EOUT', status: 'pending_operation_review' }), 'Line Manager cannot create out-of-scope event.');
    await denied(updateDoc(doc(manager.db, 'shiftEvents', 'event-in'), { status: 'line_manager_closed' }), 'Direct Event closure cannot bypass the server transaction.');
    await denied(updateDoc(doc(manager.db, 'shiftEvents', 'event-out'), { status: 'line_manager_closed' }), 'Line Manager cannot update out-of-scope event.');

    await allowed(getDoc(doc(employee.db, 'employeeRosters', 'roster-own')), 'Employee reads own roster.');
    await allowed(getDoc(doc(manager.db, 'employeeRosters', 'roster-in')), 'Line Manager reads in-scope roster.');
    await denied(getDoc(doc(manager.db, 'employeeRosters', 'roster-out')), 'Line Manager cannot read out-of-scope roster.');
    await allowed(getDoc(doc(supervisor.db, 'employeeRosters', 'roster-out')), 'Supervisor dashboard roster access is preserved.');
    await denied(setDoc(doc(employee.db, 'employeeRosters', 'client-write'), { employeeId: 'EEMP' }), 'Employee cannot write roster data.');
    await allowed(setDoc(doc(operation.db, 'employeeRosters', 'operation-write'), { employeeId: 'EOUT' }), 'Operation roster import write is preserved.');

    await allowed(getDoc(doc(employee.db, 'personnelFiles', 'EEMP')), 'Employee reads own Personnel File.');
    await allowed(getDoc(doc(manager.db, 'personnelFiles', 'EIN')), 'Line Manager reads in-scope Personnel File.');
    await denied(getDoc(doc(manager.db, 'personnelFiles', 'EOUT')), 'Line Manager cannot read out-of-scope Personnel File.');
    await denied(setDoc(doc(owner.db, 'personnelFiles', 'direct-write'), { employeeId: 'EOUT' }), 'Personnel File writes remain backend-only.');

    await allowed(getDoc(doc(employee.db, 'notifications', 'notification-own')), 'Employee reads own notification.');
    await denied(getDoc(doc(employee.db, 'notifications', 'notification-other')), 'Employee cannot read another notification.');
    await allowed(updateDoc(doc(employee.db, 'notifications', 'notification-own'), { isRead: true }), 'Employee may update own read state for legacy clients.');
    await denied(updateDoc(doc(employee.db, 'notifications', 'notification-own'), { title: 'Tampered' }), 'Employee cannot mutate notification content.');

    await allowed(getDoc(doc(owner.db, 'accessRequests', 'access')), 'Owner reads Access Requests.');
    await denied(getDoc(doc(operation.db, 'accessRequests', 'access')), 'Operation cannot read Owner Access Requests.');
    await denied(setDoc(doc(owner.db, 'accessRequests', 'direct-write'), { status: 'approved' }), 'Access Request mutation remains callable-only.');

    await allowed(getDoc(doc(owner.db, 'summaries', 'dashboard_current')), 'Owner reads Dashboard summary.');
    await allowed(getDoc(doc(operation.db, 'summaries', 'dashboard_current')), 'Operation reads Dashboard summary.');
    await allowed(getDoc(doc(manager.db, 'summaries', 'dashboard_current')), 'Line Manager reads Dashboard summary.');
    await allowed(getDoc(doc(supervisor.db, 'summaries', 'dashboard_current')), 'Supervisor mobile Dashboard access is preserved.');
    await denied(getDoc(doc(employee.db, 'summaries', 'dashboard_current')), 'Employee cannot read operational Dashboard summary.');

    await allowed(getDoc(doc(employee.db, 'educationalActivityBookings', 'education-own')), 'Employee reads own Educational Activity booking.');
    await denied(getDoc(doc(employee.db, 'educationalActivityBookings', 'education-other')), 'Employee cannot read another Educational Activity booking.');
    await denied(setDoc(doc(owner.db, 'educationalActivityBookings', 'direct-write'), { employeeAuthUid: owner.uid }), 'Educational Activity writes remain callable-only.');

    await allowed(getDoc(doc(employee.db, 'appControlAdvertisements', 'employee-ad')), 'Matching published announcement is readable.');
    await denied(getDoc(doc(employee.db, 'appControlAdvertisements', 'owner-ad')), 'Wrong-role announcement is hidden.');
    await allowed(getDoc(doc(owner.db, 'appControlAdvertisements', 'owner-ad')), 'Owner-targeted announcement is readable by Owner.');
    await denied(setDoc(doc(owner.db, 'appControlRuntime', 'direct-write'), { mode: 'maintenance' }), 'Owner cannot bypass App Control callable publishing.');

    await denied(getDoc(doc(employee.db, 'employees', 'EOUT-DOC')), 'Private employee documents are not a public staff directory.');
    await adminDb.collection('employeeDirectory').doc('EOUT-DOC').set({employeeId:'EOUT',fullName:'Synthetic directory name'});
    await allowed(getDoc(doc(employee.db, 'employeeDirectory', 'EOUT-DOC')), 'Sanitized employee directory remains available.');
    await allowed(updateDoc(doc(employee.db, 'employees', 'EEMP-DOC'), { policyAcceptedVersion: 'synthetic-policy', policyAcceptedAt: serverTimestamp() }), 'Actual versioned Privacy acceptance remains allowed.');
    await denied(updateDoc(doc(employee.db, 'employees', 'EEMP-DOC'), { policyAccepted: true }), 'Uncontracted self-profile fields are rejected.');
    await denied(updateDoc(doc(employee.db, 'employees', 'EEMP-DOC'), { role: 'owner' }), 'Employee cannot elevate own role.');
    await denied(updateDoc(doc(operation.db, 'employees', 'EOUT-DOC'), { fullName: 'Updated Employee' }), 'Employee management requires the server authority.');
    await denied(updateDoc(doc(operation.db, 'employees', 'OWNER-TARGET'), { fullName: 'Changed Owner' }), 'Operation cannot modify an Owner account.');
    await denied(updateDoc(doc(owner.db, 'employees', 'OWNER-TARGET'), { fullName: 'Owner Managed' }), 'Owner cannot bypass protected employee mutation authority.');

    await allowed(updateDoc(doc(employee.db, 'respiratoryDevices', 'device-1'), { statusId: 'in-use' }), 'Employee respiratory equipment update behavior is preserved.');
    await allowed(updateDoc(doc(supervisor.db, 'respiratoryDevices', 'device-1'), { statusId: 'available' }), 'Supervisor respiratory equipment update behavior is preserved.');
    await allowed(updateDoc(doc(manager.db, 'respiratoryDevices', 'device-1'), { statusId: 'maintenance' }), 'Line Manager respiratory equipment update behavior is preserved.');
    await denied(updateDoc(doc(orientee.db, 'respiratoryDevices', 'device-1'), { statusId: 'in-use' }), 'Orientee remains read-only for respiratory equipment.');
    await denied(addDoc(collection(employee.db, 'respiratoryDeviceLogs'), { assetTag: 'DEVICE-1', action: 'status_change' }), 'A standalone fabricated equipment audit cannot impersonate an actual device transition.');

    // Positive end-to-end counterproof is mandatory for each tightened direct
    // path: actual server Swap/Event/Personnel transactions and actual client
    // equipment+audit/Privacy functions, not a reimplementation of the contract.
    for (const script of ['operational-business-real-emulator.cjs','readiness-current-workflows-emulator.cjs']) {
      const output=execFileSync(process.execPath,[path.join(__dirname,script)],{
        env:{...process.env,GCLOUD_PROJECT:'demo-portal-positive-'+Date.now()},encoding:'utf8',timeout:180000,
      });
      console.log(output);
      assertions += 1;
    }
    await denied(updateDoc(doc(employee.db, 'respiratoryDeviceLogs', 'missing-log'), { action: 'tampered' }), 'Equipment audit events are immutable from clients.');

    const backendOnlyCollections = [
      'notificationDevices', 'pushDeliveryReceipts', 'broadcasts',
      'appControlDrafts', 'appControlPolicyHistory', 'appControlKnownReleases',
      'appControlAdvertisementDrafts', 'appControlAdvertisementHistory', 'appControlAuditLogs',
    ];
    for (const collectionName of backendOnlyCollections) {
      await denied(setDoc(doc(owner.db, collectionName, `owner-direct-${suffix}`), { test: true }), `Owner direct write to ${collectionName} is denied.`);
      await denied(setDoc(doc(operation.db, collectionName, `operation-direct-${suffix}`), { test: true }), `Operation direct write to ${collectionName} is denied.`);
      await denied(setDoc(doc(manager.db, collectionName, `manager-direct-${suffix}`), { test: true }), `Line Manager direct write to ${collectionName} is denied.`);
    }

    await allowed(deleteDoc(doc(owner.db, 'requests', 'request-out')), 'Owner retains approved destructive request action.');
    await denied(deleteDoc(doc(operation.db, 'bookings', 'booking-out')), 'Operation cannot directly delete bookings.');

    console.log(`Operational Portal Firestore Rules Emulator passed: ${assertions} assertions.`);
  } finally {
    await Promise.all(clients.map((client) => deleteApp(client.app).catch(() => undefined)));
    await adminApp.delete();
  }
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
