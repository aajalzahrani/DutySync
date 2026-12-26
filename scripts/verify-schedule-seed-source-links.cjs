'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const load = createRequire(require.resolve('../functions/package.json'));
const admin = load('firebase-admin');
const HASH = /^[a-f0-9]{64}$/;
const rosters = ['cc', 'gc', 'ambulatory', 'admin'];
const types = [...rosters, 'staff_data', 'personnel_file'];

async function verify(db, accepted, calendar) {
  const candidates = types.map(type => {
    const roster = rosters.includes(type);
    const input = accepted.filter(row => roster ? new RegExp('^' + type + '_20\\d{2}_p(?:[1-9]|10)$').test(row.scope) : row.scope === type);
    assert.ok(input.length === 1 && HASH.test(input[0].receiptId), 'AMBIGUOUS_PROTECTED_RECEIPT_' + type);
    const { scope, receiptId } = input[0];
    const active = roster ? 'rosterUploads/' + scope : 'settings/' + (type === 'staff_data' ? 'staffDataDirectory' : 'personnelFile');
    return { type, scope, roster, active, receiptId };
  });
  const manifestPath = 'newEventEmployeeSearchManifests/event_global';
  const statePath = 'newEventSearchSourceState/event_global';
  return db.runTransaction(async tx => {
    const records = new Map();
    const paths = new Set([manifestPath, statePath]);
    for (const row of candidates) {
      paths.add(row.active);
      paths.add('googleDriveScheduleSync/protected_' + row.scope);
      paths.add('scheduleWorkbookChannelReceipts/' + row.receiptId);
      if (row.type !== 'personnel_file') paths.add('newEventSourceImportReceipts/' + row.type);
    }
    for (const snap of await tx.getAll(...Array.from(paths, name => db.doc(name)))) {
      records.set(snap.ref.path, snap.data());
    }
    const manifest = records.get(manifestPath);
    const state = records.get(statePath);
    const version = manifest?.sourceRevisionId || manifest?.revision;
    const revision = /^[a-zA-Z0-9_-]{12,100}$/.test(version || '') ?
      (await tx.get(db.doc('newEventSearchSourceRevisions/' + version))).data() : null;
    const eventReceipts = Object.fromEntries(rosters.map(type => [type, records.get('newEventSourceImportReceipts/' + type)]));
    const rows = candidates.map(row => {
      const active = records.get(row.active);
      const ledger = records.get('googleDriveScheduleSync/protected_' + row.scope);
      const channel = records.get('scheduleWorkbookChannelReceipts/' + row.receiptId);
      const event = records.get('newEventSourceImportReceipts/' + row.type);
      const canonical = channel?.canonical;
      const calendarProof = row.roster ? calendar.certifiableReceiptProof(event, row.type) : null;
      const sha256 = active?.sourceWorkbookSha256;
      const importId = active?.importId;
      const source = active?.source || active?.lastSource || active?.lastSyncSource;
      const completed = row.roster ? active?.currentPhase === 'completed' : Boolean(active && active.sourceApplicationIncomplete !== true);
      const protectedContentBinding = Boolean(source === 'google_drive' && completed && HASH.test(sha256 || '') &&
        typeof importId === 'string' && importId && ledger?.status === 'imported' && ledger.importId === importId && ledger.metadata?.sha256 === sha256);
      const canonicalChannelBinding = Boolean(channel?.id === row.receiptId && canonical?.receiptId === row.receiptId &&
        canonical?.scopeKey === row.scope && canonical.sha256 === sha256 && canonical.fileId === ledger?.metadata?.id &&
        canonical.revision === ledger?.metadata?.revision && canonical.order === channel?.acceptanceOrder);
      const eventReceiptLinked = row.type === 'personnel_file' ? null : Boolean(event?.source === source && event?.resultOk === true &&
        event.importId === importId && (row.roster ? event.sourceWorkbookSha256 === sha256 && calendarProof :
          event.activationId === importId && event.readbackVerified === true && event.sourceIdentityDigest === event.readbackIdentityDigest));
      return { type:row.type, scope:row.scope, activePath:row.active, activeComplete:completed,
        protectedContentBinding, canonicalChannelBinding, eventReceiptLinked,
        ledgerStatus:ledger?.status || null, canonicalReceiptStatus:channel?.status || null,
        canonicalChecks: { identified: channel?.id === row.receiptId && canonical?.receiptId === row.receiptId,
          sameScope: canonical?.scopeKey === row.scope, sameRawWorkbook: Boolean(sha256 && canonical?.sha256 === sha256),
          sameDriveFile: Boolean(canonical?.fileId && canonical.fileId === ledger?.metadata?.id),
          sameProviderRevision: Boolean(canonical?.revision && canonical.revision === ledger?.metadata?.revision),
          acceptanceOrderMatches: Number.isSafeInteger(canonical?.order) && canonical.order === channel?.acceptanceOrder },
        eventChecks: row.type === 'personnel_file' ? null : { present: Boolean(event), year: event?.year ?? null, period: event?.period ?? null,
          sameImport: Boolean(importId && event?.importId === importId),
          sameRawWorkbook: row.roster ? Boolean(sha256 && event?.sourceWorkbookSha256 === sha256) : null,
          calendarProofMethod: calendarProof?.method || null } };
    });
    return { rows, checkedReadOnly:true, currentIndexReady:manifest?.status === 'ready' && manifest?.complete === true &&
      manifest?.rosterCertified === true && state?.status === 'ready' && Boolean(manifest.sourceVersion) && manifest.sourceVersion === state.sourceVersion,
      currentIndexRevision:version || null,
      publishedRosterReceiptContinuity:calendar.continuity(revision, eventReceipts),
      publishedRevisionIdentityLinks:Boolean(revision?.sourceVersion && revision.sourceVersion === manifest?.sourceVersion &&
        revision.sealDigest && revision.sealDigest === manifest?.sealDigest),
      makesSeedOrAuthorizesActivation:false };
  }, { readOnly:true });
}

if (require.main === module) {
  assert.ok(!process.env.FIRESTORE_EMULATOR_HOST, 'UNEXPECTED_FIRESTORE_EMULATOR');
  const input = JSON.parse(fs.readFileSync(process.argv[2], 'utf8').replace(/^\uFEFF/, ''));
  const calendar = require(require('node:path').resolve(process.argv[3]));
  const app = admin.initializeApp({projectId:'staff-request-app',credential:admin.credential.applicationDefault()});
  const db = app.firestore();
  verify(db, input, calendar).then(row => process.stdout.write(JSON.stringify(row, null, 2) + '\n')).catch(error => {
    console.error(error.code || error.message);
    process.exitCode = 1;
  }).finally(() => db.terminate());
}

module.exports = { verify };
