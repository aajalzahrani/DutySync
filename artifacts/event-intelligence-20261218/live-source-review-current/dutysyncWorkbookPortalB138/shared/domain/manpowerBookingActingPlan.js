"use strict";
const { hasAsciiControl } = require('../asciiControls');
/**
 * Planning an atomic Booking+Acting transaction (server-only). The caller must
 * be a protected Booking CREATE service, never a direct client write or a
 * follow-up grant on an untrusted client-authored Booking.
 *
 * This module is NOT exported as a Firebase callable; Stage B2 does not
 * activate Bookings until all legacy create/confirm/cancel routes are secured.
 */
const chairpersonPolicy = require("./manpowerChairpersonAssignments");
const authority = require("./manpowerActingAuthority");
const { periodLabelForDate } = require("../../shiftEventMutation");
const MS_PER_DAY = 86400000;
/**
 * A protected Booking must be discoverable by the existing periodLabels
 * array-contains queries on its FIRST day, LAST day, and every crossed
 * roster period. Derive all labels from validated server-side segments.
 * Never trust a periodLabels array supplied by the mobile client.
 */
function protectedBookingPeriodLabels(segments) {
  if (!Array.isArray(segments) || !segments.length || segments.length > 16) fail("invalid_vacation_segments");
  const labels = new Set();
  let daysChecked = 0;
  for (const raw of segments) {
    const from = authority.isIsoDate(raw?.from) ? raw.from : "";
    const to = authority.isIsoDate(raw?.to) ? raw.to : "";
    if (!from || !to || to < from) fail("invalid_vacation_segments");
    const start = Date.parse(`${from}T00:00:00Z`);
    const end = Date.parse(`${to}T00:00:00Z`);
    const count = Math.floor((end - start) / MS_PER_DAY) + 1;
    if (!Number.isSafeInteger(count) || count < 1 || count > 366 || (daysChecked += count) > 5856) {
      fail("invalid_vacation_segments");
    }
    for (let at = start; at <= end; at += MS_PER_DAY) {
      labels.add(periodLabelForDate(new Date(at).toISOString().slice(0, 10)));
    }
  }
  if (!labels.size || labels.size > 512) fail("invalid_booking_periods");
  return [...labels].sort();
}
const text = (v) => typeof v === "string" ? v.trim() : "";
const safeId = (v) => { const s = text(v); return s && s.length <= 180 && s !== "." && s !== ".." && !s.includes("/") && !hasAsciiControl(s) ? s : ""; };
const fail = (code) => { const error = new Error(code); error.code = code; throw error; };
function bookingGrantId(bookingId, index) {
  const id = safeId(bookingId);
  if (!id || !Number.isSafeInteger(index) || index < 0 || index >= 24) fail("invalid_grant_path");
  return `booking_${id}_${index}`;
}
function canonicalId(value) { return text(value).replace(/^0+/, ""); }
function bookingDepartment(config, bookedEmployeeId) {
  return chairpersonPolicy.DEPARTMENTS.filter((d) => {
    const row = config.assignments[d];
    return row && canonicalId(row.employeeId) === canonicalId(bookedEmployeeId);
  });
}
async function prepareProtectedBookingActingCreate({
  transaction, db, bookingRef, booking, actingDocumentIds, actor, revision = 1, replacing = false,
}) {
  // Fail closed BEFORE reading any Firestore documents.
  if (!actor || !safeId(actor.uid) || !["owner", "operation"].includes(actor.role)) fail("not_allowed");
  if (!Number.isSafeInteger(revision) || revision < 1 || (replacing ? revision < 2 : revision !== 1)) fail("invalid_revision");
  if (!bookingRef || !safeId(bookingRef.id) || bookingRef.path !== `bookings/${bookingRef.id}`) fail("invalid_booking_ref");
  const employeeId = text(booking?.employeeIdNormalized || booking?.employeeId);
  if (!employeeId || !Array.isArray(booking?.segments) || !booking.segments.length || booking.segments.length > 16) fail("invalid_booking");
  if (!Array.isArray(actingDocumentIds) || actingDocumentIds.length !== booking.segments.length) fail("missing_segment_acting");
  if (actingDocumentIds.some((id) => !safeId(id))) fail("invalid_acting_id");
  // Same status semantics as the Booking source verifier: entered Booking is
  // eligible immediately, no need for HR/RMS confirmation.
  const canonicalBooking = {
    ...booking,
    employeeIdNormalized: employeeId,
    status: "Confirmation Sent",
    manpowerDelegationRevision: revision,
    manpowerBookingManaged: true,
    periodLabels: protectedBookingPeriodLabels(booking.segments),
  };
  delete canonicalBooking.manpowerActing;
  delete canonicalBooking.manpowerActingEmployeeId;
  const segments = authority.sourceDateSlots(authority.BOOKING, canonicalBooking);
  if (segments.length !== booking.segments.length) fail("invalid_vacation_segments");
  const configRef = db.collection(chairpersonPolicy.COLLECTION).doc(chairpersonPolicy.DOCUMENT);
  const configSnap = await transaction.get(configRef);
  const config = chairpersonPolicy.normalizeConfiguration(configSnap.exists ? configSnap.data() : null);
  const departments = bookingDepartment(config, employeeId);
  if (departments.length !== 1) fail("not_chairperson");
  const department = departments[0];
  // Deduplicate repeated Acting employee choices. This saves reads for multiple
  // segments assigned to the same Acting person.
  const ids = [...new Set(actingDocumentIds)];
  const actorRows = new Map();
  for (const id of ids) {
    const snapshot = await transaction.get(db.collection("employees").doc(id));
    if (!snapshot.exists) fail("missing_acting_employee");
    actorRows.set(id, { ...snapshot.data(), documentId: snapshot.id });
  }
  const grants = segments.map((segment, index) => {
    const docId = actingDocumentIds[index];
    const row = actorRows.get(docId);
    const verified = authority.verifyActingChoice({
      config, department, targetEmployeeId: employeeId,
      actingEmployeeDocument: row,
      actingEmployeeId: row.employeeIdNormalized || row.employeeId,
    });
    if (!verified.ok) fail("ineligible_acting");
    const ref = db.collection(authority.COLLECTION).doc(bookingGrantId(bookingRef.id, index));
    return { ref, record: {
      schemaVersion: 1, serverAuthorized: true, createdByAuthUid: actor.uid,
      department, chairpersonEmployeeId: verified.chairpersonEmployeeId,
      actingEmployeeId: verified.actingEmployeeId,
      actingEmployeeDocumentId: verified.actingEmployeeDocumentId,
      sourceType: authority.BOOKING, sourceId: bookingRef.id, sourceRevision: revision,
      segmentIndex: segment.segmentIndex, startDate: segment.startDate, endDate: segment.endDate,
      revoked: false,
    } };
  });
  return {
    booking: canonicalBooking,
    grants: grants.map((item) => item.record),
    writeCount: grants.length + 1,
    // Must be called AFTER all reads and as part of the SAME transaction.
    apply(txn) {
      if (replacing) txn.set(bookingRef, canonicalBooking);
      else txn.create(bookingRef, canonicalBooking);
      for (const item of grants) {
        if (replacing) txn.set(item.ref, item.record);
        else txn.create(item.ref, item.record);
      }
    },
  };
}
module.exports = { bookingGrantId, prepareProtectedBookingActingCreate, protectedBookingPeriodLabels };
