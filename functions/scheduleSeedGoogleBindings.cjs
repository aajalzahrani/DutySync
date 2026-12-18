'use strict';

const HASH = /^[a-f0-9]{64}$/;
const ROSTERS = ['cc', 'gc', 'ambulatory', 'admin'];
const TYPES = [...ROSTERS, 'staff_data', 'personnel_file'];
const GOOGLE = 'google_drive';

// readCanonical must perform the existing authenticated Drive head and inventory
// checks. Imported-content identity comes from the protected ledger, not from
// the last upload receipt or its possibly superseded Drive revision.
function createGoogleSeedWorkbookBindings({ db, readCanonical, candidateEvidence, canonicalFolder, now = Date.now }) {
  if (typeof canonicalFolder !== 'string' || !canonicalFolder || typeof readCanonical !== 'function' ||
      typeof candidateEvidence !== 'function') throw Error('SEED_GOOGLE_PROOF_BINDINGS_UNVERIFIED');
  const mode = db.doc('scheduleImportCutover/current');
  const watermark = db.doc('scheduleOperationalEdits/current');
  const coordinator = db.doc('scheduleImportFreshnessControl/current');

  function assertFence(documents, releaseId, editSequence) {
    const [control, edits, config] = documents.map(doc => doc.data());
    if (control?.mode !== 'draining' || control.releaseId !== releaseId ||
        !Number.isSafeInteger(control.windowEnd) || control.windowEnd <= now() ||
        !Number.isSafeInteger(editSequence) || edits?.sequence !== editSequence ||
        config?.providerPolicy !== 'google_only_v1' || config.cutoverReadyReleaseId !== releaseId) {
      throw Error('SEED_GOOGLE_SOURCE_FENCE_CHANGED');
    }
    return config.officialScopes;
  }

  return async function resolve({ releaseId, editSequence }) {
    const paths = [mode, watermark, coordinator];
    const scopes = assertFence(await db.getAll(...paths), releaseId, editSequence);
    const descriptors = TYPES.map(type => {
      const roster = ROSTERS.includes(type);
      const match = roster ? new RegExp('^' + type + '_(20[0-9]{2})_p([1-9]|10)$').exec(scopes?.[type] || '') : null;
      if (roster ? !match : scopes?.[type] !== type) throw Error('SEED_GOOGLE_SCOPE_UNVERIFIED_' + type);
      const scope = { type, year: match ? Number(match[1]) : null, period: match ? Number(match[2]) : null };
      const key = scopes[type];
      const active = roster ? 'rosterUploads/' + key : 'settings/' + (type === 'staff_data' ? 'staffDataDirectory' : 'personnelFile');
      return { key, scope, roster, active: db.doc(active), ledger: db.doc('googleDriveScheduleSync/protected_' + key) };
    });

    const heads = [];
    for (const { key, scope } of descriptors) {
      const found = await readCanonical(scope);
      if (found?.folderId !== canonicalFolder || found.complete !== true || found.matches !== 1 ||
          !HASH.test(found.inventoryDigest || '') || (heads.length && heads[0].inventoryDigest !== found.inventoryDigest)) {
        throw Error('SEED_GOOGLE_CANONICAL_INVENTORY_UNVERIFIED_' + key);
      }
      const proof = candidateEvidence(found.freshness, GOOGLE, scope);
      if (proof.validation !== 'valid' || proof.evidenceKind !== 'drive_blob_head_revision') {
        throw Error('SEED_GOOGLE_HEAD_UNVERIFIED_' + key);
      }
      const { source, evidenceKind, revision, utc, sha256, contentHash, validation } = proof;
      heads.push({ inventoryDigest: found.inventoryDigest, freshness: { ...scope, source, evidenceKind, revision,
        freshnessAt: utc, sha256, ...(contentHash ? { contentHash } : {}), validation } });
    }

    return db.runTransaction(async tx => {
      const [state, edits, coordinatorState, ...records] = await tx.getAll(...paths,
        ...descriptors.flatMap(row => [row.active, row.ledger]));
      const currentScopes = assertFence([state, edits, coordinatorState], releaseId, editSequence);
      return Object.fromEntries(descriptors.map(({ key, scope, roster }, index) => {
        const [active, ledger] = records.slice(index * 2, index * 2 + 2).map(doc => doc.data());
        const { freshness } = heads[index];
        const id = active?.importId;
        const completed = roster ? active?.currentPhase === 'completed' && active.rosterType === scope.type &&
          active.year === scope.year && active.period === scope.period : active?.sourceApplicationIncomplete !== true;
        if (currentScopes?.[scope.type] !== key || !completed || typeof id !== 'string' || !id ||
            (active.source || active.lastSource || active.lastSyncSource) !== GOOGLE ||
            ledger?.status !== 'imported' || ledger.importId !== id ||
            active.sourceWorkbookSha256 !== freshness.sha256 || ledger.metadata?.sha256 !== freshness.sha256) {
          throw Error('SEED_GOOGLE_ACTIVE_IMPORT_CHANGED_' + key);
        }
        return [scope.type, { verified: true, evidenceType: 'google_head_exact_active_import', source: GOOGLE,
          workbookHash: freshness.sha256, activationId: id, freshness, ...(roster ? { uploadDocumentId: key } : {}) }];
      }));
    }, { readOnly: true });
  };
}

function createRuntimeGoogleSeedResolver({ db, runtimeRead, classify, scopeResolver, scopeProofs,
  protectedProvider, candidateEvidence }) {
  const canonicalFolder = protectedProvider.FOLDER;
  return createGoogleSeedWorkbookBindings({ db, canonicalFolder, candidateEvidence,
    async readCanonical(scope) {
      const options = { type: scope.type, classify, scopeResolver, scopeProofs };
      const inventory = await runtimeRead({ ...options, inventoryOnly: true });
      const candidates = protectedProvider.candidates(inventory, scope.type);
      const official = candidates.filter(item => item.key === protectedProvider.scopeKey(scope));
      if (official.length !== 1) throw Error('SEED_GOOGLE_OFFICIAL_SCOPE_AMBIGUOUS');
      const { meta } = official[0];
      const head = await runtimeRead({ ...options, metadataOnly: true, freshnessScope: scope });
      if (head?.inventoryDigest !== inventory.inventoryDigest ||
          head?.freshness?.revision !== meta.id + '/' + meta.revision || head.freshness.sha256 !== meta.sha256 ||
          head.freshness.contentHash !== official[0].contentHash) {
        throw Error('SEED_GOOGLE_HEAD_CHANGED_DURING_INVENTORY');
      }
      return { folderId: inventory.folderId, complete: inventory.complete, matches: official.length,
        inventoryDigest: inventory.inventoryDigest, freshness: head.freshness };
    },
  });
}

module.exports = { createGoogleSeedWorkbookBindings, createRuntimeGoogleSeedResolver };
