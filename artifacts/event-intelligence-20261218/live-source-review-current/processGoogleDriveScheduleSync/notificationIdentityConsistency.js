'use strict';
/**
 * A current UID is the routing authority, but it is not permission to silently
 * rewrite contradictory historical identity fields into a clean v2 binding.
 * This classifier is deliberately pure: it cannot discover identity, assign a
 * missing recipient, or turn a legacy alias into proof of historical ownership.
 */
const text = value => typeof value === 'string' ? value.trim() : '';
const exact = value => text(value).normalize('NFKC').replace(/\s+/g, '').toUpperCase();

function historicalBindingConflict(row, reader) {
  if (!row || !reader || !text(reader.uid) || !text(reader.documentId) || !text(reader.exactId)) return true;
  // Legacy rows may omit the schema field; when supplied it must be one of
  // the explicitly reviewed numeric versions. An unknown/invalid version
  // must never fall through to UID or historical-alias permissions.
  const schemaVersion = row.recipientIdentitySchemaVersion;
  if (schemaVersion != null && (typeof schemaVersion !== 'number'
      || !Number.isSafeInteger(schemaVersion) || (schemaVersion !== 1 && schemaVersion !== 2))) return true;
  // Invalid typed identity fields and every supplied contradictory binding are
  // evidence of an unresolved row, not fields the repair tool may overwrite.
  const canonical = ['recipientAuthUid', 'recipientEmployeeDocumentId', 'recipientEmployeeIdExact', 'employeeDocId'];
  if (canonical.some(field => row[field] != null && typeof row[field] !== 'string')) return true;
  if (text(row.recipientAuthUid) && text(row.recipientAuthUid) !== reader.uid) return true;
  if (text(row.recipientEmployeeDocumentId) && text(row.recipientEmployeeDocumentId) !== reader.documentId) return true;
  if (text(row.employeeDocId) && text(row.employeeDocId) !== reader.documentId) return true;
  if (text(row.recipientEmployeeIdExact) && exact(row.recipientEmployeeIdExact) !== exact(reader.exactId)) return true;
  const accepted = new Set([text(reader.legacyId), text(reader.exactId), exact(reader.exactId)].filter(Boolean));
  for (const key of ['recipientEmployeeId', 'userId', 'employeeId', 'receiverEmployeeId']) {
    if (row[key] == null) continue;
    if (typeof row[key] !== 'string') return true;
    const alias = text(row[key]);
    if (alias && !accepted.has(alias)) return true;
  }
  return false;
}

module.exports = {historicalBindingConflict};
