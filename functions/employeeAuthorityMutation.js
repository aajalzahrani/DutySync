"use strict";
const {isDeepStrictEqual}=require('node:util');
const {prepareStaffEdits}=require('./staffDirectoryWorkbookEdits.cjs');
const {principalHasCurrentAccess}=require('./employeeDirectoryRead');

const PRIMARY_OWNER_EMPLOYEE_ID = "7838";
const {FieldValue} = require('firebase-admin/firestore');
const chairpersonPolicy = require("./shared/domain/manpowerChairpersonAssignments");
const MANAGEMENT_ROLES = new Set(["owner", "operation"]);
const PROTECTED_ROLES = new Set(["owner", "operation"]);
const VALID_ROLES = new Set(["employee", "orientee", "supervisor", "owner", "line_manager", "operation"]);
const MAX_RECORDS = 250;
const SEARCH_RELEVANT_FIELDS = new Set(['employeeId','employeeIdNormalized','fullName','employeeName','role','isActive','staffActive','staffSourceActive','orienteeSourceActive','effectivePersonType','effectiveAccessStartDate','effectiveAccessEndDate','effectiveAccessActive','manualOverrides']);

const PROFILE_FIELDS = new Set([
  "employeeId",
  "employeeIdNormalized",
  "fullName",
  "employeeName",
  "fullNameKey",
  "employeeNameKey",
  "email",
  "department",
  "phone",
  "workingArea",
  "workingAreaNormalized",
  "position",
  "lineManagerEmployeeId",
  "lineManagerId",
  "lineManager",
  "lineManagerName",
  "role",
  "isActive",
  "staffActive",
  "staffSourceActive",
  "orienteeSourceActive",
  "effectivePersonType",
  "effectiveAccessStartDate",
  "effectiveAccessEndDate",
  "effectiveAccessActive",
  "manualOverrides",
]);

const TEXT_FIELDS = new Set([
  "fullName",
  "employeeName",
  "fullNameKey",
  "employeeNameKey",
  "department",
  "phone",
  "workingArea",
  "workingAreaNormalized",
  "position",
  "lineManagerName",
]);
const BOOLEAN_FIELDS = new Set([
  "isActive",
  "staffActive",
  "staffSourceActive",
  "orienteeSourceActive",
  "effectiveAccessActive",
]);
const DATE_FIELDS = new Set(["effectiveAccessStartDate", "effectiveAccessEndDate"]);
const OVERRIDE_FIELDS = new Set(["fullName", "email", "lastWorkingDate", "startDate", "finishDate"]);

function clean(value, maxLength = 500) {
  return String(value ?? "").trim().slice(0, maxLength);
}

function safeDocumentId(value, HttpsError) {
  const id = clean(value, 240);
  if (!id || id.includes("/")) throw new HttpsError("invalid-argument", "A valid employee document ID is required.");
  return id;
}

function normalizedRole(value, normalizeRole, HttpsError) {
  const role = normalizeRole(value);
  if (!VALID_ROLES.has(role)) throw new HttpsError("invalid-argument", "A valid employee role is required.");
  return role;
}

function normalizeManualOverrides(raw, HttpsError) {
  if (raw == null) return {};
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new HttpsError("invalid-argument", "manualOverrides must be an object.");
  }
  const result = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!OVERRIDE_FIELDS.has(key)) throw new HttpsError("invalid-argument", `Unsupported manual override: ${key}`);
    if (value !== null && typeof value !== "string") {
      throw new HttpsError("invalid-argument", `Invalid manual override value: ${key}`);
    }
    result[key] = value === null ? null : clean(value, key === "email" ? 320 : 500);
  }
  return result;
}

function sanitizeProfileFields(raw, { canonicalEmployeeId, normalizeRole, HttpsError }) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new HttpsError("invalid-argument", "Employee fields are required.");
  }
  const unknown = Object.keys(raw).filter((key) => !PROFILE_FIELDS.has(key));
  if (unknown.length) throw new HttpsError("invalid-argument", `Unsupported employee field: ${unknown[0]}`);

  const result = {};
  for (const [key, value] of Object.entries(raw)) {
    if (key === "employeeId" || key === "employeeIdNormalized") {
      const id = canonicalEmployeeId(value);
      if (!id) throw new HttpsError("invalid-argument", "A valid employee ID is required.");
      result[key] = id;
    } else if (key === "email") {
      result.email = clean(value, 320).toLowerCase();
    } else if (key === "role") {
      result.role = normalizedRole(value, normalizeRole, HttpsError);
    } else if (key === "lineManagerEmployeeId" || key === "lineManagerId" || key === "lineManager") {
      result[key] = value == null || clean(value) === "" ? "" : canonicalEmployeeId(value);
    } else if (TEXT_FIELDS.has(key)) {
      result[key] = clean(value, 500);
    } else if (BOOLEAN_FIELDS.has(key)) {
      if (typeof value !== "boolean") throw new HttpsError("invalid-argument", `${key} must be boolean.`);
      result[key] = value;
    } else if (DATE_FIELDS.has(key)) {
      const date = value == null || clean(value) === "" ? null : clean(value, 10);
      if (date !== null && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        throw new HttpsError("invalid-argument", `${key} must be an ISO date.`);
      }
      result[key] = date;
    } else if (key === "effectivePersonType") {
      const personType = value == null ? null : clean(value, 40).toLowerCase();
      if (personType !== null && personType !== "staff" && personType !== "employee" && personType !== "orientee") {
        throw new HttpsError("invalid-argument", "Invalid effective person type.");
      }
      result[key] = personType;
    } else if (key === "manualOverrides") {
      result.manualOverrides = normalizeManualOverrides(value, HttpsError);
    }
  }
  if (result.employeeId && result.employeeIdNormalized && result.employeeId !== result.employeeIdNormalized) {
    throw new HttpsError("invalid-argument", "Employee identity fields do not match.");
  }
  return result;
}

function actorIsPrimaryOwner(actor, canonicalEmployeeId) {
  return canonicalEmployeeId(actor.employeeId || actor.employeeIdNormalized || actor.documentId) === PRIMARY_OWNER_EMPLOYEE_ID;
}

function targetIsPrimaryOwner(documentId, current, next, canonicalEmployeeId) {
  return [documentId, current?.employeeId, current?.employeeIdNormalized, next?.employeeId, next?.employeeIdNormalized]
    .some((value) => {
      try { return canonicalEmployeeId(value) === PRIMARY_OWNER_EMPLOYEE_ID; } catch { return false; }
    });
}

function assertRecordAuthority({ actor, current, next, create, canonicalEmployeeId, normalizeRole, HttpsError }) {
  const actorRole = normalizeRole(actor.role);
  const primaryOwner = actorIsPrimaryOwner(actor, canonicalEmployeeId);
  const currentRole = current ? normalizeRole(current.role) : "employee";
  const nextRole = next.role || currentRole;

  if (targetIsPrimaryOwner(next.documentId, current, next, canonicalEmployeeId) && !primaryOwner) {
    throw new HttpsError("permission-denied", "The protected Owner account cannot be changed.");
  }
  if (!primaryOwner && (PROTECTED_ROLES.has(currentRole) || PROTECTED_ROLES.has(nextRole))) {
    throw new HttpsError("permission-denied", "Only the primary Owner can change protected roles.");
  }
  if (actorRole === "operation") {
    if ((create && nextRole !== "employee") || (!create && nextRole !== currentRole)) {
      throw new HttpsError("permission-denied", "Operation cannot change employee roles.");
    }
  }
  if (current?.authUid && next.email && clean(next.email, 320).toLowerCase() !== clean(current.email, 320).toLowerCase()) {
    throw new HttpsError("failed-precondition", "An activated account email cannot be changed here.");
  }
}

function createEmployeeAuthorityMutationHandler({ admin, db, canonicalEmployeeId, normalizeRole, evaluateEmployeeAccess, todayIsoRiyadh, HttpsError, releaseDeviceAccountBindingsForAuthUid, invalidateNewEventDirectoryInTransaction }) {
  async function resolveActor(context) {
    const uid = clean(context?.auth?.uid, 200);
    if (!uid) throw new HttpsError("unauthenticated", "Authentication is required.");
    const snapshot = await db.collection("employees").where("authUid", "==", uid).limit(2).get();
    if (snapshot.size !== 1) throw new HttpsError("permission-denied", "A unique employee account is required.");
    const document = snapshot.docs[0];
    const employee = document.data() || {};
    const role = normalizeRole(employee.role);
    if (!MANAGEMENT_ROLES.has(role) || !evaluateEmployeeAccess(employee, todayIsoRiyadh()).allowed) {
      throw new HttpsError("permission-denied", "Active Owner or Operation access is required.");
    }
    return {
      uid,
      documentId: document.id,
      employeeId: canonicalEmployeeId(employee.employeeIdNormalized || employee.employeeId || document.id),
      role,
    };
  }

  return async function mutateEmployeeDirectory(payload = {}, context = {}) {
    const actor = await resolveActor(context);
    const action = clean(payload?.action, 80).toLowerCase();

    if (action === "release_device_bindings") {
      if (actor.role !== "owner" || !actorIsPrimaryOwner(actor, canonicalEmployeeId)) {
        throw new HttpsError("permission-denied", "Only the primary Owner can release registered devices.");
      }
      if (typeof releaseDeviceAccountBindingsForAuthUid !== "function") {
        throw new HttpsError("internal", "Device registration service is unavailable.");
      }
      const documentId = safeDocumentId(payload?.targetDocumentId, HttpsError);
      const snapshot = await db.collection("employees").doc(documentId).get();
      if (!snapshot.exists) throw new HttpsError("not-found", "Employee not found.");
      const current = snapshot.data() || {};
      if (targetIsPrimaryOwner(documentId, current, {}, canonicalEmployeeId) || clean(current.authUid) === actor.uid) {
        throw new HttpsError("permission-denied", "The primary Owner device registration cannot be released here.");
      }
      const authUid = clean(current.authUid, 200);
      if (!authUid) return { ok: true, released: 0 };
      const result = await releaseDeviceAccountBindingsForAuthUid({ db, authUid });
      return { ok: true, released: Number(result?.released || 0) };
    }

    if (action === "set_showcase") {
      if (actor.role !== "owner" || !actorIsPrimaryOwner(actor, canonicalEmployeeId)) {
        throw new HttpsError("permission-denied", "Only the primary Owner can manage Executive Showcase access.");
      }
      const documentId = safeDocumentId(payload?.targetDocumentId, HttpsError);
      const ref = db.collection("employees").doc(documentId);
      const snapshot = await ref.get();
      if (!snapshot.exists) throw new HttpsError("not-found", "Employee not found.");
      const current = snapshot.data() || {};
      if (targetIsPrimaryOwner(documentId, current, {}, canonicalEmployeeId) || clean(current.authUid) === actor.uid) {
        throw new HttpsError("permission-denied", "The Owner account cannot use Executive Showcase.");
      }
      const experience = clean(payload?.accessExperience, 80);
      if (experience !== "standard" && experience !== "executive_showcase") {
        throw new HttpsError("invalid-argument", "Invalid access experience.");
      }
      const assignment = payload?.executiveShowcase;
      if (assignment == null || typeof assignment !== "object" || Array.isArray(assignment)) {
        throw new HttpsError("invalid-argument", "Executive Showcase configuration is required.");
      }
      await ref.set({
        accessExperience: experience,
        executiveShowcase: assignment,
        executiveShowcaseUpdatedAt: admin.firestore.FieldValue.serverTimestamp(),
        executiveShowcaseUpdatedBy: actor.employeeId,
        executiveShowcaseUpdatedByAuthUid: actor.uid,
      }, { merge: true });
      return { ok: true, updated: 1 };
    }

    if (action === "set_manpower_chairperson") {
      if (actor.role !== "owner") throw new HttpsError("permission-denied", "Owner access is required for department appointments.");
      const department = clean(payload?.department, 80);
      if (!chairpersonPolicy.DEPARTMENTS.includes(department)) {
        throw new HttpsError("invalid-argument", "Invalid department assignment.");
      }
      const expectedRevision = payload?.expectedRevision;
      if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
        throw new HttpsError("invalid-argument", "Refresh department assignments and try again.");
      }
      const targetDocumentId = clean(payload?.targetDocumentId, 240);
      if (targetDocumentId && (!targetDocumentId.trim() || targetDocumentId.includes("/"))) {
        throw new HttpsError("invalid-argument", "Invalid employee selection.");
      }
      const configRef = db.collection(chairpersonPolicy.COLLECTION).doc(chairpersonPolicy.DOCUMENT);
      const result = await db.runTransaction(async (transaction) => {
        // Pin the authorizing employee to this commit. A preflight Owner check
        // may race a disable, demotion or protected UID/identity reassignment.
        const actorSnap = await transaction.get(db.collection("employees").doc(actor.documentId));
        const currentActor = actorSnap.exists ? actorSnap.data() : null;
        if (!currentActor || clean(currentActor.authUid, 200) !== actor.uid
            || normalizeRole(currentActor.role) !== "owner"
            || canonicalEmployeeId(currentActor.employeeIdNormalized || currentActor.employeeId || actorSnap.id) !== actor.employeeId
            || !evaluateEmployeeAccess(currentActor, todayIsoRiyadh()).allowed) {
          throw new HttpsError("permission-denied", "Active Owner access is required for department appointments.");
        }
        // Read all transactional documents before any write, including the exact
        // authoritative employee selected from Employee Management.
        const configSnap = await transaction.get(configRef);
        let candidateSnap = null;
        if (targetDocumentId) candidateSnap = await transaction.get(db.collection("employees").doc(targetDocumentId));
        let chairperson = null;
        if (targetDocumentId) {
          if (!candidateSnap?.exists) throw new HttpsError("not-found", "Employee is no longer available.");
          const row = candidateSnap.data() || {};
          if (row.isActive !== true || row.staffActive === false || row.effectivePersonType === "orientee"
              || String(row.role || "").toLowerCase() === "orientee"
              || !clean(row.authUid, 200) || row.accessApproved === false || row.manuallyDisabled === true
              || row.effectiveAccessActive === false) {
            throw new HttpsError("failed-precondition", "Select an active staff employee.");
          }
          const employeeId = canonicalEmployeeId(row.employeeIdNormalized || row.employeeId || targetDocumentId);
          const fullName = clean(row.fullName || row.employeeName || row.staffProfile?.displayName, 500);
          if (!employeeId || !fullName) throw new HttpsError("failed-precondition", "Employee directory details are incomplete.");
          chairperson = {employeeId, employeeDocumentId:targetDocumentId, fullName};
        }
        if (configSnap.exists) {
          const stored = configSnap.data() || {};
          if (stored.schemaVersion !== 1 || !Number.isSafeInteger(stored.revision) || stored.revision < 0
              || !stored.assignments || typeof stored.assignments !== "object" || Array.isArray(stored.assignments)) {
            throw new HttpsError("failed-precondition", "Department assignments require review before editing.");
          }
        }
        let next;
        try {
          next = chairpersonPolicy.nextConfiguration(configSnap.exists ? configSnap.data() : null, {
            department, expectedRevision, nextChairperson:chairperson,
          });
        } catch (error) {
          if (error.message === "stale_revision") throw new HttpsError("aborted", "Department assignments changed. Refresh and try again.");
          throw new HttpsError("invalid-argument", "Invalid department assignment.");
        }
        if (next.changed) {
          transaction.set(configRef, {
            schemaVersion:1,
            revision:next.revision,
            assignments:next.assignments,
            updatedAt:(admin?.firestore?.FieldValue || FieldValue).serverTimestamp(),
            updatedBy:actor.employeeId,
          }, {merge:false});
        }
        return {ok:true, changed:next.changed, revision:next.revision, assignments:next.assignments};
      });
      return result;
    }

    if (action !== "upsert_records") throw new HttpsError("invalid-argument", "Unsupported employee mutation action.");
    const records = Array.isArray(payload?.records) ? payload.records : [];
    if (!records.length || records.length > MAX_RECORDS) {
      throw new HttpsError("invalid-argument", `Provide between 1 and ${MAX_RECORDS} employee records.`);
    }
    const normalized = records.map((record) => ({
      documentId: safeDocumentId(record?.documentId, HttpsError),
      create: record?.create === true,
      fields: sanitizeProfileFields(record?.fields, { canonicalEmployeeId, normalizeRole, HttpsError }),
    }));
    if (new Set(normalized.map((record) => record.documentId)).size !== normalized.length) {
      throw new HttpsError("invalid-argument", "Duplicate employee targets are not allowed.");
    }

    await db.runTransaction(async (transaction) => {
      const refs = normalized.map((record) => db.collection("employees").doc(record.documentId));
      const [actorSnapshot, principalSnapshot, ...snapshots] = await transaction.getAll(
        db.collection("employees").doc(actor.documentId),
        db.collection("employeeAccessPrincipals").doc(actor.uid), ...refs,
      );
      const currentActor = actorSnapshot.data();
      const principal = principalSnapshot.data();
      if (!currentActor || clean(currentActor.authUid, 200) !== actor.uid ||
          normalizeRole(currentActor.role) !== actor.role ||
          canonicalEmployeeId(currentActor.employeeIdNormalized || currentActor.employeeId || actorSnapshot.id) !== actor.employeeId ||
          !evaluateEmployeeAccess(currentActor, todayIsoRiyadh()).allowed ||
          (principalSnapshot.exists && (!principalHasCurrentAccess(principal, actor.uid) ||
            principal.employeeDocumentId !== actor.documentId || principal.employeeId !== actor.employeeId ||
            normalizeRole(principal.role) !== actor.role))) {
        throw new HttpsError("permission-denied", "Employee authority has changed.");
      }

      const staffEdits = normalized.map((record, index) => {
        const current = snapshots[index].data();
        if (record.create && current) throw new HttpsError("already-exists", "Employee already exists.");
        if (!record.create && !current) throw new HttpsError("not-found", "Employee not found.");
        const next = { documentId: record.documentId, ...record.fields };
        assertRecordAuthority({ actor, current, next, create: record.create, canonicalEmployeeId, normalizeRole, HttpsError });
        const identity = current || record.fields;
        return { documentId:record.documentId, create:record.create,
          employeeId:canonicalEmployeeId(identity.employeeIdNormalized || identity.employeeId || record.documentId),
          fields:Object.fromEntries(Object.entries(record.fields).filter(([key,value]) => !isDeepStrictEqual(value,current?.[key]))),
        };
      });
      const writeStaffEdits = await prepareStaffEdits({ db, tx:transaction, admin, edits:staffEdits });
      const relevantMutation = normalized.some(record => record.create
        || Object.keys(record.fields).some(key=>SEARCH_RELEVANT_FIELDS.has(key)));
      // Invalidate inside the SAME write transaction; never rely on a delayed
      // trigger for identity, role, name or access changes.
      if(relevantMutation && typeof invalidateNewEventDirectoryInTransaction==='function'){
        await invalidateNewEventDirectoryInTransaction(transaction);
      }
      writeStaffEdits();
      normalized.forEach((record, index) => {
        transaction.set(refs[index], {
          ...record.fields,
          ...(record.create ? {
            accountStatus: "not_activated",
            mustChangePassword: false,
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
            createdBy: actor.employeeId,
          } : {}),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedBy: actor.employeeId,
          updatedByAuthUid: actor.uid,
        }, { merge: true });
      });
    });
    return { ok: true, updated: normalized.length };
  };
}

module.exports = {
  MAX_RECORDS,
  PROFILE_FIELDS,
  createEmployeeAuthorityMutationHandler,
  sanitizeProfileFields,
  assertRecordAuthority,
};
