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
  return String(value ?? "").normalize("NFKC").replace(/\s+/g, " ").trim();
}

function normalizeIsoDate(value) {
  const text = String(value ?? "").trim();
  if (!text) return null;
  const iso = text.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : null;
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

function protectLinkedAccountEmail(previous, manualOverrides, preferredImportedEmail) {
  const overrides = { ...(manualOverrides || {}) };
  if (hasOwn(overrides, "email")) return overrides;
  const accountLinked = Boolean(previous?.authUid) || String(previous?.accountStatus || "").trim().toLowerCase() === "activated";
  const existingEmail = normalizeEmail(previous?.email);
  const importedEmail = normalizeEmail(preferredImportedEmail);
  if (accountLinked && existingEmail && importedEmail && existingEmail !== importedEmail) {
    overrides.email = existingEmail;
  }
  return overrides;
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

function isStartDateActive(startDate, todayIso) {
  const start = normalizeIsoDate(startDate);
  return !start || start <= todayIso;
}

function isEndDateActive(endDate, todayIso) {
  const end = normalizeIsoDate(endDate);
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
  const startDate = hasOwn(manualOverrides, "startDate") ? manualOverrides.startDate : orienteeProfileSummary.startDate;
  const endDate = hasOwn(manualOverrides, "finishDate") ? manualOverrides.finishDate : orienteeProfileSummary.finishDate;
  return isStartDateActive(startDate, todayIso) && isEndDateActive(endDate, todayIso);
}

function resolveSourceAccess(input) {
  const manualOverrides = input.manualOverrides || {};
  const staffProfile = input.staffProfile || null;
  const orienteeProfile = input.orienteeProfileSummary || null;
  const todayIso = input.todayIso || todayIsoRiyadh();
  const staffEndDate = normalizeIsoDate(hasOwn(manualOverrides, "lastWorkingDate") ? manualOverrides.lastWorkingDate : staffProfile?.lastWorkingDate);
  const orienteeStartDate = normalizeIsoDate(hasOwn(manualOverrides, "startDate") ? manualOverrides.startDate : orienteeProfile?.startDate);
  const orienteeFinishDate = normalizeIsoDate(hasOwn(manualOverrides, "finishDate") ? manualOverrides.finishDate : orienteeProfile?.finishDate);
  const staffSourceActive = isStaffSourceActive(staffProfile, manualOverrides, todayIso);
  const orienteeStarted = Boolean(orienteeProfile) && isStartDateActive(orienteeStartDate, todayIso);
  const orienteeSourceNotStarted = Boolean(orienteeProfile) && !orienteeStarted;
  const orienteeSourceActive = isOrienteeSourceActive(orienteeProfile, manualOverrides, todayIso);
  const effectivePersonType = staffSourceActive ? "staff" : orienteeSourceActive ? "orientee" : null;

  let effectiveAccessStartDate = null;
  let effectiveAccessEndDate = null;
  if (staffSourceActive) {
    effectiveAccessEndDate = staffEndDate;
  } else if (orienteeSourceActive || orienteeSourceNotStarted) {
    effectiveAccessStartDate = orienteeStartDate;
    effectiveAccessEndDate = orienteeFinishDate;
  } else if (staffProfile) {
    effectiveAccessEndDate = staffEndDate;
  } else if (orienteeProfile) {
    effectiveAccessStartDate = orienteeStartDate;
    effectiveAccessEndDate = orienteeFinishDate;
  }

  return {
    staffSourceActive,
    orienteeSourceActive,
    orienteeSourceNotStarted,
    effectivePersonType,
    effectiveStaffEndDate: staffEndDate,
    effectiveOrienteeStartDate: orienteeStartDate,
    effectiveOrienteeFinishDate: orienteeFinishDate,
    effectiveAccessStartDate,
    effectiveAccessEndDate,
    effectiveAccessActive: Boolean(effectivePersonType),
  };
}

function resolveImportedRole(previousRole, importKind, staffSourceActive) {
  const role = normalizedRole(previousRole);
  if (PROTECTED_ROLES.has(role)) return previousRole;
  if (role === "employee") return "employee";
  if (importKind === "staff") return role === "orientee" && !staffSourceActive ? "orientee" : "employee";
  return role || "orientee";
}

function evaluateEmployeeAccess(employee, todayIso) {
  const source = resolveSourceAccess({ ...employee, todayIso });
  if (employee?.isActive === false || employee?.accessApproved === false || employee?.manuallyDisabled === true) {
    return { allowed: false, reason: "manual_disabled", ...source };
  }
  const hasSourceMetadata = Number(employee?.identitySyncVersion || 0) >= IDENTITY_SYNC_VERSION
    || typeof employee?.staffSourceActive === "boolean"
    || typeof employee?.orienteeSourceActive === "boolean"
    || Object.prototype.hasOwnProperty.call(employee || {}, "effectivePersonType");
  if (!hasSourceMetadata) return { allowed: employee?.staffActive !== false, reason: employee?.staffActive === false ? "legacy_inactive" : "legacy_allowed", ...source };
  if (source.effectiveAccessActive) return { allowed: true, reason: "source_active", ...source };
  if (source.orienteeSourceNotStarted && !source.staffSourceActive) return { allowed: false, reason: "source_not_started", ...source };
  return { allowed: false, reason: "source_expired", ...source };
}

function identityRecordIsCurrent(previous, payload) {
  if (!previous || Number(previous.identitySyncVersion || 0) < IDENTITY_SYNC_VERSION) return false;
  const fields = ["employeeId", "employeeIdNormalized", "email", "fullName", "employeeName", "role", "staffActive", "staffSourceActive", "orienteeSourceActive", "effectivePersonType", "effectiveAccessStartDate", "effectiveAccessEndDate", "effectiveAccessActive", "manualOverrides"];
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
  normalizeIsoDate,
  normalizedRole,
  resolveImportedField,
  protectLinkedAccountEmail,
  selectExistingIdentityDocument,
  resolveImportedRole,
  resolveSourceAccess,
  evaluateEmployeeAccess,
  todayIsoRiyadh,
  isStartDateActive,
  isEndDateActive,
  isStaffSourceActive,
  isOrienteeSourceActive,
  identityRecordIsCurrent,
};
