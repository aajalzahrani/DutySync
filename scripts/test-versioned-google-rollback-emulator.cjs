'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const admin = require('firebase-admin');

assert.equal(process.env.GCLOUD_PROJECT, 'demo-dutysync-staged-rollback');
assert.match(process.env.FIRESTORE_EMULATOR_HOST || '', /^127\.0\.0\.1:\d+$/);
const packagePath = process.argv[2];
const writerPath = process.argv[3];
const { createVersionedImportStore } = require(path.join(packagePath, 'versionedScheduleStore.js'));
const { journalPatches, patchDigest } = require(path.join(packagePath, 'operationalEditReconciliation.cjs'));
admin.initializeApp({ projectId: 'demo-dutysync-staged-rollback' });
const db = admin.firestore();

async function run() {
  const [prev, current, operationId] = Array.from({ length: 3 }, randomUUID);
  const root = version => db.doc('scheduleDatasets/' + version);
  const manifest = db.doc('scheduleImportManifests/current');
  const watermark = db.doc('scheduleOperationalEdits/current');
  const route = 'employeeRosters/fixture';
  const roster = version => db.doc(root(version).path + '/' + route);
  const initial = db.batch();
  initial.set(db.doc('settings/oneDriveScheduleSync'), { enabled: false, importLockJobId: 'test-rollback',
    importLockUntil: admin.firestore.Timestamp.fromMillis(Date.now() + 180000) });
  const families = { roster: { version: current, previousVersion: prev } };
  if (writerPath) {
    families.personnel = { version: randomUUID() };
    initial.set(db.doc('scheduleImportCutover/current'), { mode: 'versioned' });
    initial.set(db.doc(route), { duty: 'D' });
  }
  initial.set(manifest, { schema: 1, sequence: 2, families });
  initial.set(watermark, { sequence: 0, rosterJournalStartSequence: 0 });
  initial.set(root(prev), { family: 'roster', status: 'committed', proofDigest: 'a'.repeat(64), workbookEntries: {}, reconciledRosterEditSequence: 0 });
  initial.set(root(current), { family: 'roster', status: 'committed', proofDigest: 'b'.repeat(64), workbookEntries: {} });
  initial.set(roster(prev), { duty: 'D', unrelatedWorkbookValue: 'prior' });
  initial.set(roster(current), { duty: 'D', unrelatedWorkbookValue: 'replacement' });
  await initial.commit();

  if (writerPath) {
    const { runVersionedSwapTransaction } = require(path.join(writerPath, 'versionedSwapTransaction.cjs'));
    await assert.rejects(runVersionedSwapTransaction(db, admin, tx => tx.update(db.doc(route), { duty: 'N' })), /legacy roster write/);
    assert.equal((await watermark.get()).data().sequence, 0);
    await runVersionedSwapTransaction(db, admin, (tx, scopedDb) => {
      tx.update(scopedDb.collection('employeeRosters').doc('fixture'), { duty: 'N' });
    });
    assert.equal((await db.doc(route).get()).data().duty, 'D');
    const entries = (await db.collection('scheduleOperationalEditJournal').get()).docs;
    assert.equal(entries.length, 1);
    assert.equal(entries[0].data().schema, 3);
    assert.equal(entries[0].data().rosterVersion, current);
  } else await db.runTransaction(async tx => {
    const snapshot = await tx.get(roster(current));
    const patches = journalPatches([{ key: route, writes: [{ method: 'update', args: [{ duty: 'N' }] }] }], [snapshot]);
    tx.update(roster(current), { duty: 'N' });
    tx.update(watermark, { sequence: 1, unreconciledRosterEditSequence: 1 });
    tx.create(db.doc('scheduleOperationalEditJournal/fixture'), { type: 'swap', schema: 2,
      editSequence: 1, patches, patchDigest: patchDigest(patches) });
  });

  const store = createVersionedImportStore({ db, admin,
    validatePublish: async () => assert.fail('Rollback must not publish a workbook'),
    verifyFreshness: async () => assert.fail('Rollback must not read a new workbook'),
    authorizeRollback: async ({ approval }) => approval === 'fixture-approved' });
  const request = { type: 'cc', expectedVersion: current, operationId, leaseId: 'test-rollback' };
  await assert.rejects(store.rollback({ ...request, approval: 'missing' }), /ROLLBACK_UNAUTHORIZED/);
  assert.equal((await manifest.get()).data().families.roster.version, current);
  const result = await store.rollback({ ...request, approval: 'fixture-approved' });
  assert.notEqual(result.to, current);
  assert.equal((await manifest.get()).data().families.roster.version, result.to);
  assert.deepEqual((await roster(result.to).get()).data(), { duty: 'N', unrelatedWorkbookValue: 'prior' });
  assert.deepEqual((await roster(current).get()).data(), { duty: 'N', unrelatedWorkbookValue: 'replacement' });
  assert.equal((await watermark.get()).data().sequence, 1);
  const replay = await store.rollback({ ...request, approval: 'fixture-approved' });
  assert.equal(replay.replayed, true);
  assert.equal(replay.to, result.to);
  console.log(JSON.stringify({ status: 'PASS', store: 'exact deployed Google candidate source',
    liveWriterPackageJournalContractExercised: Boolean(writerPath),
    verified: ['authorization', 'post-publication journaled duty change retained', 'target workbook fields restored', 'source preserved', 'watermark preserved', 'idempotent rollback'] }));
}

run().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.terminate());
