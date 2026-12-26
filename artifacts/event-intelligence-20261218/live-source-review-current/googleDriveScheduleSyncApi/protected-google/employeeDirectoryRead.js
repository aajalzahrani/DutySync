"use strict";

const viewAsConfig = require("./shared/viewAsConfig.json");
const chairpersonPolicy = require("./shared/domain/manpowerChairpersonAssignments");

const MANAGEMENT_ROLES = new Set(["owner", "operation"]);
const MAX_LOOKUP_IDS = 500;
const SENSITIVE_NESTED_KEYS = new Set([
  "authuid",
  "uid",
  "pushtoken",
  "expopushtoken",
  "passwordresetbyuid",
  "updatedbyauthuid",
  "executiveshowcaseupdatedbyauthuid",
]);

function clean(value, maxLength = 500) {
  return String(value ?? "").trim().slice(0, maxLength);
}

function cleanEmail(value) {
  return clean(value, 320).toLowerCase();
}

function timestampMillis(value) {
  if (!value) return 0;
  if (typeof value.toMillis === "function") return Number(value.toMillis()) || 0;
  if (typeof value.toDate === "function") return value.toDate().getTime();
  if (value instanceof Date) return value.getTime();
  if (typeof value.seconds === "number") return Number(value.seconds) * 1000;
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

function principalBoundaryMillis(value) {
  if (value == null) return null;
  if (typeof value?.toMillis === "function") {
    const millis = Number(value.toMillis());
    return Number.isFinite(millis) ? millis : Number.NaN;
  }
  if (typeof value?.toDate === "function") {
    const millis = value.toDate().getTime();
    return Number.isFinite(millis) ? millis : Number.NaN;
  }
  if (value instanceof Date) {
    const millis = value.getTime();
    return Number.isFinite(millis) ? millis : Number.NaN;
  }
  if (typeof value?.seconds === "number") {
    const millis = Number(value.seconds) * 1000;
    return Number.isFinite(millis) ? millis : Number.NaN;
  }
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function principalHasCurrentAccess(principal, uid, nowMs = Date.now()) {
  if (!principal || clean(principal.uid, 200) !== clean(uid, 200)) return false;
  if (principal.isActive !== true || principal.accessApproved !== true || principal.manuallyDisabled === true) return false;
  const validSource = principal.sourceAccessRequired === false
    ? principal.legacyAccessAllowed === true
    : principal.sourceAccessRequired === true && principal.sourceRecordEligible === true;
  if (!validSource) return false;
  const startMs = principalBoundaryMillis(principal.accessStartsAt);
  const endMs = principalBoundaryMillis(principal.accessEndsAt);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return false;
  if (startMs !== null && nowMs < startMs) return false;
  if (endMs !== null && nowMs >= endMs) return false;
  return true;
}

function sanitizeNestedValue(value, depth = 0) {
  if (depth > 8 || value == null) return value == null ? null : undefined;
  if (typeof value.toMillis === "function") return value.toMillis();
  if (typeof value.toDate === "function") return value.toDate().getTime();
  if (value instanceof Date) return value.getTime();
  if (Array.isArray(value)) {
    return value.slice(0, 1000).map((item) => sanitizeNestedValue(item, depth + 1)).filter((item) => item !== undefined);
  }
  if (typeof value !== "object") return value;
  const output = {};
  for (const [key, item] of Object.entries(value)) {
    const normalizedKey = String(key || "").trim().toLowerCase();
    if (SENSITIVE_NESTED_KEYS.has(normalizedKey) || normalizedKey.endsWith("authuid")) continue;
    const sanitized = sanitizeNestedValue(item, depth + 1);
    if (sanitized !== undefined) output[key] = sanitized;
  }
  return output;
}

function baseEmployeeRecord(document) {
  const data = document?.data ? document.data() || {} : document?.data || {};
  const documentId = clean(document?.id || data.employeeDocumentId || data._docId, 240);
  return {
    _docId: documentId,
    employeeDocumentId: documentId,
    id: clean(data.id || documentId, 240),
    employeeId: clean(data.employeeId || documentId, 120),
    employeeIdNormalized: clean(data.employeeIdNormalized || data.employeeId || documentId, 120),
    employeeIdRaw: clean(data.employeeIdRaw, 160),
    employeeIdExact: clean(data.employeeIdExact || data.employeeIdRaw || data.employeeId || documentId, 160),
    fullName: clean(data.fullName || data.employeeName, 500),
    employeeName: clean(data.employeeName || data.fullName, 500),
    fullNameKey: clean(data.fullNameKey, 500),
    employeeNameKey: clean(data.employeeNameKey, 500),
    displayName: clean(data.displayName, 500),
    name: clean(data.name, 500),
    email: cleanEmail(data.email),
    department: clean(data.department, 500),
    phone: clean(data.phone, 120),
    mobile: clean(data.mobile, 120),
    mobileNumber: clean(data.mobileNumber, 120),
    role: clean(data.role || "employee", 80),
    isActive: data.isActive !== false,
    lineManagerEmployeeId: clean(data.lineManagerEmployeeId || data.lineManagerId || data.lineManager, 120),
    lineManagerId: clean(data.lineManagerId || data.lineManagerEmployeeId || data.lineManager, 120),
    lineManager: clean(data.lineManager || data.lineManagerId || data.lineManagerEmployeeId, 120),
    lineManagerName: clean(data.lineManagerName, 500),
    workingArea: clean(data.workingArea, 240),
    workingAreaNormalized: clean(data.workingAreaNormalized, 240),
    position: clean(data.position, 240),
    area: clean(data.area, 240),
    unit: clean(data.unit, 240),
    type: clean(data.type, 120),
    employeeType: clean(data.employeeType, 120),
    staffType: clean(data.staffType, 120),
    accessApproved: data.accessApproved !== false,
    manuallyDisabled: data.manuallyDisabled === true,
    accountStatus: clean(data.accountStatus, 120),
    hasAuthUid: !!clean(data.authUid, 300),
    staffActive: data.staffActive !== false,
    staffSourceActive: typeof data.staffSourceActive === "boolean" ? data.staffSourceActive : null,
    orienteeSourceActive: typeof data.orienteeSourceActive === "boolean" ? data.orienteeSourceActive : null,
    effectivePersonType: data.effectivePersonType == null ? null : clean(data.effectivePersonType, 80),
    effectiveAccessStartDate: data.effectiveAccessStartDate == null ? null : clean(data.effectiveAccessStartDate, 40),
    effectiveAccessEndDate: data.effectiveAccessEndDate == null ? null : clean(data.effectiveAccessEndDate, 40),
    effectiveAccessActive: typeof data.effectiveAccessActive === "boolean" ? data.effectiveAccessActive : null,
    identitySyncVersion: Number(data.identitySyncVersion || 0),
    staffProfile: sanitizeNestedValue(data.staffProfile),
    orienteeProfileSummary: sanitizeNestedValue(data.orienteeProfileSummary),
    manualOverrides: sanitizeNestedValue(data.manualOverrides) || {},
    accessExperience: clean(data.accessExperience || "standard", 120),
    executiveShowcase: sanitizeNestedValue(data.executiveShowcase),
    executiveShowcaseUpdatedBy: clean(data.executiveShowcaseUpdatedBy, 160),
  };
}

function exportEmployeeRecord(document) {
  const data = document?.data ? document.data() || {} : document?.data || {};
  const base = baseEmployeeRecord(document);
  return {
    _docId: base._docId,
    employeeDocumentId: base.employeeDocumentId,
    employeeId: base.employeeId,
    fullName: base.fullName,
    employeeName: base.employeeName,
    displayName: base.displayName,
    role: base.role,
    type: base.type,
    employeeType: base.employeeType,
    staffType: base.staffType,
    area: base.area,
    unit: base.unit,
    department: base.department,
    lineManagerName: base.lineManagerName,
    lineManagerEmployeeId: base.lineManagerEmployeeId,
    lineManagerId: base.lineManagerId,
    email: base.email,
    phone: base.phone,
    mobile: base.mobile,
    mobileNumber: base.mobileNumber,
    accountStatus: base.accountStatus,
    isActive: base.isActive,
    createdAt: timestampMillis(data.createdAt),
    updatedAt: timestampMillis(data.updatedAt),
  };
}

function recordName(record) {
  return clean(record?.fullName || record?.employeeName).toLowerCase();
}

function sortRecords(records) {
  return [...records].sort((left, right) => recordName(left).localeCompare(recordName(right), "en"));
}

function createEmployeeDirectoryReadHandler({
  functions,
  db,
  normalizeRole,
  viewAsOwnerEmail = viewAsConfig?.ownerEmail,
}) {
  const HttpsError = functions.https.HttpsError;

  async function resolveManagerScopeActor(context, rawManagerId) {
    const uid = clean(context?.auth?.uid, 200);
    if (!uid) throw new HttpsError("unauthenticated", "Authentication is required.");
    const managerId = clean(rawManagerId, 120);
    if (!managerId) throw new HttpsError("invalid-argument", "A manager employee ID is required.");

    const principalSnapshot = await db.collection("employeeAccessPrincipals").doc(uid).get();
    if (!principalSnapshot.exists) throw new HttpsError("permission-denied", "A current access principal is required.");
    const principal = principalSnapshot.data() || {};
    if (!principalHasCurrentAccess(principal, uid)) {
      throw new HttpsError("permission-denied", "Current employee access is required.");
    }

    const role = normalizeRole(principal.role);
    const actorEmployeeId = clean(principal.employeeId, 120);
    if (role === "line_manager") {
      if (!actorEmployeeId || managerId !== actorEmployeeId) {
        throw new HttpsError("permission-denied", "Line Manager scope is restricted to the authenticated manager.");
      }
    } else if (role !== "owner") {
      throw new HttpsError("permission-denied", "Only an active Line Manager or Owner can read manager scope.");
    }

    return { uid, role, managerId };
  }

  async function readManagerScope(managerId) {
    const snapshot = await db.collection("employeeAccessScopes")
      .where("managerIds", "array-contains", managerId)
      .get();
    const records = [];
    snapshot.docs.forEach((document) => {
      const data = document.data() || {};
      if (data.isActive !== true) return;
      const employeeId = clean(data.employeeId || document.id, 120);
      if (!employeeId) return;
      records.push({
        id: clean(document.id, 240),
        employeeId,
        managerIds: [managerId],
        isActive: true,
      });
    });
    return records;
  }

  async function resolveActor(context) {
    const uid = clean(context?.auth?.uid, 200);
    if (!uid) throw new HttpsError("unauthenticated", "Authentication is required.");
    const principalSnapshot = await db.collection("employeeAccessPrincipals").doc(uid).get();
    if (!principalSnapshot.exists) throw new HttpsError("permission-denied", "A current access principal is required.");
    const principal = principalSnapshot.data() || {};
    if (!principalHasCurrentAccess(principal, uid)) {
      throw new HttpsError("permission-denied", "Current employee access is required.");
    }
    const role = normalizeRole(principal.role);
    if (!MANAGEMENT_ROLES.has(role)) {
      throw new HttpsError("permission-denied", "Owner or Operation access is required.");
    }
    return {
      uid,
      role,
      employeeId: clean(principal.employeeId, 120),
      tokenEmail: cleanEmail(context?.auth?.token?.email),
    };
  }

  function assertViewAsOwner(actor) {
    const configuredEmail = cleanEmail(viewAsOwnerEmail);
    if (actor.role !== "owner" || !configuredEmail || actor.tokenEmail !== configuredEmail) {
      throw new HttpsError("permission-denied", "View As is restricted to the configured Owner account.");
    }
  }

  async function searchRecords(rawQuery) {
    const term = clean(rawQuery, 160);
    if (term.length < 2) throw new HttpsError("invalid-argument", "Enter at least 2 search characters.");
    const lower = term.toLowerCase();
    const found = new Map();
    const add = (document) => {
      if (document?.exists === false || !document?.id) return;
      found.set(document.id, document);
    };

    if (!term.includes("/")) {
      const direct = await db.collection("employees").doc(term).get();
      if (direct.exists) add(direct);
    }

    const [idSnapshot, emailSnapshot, nameSnapshot] = await Promise.all([
      db.collection("employees").where("employeeId", "==", term).limit(10).get(),
      db.collection("employees").where("email", "==", lower).limit(10).get(),
      db.collection("employees").orderBy("fullNameKey").startAt(lower).endAt(`${lower}\uf8ff`).limit(20).get(),
    ]);
    [idSnapshot, emailSnapshot, nameSnapshot].forEach((snapshot) => snapshot.docs.forEach(add));
    return sortRecords(Array.from(found.values()).map(baseEmployeeRecord));
  }

  async function lookupRecords(rawIds) {
    const inputs = Array.isArray(rawIds) ? rawIds : [];
    if (!inputs.length || inputs.length > MAX_LOOKUP_IDS) {
      throw new HttpsError("invalid-argument", `Provide between 1 and ${MAX_LOOKUP_IDS} employee IDs.`);
    }
    const ids = Array.from(new Set(inputs.map((value) => clean(value, 120)).filter(Boolean)));
    const documents = new Map();
    for (let index = 0; index < ids.length; index += 30) {
      const chunk = ids.slice(index, index + 30);
      if (!chunk.length) continue;
      const snapshot = await db.collection("employees").where("employeeId", "in", chunk).limit(30).get();
      snapshot.docs.forEach((document) => documents.set(document.id, document));
    }
    return Array.from(documents.values()).map(baseEmployeeRecord);
  }

  async function resolveManagerName(rawId) {
    const id = clean(rawId, 120);
    if (!id) return "";
    if (!id.includes("/")) {
      const direct = await db.collection("employees").doc(id).get();
      if (direct.exists) {
        const data = direct.data() || {};
        return clean(data.fullName || data.employeeName, 500);
      }
    }
    const snapshot = await db.collection("employees").where("employeeId", "==", id).limit(1).get();
    if (snapshot.empty) return "";
    const data = snapshot.docs[0].data() || {};
    return clean(data.fullName || data.employeeName, 500);
  }

  return async function readEmployeeDirectory(payload = {}, context = {}) {
    const action = clean(payload?.action, 80).toLowerCase();

    if (action === "manager_scope") {
      const actor = await resolveManagerScopeActor(context, payload?.managerId);
      return { ok: true, records: await readManagerScope(actor.managerId) };
    }

    const actor = await resolveActor(context);
    if (action === 'view_as_calendar') {
      assertViewAsOwner(actor);
      const preview = payload?.viewAsPreview;
      const documentId = clean(preview?.employeeDocumentId, 240);
      if (preview?.mode !== 'employee' || !documentId || /[\/\\\x00-\x1f]/.test(documentId)) {
        throw new HttpsError('invalid-argument', 'Select an employee to preview.');
      }
      const target = await db.collection('employees').doc(documentId).get();
      const { canonicalEmployeeId, evaluateEmployeeAccess, todayIsoRiyadh } = require('./employeeIdentity');
      if (!target.exists || !evaluateEmployeeAccess(target.data(), todayIsoRiyadh()).allowed) {
        throw new HttpsError('permission-denied', 'This calendar is unavailable.');
      }
      const raw = target.data();
      const identities = new Set();
      for (const value of [raw.employeeId, raw.employeeIdNormalized, raw.employeeIdExact,
        raw.staffProfile?.employeeId, raw.orienteeProfileSummary?.employeeId, raw.orienteeProfileSummary?.orienteeId]) {
        try { const id = canonicalEmployeeId(value); if (id) identities.add(id); } catch { /* optional invalid field */ }
      }
      let requested = '';
      try { requested = canonicalEmployeeId(payload.employeeId); } catch { /* reject below */ }
      if (identities.size !== 1 || !requested || !identities.has(requested)) {
        throw new HttpsError('permission-denied', 'This calendar is unavailable.');
      }
      // Reuse the bounded read-only transaction; do not activate the deferred
      // standalone Scheduling callable or read whole-workforce documents on client.
      return require('./publishedSchedulingCalendarRead').createPublishedSchedulingCalendarHandler({db, functions})({
        employeeId: payload.employeeId, startDate: payload.startDate, endDate: payload.endDate,
      }, context);
    }
    if (action === "manpower_chairpersons") {
      const snap = await db.collection(chairpersonPolicy.COLLECTION).doc(chairpersonPolicy.DOCUMENT).get();
      const configuration = chairpersonPolicy.normalizeConfiguration(snap.exists ? snap.data() : null);
      return {ok: true, ...configuration};
    }
    if (action === "search_records") {
      return { ok: true, records: await searchRecords(payload?.query) };
    }
    if (action === "lookup_records") {
      return { ok: true, records: await lookupRecords(payload?.employeeIds) };
    }
    if (action === "resolve_manager_name") {
      return { ok: true, name: await resolveManagerName(payload?.employeeId) };
    }
    if (action === "export_active") {
      const snapshot = await db.collection("employees").where("isActive", "==", true).get();
      return { ok: true, records: sortRecords(snapshot.docs.map(exportEmployeeRecord)) };
    }
    if (action === "view_as_directory") {
      assertViewAsOwner(actor);
      const snapshot = await db.collection("employees").get();
      // A preview selector must distinguish a Firestore document key from a
      // personnel identifier. Keep legacy projections for all other actions,
      // but never manufacture identity fields for the Owner's preview picker.
      return { ok: true, records: sortRecords(snapshot.docs.map((document) => {
        const raw = document.data() || {};
        return { ...baseEmployeeRecord(document),
          employeeId: clean(raw.employeeId, 120),
          employeeIdNormalized: clean(raw.employeeIdNormalized, 120),
          employeeIdRaw: clean(raw.employeeIdRaw, 160),
          employeeIdExact: clean(raw.employeeIdExact, 160),
        };
      })) };
    }

    throw new HttpsError("invalid-argument", "Unsupported employee read action.");
  };
}

module.exports = {
  MAX_LOOKUP_IDS,
  baseEmployeeRecord,
  createEmployeeDirectoryReadHandler,
  exportEmployeeRecord,
  principalBoundaryMillis,
  principalHasCurrentAccess,
  sanitizeNestedValue,
};
