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
function attestationForRoster(doc, id, importId) {
  const digest = digestRoster(doc);
  if (!digest || !/^\d{4}-\d{2}-\d{2}_(admin|cc|gc|ambulatory)$/.test(id)
      || `${doc.date}_${doc.rosterType}` !== id) throw new Error("invalid_attestation_roster");
  return {schemaVersion:1,serverAuthorized:true,rosterId:id,
    importId:String(importId || ""),source:"onedrive_server_import",digest};
}
function verifiedRoster(doc,attestation,id) {
  if (!doc || !attestation || attestation.schemaVersion !== 1
      || attestation.serverAuthorized !== true || attestation.source !== "onedrive_server_import"
      || attestation.rosterId !== id || !/^\d{4}-\d{2}-\d{2}_(admin|cc|gc|ambulatory)$/.test(id)
      || `${doc.date}_${doc.rosterType}` !== id) return false;
  const digest=digestRoster(doc);
  return !!digest && attestation.digest === digest;
}
module.exports = {COLLECTION,KEYS,normalizeMember,digestRoster,attestationForRoster,verifiedRoster};
