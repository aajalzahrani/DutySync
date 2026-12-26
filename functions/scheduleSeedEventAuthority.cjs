'use strict';

const rosters = ['cc', 'gc', 'ambulatory', 'admin'];
const types = [...rosters, 'staff_data'];

// Read existing protected evidence inside the activation transaction so a
// concurrent recertification or account change forces the transaction to retry.
async function verifySeedEventAuthority({ db, tx, seed, calendar, now = Date.now() }) {
  const [manifest, state, ...receiptSnapshots] = await tx.getAll(
    db.doc('newEventEmployeeSearchManifests/event_global'),
    db.doc('newEventSearchSourceState/event_global'),
    ...types.map(type => db.doc('newEventSourceImportReceipts/' + type)),
  );
  const index = manifest.data();
  const source = state.data();
  const revisionId = index?.sourceRevisionId;
  if (index?.status !== 'ready' || index.complete !== true || index.rosterCertified !== true ||
      source?.status !== 'ready' || !source.sourceVersion || source.sourceVersion !== index.sourceVersion ||
      source.revisionId !== revisionId || !/^[a-f0-9]{64}$/.test(index.sealDigest || '') ||
      source.sealDigest !== index.sealDigest ||
      !/^[a-zA-Z0-9_-]{12,100}$/.test(revisionId || '')) {
    throw new Error('SEED_EVENT_INDEX_NOT_READY');
  }
  const published = (await tx.get(db.doc('newEventSearchSourceRevisions/' + revisionId))).data();
  const receipts = Object.fromEntries(types.map((type, i) => [type, receiptSnapshots[i].data()]));
  if (published?.certified !== true || !Number.isSafeInteger(published.validUntilMs) || published.validUntilMs <= now ||
      published.sourceVersion !== index.sourceVersion || !published.sealDigest ||
      published.sealDigest !== index.sealDigest || !calendar.continuity(published, receipts)) {
    throw new Error('SEED_EVENT_INDEX_PROOF_CHANGED');
  }
  for (const type of rosters) {
    const binding = seed?.workbooks?.[type];
    const receipt = receipts[type];
    if (!binding || binding.workbookHash !== receipt.sourceWorkbookSha256 || binding.activationId !== receipt.importId) {
      throw new Error('SEED_EVENT_ROSTER_LINK_CHANGED_' + type);
    }
  }
  const directory = receipts.staff_data;
  if (!directory || directory.resultOk !== true || directory.readbackVerified !== true ||
      !directory.sourceIdentityDigest || directory.sourceIdentityDigest !== directory.readbackIdentityDigest ||
      directory.source !== 'google_drive' || seed?.workbooks?.staff_data?.activationId !== directory.activationId ||
      seed?.workbooks?.staff_data?.activationId !== directory.importId) {
    throw new Error('SEED_EVENT_STAFF_LINK_CHANGED');
  }
  return { revisionId, sourceVersion: index.sourceVersion, sealDigest: published.sealDigest };
}

module.exports = { verifySeedEventAuthority };
