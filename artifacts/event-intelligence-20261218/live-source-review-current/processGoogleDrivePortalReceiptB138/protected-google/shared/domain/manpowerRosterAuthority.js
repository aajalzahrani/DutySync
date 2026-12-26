"use strict";
/**
 * OneDrive/server-import attestation of the exact roster fields used to route
 * Manpower Needed. rosterDailyCoverage is also writable through a legacy
 * client workflow and MUST NOT be trusted without this protected attestation.
 */
const crypto = require("node:crypto");
const COLLECTION = "manpowerRosterAttestations";
const KEYS = Object.freeze(["admin","cc","gc","ambulatory"]);
function normalizeMember(member) {
  return {
    employeeIdNormalized:String(member?.employeeIdNormalized || member?.employeeId || "").trim().replace(/^0+/, ""),
    shift:String(member?.shift || "").trim().toLowerCase(),
    shiftCode:String(member?.shiftCode || "").trim().toUpperCase(),
  };
}
function digestRoster(doc) {
  if (!doc || typeof doc !== "object" || !Array.isArray(doc.onDutyStaffDay)
      || !Array.isArray(doc.coverageStaff)) return "";
  const body = {
    date:String(doc.date || ""),rosterType:String(doc.rosterType || "").toLowerCase(),
    onDutyStaffDay:doc.onDutyStaffDay.map(normalizeMember),
    coverageStaff:doc.coverageStaff.map(normalizeMember),
  };
  return crypto.createHash("sha256").update(JSON.stringify(body)).digest("hex");
}

// Event coverage must attest the night list as well as the day list.
// Retains v1 Manpower digest and collection for backward compatibility.
function stable(value) {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
    return '{' + keys.map((k) => JSON.stringify(k) + ':' + stable(value[k])).join(',') + '}';
  }
  return JSON.stringify(value == null ? null : value);
}
function digestNewEventFullRoster(doc) {
  if (!doc || typeof doc !== 'object' || !Array.isArray(doc.onDutyStaffDay)
      || !Array.isArray(doc.onDutyStaffNight) || !Array.isArray(doc.coverageStaff)
      || !Array.isArray(doc.orienteeStaff) || !Number.isSafeInteger(doc.totalRows)
      || doc.totalRows < 1) return '';
  const fields = ['date','rosterType','sourceFile','totalRows','other','off','vacation',
    'outOfService','onDutyStaffDay','onDutyStaffNight','coverageStaff','orienteeStaff'];
  if (Object.hasOwn(doc, "sourceUnslottedRows")) fields.push("sourceUnslottedRows");
  const projection = Object.fromEntries(fields.map((key) => [key, doc[key] ?? null]));
  return crypto.createHash('sha256').update(stable(projection)).digest('hex');
}
function verifiedNewEventFullRoster(doc, attestation, id) {
  if (!verifiedRoster(doc, attestation, id) || !attestation || !doc) return false;
  const fullDigest = digestNewEventFullRoster(doc);
  return !!fullDigest && !!attestation.eventFullRosterDigestV2
    && fullDigest === attestation.eventFullRosterDigestV2
    && !!String(doc.importId || '').trim()
    && String(doc.importId).trim() === String(attestation.importId || '').trim();
}

function attestationForRoster(doc, id, importId) {
  const digest = digestRoster(doc);
  if (!digest || !/^\d{4}-\d{2}-\d{2}_(admin|cc|gc|ambulatory)$/.test(id)
      || `${doc.date}_${doc.rosterType}` !== id) throw new Error("invalid_attestation_roster");
  const eventFullRosterDigestV2 = digestNewEventFullRoster(doc);
  return {schemaVersion:1,serverAuthorized:true,rosterId:id,
    importId:String(importId || ""),source:"onedrive_server_import",digest,
    ...(eventFullRosterDigestV2 ? {eventFullRosterDigestV2} : {})};
}
function verifiedRoster(doc,attestation,id) {
  if (!doc || !attestation || attestation.schemaVersion !== 1
      || attestation.serverAuthorized !== true || attestation.source !== "onedrive_server_import"
      || attestation.rosterId !== id || !/^\d{4}-\d{2}-\d{2}_(admin|cc|gc|ambulatory)$/.test(id)
      || `${doc.date}_${doc.rosterType}` !== id) return false;
  const digest=digestRoster(doc);
  return !!digest && attestation.digest === digest;
}
module.exports = {COLLECTION,KEYS,normalizeMember,digestRoster,attestationForRoster,verifiedRoster,
  digestNewEventFullRoster,verifiedNewEventFullRoster};
