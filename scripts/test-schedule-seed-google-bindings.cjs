'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const { createGoogleSeedWorkbookBindings } = require('../functions/scheduleSeedGoogleBindings.cjs');
const { candidateEvidence } = require(path.resolve(process.argv[2], 'workbookFreshness.cjs'));

test('the verified current Drive head can bind matching imported bytes across file or revision changes', async () => {
  const types = ['cc', 'gc', 'ambulatory', 'admin', 'staff_data', 'personnel_file'];
  const scopes = Object.fromEntries(types.map((type, index) => [type, index < 4 ? type + '_2026_p9' : type]));
  const records = new Map([
    ['scheduleImportCutover/current', { mode: 'draining', releaseId: 'test', windowEnd: 20 }],
    ['scheduleOperationalEdits/current', { sequence: 4 }],
    ['scheduleImportFreshnessControl/current', { providerPolicy: 'google_only_v1', cutoverReadyReleaseId: 'test', officialScopes: scopes }],
  ]);
  const sha256 = 'b'.repeat(64);
  for (const [type, key] of Object.entries(scopes)) {
    const roster = type !== key;
    const imported = { currentPhase: 'completed', year: 2026, period: 9, rosterType: type,
      source: 'google_drive', importId: type + '-active', sourceWorkbookSha256: sha256 };
    records.set(roster ? 'rosterUploads/' + key : 'settings/' + (type === 'staff_data' ? 'staffDataDirectory' : 'personnelFile'), imported);
    records.set('googleDriveScheduleSync/protected_' + key, { status: 'imported', importId: imported.importId,
      metadata: { id: 'old-file', revision: 'old-revision', sha256 } });
  }
  const all = async (...names) => names.map(name => ({ data: () => records.get(name) }));
  const db = { doc: name => name, getAll: all, runTransaction: fn => fn({ getAll: all }) };
  let matches = 1;
  let digest = sha256;
  let fenceEdit = false;
  const resolver = createGoogleSeedWorkbookBindings({ db, canonicalFolder: 'canonical', candidateEvidence, now: () => 10,
    readCanonical: async scope => {
      if (fenceEdit) records.get('scheduleOperationalEdits/current').sequence++;
      return { folderId: 'canonical', complete: true, matches, inventoryDigest: sha256,
        freshness: { ...scope, source: 'google_drive', evidenceKind: 'drive_blob_head_revision',
          revision: 'different-file/latest-head', freshnessAt: '2026-12-14T00:00:00Z', sha256: digest, validation: 'valid' } };
    } });
  const release = { releaseId: 'test', editSequence: 4 };
  const result = await resolver(release);
  assert.equal(Object.keys(result).length, 6);
  assert.equal(result.ambulatory.freshness.revision, 'different-file/latest-head');
  assert.equal(result.ambulatory.activationId, 'ambulatory-active');
  assert.equal(result.ambulatory.uploadDocumentId, 'ambulatory_2026_p9');
  assert.equal(records.get('googleDriveScheduleSync/protected_ambulatory_2026_p9').metadata.revision, 'old-revision');
  matches = 2;
  await assert.rejects(resolver(release), /CANONICAL_INVENTORY_UNVERIFIED/);
  matches = 1;
  digest = 'a'.repeat(64);
  await assert.rejects(resolver(release), /ACTIVE_IMPORT_CHANGED/);
  digest = sha256;
  fenceEdit = true;
  await assert.rejects(resolver(release), /FENCE_CHANGED/);
});
