'use strict';
// Pure server-side source readiness guard. Does NOT publish an index.
const crypto = require('node:crypto');
const { buildPreviewEntries, canonicalId } = require('./newEventEmployeeSearch');
const HEX_64 = /^[0-9a-f]{64}$/i;
const MAX_EMPLOYEES = 20000;
function clean(x) { return String(x ?? '').trim(); }
function fingerprint(x) { return crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex'); }
function planVerifiedIndex({ workforce, sourceProof, scopeKey = 'event_global', epoch }) {
  const fail = (reason) => ({ ready: false, reason, entries: [], manifest: null });
  if (!Array.isArray(workforce) || workforce.length === 0 || workforce.length > MAX_EMPLOYEES) return fail('unbounded_or_empty_workforce');
  if (!sourceProof || sourceProof.rosterCertified !== true || sourceProof.importComplete !== true
      || !HEX_64.test(clean(sourceProof.importDigest))
      || !Number.isSafeInteger(sourceProof.sourceRows)
      || sourceProof.sourceRows !== workforce.length
      || !Number.isSafeInteger(sourceProof.invalidIdentities) || sourceProof.invalidIdentities !== 0
      || !Number.isSafeInteger(sourceProof.duplicateIdentities) || sourceProof.duplicateIdentities !== 0) return fail('missing_trusted_source_proof');
  if (!/^[a-zA-Z0-9_-]{12,100}$/.test(clean(epoch)) || !clean(scopeKey)) return fail('invalid_generation');
  const ids = new Set(), canonical = new Set(), rows = [];
  for (const source of workforce) {
    const key = clean(source.identityKey);
    const id = clean(source.employeeIdExact);
    const name = clean(source.fullName);
    const normalizedId = canonicalId(id);
    if (!key || key.includes('/') || !id || !normalizedId || !name || name.length > 160
      || source.identityVerified !== true || source.currentSourceActive !== true) return fail('unverified_employee_identity');
    if (ids.has(key) || canonical.has(normalizedId)) return fail('ambiguous_employee_identity');
    ids.add(key); canonical.add(normalizedId);
    rows.push({ identityKey: key, employeeIdExact: id, fullName: name });
  }
  rows.sort((a,b) => a.identityKey.localeCompare(b.identityKey, 'en'));
  const workforceDigest = fingerprint(rows);
  if (sourceProof.workforceDigest !== workforceDigest) return fail('source_digest_mismatch');
  const entries = buildPreviewEntries(rows, scopeKey, epoch);
  if (entries.length !== rows.length || entries.some(e => e.ambiguousIdentity)) return fail('index_build_ambiguous');
  return {
    ready: true, reason: 'verified_index_plan_only', entries,
    manifest: {
      scopeKey, epoch, policyVersion: 'event_search_v1',
      sourceRows: rows.length, publishedRows: rows.length,
      invalidIdentities: 0, duplicateIdentities: 0,
      rosterCertified: true, importDigest: sourceProof.importDigest,
      workforceDigest, status: 'staged', complete: false,
    },
  };
}
module.exports = { fingerprint, planVerifiedIndex };
