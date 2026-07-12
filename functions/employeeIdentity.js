const IDENTITY_SYNC_VERSION = 1;
const PROTECTED_ROLES = new Set(["owner", "operation", "line_manager", "supervisor"]);
const INVALID_EMPLOYEE_ID_MESSAGE = "Invalid Employee ID. Use ASCII letters A-Z and digits 0-9 only.";

class InvalidEmployeeIdError extends Error {
  constructor() {
    super(INVALID_EMPLOYEE_ID_MESSAGE);
    this.name = "InvalidEmployeeIdError";
    this.code = "invalid-employee-id";
  }
}

function canonicalEmployeeId(value) {
  const normalized = String(value ?? "").trim().normalize("NFKC");
  if (!normalized) return "";
  if (!/^[A-Za-z0-9]+$/.test(normalized)) throw new InvalidEmployeeIdError();
  if (/^\d+$/.test(normalized)) return normalized.replace(/^0+(?=\d)/, "");
  return normalized.toUpperCase();
}

function employeeIdLookupPlan(value) {
  const originalId = String(value ?? "").trim();
  const canonicalId = canonicalEmployeeId(originalId);
  return {
    canonicalId,
    directDocumentIds: Array.from(new Set([canonicalId, originalId])).filter(Boolean),
    employeeIdQueryValues: Array.from(new Set([canonicalId, originalId])).filter(Boolean),
  };
}

function normalizeEmail(value) {
  return String(value ?? "").trim().toLowerCase();
}

function normalizeName(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function normalizedRole(value) {
  const role = String(value || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (role === "operations") return "operation";
  if (role === "linemanager") return "line_manager";
  return role;
}

function hasOwn(object, key) {
  return Boolean(object) && Object.prototype.hasOwnProperty.call(object, key);
}

function resolveImportedField(input) {
  const normalize = input.normalize || normalizeName;
  const overrides = { ...(input.manualOverrides || {}) };
  if (hasOwn(overrides, input.field)) return { value: overrides[input.field], manualOverrides: overrides, preservedManual: true };

  const existing = input.existingValue;
  const existingKey = normalize(existing);
  const knownSourceKeys = (input.previousImportedValues || []).map(normalize).filter(Boolean);
  const incomingKey = normalize(input.incomingValue);
  const existingMatchesSource = Boolean(existingKey) && (
    knownSourceKeys.length > 0
      ? knownSourceKeys.includes(existingKey)
      : Boolean(incomingKey) && existingKey === incomingKey
  );

  if (existingKey && !existingMatchesSource) {
    overrides[input.field] = existing;
    return { value: existing, manualOverrides: overrides, preservedManual: true };
  }

  const preferred = input.preferredImportedValue;
  return {
    value: normalize(preferred) ? preferred : normalize(input.incomingValue) ? input.incomingValue : existing,
    manualOverrides: overrides,
    preservedManual: false,
  };
}

function selectExistingIdentityDocument(existing, canonicalId, rawId, collectionName = "employees") {
  const raw = String(rawId || "").trim();
  const canonicalData = existing.get(canonicalId);
  const rawData = raw && raw !== canonicalId ? existing.get(raw) : null;
  if (canonicalData && rawData) {
    throw new Error(`Conflicting duplicate identity documents detected in ${collectionName}: canonical=${canonicalId}; raw=${raw}. Resolve manually before importing.`);
  }
  if (canonicalData) return { docId: canonicalId, data: canonicalData };
  if (rawData) return { docId: raw, data: rawData };
  return { docId: canonicalId, data: null };
}

function isEndDateActive(endDate, todayIso) {
  const end = String(endDate || "").slice(0, 10);
  return !end || end >= todayIso;
}

function todayIsoRiyadh(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const lookup = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${lookup.year}-${lookup.month}-${lookup.day}`;
}

function isStaffSourceActive(staffProfile, manualOverrides, todayIso) {
  if (!staffProfile) return false;
  if (String(staffProfile.status || "").trim().toLowerCase() !== "active") return false;
  const endDate = hasOwn(manualOverrides, "lastWorkingDate") ? manualOverrides.lastWorkingDate : staffProfile.lastWorkingDate;
  return isEndDateActive(endDate, todayIso);
}

function isOrienteeSourceActive(orienteeProfileSummary, manualOverrides, todayIso) {
  if (!orienteeProfileSummary) return false;
  const endDate = hasOwn(manualOverrides, "finishDate") ? manualOverrides.finishDate : orienteeProfileSummary.finishDate;
  return isEndDateActive(endDate, todayIso);
}

function resolveSourceAccess(input) {
  const manualOverrides = input.manualOverrides || {};
  const staffSourceActive = isStaffSourceActive(input.staffProfile, manualOverrides, input.todayIso);
  const orienteeSourceActive = isOrienteeSourceActive(input.orienteeProfileSummary, manualOverrides, input.todayIso);
  const effectivePersonType = staffSourceActive ? "staff" : orienteeSourceActive ? "orientee" : null;
  const effectiveAccessEndDate = effectivePersonType === "staff"
    ? (hasOwn(manualOverrides, "lastWorkingDate") ? manualOverrides.lastWorkingDate : input.staffProfile?.lastWorkingDate) || null
    : effectivePersonType === "orientee"
      ? (hasOwn(manualOverrides, "finishDate") ? manualOverrides.finishDate : input.orienteeProfileSummary?.finishDate) || null
      : null;
  return { staffSourceActive, orienteeSourceActive, effectivePersonType, effectiveAccessEndDate, effectiveAccessActive: Boolean(effectivePersonType) };
}

function resolveImportedRole(previousRole, importKind, staffSourceActive) {
  const role = normalizedRole(previousRole);
  if (PROTECTED_ROLES.has(role)) return previousRole;
  if (role === "employee") return "employee";
  if (importKind === "staff") return role === "orientee" && !staffSourceActive ? "orientee" : "employee";
  return role || "orientee";
}

function evaluateEmployeeAccess(employee, todayIso) {
  if (employee?.isActive === false || employee?.accessApproved === false || employee?.manuallyDisabled === true) {
    return { allowed: false, reason: "manual_disabled", ...resolveSourceAccess({ ...employee, todayIso }) };
  }
  const hasSourceMetadata = Number(employee?.identitySyncVersion || 0) >= IDENTITY_SYNC_VERSION
    || typeof employee?.staffSourceActive === "boolean"
    || typeof employee?.orienteeSourceActive === "boolean"
    || Object.prototype.hasOwnProperty.call(employee || {}, "effectivePersonType");
  if (!hasSourceMetadata) return { allowed: employee?.staffActive !== false, reason: employee?.staffActive === false ? "legacy_inactive" : "legacy_allowed" };
  const source = resolveSourceAccess({ ...employee, todayIso });
  return { allowed: source.effectiveAccessActive, reason: source.effectiveAccessActive ? "source_active" : "source_expired", ...source };
}

function identityRecordIsCurrent(previous, payload) {
  if (!previous || Number(previous.identitySyncVersion || 0) < IDENTITY_SYNC_VERSION) return false;
  const fields = ["employeeId", "employeeIdNormalized", "email", "fullName", "employeeName", "role", "staffActive", "staffSourceActive", "orienteeSourceActive", "effectivePersonType", "effectiveAccessEndDate", "effectiveAccessActive", "manualOverrides"];
  return fields.every((field) => JSON.stringify(previous[field] ?? null) === JSON.stringify(payload[field] ?? null));
}

module.exports = {
  IDENTITY_SYNC_VERSION,
  PROTECTED_ROLES,
  INVALID_EMPLOYEE_ID_MESSAGE,
  InvalidEmployeeIdError,
  canonicalEmployeeId,
  employeeIdLookupPlan,
  normalizeEmail,
  normalizeName,
  normalizedRole,
  resolveImportedField,
  selectExistingIdentityDocument,
  resolveImportedRole,
  resolveSourceAccess,
  evaluateEmployeeAccess,
  todayIsoRiyadh,
  isEndDateActive,
  isStaffSourceActive,
  isOrienteeSourceActive,
  identityRecordIsCurrent,
};
