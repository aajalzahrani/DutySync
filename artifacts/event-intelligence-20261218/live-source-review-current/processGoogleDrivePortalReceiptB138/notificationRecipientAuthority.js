"use strict";
/** REVIEW-ONLY CANDIDATE. Do not deploy without production producer inventory and Emulator. */
const { canonicalEmployeeId } = require("./employeeIdentity");
const { principalHasCurrentAccess } = require("./employeeDirectoryRead");

const trimmed = (value) => typeof value === "string" ? value.trim() : "";
const exact = (value) => trimmed(value).normalize("NFKC").replace(/\s+/g, "").toUpperCase();

function reject(reason) {
  const error = new Error("notification_recipient_unverified");
  error.code = "notification-recipient-unverified";
  error.reasonCode = reason;
  throw error;
}
function canonical(value) {
  try { return canonicalEmployeeId(value); }
  catch { reject("invalid_recipient_id"); }
}
function ensureTrustedField(data, field, expected, comparison = trimmed) {
  if (!Object.hasOwn(data, field)) return;
  const supplied = data[field];
  // Null/empty fields are not affirmative claims, but unknown non-string
  // types must not silently turn into missing evidence.
  if (supplied != null && typeof supplied !== "string") reject("invalid_supplied_binding");
  if (trimmed(supplied) && comparison(supplied) !== comparison(expected)) reject("contradictory_supplied_binding");
}
async function resolveNotificationRecipientAuthority({ db, recipientEmployeeId, tx = null, now = Date.now(), data = {} }) {
  const id = canonical(recipientEmployeeId);
  if (!id) reject("missing_recipient_id");
  if (data == null) data = {};
  if (typeof data !== "object" || Array.isArray(data)) reject("invalid_supplied_binding");
  const read = (reference) => tx ? tx.get(reference) : reference.get();
  const principals = await read(db.collection("employeeAccessPrincipals").where("employeeId", "==", id).limit(3));
  // One complete principal authority, not a first alias match or an active
  // subset of multiple conflicting principal documents.
  if (principals.size !== 1) reject(principals.size ? "ambiguous_principal" : "missing_principal");
  const principalDoc = principals.docs[0];
  const principal = principalDoc.data() || {};
  const uid = trimmed(principal.uid);
  const employeeDocumentId = trimmed(principal.employeeDocumentId);
  const employeeIdExact = trimmed(principal.employeeIdExact);
  if (!uid || uid.includes("/") || uid !== principalDoc.id
      || !employeeDocumentId || employeeDocumentId.includes("/") || !employeeIdExact) reject("invalid_principal_binding");
  if (!principalHasCurrentAccess(principal, uid, now)) reject("inactive_principal");
  if (canonical(principal.employeeId) !== id) reject("inconsistent_principal_id");
  // A second principal with a different alias for the same document is an
  // identity collision even when the canonical employee-ID query found one.
  const principalsForDocument = await read(db.collection("employeeAccessPrincipals")
    .where("employeeDocumentId", "==", employeeDocumentId).limit(2));
  if (principalsForDocument.size !== 1 || principalsForDocument.docs[0].id !== uid) reject("duplicate_document_principal");
  const employee = await read(db.collection("employees").doc(employeeDocumentId));
  if (!employee.exists) reject("missing_employee_document");
  const row = employee.data() || {};
  if (trimmed(row.authUid) !== uid) reject("contradictory_employee_uid");
  if (canonical(row.employeeIdNormalized || row.employeeId) !== id) reject("contradictory_employee_alias");
  if (exact(row.employeeIdExact || row.employeeIdRaw || row.employeeId) !== exact(employeeIdExact)) reject("contradictory_employee_exact_id");
  // Query is mandatory even when the direct document looked correct: a
  // duplicated UID across two employee records is not unique authority.
  const uidMatches = await read(db.collection("employees").where("authUid", "==", uid).limit(2));
  if (uidMatches.size !== 1 || uidMatches.docs[0].id !== employeeDocumentId) reject("duplicate_employee_uid");
  ensureTrustedField(data, "recipientAuthUid", uid);
  ensureTrustedField(data, "recipientEmployeeDocumentId", employeeDocumentId);
  ensureTrustedField(data, "recipientEmployeeIdExact", employeeIdExact, exact);
  return { recipientAuthUid: uid, recipientEmployeeDocumentId: employeeDocumentId,
    recipientEmployeeIdExact: employeeIdExact, recipientIdentitySchemaVersion: 2 };
}
module.exports = { resolveNotificationRecipientAuthority };
