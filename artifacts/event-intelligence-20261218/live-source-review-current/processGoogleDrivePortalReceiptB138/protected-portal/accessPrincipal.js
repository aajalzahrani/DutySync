"use strict";

const ACCESS_PRINCIPAL_SCHEMA_VERSION = 1;
const EMPLOYEE_DIRECTORY_SCHEMA_VERSION = 1;
const EMPLOYEE_OPERATIONAL_DIRECTORY_SCHEMA_VERSION = 1;
const EMPLOYEE_STAFF_DIRECTORY_SCHEMA_VERSION = 1;
const EMPLOYEE_NOTIFICATION_IDENTITY_SCHEMA_VERSION = 1;
const PRINCIPAL_COLLECTION = "employeeAccessPrincipals";
const SCOPE_COLLECTION = "employeeAccessScopes";
const DIRECTORY_COLLECTION = "employeeDirectory";
const OPERATIONAL_DIRECTORY_COLLECTION = "employeeOperationalDirectory";
const STAFF_DIRECTORY_COLLECTION = "employeeStaffDirectory";
const NOTIFICATION_IDENTITY_COLLECTION = "employeeNotificationIdentities";
const MANAGER_FIELDS = ["lineManagerId", "lineManagerEmployeeId", "lineManager"];
const EMPLOYEE_DIRECTORY_FIELDS = Object.freeze([
  "schemaVersion",
  "employeeId",
  "employeeIdNormalized",
  "employeeIdExact",
  "fullName",
  "employeeName",
  "fullNameKey",
  "role",
  "department",
  "lineManagerEmployeeId",
  "lineManagerId",
  "lineManagerName",
  "isActive",
  "personType",
  "searchTokens",
]);
const EMPLOYEE_OPERATIONAL_DIRECTORY_FIELDS = Object.freeze([
  "schemaVersion",
  "employeeId",
  "employeeIdNormalized",
  "employeeIdExact",
  "fullName",
  "employeeName",
  "fullNameKey",
  "email",
  "role",
  "lineManagerEmployeeId",
  "lineManagerId",
  "lineManagerName",
  "secondLevelManagerId",
  "isActive",
]);
const STAFF_PROFILE_ALLOWED_FIELDS = Object.freeze([
  "status",
  "hhcEmployeeId",
  "employeeId",
  "gender",
  "mobile",
  "email",
  "displayName",
  "staffName",
  "emailDisplayName",
  "hiringDate",
  "position",
  "jobCategory",
  "leadershipPosition",
  "department",
  "section",
  "lineManager1",
  "lineManager2",
  "workingAreas",
  "religion",
  "lastWorkingDate",
  "schedulingProfile",
  "skillIds",
]);
const EMPLOYEE_STAFF_DIRECTORY_FIELDS = Object.freeze([
  "schemaVersion",
  "employeeId",
  "employeeName",
  "fullName",
  "employeeIdNormalized",
  "employeeIdRaw",
  "staffActive",
  "isActive",
  "staffSearchTokens",
  "staffProfile",
  "staffDataSyncedAt",
  "updatedAt",
  "projectionUpdatedAt",
]);
const EMPLOYEE_NOTIFICATION_IDENTITY_FIELDS = Object.freeze([
  "schemaVersion",
  "employeeIdNormalized",
  "employeeIdExact",
  "isActive",
  "accessApproved",
  "manuallyDisabled",
  "identitySyncVersion",
  "staffActive",
  "staffSourceActive",
  "orienteeSourceActive",
  "effectivePersonType",
  "staffProfile",
  "orienteeProfileSummary",
  "manualOverrides",
  "projectionUpdatedAt",
]);
const NOTIFICATION_IDENTITY_STAFF_PROFILE_FIELDS = Object.freeze(["status", "lastWorkingDate"]);
const NOTIFICATION_IDENTITY_ORIENTEE_PROFILE_FIELDS = Object.freeze(["startDate", "finishDate"]);
const NOTIFICATION_IDENTITY_OVERRIDE_FIELDS = Object.freeze(["startDate", "finishDate", "lastWorkingDate"]);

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

function directoryText(value) {
  return clean(value).replace(/\s+/g, " ");
}

function directorySearchTokens(...values) {
  const tokens = [];
  for (const value of values) {
    const normalized = directoryText(value).toLowerCase();
    if (!normalized) continue;
    const pieces = normalized
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .split(/\s+/)
      .filter((token) => token.length >= 2);
    tokens.push(...pieces);
  }
  return Array.from(new Set(tokens)).slice(0, 50);
}

function buildEmployeeDirectoryProjection({ employeeDocumentId, employee, canonicalEmployeeId, normalizeRole }) {
  if (!employee) return null;
  const employeeId = safeCanonicalId(
    employee?.employeeIdNormalized || employee?.employeeId || employeeDocumentId,
    canonicalEmployeeId,
  );
  if (!employeeId) return null;

  const employeeIdExact = clean(
    employee?.employeeIdExact || employee?.employeeIdRaw || employee?.employeeId || employeeDocumentId,
  );
  const fullName = directoryText(
    employee?.fullName
      || employee?.employeeName
      || employee?.staffProfile?.displayName
      || employee?.staffProfile?.staffName,
  );
  const employeeName = directoryText(employee?.employeeName || employee?.fullName || fullName);
  const department = directoryText(
    employee?.department
      || employee?.workingArea
      || employee?.area
      || employee?.staffProfile?.department
      || employee?.staffProfile?.workingArea
      || employee?.staffProfile?.area,
  );
  const lineManagerEmployeeId = firstManagerId(employee, canonicalEmployeeId);
  const lineManagerName = directoryText(employee?.lineManagerName);
  const role = normalizeRole(employee?.role);
  const effectivePersonType = directoryText(employee?.effectivePersonType).toLowerCase();
  const personType = effectivePersonType === "orientee" || role === "orientee" ? "orientee" : "staff";
  const fullNameKey = directoryText(employee?.fullNameKey || fullName).toLowerCase();

  return {
    schemaVersion: EMPLOYEE_DIRECTORY_SCHEMA_VERSION,
    employeeId,
    employeeIdNormalized: employeeId,
    employeeIdExact,
    fullName,
    employeeName,
    fullNameKey,
    role,
    department: department || null,
    lineManagerEmployeeId: lineManagerEmployeeId || null,
    lineManagerId: lineManagerEmployeeId || null,
    lineManagerName: lineManagerName || null,
    isActive: employee?.isActive !== false,
    personType,
    searchTokens: directorySearchTokens(employeeId, employeeIdExact, fullName, department, lineManagerName),
  };
}

function normalizeOperationalEmail(value) {
  return clean(value).toLowerCase();
}

function buildEmployeeOperationalDirectoryProjection({ employeeDocumentId, employee, scope, canonicalEmployeeId, normalizeRole }) {
  if (!employee || employee?.isActive === false) return null;
  const employeeId = safeCanonicalId(
    employee?.employeeIdNormalized || employee?.employeeId || employeeDocumentId,
    canonicalEmployeeId,
  );
  if (!employeeId) return null;
  const employeeIdExact = clean(
    employee?.employeeIdExact || employee?.employeeIdRaw || employee?.employeeId || employeeDocumentId,
  );
  const fullName = directoryText(employee?.fullName || employee?.employeeName || "");
  const employeeName = directoryText(employee?.employeeName || employee?.fullName || fullName);
  const fullNameKey = directoryText(employee?.fullNameKey || fullName).toLowerCase();
  const lineManagerEmployeeId = safeCanonicalId(scope?.directManagerId, canonicalEmployeeId) || firstManagerId(employee, canonicalEmployeeId);
  const lineManagerName = directoryText(employee?.lineManagerName);
  const secondLevelManagerId = safeCanonicalId(scope?.secondLevelManagerId, canonicalEmployeeId);
  return {
    schemaVersion: EMPLOYEE_OPERATIONAL_DIRECTORY_SCHEMA_VERSION,
    employeeId,
    employeeIdNormalized: employeeId,
    employeeIdExact,
    fullName,
    employeeName,
    fullNameKey,
    email: normalizeOperationalEmail(employee?.email),
    role: normalizeRole(employee?.role),
    lineManagerEmployeeId: lineManagerEmployeeId || null,
    lineManagerId: lineManagerEmployeeId || null,
    lineManagerName: lineManagerName || null,
    secondLevelManagerId: secondLevelManagerId || null,
    isActive: employee?.isActive === true,
  };
}

function projectStaffProfile(profile) {
  if (!profile || typeof profile !== "object" || Array.isArray(profile)) return null;
  const projected = {};
  for (const field of STAFF_PROFILE_ALLOWED_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(profile, field)) continue;
    const value = profile[field];
    if (value !== undefined) projected[field] = value;
  }
  return projected;
}

function normalizeStaffSearchTokens(value) {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(
    value
      .map((token) => directoryText(token).toLowerCase())
      .filter((token) => token.length >= 2),
  )).slice(0, 100);
}

function buildEmployeeStaffDirectoryProjection({ employeeDocumentId, employee, canonicalEmployeeId }) {
  if (!employee) return null;
  const staffProfile = projectStaffProfile(employee?.staffProfile);
  if (!staffProfile) return null;
  const employeeIdNormalized = safeCanonicalId(
    employee?.employeeIdNormalized || employee?.employeeId || employeeDocumentId,
    canonicalEmployeeId,
  );
  if (!employeeIdNormalized) return null;
  const employeeId = clean(employee?.employeeId) || employeeIdNormalized;
  const employeeIdRaw = clean(
    employee?.employeeIdRaw || employee?.staffProfile?.employeeId || employee?.employeeId || employeeDocumentId,
  );
  const fullName = directoryText(
    employee?.fullName
      || employee?.employeeName
      || employee?.staffProfile?.displayName
      || employee?.staffProfile?.staffName
      || employee?.staffProfile?.emailDisplayName,
  );
  const employeeName = directoryText(employee?.employeeName || employee?.fullName || fullName);
  return {
    schemaVersion: EMPLOYEE_STAFF_DIRECTORY_SCHEMA_VERSION,
    employeeId,
    employeeName,
    fullName,
    employeeIdNormalized,
    employeeIdRaw,
    staffActive: employee?.staffActive !== false,
    isActive: employee?.isActive !== false,
    staffSearchTokens: normalizeStaffSearchTokens(employee?.staffSearchTokens),
    staffProfile,
    staffDataSyncedAt: employee?.staffDataSyncedAt ?? null,
    updatedAt: employee?.updatedAt ?? null,
  };
}

function pickNotificationIdentityFields(source, fields) {
  if (!source || typeof source !== "object" || Array.isArray(source)) return null;
  const projected = {};
  for (const field of fields) {
    if (!Object.prototype.hasOwnProperty.call(source, field)) continue;
    projected[field] = source[field];
  }
  return projected;
}

function buildEmployeeNotificationIdentityProjection({ employeeDocumentId, employee, canonicalEmployeeId }) {
  if (!employee) return null;
  const employeeIdNormalized = safeCanonicalId(
    employee?.employeeIdNormalized || employee?.employeeId || employeeDocumentId,
    canonicalEmployeeId,
  );
  if (!employeeIdNormalized) return null;
  const projection = {
    schemaVersion: EMPLOYEE_NOTIFICATION_IDENTITY_SCHEMA_VERSION,
    employeeIdNormalized,
    employeeIdExact: clean(
      employee?.employeeIdExact || employee?.employeeIdRaw || employee?.employeeId || employeeDocumentId,
    ),
    isActive: employee?.isActive !== false,
    accessApproved: employee?.accessApproved !== false,
    manuallyDisabled: employee?.manuallyDisabled === true,
    staffActive: employee?.staffActive !== false,
    staffProfile: pickNotificationIdentityFields(employee?.staffProfile, NOTIFICATION_IDENTITY_STAFF_PROFILE_FIELDS),
    orienteeProfileSummary: pickNotificationIdentityFields(
      employee?.orienteeProfileSummary,
      NOTIFICATION_IDENTITY_ORIENTEE_PROFILE_FIELDS,
    ),
    manualOverrides: pickNotificationIdentityFields(
      employee?.manualOverrides,
      NOTIFICATION_IDENTITY_OVERRIDE_FIELDS,
    ) || {},
  };
  if (Object.prototype.hasOwnProperty.call(employee || {}, "identitySyncVersion")) {
    projection.identitySyncVersion = employee.identitySyncVersion;
  }
  if (typeof employee?.staffSourceActive === "boolean") {
    projection.staffSourceActive = employee.staffSourceActive;
  }
  if (typeof employee?.orienteeSourceActive === "boolean") {
    projection.orienteeSourceActive = employee.orienteeSourceActive;
  }
  if (Object.prototype.hasOwnProperty.call(employee || {}, "effectivePersonType")) {
    projection.effectivePersonType = employee.effectivePersonType;
  }
  return projection;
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
    isActive: employee?.isActive !== false,
  };
}

// Compare complete projections, excluding only the generated timestamp field.
// A missing timestamp or extra field is repaired, never silently ignored.
function projectionUnchanged(snapshot, next, stamp) {
  if (!snapshot.exists) return false;
  const current = { ...(snapshot.data() || {}) };
  const desired = { ...next };
  if (typeof current[stamp]?.toMillis !== "function") return false;
  delete current[stamp];
  delete desired[stamp];
  return require("node:util").isDeepStrictEqual(current, desired);
}

function writeCurrentProjection(transaction, snapshot, next, stamp, admin) {
  if (!next) {
    if (snapshot.exists) transaction.delete(snapshot.ref);
    return false;
  }
  if (!projectionUnchanged(snapshot, next, stamp)) {
    transaction.set(snapshot.ref, { ...next, [stamp]: serverTimestamp(admin) }, { merge: false });
  }
  return true;
}

async function syncAccessPrincipalForEmployee({ db, admin, employeeDocumentId, employee, previousAuthUid, canonicalEmployeeId, normalizeRole }) {
  const documentId = clean(employeeDocumentId);
  if (!documentId) throw new Error("employee_document_id_required");
  return db.runTransaction(async (transaction) => {
    // The event and caller snapshots are hints for cleanup only. A delayed
    // active event must never restore a revoked or rebound principal.
    const source = await transaction.get(db.collection("employees").doc(documentId));
    const current = source.exists ? source.data() || {} : null;
    const nextUid = clean(current?.authUid);
    const uids = Array.from(new Set([clean(previousAuthUid), clean(employee?.authUid), nextUid].filter(Boolean)));
    const principal = buildAccessPrincipal({ admin, employeeDocumentId: documentId, employee: current, canonicalEmployeeId, normalizeRole });
    const snapshots = [];
    for (const uid of uids) snapshots.push(await transaction.get(db.collection(PRINCIPAL_COLLECTION).doc(uid)));
    for (let i = 0; i < uids.length; i++) {
      const uid = uids[i], snapshot = snapshots[i];
      const owner = clean(snapshot.data()?.employeeDocumentId);
      if (uid === nextUid && principal) {
        if (snapshot.exists && owner !== documentId) throw new Error("employee_principal_identity_conflict");
        writeCurrentProjection(transaction, snapshot, principal, "updatedAt", admin);
      } else if (snapshot.exists && owner === documentId) {
        // Never delete another employee's binding, including a recycled UID.
        transaction.delete(snapshot.ref);
      }
    }
  });
}

async function syncEmployeeScope({ db, admin, employeeDocumentId, employee, canonicalEmployeeId }) {
  const employeeId = safeCanonicalId(employee?.employeeIdNormalized || employee?.employeeId || employeeDocumentId, canonicalEmployeeId);
  if (!employeeId) return null;
  const ref = db.collection(SCOPE_COLLECTION).doc(employeeId);
  return db.runTransaction(async (transaction) => {
    // Resolve the latest employee and manager chain inside the transaction.
    // Delayed trigger deliveries must not reinstall an older membership.
    const source = await transaction.get(db.collection("employees").doc(employeeDocumentId));
    const previous = await transaction.get(ref);
    const currentEmployee = source.exists ? source.data() || {} : null;
    if (previous.data()?.employeeDocumentId && previous.data().employeeDocumentId !== employeeDocumentId) {
      throw new Error("duplicate_employee_scope_identity");
    }
    if (currentEmployee && safeCanonicalId(currentEmployee.employeeIdNormalized || currentEmployee.employeeId || employeeDocumentId, canonicalEmployeeId) !== employeeId) {
      throw new Error("employee_scope_identity_changed");
    }
    const transactionalQuery = (query) => ({
      get: () => transaction.get(query),
      where: (...args) => transactionalQuery(query.where(...args)),
      limit: (value) => transactionalQuery(query.limit(value)),
      doc: (id) => transactionalQuery(query.doc(id)),
    });
    const scope = currentEmployee ? await buildEmployeeScope({
      db: { collection: (name) => transactionalQuery(db.collection(name)) },
      employeeDocumentId, employee: currentEmployee, canonicalEmployeeId,
    }) : null;
    const oldManagers = previous.data()?.managerIds || [];
    const nextManagers = scope?.managerIds || [];
    const managers = Array.from(new Set([...oldManagers, ...nextManagers])).filter((id) => id !== employeeId);
    const snapshots = [];
    for (const id of managers) snapshots.push(await transaction.get(db.collection(SCOPE_COLLECTION).doc(id)));
    const ownReverse = previous.data()?.managedEmployeeIds;
    const nextScope = scope ? {
      ...scope, ...(Array.isArray(ownReverse) ? {
        managedEmployeeIds: ownReverse,
        managedScopeReady: previous.data()?.managedScopeReady === true,
      } : {}),
    } : Array.isArray(ownReverse) && ownReverse.length ? {
      managedEmployeeIds: ownReverse, managedScopeReady: previous.data()?.managedScopeReady === true,
    } : null;
    writeCurrentProjection(transaction, previous, nextScope, "updatedAt", admin);
    for (let index = 0; index < managers.length; index++) {
      const managerId = managers[index];
      const members = new Set(snapshots[index].data()?.managedEmployeeIds || []);
      const shouldContain = nextManagers.includes(managerId);
      if (members.has(employeeId) === shouldContain) continue;
      if (shouldContain) members.add(employeeId);
      else members.delete(employeeId);
      transaction.set(snapshots[index].ref, {
        managedEmployeeIds: Array.from(members).sort(),
        updatedAt: serverTimestamp(admin),
      }, { merge: true });
    }
    return scope;
  });
}

async function rebuildManagerScopeIndex({ db, admin, managerEmployeeId }) {
  const ref = db.collection(SCOPE_COLLECTION).doc(managerEmployeeId);
  return db.runTransaction(async (transaction) => {
    // Mark complete only after an authoritative scoped query. A partial index
    // created during normal synchronization must never replace legacy scope.
    await transaction.get(ref);
    // Never mark a truncated reverse index complete. This ceiling exceeds the
    // existing 1500-row directory read contract and prevents unbounded scans.
    const sources = await transaction.get(db.collection(SCOPE_COLLECTION).where("managerIds", "array-contains", managerEmployeeId).limit(2001));
    if (sources.size > 2000) {
      const error = new Error('Manager scope exceeds the safe rebuild limit.');
      error.code = 'resource-exhausted';
      throw error;
    }
    const members = sources.docs.map((row) => row.id).filter((id) => id !== managerEmployeeId).sort();
    if (Buffer.byteLength(JSON.stringify(members), 'utf8') > 800000) {
      const error = new Error('Manager scope exceeds the safe document size.');
      error.code = 'resource-exhausted';
      throw error;
    }
    transaction.set(ref, {
      managedEmployeeIds: members, managedScopeReady: true,
      updatedAt: serverTimestamp(admin),
    }, { merge: true });
    return { members: members.length };
  });
}

// A newly promoted Line Manager cannot use dashboard coverage until the
// server-authoritative reverse membership index has been initialized.
// Incremental employee sync maintains an *existing* index, but intentionally
// does not certify an index built from only part of the employee directory.
async function ensureLineManagerScopeInitialized({
  db, admin, before, after, canonicalEmployeeId, normalizeRole,
  evaluateEmployeeAccess, todayIsoRiyadh,
}) {
  if (!after || normalizeRole(after.role) !== "line_manager") return { action: "not_line_manager" };
  if (!evaluateEmployeeAccess(after, todayIsoRiyadh()).allowed) return { action: "not_eligible" };
  const managerEmployeeId = safeCanonicalId(
    after.employeeIdNormalized || after.employeeId, canonicalEmployeeId,
  );
  if (!managerEmployeeId) throw new Error("line_manager_scope_identity_required");

  const document = await db.collection(SCOPE_COLLECTION).doc(managerEmployeeId).get();
  const previousScope = document.exists ? document.data() || {} : {};
  const ready = previousScope.managedScopeReady === true
    && Array.isArray(previousScope.managedEmployeeIds)
    && previousScope.managedEmployeeIds.length <= 2000
    && previousScope.managedEmployeeIds.every((value) =>
      typeof value === "string" && value.length > 0
      && safeCanonicalId(value, canonicalEmployeeId) === value);
  const newlyPromoted = normalizeRole(before?.role) !== "line_manager";
  if (ready && !newlyPromoted) return { action: "already_ready" };

  // This bounded, authoritative query is the ONLY path that marks readiness.
  // No broad Firestore rule, implied grant, or partial index is introduced.
  const result = await rebuildManagerScopeIndex({ db, admin, managerEmployeeId });
  return { action: "rebuilt", members: result.members };
}

async function syncEmployeeDirectoryProjection({ db, admin, employeeDocumentId, employee, canonicalEmployeeId, normalizeRole }) {
  const documentId = clean(employeeDocumentId);
  if (!documentId) throw new Error("employee_document_id_required");
  const ref = db.collection(DIRECTORY_COLLECTION).doc(documentId);
  if (!employee) {
    await ref.delete();
    return false;
  }
  const projection = buildEmployeeDirectoryProjection({
    employeeDocumentId: documentId,
    employee,
    canonicalEmployeeId,
    normalizeRole,
  });
  if (!projection) {
    await ref.delete();
    return false;
  }
  await ref.set({ ...projection, updatedAt: serverTimestamp(admin) }, { merge: false });
  return true;
}

async function syncEmployeeOperationalDirectoryProjection({ db, admin, employeeDocumentId, employee, scope, canonicalEmployeeId, normalizeRole }) {
  const documentId = clean(employeeDocumentId);
  if (!documentId) throw new Error("employee_document_id_required");
  const ref = db.collection(OPERATIONAL_DIRECTORY_COLLECTION).doc(documentId);
  const projection = buildEmployeeOperationalDirectoryProjection({
    employeeDocumentId: documentId,
    employee,
    scope,
    canonicalEmployeeId,
    normalizeRole,
  });
  if (!projection) {
    await ref.delete();
    return false;
  }
  await ref.set({ ...projection, updatedAt: serverTimestamp(admin) }, { merge: false });
  return true;
}

async function syncEmployeeStaffDirectoryProjection({ db, admin, employeeDocumentId, employee, canonicalEmployeeId }) {
  const documentId = clean(employeeDocumentId);
  if (!documentId) throw new Error("employee_document_id_required");
  const ref = db.collection(STAFF_DIRECTORY_COLLECTION).doc(documentId);
  const projection = buildEmployeeStaffDirectoryProjection({
    employeeDocumentId: documentId,
    employee,
    canonicalEmployeeId,
  });
  if (!projection) {
    await ref.delete();
    return false;
  }
  await ref.set({ ...projection, projectionUpdatedAt: serverTimestamp(admin) }, { merge: false });
  return true;
}

async function syncEmployeeNotificationIdentityProjection({ db, admin, employeeDocumentId, employee, canonicalEmployeeId }) {
  const documentId = clean(employeeDocumentId);
  if (!documentId) throw new Error("employee_document_id_required");
  const ref = db.collection(NOTIFICATION_IDENTITY_COLLECTION).doc(documentId);
  const projection = buildEmployeeNotificationIdentityProjection({
    employeeDocumentId: documentId,
    employee,
    canonicalEmployeeId,
  });
  if (!projection) {
    await ref.delete();
    return false;
  }
  await ref.set({ ...projection, projectionUpdatedAt: serverTimestamp(admin) }, { merge: false });
  return true;
}

// All directory documents are derived from one transactionally read current
// source. Recompute the manager chain in that transaction rather than using a
// scope calculated before a concurrent employee or manager change.
async function syncLatestDirectoryProjections({ db, admin, employeeDocumentId, canonicalEmployeeId, normalizeRole, operationalOnly = false }) {
  const documentId = clean(employeeDocumentId);
  if (!documentId) throw new Error("employee_document_id_required");
  return db.runTransaction(async (transaction) => {
    const source = await transaction.get(db.collection("employees").doc(documentId));
    const employee = source.exists ? source.data() || {} : null;
    const transactionalQuery = (query) => ({
      get: () => transaction.get(query),
      where: (...args) => transactionalQuery(query.where(...args)),
      limit: (value) => transactionalQuery(query.limit(value)),
      doc: (id) => transactionalQuery(query.doc(id)),
    });
    const scope = employee ? await buildEmployeeScope({
      db: { collection: (name) => transactionalQuery(db.collection(name)) },
      employeeDocumentId: documentId, employee, canonicalEmployeeId,
    }) : null;
    const args = { employeeDocumentId: documentId, employee, scope, canonicalEmployeeId, normalizeRole };
    const entries = [
      ["operationalDirectory", OPERATIONAL_DIRECTORY_COLLECTION, buildEmployeeOperationalDirectoryProjection(args), "updatedAt"],
      ...(!operationalOnly ? [
        ["directory", DIRECTORY_COLLECTION, buildEmployeeDirectoryProjection(args), "updatedAt"],
        ["staffDirectory", STAFF_DIRECTORY_COLLECTION, buildEmployeeStaffDirectoryProjection(args), "projectionUpdatedAt"],
        ["notificationIdentity", NOTIFICATION_IDENTITY_COLLECTION, buildEmployeeNotificationIdentityProjection(args), "projectionUpdatedAt"],
      ] : []),
    ];
    const snapshots = [];
    for (const [, collection] of entries) snapshots.push(await transaction.get(db.collection(collection).doc(documentId)));
    return Object.fromEntries(entries.map(([key, , next, stamp], i) => [key,
      writeCurrentProjection(transaction, snapshots[i], next, stamp, admin)]));
  });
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
    // Use the current source for scope selection, retaining the event identity
    // only to clean up a deleted source. Scope itself re-reads inside its transaction.
    const latest = await db.collection("employees").doc(employeeDocumentId).get();
    const current = latest.exists ? latest.data() || {} : null;
    await syncEmployeeScope({ db, admin, employeeDocumentId, employee: current || after || before, canonicalEmployeeId });
    await syncLatestDirectoryProjections({ db, admin, employeeDocumentId, canonicalEmployeeId, normalizeRole });
    const source = after || before;
    if (source && managerDependencyChanged(before, after, normalizeRole)) {
      const reports = await loadDirectReports(db, source, employeeDocumentId, canonicalEmployeeId);
      for (const report of reports) {
        const reportEmployee = report.data() || {};
        await syncEmployeeScope({ db, admin, employeeDocumentId: report.id, employee: reportEmployee, canonicalEmployeeId });
        await syncLatestDirectoryProjections({
          db, admin, employeeDocumentId: report.id, canonicalEmployeeId, normalizeRole, operationalOnly: true,
        });
      }
    }
    // Heal initial index provisioning when the Line Manager's source record
    // is created/changed. The one-time repair for existing managers remains
    // a separate, audited operation; no employee records are edited here.
    await ensureLineManagerScopeInitialized({
      db, admin, before, after: current, canonicalEmployeeId, normalizeRole,
      evaluateEmployeeAccess, todayIsoRiyadh,
    });
    return null;
  }

  async function backfill(payload, context) {
    await assertOwner(context);
    if (payload?.action === "rebuild_manager_scope") {
      const managerEmployeeId = safeCanonicalId(payload.managerEmployeeId, canonicalEmployeeId);
      if (!managerEmployeeId) throw new functions.https.HttpsError("invalid-argument", "A manager employee ID is required.");
      return { ok: true, ...await rebuildManagerScopeIndex({ db, admin, managerEmployeeId }) };
    }
    const limitValue = Math.min(Math.max(Number(payload?.limit) || 100, 1), 200);
    let query = db.collection("employees").orderBy(admin.firestore.FieldPath.documentId()).limit(limitValue);
    const cursor = clean(payload?.cursor);
    if (cursor) query = query.startAfter(cursor);
    const snapshot = await query.get();
    let principals = 0;
    let scopes = 0;
    let directories = 0;
    let operationalDirectories = 0;
    let staffDirectories = 0;
    let notificationIdentities = 0;
    for (const document of snapshot.docs) {
      const employee = document.data() || {};
      await syncAccessPrincipalForEmployee({ db, admin, employeeDocumentId: document.id, employee, canonicalEmployeeId, normalizeRole });
      const latest = await document.ref.get();
      const current = latest.exists ? latest.data() || {} : null;
      await syncEmployeeScope({ db, admin, employeeDocumentId: document.id, employee: current || employee, canonicalEmployeeId });
      const projections = await syncLatestDirectoryProjections({ db, admin, employeeDocumentId: document.id, canonicalEmployeeId, normalizeRole });
      const directoryWritten = projections.directory;
      const operationalDirectoryWritten = projections.operationalDirectory;
      const staffDirectoryWritten = projections.staffDirectory;
      const notificationIdentityWritten = projections.notificationIdentity;
      if (clean(employee.authUid)) principals += 1;
      scopes += 1;
      if (directoryWritten) directories += 1;
      if (operationalDirectoryWritten) operationalDirectories += 1;
      if (staffDirectoryWritten) staffDirectories += 1;
      if (notificationIdentityWritten) notificationIdentities += 1;
    }
    return {
      ok: true,
      processed: snapshot.size,
      principals,
      scopes,
      directories,
      operationalDirectories,
      staffDirectories,
      notificationIdentities,
      nextCursor: snapshot.size === limitValue ? snapshot.docs[snapshot.docs.length - 1].id : null,
      done: snapshot.size < limitValue,
    };
  }

  return { onEmployeeWrite, backfill };
}

module.exports = {
  ACCESS_PRINCIPAL_SCHEMA_VERSION,
  EMPLOYEE_DIRECTORY_SCHEMA_VERSION,
  EMPLOYEE_OPERATIONAL_DIRECTORY_SCHEMA_VERSION,
  EMPLOYEE_STAFF_DIRECTORY_SCHEMA_VERSION,
  EMPLOYEE_NOTIFICATION_IDENTITY_SCHEMA_VERSION,
  PRINCIPAL_COLLECTION,
  SCOPE_COLLECTION,
  DIRECTORY_COLLECTION,
  OPERATIONAL_DIRECTORY_COLLECTION,
  STAFF_DIRECTORY_COLLECTION,
  NOTIFICATION_IDENTITY_COLLECTION,
  EMPLOYEE_DIRECTORY_FIELDS,
  EMPLOYEE_OPERATIONAL_DIRECTORY_FIELDS,
  STAFF_PROFILE_ALLOWED_FIELDS,
  EMPLOYEE_STAFF_DIRECTORY_FIELDS,
  EMPLOYEE_NOTIFICATION_IDENTITY_FIELDS,
  MANAGER_FIELDS,
  buildAccessPrincipal,
  buildEmployeeScope,
  buildEmployeeDirectoryProjection,
  buildEmployeeOperationalDirectoryProjection,
  buildEmployeeStaffDirectoryProjection,
  buildEmployeeNotificationIdentityProjection,
  managerDependencyChanged,
  syncAccessPrincipalForEmployee,
  syncEmployeeScope,
  rebuildManagerScopeIndex,
  ensureLineManagerScopeInitialized,
  syncEmployeeDirectoryProjection,
  syncEmployeeOperationalDirectoryProjection,
  syncEmployeeStaffDirectoryProjection,
  syncEmployeeNotificationIdentityProjection,
  createAccessPrincipalHandlers,
};
