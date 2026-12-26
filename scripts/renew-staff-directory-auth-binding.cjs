'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createRequire } = require('node:module');
const { summarizeDirectory } = require('../functions/newEventDirectoryFreshness');
const { canonicalEmployeeId } = require('../functions/newEventRosterEvidenceV2');

const load = createRequire(require.resolve('../functions/package.json'));
const admin = load('firebase-admin');
const projectId = 'staff-request-app';
const activationId = 'gd_e3ace6184d064f29a5d33a25e677be20';
const importHash = '7d0febde2a5cb0e263d33b330281cb1f8215d75a4854921b4403633f0d296cf1';
const verifiedGeneration = '895a90ca71865d699069a70b4c63f38c';
const verifiedCurrentDigest = 'd401342906014cfbcf73229f83d56fc4093f25020f498d258b51bd2c6f8d681d';
const hash = (value, algorithm = 'sha256') => crypto.createHash(algorithm).update(value).digest('hex');
const requireProof = (ok, code) => assert.ok(ok, code);

function reconstructPriorDirectory(people, receipt, employee) {
  const reversed = people.docs.map(doc => doc.id === employee.id
    ? { id: doc.id, data: () => ({ ...doc.data(), authUid: '' }) } : doc);
  const old = summarizeDirectory(reversed, 'staff_data');
  const current = summarizeDirectory(people.docs, 'staff_data');
  requireProof(old.rows === receipt.directorySnapshotCount && old.digest === receipt.directorySnapshotDigest,
    'PRIOR_CERTIFIED_SNAPSHOT_NOT_RECONSTRUCTED');
  requireProof(current.rows === old.rows && current.digest !== old.digest, 'DIRECTORY_DIGEST_TRANSITION_INVALID');
  return { old, current };
}

async function run({ commit }) {
  requireProof(!process.env.FIRESTORE_EMULATOR_HOST && !process.env.FIREBASE_AUTH_EMULATOR_HOST,
    'UNEXPECTED_EMULATOR');
  const app = admin.initializeApp({ projectId, credential: admin.credential.applicationDefault() });
  const db = app.firestore();
  try {
    const receiptRef = db.doc('newEventSourceImportReceipts/staff_data');
    const stateRef = db.doc('newEventSearchSourceState/event_global');
    const result = await db.runTransaction(async tx => {
      const [source, receiptSnap, settings, ledger, orientee] = await tx.getAll(
        stateRef, receiptRef, db.doc('settings/staffDataDirectory'),
        db.doc('googleDriveScheduleSync/protected_staff_data'), db.doc('settings/orienteeDataDirectory'));
      const state = source.data(), receipt = receiptSnap.data(), active = settings.data();
      const row = ledger.data();
      const auditRef = receiptRef.collection('directoryReadbacks').doc(verifiedGeneration);
      const prior = await tx.get(auditRef);
      if (prior.exists) {
        const published = prior.data();
        requireProof(published.activationId === activationId && receipt?.latestDirectoryReadback === auditRef.id &&
          receipt.directorySnapshotDigest === published.currentDigest, 'READBACK_ALREADY_CHANGED');
        return { status: 'already_committed', evidenceId: auditRef.id };
      }
      requireProof(state?.status === 'pending_certification' &&
        state.reason === 'employee_auth_uid_binding_changed' && state.generation === verifiedGeneration &&
        state.invalidatedAt, 'AUTH_BINDING_INVALIDATION_REQUIRED');
      requireProof(orientee.data()?.appAuthorityCutoverComplete === true &&
        receipt?.type === 'staff_data' && receipt.source === 'google_drive' && receipt.resultOk === true &&
        receipt.readbackVerified === true && receipt.duplicates === 0 && receipt.activationId === activationId &&
        receipt.importId === activationId && receipt.sourceIdentityDigest === receipt.readbackIdentityDigest &&
        /^[a-f0-9]{40}$/.test(receipt.sourceIdentityDigest), 'CURRENT_STAFF_RECEIPT_UNVERIFIED');
      requireProof(active?.importId === activationId && active.lastWorkbookActivationId === activationId &&
        active.lastSource === 'google_drive' && active.sourceWorkbookSha256 === importHash &&
        active.lastSyncEmployees === receipt.employeesCount && active.sourceApplicationIncomplete !== true &&
        row?.status === 'imported' && row.importId === activationId && row.metadata?.sha256 === importHash,
      'ACTIVE_WORKBOOK_PROOF_CHANGED');

      const membershipKey = hash(JSON.stringify([receipt.activationId, receipt.sourceIdentityDigest]));
      const [people, pages, bindings] = await Promise.all([
        tx.get(db.collection('employees').limit(1000)),
        tx.get(receiptRef.collection('membership').doc(membershipKey).collection('pages').orderBy('index').limit(10)),
        tx.get(db.collection('employeeAuthUidBindings').where('createdAt', '==', state.invalidatedAt).limit(2)),
      ]);
      requireProof(people.size < 1000 && pages.size > 0 && pages.size < 10, 'DIRECTORY_PROOF_UNBOUNDED');
      const ids = pages.docs.flatMap((doc, index) => {
        const page = doc.data();
        requireProof(doc.id === String(index) && page.index === index && page.activationId === activationId &&
          page.sourceIdentityDigest === receipt.sourceIdentityDigest && Array.isArray(page.members) &&
          page.members.length > 0 && page.members.length <= 200, 'WORKBOOK_MEMBERSHIP_PAGE_UNVERIFIED');
        return page.members;
      });
      requireProof(ids.length === receipt.employeesCount && new Set(ids).size === ids.length &&
        hash(JSON.stringify([...ids].sort()), 'sha1') === receipt.sourceIdentityDigest &&
        ids.every(id => people.docs.some(doc => {
          const p = doc.data();
          return canonicalEmployeeId(p.employeeIdNormalized || p.employeeId) === id && p.staffProfile && p.staffDataHash;
        })), 'WORKBOOK_MEMBERSHIP_MISMATCH');

      requireProof(bindings.size === 1, 'SINGLE_AUTH_BINDING_NOT_IDENTIFIED');
      const bindingSnap = bindings.docs[0];
      const binding = bindingSnap.data();
      const employee = people.docs.find(doc => doc.id === binding.employeeDocumentId);
      requireProof(employee?.data()?.staffDataHash, 'STAFF_BINDING_NOT_IN_DIRECTORY');
      const { old, current } = reconstructPriorDirectory(people, receipt, employee);
      const employeeData = employee.data();
      const uid = employeeData.authUid;
      const employeeId = canonicalEmployeeId(employeeData.employeeIdNormalized || employeeData.employeeId);
      const principal = (await tx.get(db.doc('employeeAccessPrincipals/' + uid))).data();
      requireProof(binding?.schemaVersion === 1 && bindingSnap.id === uid && binding.uid === uid &&
        binding.employeeDocumentId === employee.id &&
        binding.employeeId === employeeId && binding.createdAt?.isEqual(state.invalidatedAt) &&
        people.docs.filter(doc => doc.data().authUid === uid).length === 1, 'AUTH_BINDING_REGISTRY_MISMATCH');
      requireProof(principal?.uid === uid && principal.employeeId === employeeId &&
        principal.employeeDocumentId === employee.id && principal.isActive === true &&
        principal.accessApproved === true, 'LIVE_ACCESS_PRINCIPAL_MISMATCH');
      const account = await app.auth().getUser(uid);
      const normalizeEmail = email => String(email || '').trim().toLowerCase();
      requireProof(account.uid === uid && !account.tenantId && account.disabled === false &&
        normalizeEmail(account.email) && normalizeEmail(account.email) === normalizeEmail(employeeData.email),
      'FIREBASE_ACCOUNT_BINDING_MISMATCH');

      const evidence = {
        schemaVersion: 1, method: 'verified_initial_auth_uid_binding', sourceGeneration: state.generation,
        activationId, workbookSha256: importHash, directorySnapshotCount: current.rows,
        priorDigest: old.digest, currentDigest: current.digest, membershipDigest: receipt.sourceIdentityDigest,
        invalidatedAt: state.invalidatedAt,
      };
      if (commit) {
        requireProof(state.generation === verifiedGeneration && current.digest === verifiedCurrentDigest,
          'READ_ONLY_PROOF_CHANGED');
        tx.create(auditRef, { ...evidence, recordedAt: admin.firestore.FieldValue.serverTimestamp() });
        tx.update(receiptRef, { directorySnapshotDigest: current.digest, latestDirectoryReadback: auditRef.id });
      }
      return { status: commit ? 'committed' : 'verified_read_only', evidenceId: auditRef.id,
        ...evidence, invalidatedAt: state.invalidatedAt.toDate().toISOString() };
    }, commit ? { maxAttempts: 1 } : { readOnly: true });
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await db.terminate();
    await app.delete();
  }
}

run({ commit: process.argv.includes('--commit-verified-readback') }).catch(error => {
  console.error(error.code === 'ERR_ASSERTION' ? error.message : String(error.code || 'READBACK_OPERATION_FAILED'));
  process.exitCode = 1;
});
