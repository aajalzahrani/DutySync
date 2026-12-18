'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { createRequire } = require('node:module');
const admin = createRequire(require.resolve('../functions/package.json'))('firebase-admin');
const project = 'demo-dutysync-consolidated-cutover';
assert.equal(process.env.GCLOUD_PROJECT, project);
assert.match(process.env.FIRESTORE_EMULATOR_HOST || '', /^127\.0\.0\.1:\d+$/);
const staged = name => require(path.resolve(process.argv[2], name));
const { createRuntimeLoader } = staged('scheduleCutoverRuntimeBindings.cjs');
const { FOLDER } = staged('legacyProtectedProvider.cjs');
const { writePersonnelPolicy } = staged('personnelPolicyReconciliation.cjs');
const { PRIVATE_BUCKET } = staged('privateWorkbookBlobs.cjs');
const { verifySeedEventAuthority } = staged('scheduleSeedEventAuthority.cjs');
const calendar = staged('newEventCalendarProof.cjs');
const { createDashboardCoverageReadHandler } = require('../functions/dashboardCoverageRead.js');
const { createPersonnelFilePlatform } = require('../functions/personnelFilePlatform.js');
const { createEmployeeAuthorityMutationHandler } = require('../functions/employeeAuthorityMutation.js');
const { canonicalEmployeeId, evaluateEmployeeAccess } = require('../functions/employeeIdentity');
admin.initializeApp({ projectId: project });
const db = admin.firestore();

class HttpsError extends Error {
  constructor(code, message = code) {
    super(message);
    this.code = code;
  }
}

async function verifyDashboard() {
  const uid = 'fixture-dashboard-owner';
  const employeeId = '92001';
  const date = '2026-12-14';
  const version = randomUUID();
  const root = db.doc('scheduleDatasets/' + version);
  const mode = db.doc('scheduleImportCutover/current');
  const manifest = db.doc('scheduleImportManifests/current');
  const principal = db.doc('employeeAccessPrincipals/' + uid);
  const batch = db.batch();
  batch.set(root, { status: 'committed', family: 'roster' });
  batch.set(mode, { mode: 'versioned', revision: 1 });
  batch.set(manifest, { schema: 1, sequence: 1, families: { roster: { version } } });
  batch.set(db.doc('employees/' + employeeId), { authUid: uid, employeeId, role: 'owner', isActive: true });
  batch.set(principal, { uid, employeeId, employeeDocumentId: employeeId, role: 'owner',
    isActive: true, accessApproved: true, sourceAccessRequired: false, legacyAccessAllowed: true });
  for (const rosterType of ['cc', 'gc', 'admin', 'ambulatory']) {
    batch.set(root.collection('rosterDailyCoverage').doc(date + '_' + rosterType), {
      date, rosterType, onDutyStaffDay: [], onDutyStaffNight: [], coverageStaff: [], orienteeStaff: [],
    });
  }
  await batch.commit();
  const read = createDashboardCoverageReadHandler({ db, admin, HttpsError, now: () => new Date(date + 'T08:00:00Z') });
  const payload = { slots: [{ date, area: 'all', shift: 'DAY' }] };
  const auth = { auth: { uid, token: {} } };
  const result = await read(payload, auth);
  assert.equal(result.completeness, 'complete');
  assert.equal(result.coverage.length, 1);
  assert.equal((await db.collection('rosterDailyCoverage').limit(1).get()).empty, true);
  await root.update({ status: 'building' });
  await assert.rejects(() => read(payload, auth), { code: 'failed-precondition' });
  await root.update({ status: 'committed' });
  await principal.update({ manuallyDisabled: true });
  await assert.rejects(() => read(payload, auth), { code: 'permission-denied' });

  const member = { employeeId: '94002', employeeIdNormalized: '94002', shiftCode: '9Q' };
  await root.collection('rosterDailyCoverage').doc(date + '_cc').update({ onDutyStaffDay: [member] });
  const personnel = createPersonnelFilePlatform({ admin, db, HttpsError, canonicalEmployeeId, evaluateEmployeeAccess,
    functionsV1: { firestore: { document: () => ({ onUpdate: handler => handler }) } },
    normalizeRole: value => value, todayIsoRiyadh: () => date,
    resolveAuthenticatedEmployee: async () => ({ id: member.employeeId, data: { ...member, role: 'employee' } }),
  });
  assert.equal((await personnel.helpers.resolveControlActor({}, {})).accessReason, 'duty_9q');
  await root.collection('rosterDailyCoverage').doc(date + '_cc').update({ onDutyStaffDay: [] });
  await assert.rejects(() => personnel.helpers.resolveControlActor({}, {}), { code: 'permission-denied' });
  await Promise.all([mode.delete(), manifest.delete()]);
}

async function verifyStaffEdit() {
  const caller = 'fixture-staff-operator';
  const owner = db.doc('employees/93001');
  const employee = db.doc('employees/93002');
  await Promise.all([
    owner.set({ authUid: caller, employeeId: owner.id, role: 'operation' }),
    employee.set({ employeeId: employee.id, role: 'employee', department: 'Prior' }),
  ]);
  const principal = db.doc('employeeAccessPrincipals/' + caller);
  await principal.set({ uid: caller, employeeId: owner.id, employeeDocumentId: owner.id, role: 'operation',
    isActive: true, accessApproved: true, sourceAccessRequired: false, legacyAccessAllowed: true });
  const mutate = createEmployeeAuthorityMutationHandler({ admin, db, canonicalEmployeeId, evaluateEmployeeAccess,
    normalizeRole: value => value, todayIsoRiyadh: () => '2026-12-14', HttpsError });
  const request = { action: 'upsert_records', records: [{ documentId: employee.id, fields: { department: 'Next' } }] };
  const context = { auth: { uid: caller } };
  await mutate(request, context);
  const revision = db.doc('scheduleStaffDirectoryAuthority/current');
  assert.equal((await revision.get()).data().sequence, 1);
  const edit = (await db.collection('scheduleStaffDirectoryEdits').limit(1).get()).docs[0].data();
  assert.deepEqual(edit.rows[0].fields, { department: 'Next' });
  await mutate(request, context);
  assert.equal((await revision.get()).data().sequence, 1);
  await principal.update({ manuallyDisabled: true });
  request.records[0].fields.department = 'Rejected';
  await assert.rejects(() => mutate(request, context), { code: 'permission-denied' });
  assert.equal((await employee.get()).data().department, 'Next');
}

async function run() {
  await verifyDashboard();
  await verifyStaffEdit();
  const types = { cc: 'roster', gc: 'roster', ambulatory: 'roster', admin: 'roster', staff_data: 'staff', personnel_file: 'personnel' };
  const versions = { roster: randomUUID(), staff: randomUUID(), personnel: randomUUID() };
  const releaseId = 'emulator-only', actor = 'fixture-owner';
  const accepted = { releaseId, compatibleExecutors: true, readerCutoverVerified: true, legacyWriterFencingVerified: true,
    recoveryWriterFencingVerified: true, legacyExecutorsReconciled: true, shadowSeed: { id: randomUUID(), versions } };
  const authorize = async (candidate, release) => candidate === actor && release === releaseId ? accepted : null;
  const verifyStoreAvailability = async () => ({
    releaseId, allEmployeeStoresVerified: true, policyRevision: 5, version: '1.28.88', androidBuild: 138, iosBuild: 138,
  });
  const settings = { android: { minimumApplicationVersion: '1.28.88', minimumVersionCode: 138 },
    ios: { minimumApplicationVersion: '1.28.88', minimumBuildNumber: 138 } };
  const batch = db.batch();
  const set = (ref, data) => batch.set(db.doc(ref), data);
  set('appControlRuntime/current', { status: 'published', mode: 'mandatory_store', revision: 5, ...settings });
  set('settings/appVersionControl', { forceUpdate: true, appControlRevision: 5, minimumAndroidVersionCode: 138, minimumIosBuildNumber: 138 });
  set('settings/oneDriveScheduleSync', { enabled: false });
  set('googleDriveScheduleSync/control', { autoEnabled: true });
  set('googleDriveScheduleSync/legacyProtectedRelease', { legacyWritersFenced: true });
  set('scheduleImportClientMode/current', { mode: 'legacy', providerPolicy: 'google_only_v1', enabled: true });
  set('scheduleOperationalEdits/current', { sequence: 9 });
  set('scheduleImportFreshnessControl/workbookChannels', { web: true, driveStagingEnabled: true });
  set('scheduleImportFreshnessControl/current', { providerPolicy: 'google_only_v1', cutoverReadyReleaseId: releaseId,
    officialScopes: Object.fromEntries(Object.entries(types).map(([type, family]) => [type, family === 'roster' ? type + '_2026_p9' : type])),
    providerBindings: { privateBucket: PRIVATE_BUCKET, maxWorkbookBytes: 1024, channelDriveRecovery: {
      transport: 'apps_script_owner_v1', owner: 'dutysyncapp@gmail.com', qualifiedWriter: true,
      folderId: '1ij5aMf3nsCQqt0JWr48HybI-jwMPEGZj', publicationMode: 'single_scope_v1',
      endpoint: 'https://script.google.com/macros/s/SyntheticEmulatorOnlyExample/exec',
      secretVersion: 'projects/440521834388/secrets/dutysync-b138-owner-drive-writer/versions/1',
    } } });

  for (const [family, version] of Object.entries(versions)) {
    set('scheduleDatasets/' + version, { family, status: 'shadow_verification_only', shadowSourceReadTime: admin.firestore.Timestamp.now() });
  }
  const driveHeads = {};
  const revisionId = 'revision_fixture_only';
  const sourceVersion = 'fixture-emulator-only';
  const sealDigest = 'a'.repeat(64);
  const validUntilMs = Date.now() + 180000;
  const revision = { sourceVersion, sealDigest, certified: true, validUntilMs, sourceContract: calendar.CONTRACT, rosterCalendarDigests: {}, rosterWorkbookHashes: {},
    rosterSemanticHashes: {}, rosterImportIds: {}, rosterSourceKinds: {} };
  const dates = Array.from({ length: 42 }, (_, i) => new Date(Date.UTC(2026, 11, 13 + i)).toISOString().slice(0, 10));
  for (const [type, family] of Object.entries(types)) {
    const hash = createHash('sha256').update(type).digest('hex');
    const importId = 'fixture-import-' + type;
    const fields = { source: 'google_drive', importId, sourceWorkbookSha256: hash };
    const scope = { type, year: family === 'roster' ? 2026 : null, period: family === 'roster' ? 9 : null };
    const key = family === 'roster' ? type + '_2026_p9' : type;
    const document = family === 'roster' ? 'rosterUploads/' + key : 'settings/' + (family === 'staff' ? 'staffDataDirectory' : 'personnelFile');
    set(document, { ...fields, year: scope.year, period: scope.period, rosterType: type, currentPhase: 'completed' });
    set('googleDriveScheduleSync/protected_' + key, { status: 'imported', importId,
      metadata: { sha256: hash, id: 'previous-file-id', revision: 'previous-revision' } });
    if (type !== 'personnel_file') {
      const receipt = { type, ...fields, resultOk: true, activationId: importId, readbackVerified: true,
        sourceIdentityDigest: hash, readbackIdentityDigest: hash, warningsCount: 0, errorsCount: 0, rowsCount: 1, contentHash: hash };
      if (family === 'roster') {
        Object.assign(receipt, { period: 9, year: 2026, sourceRosterDates: dates, sourcePhysicalCalendarVerified: true });
        receipt.sourceCalendarProof = { version: 1, type, raw: hash, dates, period: 9, year: 2026, method: 'full_date_cells' };
        revision.rosterCalendarDigests[type] = calendar.digest(receipt.sourceCalendarProof);
        revision.rosterWorkbookHashes[type] = hash;
        revision.rosterSemanticHashes[type] = hash;
        revision.rosterImportIds[type] = importId;
        revision.rosterSourceKinds[type] = 'google_drive';
      }
      set('newEventSourceImportReceipts/' + type, receipt);
    }
    const id = 'synthetic-file-' + type;
    const name = type + '.xlsx';
    driveHeads[type] = { row: { id, name, parents: [FOLDER], trashed: false, headRevisionId: 'newhead',
      sha256Checksum: hash, md5Checksum: 'f'.repeat(32), size: '1', version: '2',
      verified: { ...scope, fileName: name, version: '2', revision: 'newhead', contentHash: hash } },
      freshness: { ...scope, source: 'google_drive', evidenceKind: 'drive_blob_head_revision',
        revision: id + '/newhead', sha256: hash, contentHash: hash, validation: 'valid',
        freshnessAt: '2026-12-14T00:00:00Z' } };
  }
  set('newEventEmployeeSearchManifests/event_global', { status: 'ready', complete: true, rosterCertified: true, sourceRevisionId: revisionId, sourceVersion, sealDigest });
  set('newEventSearchSourceState/event_global', { status: 'ready', sourceVersion, revisionId, sealDigest });
  set('newEventSearchSourceRevisions/' + revisionId, revision);
  set('employees/owner', { active: true });
  await batch.commit();

  const inventoryDigest = 'e'.repeat(64);
  let mismatch = true;
  const loader = createRuntimeLoader({ db, admin, roster: {}, staff: {}, personnel: {}, lease: {},
    bucketFor: async name => ({ name }), scopeResolver: async () => {}, scopeProofs: {},
    trustedCutover: { authorizeRelease: authorize, verifyStoreAvailability },
    driveRead: async ({ type, inventoryOnly }) => inventoryOnly
      ? { folderId: FOLDER, complete: true, inventoryDigest, inventory: [driveHeads[type].row] }
      : { inventoryDigest: mismatch ? 'a'.repeat(64) : inventoryDigest, freshness: driveHeads[type].freshness },
  });
  const { release: controller, seeder: rescue } = await loader({ mode: 'legacy', releaseId, providerPolicy: 'google_only_v1' });
  const start = await controller.startDrain({ actor, releaseId, expectedRevision: 0, windowEnd: Date.now() + 180000, notificationId: 'emulator-only' });
  const seedRequest = { actor, releaseId, expectedRevision: start.revision, shadowVersions: versions };
  await assert.rejects(() => rescue.seed(seedRequest), /SEED_GOOGLE_HEAD_CHANGED_DURING_INVENTORY/);
  mismatch = false;
  const seeded = await rescue.seed(seedRequest);
  const sealedSeed = (await db.doc('scheduleImportCutoverSeeds/' + seeded.seedId).get()).data();
  const bound = await db.runTransaction(tx => verifySeedEventAuthority({ db, tx, seed: sealedSeed, calendar }), { readOnly: true });
  assert.equal(bound.revisionId, revisionId);
  assert.equal(sealedSeed.workbooks.cc.freshness.revision, driveHeads.cc.freshness.revision);
  assert.equal((await db.doc('googleDriveScheduleSync/protected_cc_2026_p9').get()).data().metadata.revision, 'previous-revision');
  await assert.rejects(() => db.runTransaction(tx => verifySeedEventAuthority({ db, tx, seed: sealedSeed, calendar, now: validUntilMs }),
    { readOnly: true }), /SEED_EVENT_INDEX_PROOF_CHANGED/);
  const activation = { actor, releaseId, expectedRevision: start.revision, seedId: seeded.seedId };
  const cc = driveHeads.cc;
  const originalRevision = cc.freshness.revision;
  cc.row.headRevisionId = cc.row.verified.revision = 'later';
  cc.freshness.revision = cc.row.id + '/later';
  await assert.rejects(() => controller.activate(activation), /SEED_GOOGLE_APPROVED_HEAD_CHANGED_cc/);
  const copiedWorkbook = db.doc('scheduleDatasets/' + versions.roster + '/rosterUploads/cc_2026_p9');
  const beforeRefresh = await copiedWorkbook.get();
  const refreshed = await rescue.seed(seedRequest);
  assert.equal(refreshed.digest, seeded.digest);
  assert.ok((await copiedWorkbook.get()).updateTime.isEqual(beforeRefresh.updateTime));
  assert.notEqual(originalRevision, cc.freshness.revision);
  assert.equal((await db.doc('scheduleImportCutoverSeeds/' + seeded.seedId).get()).data().workbooks.cc.freshness.revision,
    cc.freshness.revision);
  const certifiedRevision = db.doc('newEventSearchSourceRevisions/' + revisionId);
  await certifiedRevision.update({ validUntilMs: 1 });
  await assert.rejects(() => controller.activate(activation), /SEED_EVENT_INDEX_PROOF_CHANGED/);
  await certifiedRevision.update({ validUntilMs });
  const reviewAuthority = db.doc('schedulePersonnelReviewAuthority/current');
  await reviewAuthority.set({ sequence: 1 });
  await assert.rejects(() => controller.activate(activation), /SEED_AUXILIARY_FENCE_CHANGED/);
  await reviewAuthority.delete();
  const active = await controller.activate(activation);
  assert.equal(active.mode, 'versioned');
  assert.equal((await db.doc('scheduleImportManifests/current').get()).data().eventsSource.revisionId, revisionId);
  assert.equal((await db.doc('googleDriveScheduleSync/control').get()).data().autoEnabled, false);

  await writePersonnelPolicy({ db, admin, patch: { enabled: true }, fields: { enabled: true },
    actor: { id: 'owner', ref: db.doc('employees/owner') }, audit: async () => {}, HttpsError: Error, ownerAccess: person => person?.active === true });
  assert.equal((await db.doc('scheduleOperationalEdits/current').get()).data().sequence, 10);
  assert.equal((await db.doc('scheduleDatasets/' + versions.personnel + '/settings/personnelFile').get()).data().enabled, true);
  const incident = db.doc('employeeRosters/emulator_drift');
  await incident.set({ fixture: 'newer-unreconciled-change' });
  await assert.rejects(() => rescue.verifyLegacyRecovery({ actor, releaseId, expectedRevision: active.revision }), /RECOVERY_LEGACY_CONTENT_NOT_RECONCILED/);
  await incident.delete();
  const recovery = { actor, releaseId, expectedRevision: active.revision };
  const check = await rescue.verifyLegacyRecovery(recovery);
  await reviewAuthority.set({ sequence: 1 });
  await assert.rejects(() => controller.restoreLegacy({ ...recovery, recoveryId: check.recoveryId }),
    /RECOVERY_AUXILIARY_FENCE_CHANGED/);
  const refreshedRecovery = await rescue.verifyLegacyRecovery(recovery);
  const restored = await controller.restoreLegacy({ ...recovery, recoveryId: refreshedRecovery.recoveryId });
  assert.equal(restored.mode, 'legacy');
  assert.equal((await db.doc('settings/personnelFile').get()).data().enabled, true);
  assert.equal((await db.doc('googleDriveScheduleSync/control').get()).data().autoEnabled, true);
  assert.equal((await db.doc('settings/oneDriveScheduleSync').get()).data().enabled, false);
  console.log(JSON.stringify({ status: 'PASS', scope: 'isolated exact staged cutover, seed and Personnel executor',
    shadowReused: true, eventProofChecked: true, postCutoverPersonnelEditPreserved: true, unreconciledChangeBlockedRollback: true,
    googleOnlyOnRecovery: true, expiredEventsCertificateRejectedByUpdatedGuard: true,
    dashboardCommittedGenerationRead: true, dashboardIncompleteRootRejected: true, dashboardRevokedPrincipalRejected: true,
    personnelUsesCommittedDuty: true, staffProfileEditsJournaledOnce: true, auxiliaryEditsFenceActivation: true,
    changedDriveRevisionBeforeActivationRejected: true, sameBytesDriveHeadReboundWithoutDataWrites: true,
    laterPersonnelWatermarkInvalidatesRollbackProof: true }));
}

run().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.terminate());
