'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createRequire } = require('node:module');
const load = createRequire(require.resolve('../functions/package.json'));
const admin = load('firebase-admin');
const { createScheduleOperationGuard } = require('../functions/scheduleOperationGuard.cjs');
const { createRosterOperationScope } = require('../functions/rosterOperationScope.cjs');
const { readOnlyEducationDatabase } = require('../functions/educationCoverageCallable');
const { createNewEventEffectiveDutyAdapter } = require('../functions/newEventEffectiveDutyAdapter');
const project = 'demo-dutysync-unified-fence';
assert.equal(process.env.GCLOUD_PROJECT, project);
assert.match(process.env.FIRESTORE_EMULATOR_HOST || '', /^127\.0\.0\.1:\d+$/);
admin.initializeApp({ projectId: project });
const db = admin.firestore();

async function run() {
  const version = randomUUID();
  const pending = randomUUID();
  const membership = db.doc('membership/fixture');
  const edit = db.doc('scheduleOperationalEdits/current');
  const manifest = db.doc('scheduleImportManifests/current');
  const live = db.doc('rosterDailyCoverage/fixture');
  const root = db.doc('scheduleDatasets/' + version);
  const stage = db.doc('scheduleDatasets/' + pending);
  const ready = root.collection('rosterDailyCoverage').doc('fixture');
  const batch = db.batch();
  batch.set(db.doc('scheduleImportCutover/current'), { mode: 'versioned', revision: 5 });
  batch.set(manifest, { schema: 1, sequence: 12, families: { roster: { version } } });
  batch.set(edit, { sequence: 7 });
  batch.set(membership, { active: true });
  batch.set(live, { value: 'legacy' });
  batch.set(root, { status: 'committed', family: 'roster' });
  batch.set(ready, { value: 'committed' });
  batch.set(stage, { status: 'building', family: 'roster' });
  await batch.commit();

  const guard = createScheduleOperationGuard({ db, authorize: async ({ actor, tx }) => actor === 'fixture' && (await tx.get(membership)).data()?.active,
    operationWriters: {
      prohibited: ({ tx }) => tx.update(live, { value: 'incorrect' }),
      unjournaled: ({ tx, collection }) => tx.update(collection('rosterDailyCoverage').doc('fixture'), { value: 'incorrect' }),
      corrected: ({ tx, collection, editSequence, operationId }) => {
        tx.update(collection('rosterDailyCoverage').doc('fixture'), { value: 'corrected' });
        tx.update(edit, { sequence: editSequence + 1 });
        tx.create(db.doc('scheduleOperationalEditJournal/' + operationId), { editSequence: editSequence + 1 });
      },
    } });
  const request = { actor: 'fixture', collections: ['rosterDailyCoverage'], operationId: randomUUID() };
  const pin = await guard.read({ ...request, action: 'education_coverage' }, async scoped => {
    const readOnly = readOnlyEducationDatabase(db, Error, scoped);
    assert.equal((await readOnly.collection('rosterDailyCoverage').doc('fixture').get()).data().value, 'committed');
    return scoped.pin;
  });
  await assert.rejects(() => guard.mutate({ ...request, action: 'prohibited', expected: pin }), /MUTATION_TARGET_MISMATCH/);
  await assert.rejects(() => guard.mutate({ ...request, action: 'unjournaled', expected: pin }), /MUTATION_JOURNAL_REQUIRED/);
  assert.equal((await ready.get()).data().value, 'committed');
  await guard.mutate({ ...request, action: 'corrected', expected: pin });
  assert.equal((await ready.get()).data().value, 'corrected');
  assert.equal((await live.get()).data().value, 'legacy');
  assert.equal((await edit.get()).data().sequence, 8);
  const adapter = createNewEventEffectiveDutyAdapter({ db });
  const revision = 'revision_emulator_fixture';
  const sealDigest = 'a'.repeat(64);
  const workbookHash = 'b'.repeat(64);
  const slot = { date: '2026-12-14', area: 'cc', shift: 'day' };
  const index = { status: 'ready', complete: true, sourceRevisionId: revision, sealDigest, sourceVersion: 'emulator-source' };
  await db.doc('newEventSearchSourceRevisions/' + revision).set({ certified: true, sealDigest,
    sourceVersion: index.sourceVersion, coveredSlots: [slot.date + '_cc'], validUntilMs: Date.now() + 30000,
    rosterWorkbookHashes: { cc: workbookHash } });
  await db.doc('newEventSearchSourceState/event_global').set({ status: 'ready', revisionId: revision, sealDigest });
  const lookup = () => db.runTransaction(transaction => adapter({ transaction, identityKey: 'synthetic',
    employeeId: '1001', form: slot, manifest: index }), { readOnly: true });
  assert.equal((await lookup()).reason, 'roster_generation_not_certified');
  await manifest.update({ 'workbooks.cc.workbookHash': workbookHash });
  assert.equal((await lookup()).reason, 'roster_not_certified');
  const readers = createRosterOperationScope({ db });
  await readers.bindCollections(['rosterDailyCoverage'], async scopedDb => {
    assert.equal((await scopedDb.collection('rosterDailyCoverage').doc('fixture').get()).data().value, 'corrected');
    await manifest.update({ sequence: 13 });
    await assert.rejects(() => scopedDb.runTransaction(() => assert.fail('Stale work ran')), /SCHEDULE_GENERATION_UNAVAILABLE/);
  });
  await assert.rejects(() => guard.mutate({ ...request, action: 'corrected', expected: pin }), /GENERATION_CHANGED/);
  await manifest.update({ 'families.roster.version': pending });
  await assert.rejects(() => guard.read({ ...request, action: 'education_coverage' }, assert.fail), /GENERATION_UNAVAILABLE/);
  await membership.update({ active: false });
  await assert.rejects(() => guard.read({ ...request, action: 'education_coverage' }, assert.fail), /ACCESS_DENIED/);
  console.log(JSON.stringify({ status: 'PASS', coherentEducationRead: true, legacyWriterDenied: true,
    unjournaledWriterDenied: true, atomicJournalAndWrite: true, outdatedGenerationDenied: true,
    unapprovedGenerationDenied: true, revokedAccountRejected: true,
    mismatchedEventSourceStayedUnknown: true, sharedConsumerAbortedOnGenerationChange: true }));
}

run().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.terminate());
