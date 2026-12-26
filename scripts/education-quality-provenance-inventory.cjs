'use strict';
// OFFLINE ONLY. No Firebase import, credentials, network, write, or migration.
// Input is a bounded, separately authorized export, not client-supplied evidence.
const fs = require('node:fs');
const crypto = require('node:crypto');
const hex = value => typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value);
const version = value => Number.isInteger(value) && value >= 1 && value <= 3;
function inspect(row) {
  const { directoryId, recordId, data = {}, policy: p, evidence: e, createTime } = row;
  const result = (classification, reason) => ({ directoryId, recordId, classification, reason,
    legacyAuthorized: false });
  if (!directoryId || !recordId || !p) return result('UNPROVEN_HOLD', 'Missing identity or protected policy; dates/absent quality are not provenance');
  if (p.schemaVersion !== 1 || p.directoryId !== directoryId || p.recordId !== recordId ||
      !version(p.initialVersion) || !version(p.minimumVersion) || p.minimumVersion < p.initialVersion ||
      !Number.isInteger(p.revision) || p.revision < 1 ||
      (data.preceptorQualityContractVersion != null && (!version(data.preceptorQualityContractVersion) || data.preceptorQualityContractVersion > p.minimumVersion))) {
    return result('CONTRADICTORY_HOLD', 'Invalid policy binding, revision or monotonic floor');
  }
  if (['cancelled', 'finalized'].includes(p.state)) return result('TERMINAL_NO_APPROVAL', p.state);
  if (p.state !== 'active') return result('CONTRADICTORY_HOLD', 'Unknown policy state');
  if (p.source === 'server_assessment_creation') {
    const consistent = p.initialVersion === 3 && typeof data.approvalContractNonce === 'string' &&
      data.approvalContractNonce.length >= 32 && p.assessmentNonce === data.approvalContractNonce;
    return result(consistent ? 'V3_ONLY_CANDIDATE' : 'CONTRADICTORY_HOLD',
      consistent ? 'Offline structure consistent; server transaction must still verify trusted stored policy' : 'Invalid creation nonce or floor');
  }
  if (p.source !== 'reviewed_historical_import' || !hex(p.evidenceSha256) || !e || data.approvalContractNonce ||
      e.schemaVersion !== 1 || e.state !== 'reviewed' || e.directoryId !== directoryId || e.recordId !== recordId ||
      e.orienteeId !== data.orienteeId || e.dateKey !== data.dateKey || e.createdAtMs !== data.createdAtMs ||
      e.contractVersion !== p.initialVersion || !createTime ||
      e.recordCreateTimeSeconds !== createTime.seconds || e.recordCreateTimeNanos !== createTime.nanoseconds ||
      !hex(e.releaseSourceSha256) || !hex(e.snapshotSha256)) {
    return result('UNPROVEN_HOLD', 'Historical evidence missing or inconsistent with exact Firestore incarnation');
  }
  // Hex digests and a state string do NOT demonstrate an actual reviewed archive.
  // This inventory never promotes an offline row into a trusted import.
  return result('HISTORICAL_CANDIDATE_REQUIRES_INDEPENDENT_REVIEW',
    'Verify archive bytes, deployment/release linkage, exact record incarnation and privileged review independently; no import authorized');
}
function audit(bytes) {
  if (bytes.length > 32 * 1024 * 1024) throw Error('Input exceeds offline 32 MiB limit');
  const input = JSON.parse(bytes.toString('utf8'));
  if (input.schemaVersion !== 1 || !Array.isArray(input.records) || input.records.length > 10000) throw Error('Expected schemaVersion 1 and at most 10000 records');
  const seen = new Set();
  const rows = input.records.map(row => {
    const key = JSON.stringify([row.directoryId, row.recordId]);
    if (seen.has(key)) throw Error('Duplicate record identity; do not collapse record incarnations');
    seen.add(key); return inspect(row);
  });
  return { schemaVersion: 1, mode: 'OFFLINE_READ_ONLY', inputSha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    productionReads: 0, productionWrites: 0, authorizesMigration: false,
    counts: rows.reduce((a, r) => { a[r.classification] = (a[r.classification] || 0) + 1; return a; }, {}), rows };
}
if (require.main === module) {
  const filename = process.argv[2];
  if (!filename || process.argv.length !== 3) throw Error('Usage: node education-quality-provenance-inventory.cjs <offline-export.json>; report on stdout only');
  const stat = fs.statSync(filename);
  if (!stat.isFile() || stat.size > 32 * 1024 * 1024) throw Error('Expected an offline file of at most 32 MiB');
  console.log(JSON.stringify(audit(fs.readFileSync(filename)), null, 2));
}
module.exports = { inspect, audit };
