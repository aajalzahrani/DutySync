"use strict";
const { hasAsciiControl } = require('../asciiControls');
/**
 * Server-only Acting Department Chairperson eligibility contract.
 * This module has NO Firestore I/O or scheduling side effects. It never grants
 * app roles or accepts a client-authored booking as authority.
 *
 * The future resolver must call these functions only with source documents
 * freshly fetched on the SERVER, plus delegation documents stored in a
 * callable-only collection (never directly editable by a client).
 */
const { DEPARTMENTS, normalizeConfiguration } = require("./manpowerChairpersonAssignments");

const COLLECTION = "manpowerActingDelegations";
const EVENT = "event";
const BOOKING = "vacation_booking";
const BOOKING_STATUSES = new Set(["confirmationsent", "confirmed"]);
const VERIFIED_DELEGATION = Symbol("server-validated-delegation");
const EVENT_STATUSES = new Set([
  "pending_operation_review", "approved_schedule_pending_update",
  "pending_line_manager_approval", "line_manager_approved",
  "schedule_updated_pending_line_manager_followup",
  "schedule_updated_pending_operation_closure",
  "schedule_updated_pending_line_manager_closure",
  "line_manager_followup_completed", "operation_closed", "line_manager_closed",
]);
// Match the removal/absence event types recognized by the existing
// shiftEventMutation.js operational workflow; NOT arbitrary Events.
const ABSENCE_TYPES = new Set([
  "sick_leave", "emergency_leave", "annual_leave", "death_leave",
  "accompany_leave", "absence", "booking_leave", "eid_alfitr_leave",
  "eid_al_fitr_leave", "eid_fitr_leave", "eid_aladha_leave",
  "eid_al_adha_leave", "eid_adha_leave", "national_day_leave",
  "saudi_foundation_day_leave", "foundation_day_leave",
  "professional_leave", "marriage_leave", "paternity_leave",
  "maternity_leave", "maternity_extended_leave", "business_leave",
  "hajj_leave", "unpaid_leave",
]);

const text = (value) => typeof value === "string" ? value.trim() : "";

function isIsoDate(value) {
  const s = text(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [year, month, day] = s.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}
function normalizeId(value) {
  const s = text(value);
  if (!s || s.length > 240 || s.includes("/") || hasAsciiControl(s)) return "";
  return s;
}
function bookingStatus(value) { return text(value).toLowerCase().replace(/[^a-z0-9]/g, ""); }
function employeeId(value) { return text(value).replace(/^0+/, "") || (text(value) === "0" ? "0" : ""); }
function employeeMatch(left, right) { return !!employeeId(left) && employeeId(left) === employeeId(right); }
function employeeRowValid(row) {
  return !!row && row.isActive === true && row.staffActive !== false
    && row.accessApproved !== false && row.manuallyDisabled !== true
    && row.effectiveAccessActive !== false
    && text(row.role).toLowerCase() !== "orientee"
    && text(row.effectivePersonType).toLowerCase() !== "orientee"
    && !!text(row.authUid) && !!employeeId(row.employeeIdNormalized || row.employeeId)
    && !!text(row.fullName || row.employeeName);
}
function sourceDateSlots(sourceType, source) {
  if (sourceType === EVENT) {
    if (!source || !EVENT_STATUSES.has(text(source.status).toLowerCase())
        || text(source.scheduleImpactStatus).toLowerCase() === "superseded"
        || !ABSENCE_TYPES.has(text(source.eventType).toLowerCase())) return [];
    const start = text(source.startDate);
    const end = text(source.endDate) || start;
    const shift = text(source.shift).toLowerCase();
    if (!isIsoDate(start) || !isIsoDate(end) || end < start || !["day", "night"].includes(shift)) return [];
    return [{segmentIndex:0, startDate:start, endDate:end, shift}];
  }
  if (sourceType === BOOKING) {
    if (!BOOKING_STATUSES.has(bookingStatus(source?.status))) return [];
    if (!Array.isArray(source.segments) || !source.segments.length) return [];
    const segments = source.segments.map((segment, segmentIndex) => ({
      segmentIndex, startDate:text(segment?.from), endDate:text(segment?.to), shift:"both",
    }));
    if (segments.some(({startDate, endDate}) => !isIsoDate(startDate) || !isIsoDate(endDate) || endDate < startDate)) return [];
    return segments;
  }
  return [];
}
function currentChairperson(config, department) {
  if (!DEPARTMENTS.includes(department)) return null;
  return normalizeConfiguration(config).assignments[department];
}

/**
 * Validate a *fresh* source document against one server-only delegation record.
 * The source may be directly client writable (legacy bookings); therefore a
 * delegation is never trusted unless it was created by a protected server
 * action and carries an authenticated authorization marker from that action.
 * Returned candidates are still only routing inputs, not mutation authority.
 */
function validateStoredDelegation({ config, delegation, source, sourceType, sourceId, targetDate, targetShift }) {
  const d = delegation && typeof delegation === "object" && !Array.isArray(delegation) ? delegation : {};
  const department = text(d.department);
  const primary = currentChairperson(config, department);
  const acting = employeeId(d.actingEmployeeId);
  if (!primary || !acting || !employeeMatch(primary.employeeId, d.chairpersonEmployeeId)
      || employeeMatch(primary.employeeId, acting)) return null;
  if (d.schemaVersion !== 1 || d.serverAuthorized !== true || !normalizeId(d.createdByAuthUid)
      || !normalizeId(d.sourceId) || !normalizeId(sourceId) || d.sourceId !== sourceId
      || d.sourceType !== sourceType || ![EVENT, BOOKING].includes(sourceType)) return null;
  if (d.revoked === true || !isIsoDate(targetDate) || !["day", "night"].includes(text(targetShift).toLowerCase())) return null;
  if (d.segmentIndex !== Number(d.segmentIndex) || !Number.isSafeInteger(d.segmentIndex) || d.segmentIndex < 0) return null;
  if (!employeeMatch(source?.employeeIdNormalized || source?.employeeId, primary.employeeId)) return null;
  const segment = sourceDateSlots(sourceType, source).find((s) => s.segmentIndex === d.segmentIndex);
  if (!segment || segment.startDate !== d.startDate || segment.endDate !== d.endDate
      || targetDate < segment.startDate || targetDate > segment.endDate
      || (segment.shift !== "both" && segment.shift !== text(targetShift).toLowerCase())) return null;
  // The proof must be bound to the current authoritative Event/Booking revision.
  // Booking saves may not have numeric revisions today: in that case do NOT
  // assume validity from the booking timestamp (which may be client writable).
  if (!Number.isSafeInteger(d.sourceRevision) || d.sourceRevision < 1
      || !Number.isSafeInteger(source?.manpowerDelegationRevision)
      || source.manpowerDelegationRevision !== d.sourceRevision) return null;
  const verified = {department, actingEmployeeId:acting, chairpersonEmployeeId:primary.employeeId,
    sourceType, sourceId, segmentIndex:d.segmentIndex, startDate:segment.startDate, endDate:segment.endDate,
    verifiedTargetDate:targetDate, verifiedTargetShift:text(targetShift).toLowerCase()};
  Object.defineProperty(verified, VERIFIED_DELEGATION, {value:true, enumerable:false});
  return Object.freeze(verified);
}

/**
 * Resolve at most one Acting per department. Availability must be independently
 * verified from the authoritative schedule/Event/Booking sources for the exact
 * target slot. Never notify an absent Chairperson merely because no Acting has
 * been configured. Only this module's verified candidates may affect routing.
 */
function decideRecipient({ config, department, targetDate, targetShift, primaryAvailability, candidates = [] }) {
  const primary = currentChairperson(config, department);
  if (!primary) return {kind:"unassigned", employeeId:null};
  const normalizedShift = text(targetShift).toLowerCase();
  if (!isIsoDate(targetDate) || !["day", "night"].includes(normalizedShift)) return {kind:"invalid_target", employeeId:null};
  if (!["available", "unavailable"].includes(primaryAvailability)) return {kind:"availability_unknown", employeeId:null};
  const active = candidates.filter((c) => c && c[VERIFIED_DELEGATION] === true
    && c.department === department && employeeMatch(c.chairpersonEmployeeId, primary.employeeId)
    && c.verifiedTargetDate === targetDate && c.verifiedTargetShift === normalizedShift
    && c.startDate <= targetDate && c.endDate >= targetDate && employeeId(c.actingEmployeeId)
    && [EVENT, BOOKING].includes(c.sourceType));
  const uniqueIds = Array.from(new Set(active.map((c) => employeeId(c.actingEmployeeId))));
  if (uniqueIds.length > 1) return {kind:"conflict", employeeId:null};
  if (primaryAvailability === "available") {
    return uniqueIds.length ? {kind:"availability_conflict", employeeId:null} : {kind:"chairperson", employeeId:primary.employeeId};
  }
  return uniqueIds.length === 1 ? {kind:"acting", employeeId:uniqueIds[0]} : {kind:"acting_required", employeeId:null};
}

/** Verify draft identity only when server already authenticated the actor. */
function verifyActingChoice({ config, department, targetEmployeeId, actingEmployeeDocument, actingEmployeeId }) {
  const primary = currentChairperson(config, department);
  if (!primary || !employeeMatch(primary.employeeId, targetEmployeeId)) return {ok:false, code:"not_chairperson"};
  if (!employeeRowValid(actingEmployeeDocument)) return {ok:false, code:"inactive_acting"};
  const actingDocumentId = normalizeId(actingEmployeeDocument.documentId);
  if (!actingDocumentId) return {ok:false, code:"missing_document_id"};
  const canonicalActing = employeeId(actingEmployeeDocument.employeeIdNormalized || actingEmployeeDocument.employeeId);
  if (!employeeMatch(canonicalActing, actingEmployeeId) || employeeMatch(canonicalActing, primary.employeeId)) {
    return {ok:false, code:"invalid_acting"};
  }
  return {ok:true, department, chairpersonEmployeeId:primary.employeeId,
    actingEmployeeId:canonicalActing,
    actingEmployeeDocumentId:actingDocumentId};
}

module.exports = {
  COLLECTION, EVENT, BOOKING, ABSENCE_TYPES, EVENT_STATUSES,
  isIsoDate, sourceDateSlots, verifyActingChoice, validateStoredDelegation, decideRecipient,
};
