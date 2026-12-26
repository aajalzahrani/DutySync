"use strict";
const { hasAsciiControl } = require('./shared/asciiControls');
const {FieldValue} = require('firebase-admin/firestore');
/**
 * Protected Vacation Booking operation for Department Chairperson Acting.
 * Isolated from Staff Request and ordinary Bookings. A client booking record
 * never conveys authority; only a server-verified atomic grant can do so.
 * The feature is not exposed in the existing booking UI until the coordinated
 * Firebase Rules/Functions release is validated in Emulator and on devices.
 */
const { prepareProtectedBookingActingCreate, bookingGrantId } = require("./shared/domain/manpowerBookingActingPlan");
const { principalHasCurrentAccess } = require("./employeeDirectoryRead");
const { buildNotificationDocument, notificationDocumentId } = require("./notificationReliability");
// The Bookings feature is NOT an exception to the R3 UID identity boundary.
// An unbound old-style notification must never be created by this callable.
async function verifiedBookingRecipient(txn, db, employeeDocumentId, row, employeeId) {
  const uid = safeId(row?.authUid);
  if (!uid) return null;
  const snap = await txn.get(db.collection("employeeAccessPrincipals").doc(uid));
  const principal = snap.exists ? snap.data() : null;
  if (!principalHasCurrentAccess(principal, uid)
    || principal.employeeDocumentId !== employeeDocumentId
    || text(principal.employeeId) !== text(employeeId)) return null;
  return {uid, employeeDocumentId, employeeId};
}
function trustedBookingNotification({admin,bookingId,eventKey,recipient,body}) {
  if (!recipient) return null;
  // Gen2 firebase-admin does not guarantee the deprecated namespace property.
  // Keep the document factory's injected interface, using the already imported
  // modular SDK sentinel rather than silently dropping a verified notification.
  const notificationAdmin = {firestore:{FieldValue}};
  const id = notificationDocumentId(eventKey);
  const document = buildNotificationDocument({
    admin:notificationAdmin, notificationId:id, eventKey, recipientEmployeeId:recipient.employeeId,
    type:"booking", title:"Vacation Booking", body, pushBody:"A booking update is available.",
    entityType:"booking", entityId:bookingId, targetRoute:"Bookings",
    data:{bookingId,shouldPush:true,recipientAuthUid:recipient.uid,
      recipientEmployeeDocumentId:recipient.employeeDocumentId,
      recipientEmployeeIdExact:recipient.employeeId,recipientIdentitySchemaVersion:2},
  });
  if (!document || document.recipientAuthUid !== recipient.uid
    || document.recipientIdentitySchemaVersion !== 2) return null;
  return {id,document};
}
const TEXT_LIMIT = 180;
function text(value, max = TEXT_LIMIT) { return typeof value === "string" ? value.trim().slice(0, max) : ""; }
function fail(code) { const err = new Error(code); err.code = code; throw err; }
function safeId(value) {
  const x = typeof value === "string" ? value.trim() : "";
  return x.length <= TEXT_LIMIT && x && x !== "." && x !== ".." && !x.includes("/") && !hasAsciiControl(x) ? x : "";
}
function isoDate(x) {
  const s = text(x, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return "";
  const [year, month, day] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day ? s : "";
}
function normalizeSegments(raw) {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 16) fail("invalid_segments");
  let totalDays = 0;
  const segments = raw.map((item) => {
    const from = isoDate(item?.from);
    const to = isoDate(item?.to);
    const vacationType = text(item?.vacationType, 80);
    if (!from || !to || to < from || !vacationType) fail("invalid_segment");
    const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000 + 1;
    if (!Number.isSafeInteger(days) || days < 1 || days > 366) fail("invalid_segment_duration");
    totalDays += days;
    return { vacationType, from, to };
  });
  const ordered = [...segments].sort((a, b) => a.from.localeCompare(b.from));
  for (let index = 1; index < ordered.length; index++) {
    if (ordered[index].from <= ordered[index - 1].to) fail("invalid_segment_overlap");
  }
  if (totalDays > 366 * 16) fail("invalid_booking_duration");
  return { segments, totalDays };
}
function actorRole(principal) { return text(principal?.role, 80).toLowerCase().replace(/[\s-]+/g, "_"); }
function createManpowerVacationBookingMutationHandler({ functions, db, admin }) {
  const HttpsError = functions.https.HttpsError;
  return async function mutateManpowerVacationBooking(payload = {}, context = {}) {
    try {
      const uid = safeId(context?.auth?.uid);
      if (!uid) fail("unauthenticated");
      if (context?.auth?.token?.firebase?.tenant) fail("not_allowed");
      if (payload.viewAsPreview || payload.showcase || payload.simulated || payload.actorEmployeeId) fail("not_allowed");
      const principalSnap = await db.collection("employeeAccessPrincipals").doc(uid).get();
      if (!principalSnap.exists) fail("not_allowed");
      const principal = principalSnap.data() || {};
      if (!principalHasCurrentAccess(principal, uid)) fail("not_allowed");
      const role = actorRole(principal);
      if (!["owner", "operation"].includes(role)) fail("not_allowed");
      const action = text(payload.action, 20).toLowerCase();
      if (!["create", "amend", "confirm", "cancel"].includes(action)) fail("invalid_action");
      const now = FieldValue.serverTimestamp();
      const actor = { uid, role, employeeId: text(principal.employeeId) };
      async function recheckActor(txn) {
        // Keep the authoritative principal in the transaction read set so a
        // revocation or role/identity change invalidates every retry/commit.
        const currentSnap = await txn.get(db.collection("employeeAccessPrincipals").doc(uid));
        const current = currentSnap.exists ? currentSnap.data() : null;
        if (!principalHasCurrentAccess(current, uid) || actorRole(current) !== actor.role
          || text(current.employeeId) !== actor.employeeId
          || current.employeeDocumentId !== principal.employeeDocumentId) fail("not_allowed");
      }

      if (action === "create" || action === "amend") {
        const targetDocumentId = safeId(payload.employeeDocumentId);
        if (!targetDocumentId) fail("invalid_employee");
        const { segments, totalDays } = normalizeSegments(payload.segments);
        const ids = payload.actingEmployeeDocumentIds;
        if (!Array.isArray(ids) || ids.length !== segments.length || ids.some((id) => !safeId(id))) fail("missing_segment_acting");
        const deadline = payload.officialSystemEntryDeadline ? isoDate(payload.officialSystemEntryDeadline) : "";
        if (payload.officialSystemEntryDeadline && !deadline) fail("invalid_deadline");
        if (action === "amend" && !safeId(payload.bookingId)) fail("invalid_booking");
        const bookingRef = action === "amend" ? db.collection("bookings").doc(safeId(payload.bookingId)) : db.collection("bookings").doc();
        const result = await db.runTransaction(async (txn) => {
          await recheckActor(txn);
          const oldSnap = action === "amend" ? await txn.get(bookingRef) : null;
          const previous = oldSnap?.exists ? oldSnap.data() || {} : null;
          if (action === "amend" && (!previous || previous.manpowerBookingManaged !== true || !safeId(previous.createdByAuthUid))) fail("not_managed_booking");
          if (action === "amend" && (!Number.isSafeInteger(payload.expectedRevision) || payload.expectedRevision !== previous.manpowerDelegationRevision)) fail("booking_revision_changed");
          if (previous && !["Confirmation Sent", "Confirmed"].includes(previous.status)) fail("booking_not_actionable");
          const revision = previous ? previous.manpowerDelegationRevision + 1 : 1;
          const employeeSnap = await txn.get(db.collection("employees").doc(targetDocumentId));
          if (!employeeSnap.exists) fail("employee_not_found");
          const row = employeeSnap.data() || {};
          const employeeId = text(row.employeeIdNormalized || row.employeeId);
          const fullName = text(row.fullName || row.employeeName, 250);
          if (!employeeId || !fullName || row.isActive !== true || row.staffActive === false) fail("employee_unavailable");
          if (previous && String(previous.employeeIdNormalized || previous.employeeId) !== employeeId) fail("invalid_employee");
          // Read recipient principal before the FIRST transaction write. Unverified
          // or inactive recipients get a persisted Booking, but never a Push.
          const recipient = await verifiedBookingRecipient(txn,db,targetDocumentId,row,employeeId);
          const notice = trustedBookingNotification({admin,bookingId:bookingRef.id,
            eventKey:`manpower_booking:${bookingRef.id}:${action}:${revision}`,
            recipient,body:"Your vacation confirmation has been updated."});
          const noticeRef = notice ? db.collection("notifications").doc(notice.id) : null;
          const priorNotice = noticeRef ? await txn.get(noticeRef) : null;
          if (priorNotice?.exists) fail("notification_conflict");
          // Employee name, ID, email, and manager all come from the trusted directory.
          const period = segments.map((seg) => `${seg.from} to ${seg.to}`).join("; ");
          const canonical = {
            employeeId, employeeIdNormalized: employeeId, employeeDocumentId:targetDocumentId, employeeName: fullName,
            employeeEmail: text(row.email, 320), lineManagerId: text(row.lineManagerId),
            segments, totalDays, totalBookingPeriod: period,
            officialSystemEntryDeadline: deadline,
            status: "Confirmation Sent", createdBy: previous?.createdBy || actor.employeeId,
            createdByAuthUid: previous?.createdByAuthUid || uid, sentAt: now, createdAt: previous?.createdAt || now, updatedAt: now,
            ...(previous ? { updatedByAuthUid: uid } : {}),
          };
          const plan = await prepareProtectedBookingActingCreate({
            transaction: txn, db, bookingRef, booking: canonical,
            actingDocumentIds: ids, actor, revision, replacing: !!previous,
          });
          plan.apply(txn);
          if (previous) {
            for (let index = segments.length; index < (previous.segments?.length || 0); index++) txn.delete(db.collection("manpowerActingDelegations").doc(bookingGrantId(bookingRef.id, index)));
            txn.create(db.collection("manpowerNeededAuditLogs").doc(`booking_${bookingRef.id}_revision_${revision}`), {
              eventType: "booking_acting_amended", bookingId: bookingRef.id, previousRevision: payload.expectedRevision,
              revision, actorAuthUid: uid, createdAt: now,
            });
          }
          if (notice) txn.create(noticeRef,notice.document);
          return { bookingId: bookingRef.id, employeeId, employeeName: fullName, totalDays, segmentCount: segments.length, revision };
        });
        return { ok: true, action, ...result };
      }

      const bookingId = safeId(payload.bookingId);
      if (!bookingId) fail("invalid_booking");
      const ref = db.collection("bookings").doc(bookingId);
      const result = await db.runTransaction(async (txn) => {
        await recheckActor(txn);
        const snap = await txn.get(ref);
        if (!snap.exists) fail("booking_not_found");
        const current = snap.data() || {};
        if (current.manpowerBookingManaged !== true || !Number.isSafeInteger(current.manpowerDelegationRevision) || current.manpowerDelegationRevision < 1 ||
            !safeId(current.createdByAuthUid)) fail("not_managed_booking");
        const oldStatus = text(current.status, 80).toLowerCase().replace(/[^a-z]/g, "");
        if (!new Set(["confirmationsent", "confirmed"]).has(oldStatus)) fail("booking_not_actionable");
        if (action === "confirm" && oldStatus === "confirmed") return { bookingId, changed: false };
        const targetDocumentId = safeId(current.employeeDocumentId);
        let recipient = null;
        if (targetDocumentId) {
          const employeeSnap = await txn.get(db.collection("employees").doc(targetDocumentId));
          const employee = employeeSnap.exists ? employeeSnap.data() : null;
          if (employee && text(employee.employeeIdNormalized || employee.employeeId) === text(current.employeeId)) {
            recipient = await verifiedBookingRecipient(txn,db,targetDocumentId,employee,current.employeeId);
          }
        }
        const notice = trustedBookingNotification({admin,bookingId,
          eventKey:`manpower_booking:${bookingId}:${action}:${current.manpowerDelegationRevision}`,
          recipient,body:action === "cancel" ? "A vacation booking was cancelled." : "Your vacation booking was confirmed."});
        const noticeRef = notice ? db.collection("notifications").doc(notice.id) : null;
        const priorNotice = noticeRef ? await txn.get(noticeRef) : null;
        if (priorNotice?.exists) fail("notification_conflict");
        const status = action === "cancel" ? "Cancelled" : "Confirmed";
        const patch = { status, updatedAt: now };
        if (action === "cancel") {
          patch.cancelledBy = actor.employeeId;
          patch.cancelledAt = now;
        } else {
          patch.confirmedBy = actor.employeeId;
          patch.confirmedAt = now;
        }
        txn.update(ref, patch);
        if (notice) txn.create(noticeRef,notice.document);
        return { bookingId, changed: true };
      });
      return { ok: true, action, ...result };
    } catch (err) {
      if (err instanceof HttpsError) throw err;
      const code = text(err?.code, 80) || "mutation_failed";
      const auth = code === "unauthenticated";
      const forbidden = ["not_allowed", "not_managed_booking"].includes(code);
      const invalid = /^(invalid_|missing_|ineligible_)/.test(code);
      throw new HttpsError(auth ? "unauthenticated" : forbidden ? "permission-denied" : invalid ? "invalid-argument" : "failed-precondition",
        "This booking action is unavailable. Refresh and try again.", { mutationCode: code });
    }
  };
}
module.exports = { createManpowerVacationBookingMutationHandler, normalizeSegments, safeId, verifiedBookingRecipient, trustedBookingNotification };
