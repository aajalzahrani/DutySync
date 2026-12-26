"use strict";
const { hasAsciiControl } = require('../asciiControls');
/**
 * Transactional bridge from the existing Shift Event mutation to the
 * server-authorized Manpower Acting document. Not called by Staff Request.
 *
 * IMPORTANT: The UI is not enabled. There is no permission inferred from a
 * client-authored employee name, status or delegation revision. Existing Event
 * operations without a requested Acting choice incur NO new Firestore reads.
 */
const chairpersonPolicy = require("./manpowerChairpersonAssignments");
const authority = require("./manpowerActingAuthority");
const { COLLECTION } = authority;
const EMPTY = Object.freeze({ writeCount: 0, apply() {} });
const text = (x) => typeof x === "string" ? x.trim() : "";
const safeDocId = (x) => {
  const id = text(x);
  return id.length > 0 && id.length <= 180 && id !== "." && id !== ".." && !id.includes("/") && !hasAsciiControl(id) ? id : "";
};
function eventGrantId(eventId) {
  const id = safeDocId(eventId);
  if (!id) throw new Error("invalid_event_id");
  return `event_${id}_0`;
}
/** Remove ONLY client-provided authority fields; keep server-owned revision. */
function sanitizeEventAuthorityFields(nextEvent, current) {
  const sanitized = { ...nextEvent };
  delete sanitized.manpowerActing;
  delete sanitized.manpowerActingEmployeeDocumentId;
  delete sanitized.manpowerActingEmployeeId;
  delete sanitized.manpowerActingDelegations;
  if (Number.isSafeInteger(current?.manpowerDelegationRevision) && current.manpowerDelegationRevision > 0) {
    sanitized.manpowerDelegationRevision = current.manpowerDelegationRevision;
  } else {
    delete sanitized.manpowerDelegationRevision;
  }
  return sanitized;
}
/**
 * Called INSIDE the existing Shift Event transaction, after sanitization and
 * conflict validation and before its first write. The function enforces one
 * server-verified Acting employee bound to the exact event revision.
 */
async function prepareEventActingMutation({
  transaction, db, action, role, context, payload, current,
  nextEvent, eventId, revision, fail,
}) {
  const reject = typeof fail === "function" ? fail : ((code) => { throw new Error(code); });
  const safe = sanitizeEventAuthorityFields(nextEvent, current);
  const requested = payload?.manpowerActingEmployeeDocumentId;
  const provided = Object.prototype.hasOwnProperty.call(payload || {}, "manpowerActingEmployeeDocumentId");
  if (provided && !["create", "amend"].includes(action)) reject("acting_invalid_action", "Acting can only be selected while saving an Event.");
  if (provided && !text(requested)) reject("acting_missing_employee", "Select an Acting Department Chairperson.");
  if (provided && (role !== "owner" && role !== "operation")) reject("not_allowed", "This Acting selection needs Operations authorization.");
  if (provided && !safeDocId(requested)) reject("acting_invalid_employee", "Select an employee from the directory.");
  if (provided && (!safeDocId(context?.auth?.uid))) reject("not_allowed", "Authentication is required.");
  const hadPrevious = Number.isSafeInteger(current?.manpowerDelegationRevision) && current.manpowerDelegationRevision > 0;
  if (!provided && !hadPrevious) return { nextEvent: safe, ...EMPTY };
  const grantRef = db.collection(COLLECTION).doc(eventGrantId(eventId));
  if (!provided) {
    // Existing grants must be invalidated by any amendment unless an Acting
    // selection is explicitly re-authorized. Also revoke on cancel/reject.
    const status = text(safe.status).toLowerCase();
    const mustRevoke = action === "amend" || ["cancelled", "canceled", "rejected_by_operation", "line_manager_rejected", "rejected_schedule_pending_update"].includes(status);
    if (!mustRevoke) return { nextEvent: safe, ...EMPTY };
    safe.manpowerDelegationRevision = 0;
    return { nextEvent: safe, writeCount: 1, apply(txn) { txn.delete(grantRef); } };
  }
  const source = authority.sourceDateSlots(authority.EVENT, safe);
  if (source.length !== 1) reject("acting_not_absence", "Acting is available only for an eligible absence Event.");
  if (!Number.isSafeInteger(revision) || revision < 1) reject("acting_invalid_revision", "Event revision is invalid.");
  // One chairperson config and exactly one employee doc; no whole-directory
  // queries and no additional listeners.
  const configRef = db.collection(chairpersonPolicy.COLLECTION).doc(chairpersonPolicy.DOCUMENT);
  const actingRef = db.collection("employees").doc(safeDocId(requested));
  const configSnapshot = await transaction.get(configRef);
  const config = chairpersonPolicy.normalizeConfiguration(configSnapshot.exists ? configSnapshot.data() : {});
  const employeeSnapshot = await transaction.get(actingRef);
  if (!employeeSnapshot.exists) reject("acting_missing_employee", "The Acting employee is unavailable.");
  const actingDocument = { ...employeeSnapshot.data(), documentId: employeeSnapshot.id };
  const matchingDepartments = chairpersonPolicy.DEPARTMENTS.filter((department) => {
    const chair = config.assignments[department];
    const rawId = text(safe.employeeIdNormalized || safe.employeeId).replace(/^0+/, "");
    return chair && text(chair.employeeId).replace(/^0+/, "") === rawId;
  });
  if (matchingDepartments.length !== 1) reject("acting_not_chairperson", "Employee is not an appointed Department Chairperson.");
  const department = matchingDepartments[0];
  const check = authority.verifyActingChoice({
    config, department, targetEmployeeId: safe.employeeIdNormalized || safe.employeeId,
    actingEmployeeDocument: actingDocument,
    actingEmployeeId: actingDocument.employeeIdNormalized || actingDocument.employeeId,
  });
  if (!check.ok) reject("acting_ineligible", "Choose an active registered employee for Acting.");
  const period = source[0];
  const grant = {
    schemaVersion: 1,
    serverAuthorized: true,
    createdByAuthUid: context.auth.uid,
    department,
    chairpersonEmployeeId: check.chairpersonEmployeeId,
    actingEmployeeId: check.actingEmployeeId,
    actingEmployeeDocumentId: check.actingEmployeeDocumentId,
    sourceType: authority.EVENT,
    sourceId: eventId,
    sourceRevision: revision,
    segmentIndex: 0,
    startDate: period.startDate,
    endDate: period.endDate,
    revoked: false,
  };
  safe.manpowerDelegationRevision = revision;
  return {nextEvent: safe, writeCount: 1, apply(txn) { txn.set(grantRef, grant, { merge: false }); }, grant};
}
module.exports = { eventGrantId, sanitizeEventAuthorityFields, prepareEventActingMutation };
