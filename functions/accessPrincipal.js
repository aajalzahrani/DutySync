"use strict";

const ACCESS_PRINCIPAL_SCHEMA_VERSION = 1;
const PRINCIPAL_COLLECTION = "employeeAccessPrincipals";
const SCOPE_COLLECTION = "employeeAccessScopes";
const MANAGER_FIELDS = ["lineManagerId", "lineManagerEmployeeId", "lineManager"];

function serverTimestamp(admin) {
  const FieldValue = admin?.firestore?.FieldValue || require("firebase-admin/firestore").FieldValue;
  return FieldValue.serverTimestamp();
}

function clean(value) {
  return String(value ?? "").trim();
}

function safeCanonicalId(value, canonicalEmployeeId) {
  try {
    return canonicalEmployeeId(value);
  } catch {
    return "";
  }
}

function firstManagerId(employee, canonicalEmployeeId) {
  for (const field of MANAGER_FIELDS) {
    const value = safeCanonicalId(employee?.[field], canonicalEmployeeId);
    if (value) return value;
  }
  return "";
}

function firstManagerReference(employee) {
  for (const field of MANAGER_FIELDS) {
    const value = clean(employee?.[field]);
    if (value) return value;
  }
  return "";
}

function riyadhDateBoundary(admin, dateValue, endExclusive) {
  const date = clean(dateValue).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const startMillis = Date.parse(`${date}T00:00:00+03:00`);
  if (!Number.isFinite(startMillis)) return null;
  return admin.firestore.Timestamp.fromMillis(startMillis + (endExclusive ? 24 * 60 * 60 * 1000 : 0));
}

function buildAccessPrincipal({ admin, employeeDocumentId, employee, canonicalEmployeeId, normalizeRole }) {
  const uid = clean(employee?.authUid);
  if (!uid) return null;
  const employeeId = safeCanonicalId(employee?.employeeIdNormalized || employee?.employeeId || employeeDocumentId, canonicalEmployeeId);
  if (!employeeId) return null;
  const employeeIdExact = clean(employee?.employeeIdExact || employee?.employeeIdRaw || employee?.employeeId || employeeDocumentId);
  const hasSourceMetadata = Number(employee?.identitySyncVersion || 0) >= 1
    || typeof employee?.staffSourceActive === "boolean"
    || typeof employee?.orienteeSourceActive === "boolean"
    || Object.prototype.hasOwnProperty.call(employee || {}, "effectivePersonType");
  const staffStatusActive = clean(employee?.staffProfile?.status).toLowerCase() === "active";
  const orienteeSourcePresent = Boolean(employee?.orienteeProfileSummary);
  const startDate = employee?.effectiveAccessStartDate
    || employee?.orienteeProfileSummary?.startDate
    || employee?.manualOverrides?.startDate
    || null;
  const endDate = employee?.effectiveAccessEndDate
    || employee?.staffProfile?.lastWorkingDate
    || employee?.orienteeProfileSummary?.finishDate
    || employee?.manualOverrides?.finishDate
    || employee?.manualOverrides?.lastWorkingDate
    || null;
  return {
    schemaVersion: ACCESS_PRINCIPAL_SCHEMA_VERSION,
    uid,
    employeeDocumentId: clean(employeeDocumentId),
    employeeId,
    employeeIdExact,
    role: normalizeRole(employee?.role),
    isActive: employee?.isActive !== false,
    accessApproved: employee?.accessApproved !== false,
    manuallyDisabled: employee?.manuallyDisabled === true,
    legacyAccessAllowed: !hasSourceMetadata && employee?.staffActive !== false,
    sourceAccessRequired: hasSourceMetadata,
    sourceRecordEligible: hasSourceMetadata ? (staffStatusActive || orienteeSourcePresent) : false,
    accessStartsAt: riyadhDateBoundary(admin, startDate, false),
    accessEndsAt: riyadhDateBoundary(admin, endDate, true),
    updatedAt: serverTimestamp(admin),
  };
}

async function findEmployeeByCanonicalId(db, canonicalId, canonicalEmployeeId) {
  if (!canonicalId) return null;
  const direct = await db.collection("employees").doc(canonicalId).get();
  if (direct.exists) return { id: direct.id, data: direct.data() || {} };
  const normalized = await db.collection("employees").where("employeeIdNormalized", "==", canonicalId).limit(2).get();
  if (normalized.size === 1) return { id: normalized.docs[0].id, data: normalized.docs[0].data() || {} };
  const exact = await db.collection("employees").where("employeeId", "==", canonicalId).limit(2).get();
  if (exact.size === 1) return { id: exact.docs[0].id, data: exact.docs[0].data() || {} };
  const matches = [...normalized.docs, ...exact.docs].filter((document, index, items) => items.findIndex((candidate) => candidate.id === document.id) === index);
  if (matches.length > 1) throw new Error(`duplicate_employee_identity:${canonicalEmployeeId(canonicalId)}`);
  return matches.length ? { id: matches[0].id, data: matches[0].data() || {} } : null;
}

async function buildEmployeeScope({ db, employeeDocumentId, employee, canonicalEmployeeId }) {
  const employeeId = safeCanonicalId(employee?.employeeIdNormalized || employee?.employeeId || employeeDocumentId, canonicalEmployeeId);
  if (!employeeId) return null;
  const employeeIdExact = clean(employee?.employeeIdExact || employee?.employeeIdRaw || employee?.employeeId || employeeDocumentId);
  const directManagerIdRaw = firstManagerReference(employee);
  const directManagerId = firstManagerId(employee, canonicalEmployeeId);
  let secondLevelManagerId = "";
  let secondLevelManagerIdRaw = "";
  if (directManagerId) {
    const manager = await findEmployeeByCanonicalId(db, directManagerId, canonicalEmployeeId);
    if (manager) {
      secondLevelManagerIdRaw = firstManagerReference(manager.data);
      secondLevelManagerId = firstManagerId(manager.data, canonicalEmployeeId);
    }
  }
  return {
    schemaVersion: ACCESS_PRINCIPAL_SCHEMA_VERSION,
    employeeId,
    employeeIdExact,
    employeeDocumentId: clean(employeeDocumentId),
    directManagerIdRaw: directManagerIdRaw || null,
    directManagerId: directManagerId || null,
    secondLevelManagerIdRaw: secondLevelManagerIdRaw || null,
    secondLevelManagerId: secondLevelManagerId || null,
    managerIds: Array.from(new Set([directManagerId, secondLevelManagerId].filter(Boolean))),
  };
}

async function syncAccessPrincipalForEmployee({ db, admin, employeeDocumentId, employee, previousAuthUid, canonicalEmployeeId, normalizeRole }) {
  const nextUid = clean(employee?.authUid);
  const oldUid = clean(previousAuthUid);
  const writes = [];
  if (oldUid && oldUid !== nextUid) writes.push(db.collection(PRINCIPAL_COLLECTION).doc(oldUid).delete());
  if (nextUid) {
    const principal = buildAccessPrincipal({ admin, employeeDocumentId, employee, canonicalEmployeeId, normalizeRole });
    if (principal) writes.push(db.collection(PRINCIPAL_COLLECTION).doc(nextUid).set(principal, { merge: false }));
  }
  await Promise.all(writes);
}

async function syncEmployeeScope({ db, admin, employeeDocumentId, employee, canonicalEmployeeId }) {
  const employeeId = safeCanonicalId(employee?.employeeIdNormalized || employee?.employeeId || employeeDocumentId, canonicalEmployeeId);
  if (!employeeId) return;
  const ref = db.collection(SCOPE_COLLECTION).doc(employeeId);
  if (!employee) {
    await ref.delete();
    return;
  }
  const scope = await buildEmployeeScope({ db, employeeDocumentId, employee, canonicalEmployeeId });
  if (scope) await ref.set({ ...scope, updatedAt: serverTimestamp(admin) }, { merge: false });
}

async function loadDirectReports(db, employee, employeeDocumentId, canonicalEmployeeId) {
  const values = Array.from(new Set([
    clean(employeeDocumentId),
    clean(employee?.employeeId),
    clean(employee?.employeeIdNormalized),
    safeCanonicalId(employee?.employeeIdNormalized || employee?.employeeId || employeeDocumentId, canonicalEmployeeId),
  ].filter(Boolean)));
  const documents = new Map();
  for (const field of MANAGER_FIELDS) {
    if (!values.length) continue;
    const snapshot = await db.collection("employees").where(field, "in", values.slice(0, 10)).get();
    snapshot.docs.forEach((document) => documents.set(document.id, document));
  }
  return Array.from(documents.values());
}

function managerDependencyChanged(before, after, normalizeRole) {
  const beforeRole = normalizeRole(before?.role);
  const afterRole = normalizeRole(after?.role);
  if (beforeRole !== "line_manager" && afterRole !== "line_manager") return false;
  const fields = ["employeeId", "employeeIdNormalized", ...MANAGER_FIELDS];
  if (!before || !after || beforeRole !== afterRole) return true;
  return fields.some((field) => clean(before?.[field]) !== clean(after?.[field]));
}

function createAccessPrincipalHandlers({ functions, admin, db, canonicalEmployeeId, normalizeRole, evaluateEmployeeAccess, todayIsoRiyadh }) {
  async function assertOwner(context) {
    const uid = clean(context?.auth?.uid);
    if (!uid) throw new functions.https.HttpsError("unauthenticated", "Authentication is required.");
    const snapshot = await db.collection("employees").where("authUid", "==", uid).limit(2).get();
    if (snapshot.size !== 1) throw new functions.https.HttpsError("permission-denied", "A unique employee account is required.");
    const employee = snapshot.docs[0].data() || {};
    if (normalizeRole(employee.role) !== "owner" || !evaluateEmployeeAccess(employee, todayIsoRiyadh()).allowed) {
      throw new functions.https.HttpsError("permission-denied", "Only an active Owner can perform this action.");
    }
    return { uid, employeeId: safeCanonicalId(employee.employeeIdNormalized || employee.employeeId || snapshot.docs[0].id, canonicalEmployeeId) };
  }

  async function onEmployeeWrite(change) {
    const before = change.before.exists ? change.before.data() || {} : null;
    const after = change.after.exists ? change.after.data() || {} : null;
    const employeeDocumentId = change.after.exists ? change.after.id : change.before.id;
    await syncAccessPrincipalForEmployee({
      db,
      admin,
      employeeDocumentId,
      employee: after,
      previousAuthUid: before?.authUid,
      canonicalEmployeeId,
      normalizeRole,
    });
    await syncEmployeeScope({ db, admin, employeeDocumentId, employee: after, canonicalEmployeeId });
    const source = after || before;
    if (source && managerDependencyChanged(before, after, normalizeRole)) {
      const reports = await loadDirectReports(db, source, employeeDocumentId, canonicalEmployeeId);
      for (const report of reports) {
        await syncEmployeeScope({ db, admin, employeeDocumentId: report.id, employee: report.data() || {}, canonicalEmployeeId });
      }
    }
    return null;
  }

  async function backfill(payload, context) {
    await assertOwner(context);
    const limitValue = Math.min(Math.max(Number(payload?.limit) || 100, 1), 200);
    let query = db.collection("employees").orderBy(admin.firestore.FieldPath.documentId()).limit(limitValue);
    const cursor = clean(payload?.cursor);
    if (cursor) query = query.startAfter(cursor);
    const snapshot = await query.get();
    let principals = 0;
    let scopes = 0;
    for (const document of snapshot.docs) {
      const employee = document.data() || {};
      await syncAccessPrincipalForEmployee({ db, admin, employeeDocumentId: document.id, employee, canonicalEmployeeId, normalizeRole });
      await syncEmployeeScope({ db, admin, employeeDocumentId: document.id, employee, canonicalEmployeeId });
      if (clean(employee.authUid)) principals += 1;
      scopes += 1;
    }
    return {
      ok: true,
      processed: snapshot.size,
      principals,
      scopes,
      nextCursor: snapshot.size === limitValue ? snapshot.docs[snapshot.docs.length - 1].id : null,
      done: snapshot.size < limitValue,
    };
  }

  return { onEmployeeWrite, backfill };
}

module.exports = {
  ACCESS_PRINCIPAL_SCHEMA_VERSION,
  PRINCIPAL_COLLECTION,
  SCOPE_COLLECTION,
  MANAGER_FIELDS,
  buildAccessPrincipal,
  buildEmployeeScope,
  managerDependencyChanged,
  syncAccessPrincipalForEmployee,
  syncEmployeeScope,
  createAccessPrincipalHandlers,
};
