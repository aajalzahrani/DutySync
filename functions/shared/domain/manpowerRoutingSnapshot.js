"use strict";
const { hasAsciiControl } = require('../asciiControls');
/**
 * Pure fail-closed routing across the SAME certified delivery-day roster,
 * Shift Events, entered/confirmed Vacation Bookings and SERVER-issued grants.
 * This is never a source of access control in its own right: the transactional
 * caller must fetch each input authoritatively and verify the recipient principal.
 */
const authority = require("./manpowerActingAuthority");
const chairs = require("./manpowerChairpersonAssignments");
const policy = require("./manpowerNeededPolicy");
const {classifyScheduleCode} = require("./scheduleCodes");
const trim = (value) => String(value == null ? "" : value).trim();
const eid = (value) => trim(value).replace(/^0+/, "") || (trim(value) === "0" ? "0" : "");
const sameEmployee = (a,b) => !!eid(a) && eid(a) === eid(b);
const safeDocId = (value) => {
  const t = trim(value);
  return t && t.length <= 180 && t !== "." && t !== ".." && !t.includes("/") && !hasAsciiControl(t) ? t : "";
};

/** The Chairperson's OWN imported base duty must be exactly code 9.
 * 9D / 9DA / 9OR / 9P are not substitutes. All input rosters have already
 * passed protected OneDrive attestation in loadDispatchAuthority.
 */
function chairShiftNine(coverageDocs, employeeId, dateKey) {
  if (!employeeId || !Array.isArray(coverageDocs)) return false;
  return coverageDocs.some((doc) => doc && doc.date === dateKey
    && ["admin","cc","gc","ambulatory"].includes(trim(doc.rosterType).toLowerCase())
    && (Array.isArray(doc.coverageStaff) ? doc.coverageStaff : []).some((row) =>
      sameEmployee(row?.employeeIdNormalized || row?.employeeId, employeeId)
      && trim(row?.shiftCode).toUpperCase() === "9"));
}
/** A DAY roster occurrence must agree with the central schedule-code contract.
 * The protected OneDrive attestation is checked by the caller BEFORE this pure
 * function executes. Personal employeeRosters are NOT dispatch authority.
 * Chairperson code 9 is verified independently by chairShiftNine().
 */
function rosterPresence(coverageDocs, employeeId, dateKey) {
  if (!employeeId || !Array.isArray(coverageDocs)) return false;
  return coverageDocs.some((doc) => {
    if (!doc || doc.date !== dateKey || !["admin","cc","gc","ambulatory"].includes(trim(doc.rosterType).toLowerCase())) return false;
    const dayMembers = Array.isArray(doc.onDutyStaffDay) ? doc.onDutyStaffDay : [];
    const coverageMembers = Array.isArray(doc.coverageStaff) ? doc.coverageStaff : [];
    return [...dayMembers, ...coverageMembers].some((row) => {
      if (!sameEmployee(row?.employeeIdNormalized || row?.employeeId, employeeId)) return false;
      const statedShift = trim(row?.shift).toLowerCase();
      if (statedShift === "night" || statedShift === "off") return false;
      const code = trim(row?.shiftCode);
      const duty = classifyScheduleCode(code, {rosterType:doc.rosterType});
      // Do not infer a day from a row's list placement, an unrecognized code,
      // a six-hour shift, an absence, or a night-shift code.
      if (duty.recognized !== true || duty.isWorking !== true || duty.shift !== "day"
          || duty.isLeave || duty.isOutOfService || duty.isOrientee
          || duty.classification === "short_day") return false;
      // Some server-imported coverage entries carry "admin" rather than "day".
      // Unlike Chairperson, Acting does NOT require the literal code "9";
      // explicit server-granted delegation and absence checks are still required.
      return statedShift === "day" || statedShift === "admin"
        || (!statedShift && dayMembers.includes(row));
    });
  });
}

/** Which exact Event/Booking source records mark an absence on the delivery slot. */
function absenceSources({events, bookings, employeeId, dateKey, shift = "day"}) {
  const out = [];
  for (const record of (events || [])) {
    if (!sameEmployee(record?.data?.employeeIdNormalized || record?.data?.employeeId, employeeId)) continue;
    const segments = authority.sourceDateSlots(authority.EVENT, record.data);
    for (const segment of segments) {
      if (segment.startDate <= dateKey && segment.endDate >= dateKey && segment.shift === shift) {
        out.push({sourceType:authority.EVENT,id:record.id,source:record.data,segmentIndex:segment.segmentIndex});
      }
    }
  }
  for (const record of (bookings || [])) {
    // Legacy Vacation Bookings are client-writable. An employee can fabricate
    // their employeeId/status/dates in such a document. For Manpower routing,
    // ONLY a server-managed source (created atomically with its Acting grants)
    // can mark a Chairperson or Acting absent. Historical legacy Bookings must
    // be reconciled separately before this feature can be activated.
    const source = record?.data;
    if (source?.manpowerBookingManaged !== true
        || !Number.isSafeInteger(source.manpowerDelegationRevision)
        || source.manpowerDelegationRevision < 1
        || !safeDocId(source.createdByAuthUid)) continue;
    if (!sameEmployee(source.employeeIdNormalized || source.employeeId, employeeId)) continue;
    const segments = authority.sourceDateSlots(authority.BOOKING,record.data);
    for (const segment of segments) {
      if (segment.startDate <= dateKey && segment.endDate >= dateKey) {
        out.push({sourceType:authority.BOOKING,id:record.id,source:record.data,segmentIndex:segment.segmentIndex});
      }
    }
  }
  return out;
}

function grantDocumentId(source) {
  const id = safeDocId(source?.id);
  const index = source?.segmentIndex;
  if (!id || !Number.isSafeInteger(index) || index < 0 || index >= 24) return "";
  return `${source.sourceType === authority.EVENT ? "event" : source.sourceType === authority.BOOKING ? "booking" : "unsupported"}_${id}_${index}`;
}

function validRecipientIdentity({employee, documentId, principal, employeeId, nowMs}) {
  if (!employee || !safeDocId(documentId) || !sameEmployee(employee.employeeIdNormalized || employee.employeeId,employeeId)
      || employee.isActive !== true || employee.staffActive === false
      || employee.accessApproved === false || employee.manuallyDisabled === true
      || employee.effectiveAccessActive === false || trim(employee.role).toLowerCase() === "orientee"
      || trim(employee.effectivePersonType).toLowerCase() === "orientee"
      || !trim(employee.fullName || employee.employeeName) || !principal
      || trim(employee.authUid) !== trim(principal.uid)
      || !sameEmployee(principal.employeeId,employeeId)) return false;
  const {principalHasCurrentAccess} = require("../../employeeDirectoryRead");
  const {notificationEligibility} = require("../../notificationReliability");
  return principalHasCurrentAccess(principal, employee.authUid, nowMs)
    && notificationEligibility(employee,new Date(nowMs)).eligible;
}

/**
 * All source records must be complete, bounded, freshly read SERVER-side.
 * The untrusted caller cannot manufacture a valid Acting proof object.
 */
function resolveDepartment({config,department,dateKey,coverageDocs,events,bookings,grants,employees,principals,now}) {
  if (!chairs.DEPARTMENTS.includes(department)) return {kind:"invalid_date",employeeId:null};
  try { policy.createTarget({service:"critical_care",dateKey,shift:"DAY"}); }
  catch { return {kind:"invalid_date",employeeId:null}; }
  const row = chairs.normalizeConfiguration(config).assignments[department];
  if (!row || !safeDocId(row.employeeDocumentId)) return {kind:"unassigned",employeeId:null};
  const absent = absenceSources({events,bookings,employeeId:row.employeeId,dateKey});
  const present = rosterPresence(coverageDocs,row.employeeId,dateKey);
  // An absence beats a stale roster row. Otherwise positive roster evidence is mandatory.
  const availability = absent.length ? "unavailable" : present ? "available" : "unknown";
  const candidates = absent.map((source) => {
    const grantId = grantDocumentId(source);
    if (!grantId) return null;
    return authority.validateStoredDelegation({config,delegation:grants?.[grantId],
      source:source.source,sourceType:source.sourceType,sourceId:source.id,
      targetDate:dateKey,targetShift:"day"});
  }).filter(Boolean);
  const decided = authority.decideRecipient({config,department,targetDate:dateKey,
    targetShift:"day",primaryAvailability:availability,candidates});
  if (!["acting","chairperson"].includes(decided.kind)) return {...decided,employeeId:null};
  const expected = decided.kind === "chairperson" ? row.employeeDocumentId : (() => {
    const associated = absent.find((source) => {
      const id = grantDocumentId(source);
      return id && sameEmployee(grants?.[id]?.actingEmployeeId,decided.employeeId);
    });
    const id = associated && grantDocumentId(associated);
    return id && safeDocId(grants[id]?.actingEmployeeDocumentId);
  })();
  if (!expected || !rosterPresence(coverageDocs,decided.employeeId,dateKey)
      || absenceSources({events,bookings,employeeId:decided.employeeId,dateKey}).length) {
    return {kind:"recipient_not_available",employeeId:null};
  }
  const employee = employees?.[expected];
  const uid = trim(employee?.authUid);
  if (!uid || !validRecipientIdentity({employee,documentId:expected,principal:principals?.[uid],
    employeeId:decided.employeeId,nowMs:new Date(now).getTime()})) {
    return {kind:"recipient_not_eligible",employeeId:null};
  }
  return {kind:decided.kind,employeeId:eid(decided.employeeId),
    employeeDocumentId:expected,authUid:uid,configRevision:chairs.normalizeConfiguration(config).revision};
}
module.exports = {eid,sameEmployee,safeDocId,chairShiftNine,rosterPresence,absenceSources,grantDocumentId,
  validRecipientIdentity,resolveDepartment};
