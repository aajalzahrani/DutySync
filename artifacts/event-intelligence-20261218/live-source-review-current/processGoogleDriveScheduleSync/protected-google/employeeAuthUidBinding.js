"use strict";

const crypto = require('node:crypto');
const EMPLOYEE_AUTH_UID_BINDINGS_COLLECTION = "employeeAuthUidBindings";
const EMPLOYEE_AUTH_UID_BINDING_SCHEMA_VERSION = 1;

function serverTimestamp(admin) {
  const FieldValue = admin?.firestore?.FieldValue || require("firebase-admin/firestore").FieldValue;
  return FieldValue.serverTimestamp();
}

function clean(value) {
  return String(value ?? "").trim();
}

function bindingError(code, message, HttpsError) {
  if (HttpsError) return new HttpsError(code, message);
  const error = new Error(message);
  error.code = code;
  return error;
}

function canonicalId(value, canonicalEmployeeId, HttpsError) {
  try {
    return canonicalEmployeeId(value);
  } catch {
    throw bindingError("failed-precondition", "Employee identity is invalid.", HttpsError);
  }
}

function registryOwner(registry = {}) {
  return {
    employeeDocumentId: clean(registry.employeeDocumentId),
    employeeId: clean(registry.employeeId),
  };
}

function assertRegistryOwner(registry, uid, employeeDocumentId, employeeId, HttpsError) {
  const owner = registryOwner(registry);
  if (
    clean(registry.uid) !== uid
    || owner.employeeDocumentId !== employeeDocumentId
    || owner.employeeId !== employeeId
  ) {
    throw bindingError("already-exists", "This Firebase account is already linked to another employee.", HttpsError);
  }
}

function resolveCanonicalEmployeeId(employee, employeeDocumentId, canonicalEmployeeId, HttpsError) {
  const identityFields = [
    clean(employee.employeeIdNormalized),
    clean(employee.employeeId),
  ].filter(Boolean);
  const candidates = identityFields.length ? identityFields : [clean(employeeDocumentId)].filter(Boolean);
  if (!candidates.length) {
    throw bindingError("failed-precondition", "Employee identity is missing.", HttpsError);
  }
  const resolved = canonicalId(candidates[0], canonicalEmployeeId, HttpsError);
  for (const candidate of candidates.slice(1)) {
    if (canonicalId(candidate, canonicalEmployeeId, HttpsError) !== resolved) {
      throw bindingError("failed-precondition", "Employee identity fields conflict.", HttpsError);
    }
  }
  return resolved;
}

async function claimEmployeeAuthUidBinding({
  db,
  admin,
  uid,
  employeeDocumentId,
  canonicalEmployeeId,
  HttpsError,
  validateEmployee,
}) {
  const normalizedUid = clean(uid);
  const documentId = clean(employeeDocumentId);
  if (!normalizedUid || normalizedUid.includes("/")) {
    throw bindingError("invalid-argument", "A valid Firebase Auth UID is required.", HttpsError);
  }
  if (!documentId || documentId.includes("/")) {
    throw bindingError("invalid-argument", "A valid employee document is required.", HttpsError);
  }

  const employeeRef = db.collection("employees").doc(documentId);
  const registryRef = db.collection(EMPLOYEE_AUTH_UID_BINDINGS_COLLECTION).doc(normalizedUid);

  return db.runTransaction(async (transaction) => {
    const registrySnapshot = await transaction.get(registryRef);
    const employeeSnapshot = await transaction.get(employeeRef);
    const legacySnapshot = await transaction.get(
      db.collection("employees").where("authUid", "==", normalizedUid).limit(2),
    );

    if (!employeeSnapshot.exists) {
      throw bindingError("not-found", "Employee not found.", HttpsError);
    }

    const employee = employeeSnapshot.data() || {};
    const employeeId = resolveCanonicalEmployeeId(
      employee,
      documentId,
      canonicalEmployeeId,
      HttpsError,
    );
    if (typeof validateEmployee === "function") {
      validateEmployee({ employee, employeeDocumentId: documentId, employeeId });
    }

    const existingEmployeeUid = clean(employee.authUid);
    if (existingEmployeeUid && existingEmployeeUid !== normalizedUid) {
      throw bindingError("failed-precondition", "Employee is already linked to another Firebase account.", HttpsError);
    }

    // A fresh UID binding changes directory provenance. Pin the source state
    // in this SAME transaction; a delayed trigger is not sufficient.
    // A no-op or registry-only adoption is not a change to employee.authUid.
    const sourceRef = db.collection('newEventSearchSourceState').doc('event_global');
    const sourceSnapshot = existingEmployeeUid === normalizedUid
      ? null : await transaction.get(sourceRef);

    const legacyOwners = legacySnapshot.docs.map((document) => document.id);
    if (legacyOwners.length > 1 || legacyOwners.some((ownerId) => ownerId !== documentId)) {
      throw bindingError("already-exists", "This Firebase account is already linked to another employee.", HttpsError);
    }

    let status = "already_bound";
    if (registrySnapshot.exists) {
      assertRegistryOwner(registrySnapshot.data() || {}, normalizedUid, documentId, employeeId, HttpsError);
    } else {
      status = legacyOwners.length === 1 ? "adopted" : "claimed";
      transaction.create(registryRef, {
        uid: normalizedUid,
        employeeDocumentId: documentId,
        employeeId,
        schemaVersion: EMPLOYEE_AUTH_UID_BINDING_SCHEMA_VERSION,
        createdAt: serverTimestamp(admin),
        updatedAt: serverTimestamp(admin),
      });
    }

    if (existingEmployeeUid !== normalizedUid) {
      transaction.set(employeeRef, {
        authUid: normalizedUid,
        updatedAt: serverTimestamp(admin),
      }, { merge: true });
      if (sourceSnapshot && sourceSnapshot.exists) {
        transaction.set(sourceRef, {
          status: 'pending_certification',
          generation: crypto.randomBytes(16).toString('hex'),
          invalidatedAt: serverTimestamp(admin),
          reason: 'employee_auth_uid_binding_changed',
        }, { merge: true });
      }
    }

    return { status, uid: normalizedUid, employeeDocumentId: documentId, employeeId };
  });
}

module.exports = {
  EMPLOYEE_AUTH_UID_BINDINGS_COLLECTION,
  EMPLOYEE_AUTH_UID_BINDING_SCHEMA_VERSION,
  claimEmployeeAuthUidBinding,
  resolveCanonicalEmployeeId,
};
