"use strict";

const {
  buildDutyRosterSnapshot,
  applyOperationalLocksToDutySnapshot,
} = require("./educatorHub");
const { createPersonnelSubmissionService } = require("./personnelSubmission");

const PLATFORM_SCHEMA_VERSION = 2;
const PERSONNEL_SETTINGS_PATH = "settings/personnelFile";
const PERSONNEL_FILES = "personnelFiles";
const REQUIREMENT_CATALOG = "personnelRequirementCatalog";
const REQUIREMENT_ASSIGNMENTS = "personnelRequirementAssignments";
const AUDIT_EVENTS = "personnelAuditEvents";
const CONTROL_ROLES = new Set(["owner", "operation", "line_manager"]);
const OFFICIAL_REQUIREMENT_KEYS = new Set([
  "bls_certificate",
  "acls_certificate",
  "pals_certificate",
  "nrp_certificate",
]);
const HEART_IMAGE_REQUIREMENT_KEYS = new Set([
  "bls_certificate",
  "acls_certificate",
  "pals_certificate",
  "nrp_certificate",
]);
const SIXTY_DAY_REQUIREMENT_KEYS = new Set([...OFFICIAL_REQUIREMENT_KEYS, "scfhs_license"]);
const MAX_PDF_BYTES = 5 * 1024 * 1024;
const DUTY_OPERATIONAL_LOCK_LIMIT = 1200;
const CONTROL_REPORT_LIMIT = 500;
const CONTROL_AUDIT_LIMIT = 80;

const DEFAULT_BLOCKING = Object.freeze({
  bls_certificate: true,
  acls_certificate: true,
  pals_certificate: true,
  nrp_certificate: true,
  scfhs_license: true,
  medical_malpractice_insurance: true,
  fire_response_certificate: true,
  disaster_management_certificate: true,
  basic_infection_control_skills_license_bicsl: true,
  cyber_security_certificate: false,
  isbar_certificate: false,
  basic_radiation_safety_certificate: false,
  bg_machine_certificate: false,
  kfmc_id: false,
});

function builtinRequirement(key, displayName, options = {}) {
  const official = OFFICIAL_REQUIREMENT_KEYS.has(key);
  const insurance = key === "medical_malpractice_insurance";
  const kfmcId = key === "kfmc_id";
  const imageOrPdf = kfmcId || HEART_IMAGE_REQUIREMENT_KEYS.has(key);
  const bookingPolicy = key === "fire_response_certificate"
    ? "bookable"
    : key === "scfhs_license"
      ? "not_bookable"
      : "unconfigured";
  return Object.freeze({
    key,
    displayName,
    enabled: true,
    expiryRequired: true,
    documentRequired: !kfmcId,
    documentType: imageOrPdf ? "image_or_pdf" : "pdf",
    maxPages: insurance ? 5 : 1,
    maxFileSizeBytes: MAX_PDF_BYTES,
    bookingPolicy,
    bookable: bookingPolicy === "bookable",
    verificationMode: official ? "official" : kfmcId ? "identity_capture" : "internal",
    officialVerificationEligible: official,
    blockingBehavior: DEFAULT_BLOCKING[key] === true ? "blocking" : "non_blocking",
    warningDays: SIXTY_DAY_REQUIREMENT_KEYS.has(key) ? 60 : 30,
    source: "dutysync_existing_baseline",
    ...options,
  });
}

const BUILTIN_REQUIREMENTS = Object.freeze({
  bls_certificate: builtinRequirement("bls_certificate", "BLS Certificate"),
  acls_certificate: builtinRequirement("acls_certificate", "ACLS Certificate"),
  pals_certificate: builtinRequirement("pals_certificate", "PALS Certificate"),
  nrp_certificate: builtinRequirement("nrp_certificate", "NRP Certificate"),
  scfhs_license: builtinRequirement("scfhs_license", "SCFHS License"),
  medical_malpractice_insurance: builtinRequirement("medical_malpractice_insurance", "Medical Malpractice Insurance"),
  fire_response_certificate: builtinRequirement("fire_response_certificate", "Fire Response Certificate"),
  disaster_management_certificate: builtinRequirement("disaster_management_certificate", "Disaster Management Certificate"),
  basic_infection_control_skills_license_bicsl: builtinRequirement("basic_infection_control_skills_license_bicsl", "Basic Infection Control Skills License (BICSL)"),
  cyber_security_certificate: builtinRequirement("cyber_security_certificate", "Cyber Security Certificate"),
  isbar_certificate: builtinRequirement("isbar_certificate", "ISBAR Certificate"),
  basic_radiation_safety_certificate: builtinRequirement("basic_radiation_safety_certificate", "Basic Radiation Safety Certificate"),
  bg_machine_certificate: builtinRequirement("bg_machine_certificate", "BG Machine Certificate"),
  kfmc_id: builtinRequirement("kfmc_id", "KFMC ID"),
});

function cleanText(value, maxLength = 300) {
  return String(value == null ? "" : value).normalize("NFKC").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

function requirementKey(value) {
  return cleanText(value, 90).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function normalizeScheduleCode(value) {
  return cleanText(value, 80).toUpperCase().replace(/\s+/g, "");
}

function isPersonnel9QCode(value) {
  return normalizeScheduleCode(value).startsWith("9Q");
}

function isoDateKey(value) {
  const text = cleanText(value, 30).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : "";
}

function dateKeyToUtcMillis(value) {
  const key = isoDateKey(value);
  if (!key) return NaN;
  const [year, month, day] = key.split("-").map(Number);
  const millis = Date.UTC(year, month - 1, day);
  const roundTrip = new Date(millis).toISOString().slice(0, 10);
  return roundTrip === key ? millis : NaN;
}

function dayDifference(fromDateKey, toDateKey) {
  const from = dateKeyToUtcMillis(fromDateKey);
  const to = dateKeyToUtcMillis(toDateKey);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
  return Math.round((to - from) / 86400000);
}

function warningDaysForRequirement(key, configuredWarningDays) {
  const normalizedKey = requirementKey(key);
  if (SIXTY_DAY_REQUIREMENT_KEYS.has(normalizedKey)) return 60;
  const numeric = Number(configuredWarningDays);
  if (Number.isInteger(numeric) && numeric >= 1 && numeric <= 365) return numeric;
  return 30;
}

function resolvePersonnelCredentialStatus(input = {}) {
  const asOfDate = isoDateKey(input.asOfDate);
  if (!asOfDate) throw new Error("A valid asOfDate is required.");

  if (input.validApprovedReplacement === true) {
    return { status: "Active", reason: "approved_replacement" };
  }

  const bookingDate = isoDateKey(input.bookingDate);
  if (input.bookingApproved === true && bookingDate) {
    if (bookingDate >= asOfDate) {
      return { status: "Booked", reason: "approved_booking", bookingDate };
    }
    return { status: "Expired", reason: "booking_deadline_passed", bookingDate };
  }

  const hasCredential = input.hasCredential !== false;
  const required = input.required !== false;
  const expiryRequired = input.expiryRequired !== false;
  if (!hasCredential) {
    return { status: required ? "Missing Required" : "Missing", reason: "credential_missing" };
  }

  const expiryDate = isoDateKey(input.expiryDate);
  if (expiryRequired && !expiryDate) {
    return { status: required ? "Missing Required" : "Missing", reason: "expiry_missing" };
  }
  if (!expiryRequired) return { status: "Active", reason: "no_expiry_required" };

  if (expiryDate < asOfDate) {
    return { status: "Expired", reason: "credential_expired", expiryDate };
  }

  const daysLeft = dayDifference(asOfDate, expiryDate);
  const warningDays = warningDaysForRequirement(input.requirementKey, input.warningDays);
  if (daysLeft != null && daysLeft <= warningDays) {
    return { status: "Nearly Expired", reason: "within_warning_window", expiryDate, daysLeft, warningDays };
  }
  return { status: "Active", reason: "credential_current", expiryDate, daysLeft, warningDays };
}

function certificateReplacementAllowed(status) {
  const normalized = cleanText(status, 80).toLowerCase().replace(/[\s_-]+/g, "");
  return normalized === "nearlyexpired" || normalized === "booked" || normalized === "expired";
}

function settingsDefaults() {
  return {
    platformSchemaVersion: PLATFORM_SCHEMA_VERSION,
    enabled: false,
    employeeHomeCardEnabled: true,
    legacyImportEnabled: true,
    enforcement: {
      enabled: false,
      blockSwap: false,
      blockDaysOff: false,
      blockBooking: false,
    },
    rules: {
      expiredBlocks: true,
      missingRequiredBlocks: true,
      nearlyExpiredBlocks: false,
      bookedDoesNotBlock: true,
    },
    blockingCertificateKeys: { ...DEFAULT_BLOCKING },
  };
}

function mergeSettings(raw = {}) {
  const defaults = settingsDefaults();
  return {
    ...defaults,
    ...raw,
    legacyImportEnabled: raw.legacyImportEnabled !== false,
    enforcement: { ...defaults.enforcement, ...(raw.enforcement || {}) },
    rules: { ...defaults.rules, ...(raw.rules || {}) },
    blockingCertificateKeys: { ...defaults.blockingCertificateKeys, ...(raw.blockingCertificateKeys || {}) },
  };
}

function safeBooleanMap(value, allowedKeys) {
  const input = value && typeof value === "object" ? value : {};
  const output = {};
  for (const key of allowedKeys) {
    if (typeof input[key] === "boolean") output[key] = input[key];
  }
  return output;
}

function sanitizeSettingsPatch(patch = {}) {
  const next = {};
  if (typeof patch.enabled === "boolean") next.enabled = patch.enabled;
  if (typeof patch.employeeHomeCardEnabled === "boolean") next.employeeHomeCardEnabled = patch.employeeHomeCardEnabled;
  if (typeof patch.legacyImportEnabled === "boolean") next.legacyImportEnabled = patch.legacyImportEnabled;
  if (patch.enforcement && typeof patch.enforcement === "object") {
    const enforcement = safeBooleanMap(patch.enforcement, ["enabled", "blockSwap", "blockDaysOff", "blockBooking"]);
    if (Object.keys(enforcement).length) next.enforcement = enforcement;
  }
  if (patch.rules && typeof patch.rules === "object") {
    const rules = safeBooleanMap(patch.rules, ["expiredBlocks", "missingRequiredBlocks", "nearlyExpiredBlocks", "bookedDoesNotBlock"]);
    if (Object.keys(rules).length) next.rules = rules;
  }
  if (patch.blockingCertificateKeys && typeof patch.blockingCertificateKeys === "object") {
    const blockingCertificateKeys = {};
    for (const [rawKey, rawValue] of Object.entries(patch.blockingCertificateKeys)) {
      const key = requirementKey(rawKey);
      if (!key || typeof rawValue !== "boolean") continue;
      blockingCertificateKeys[key] = rawValue;
    }
    if (Object.keys(blockingCertificateKeys).length) next.blockingCertificateKeys = blockingCertificateKeys;
  }
  return next;
}

function sanitizeRequirementInput(input = {}, previous = {}) {
  const key = requirementKey(input.key || previous.key);
  if (!key || key.length < 2 || key.length > 80) throw new Error("invalid_requirement_key");
  const displayName = cleanText(input.displayName != null ? input.displayName : previous.displayName, 120);
  if (!displayName) throw new Error("requirement_display_name_required");

  const documentTypeRaw = cleanText(input.documentType != null ? input.documentType : previous.documentType, 30).toLowerCase();
  const allowedDocumentTypes = new Set(["pdf", "image_or_pdf", "date_only", "none"]);
  const documentType = allowedDocumentTypes.has(documentTypeRaw) ? documentTypeRaw : "pdf";
  const insurance = key === "medical_malpractice_insurance";
  const maxPagesRequested = Number(input.maxPages != null ? input.maxPages : previous.maxPages);
  const maxPages = documentType === "pdf"
    ? insurance
      ? Math.max(1, Math.min(5, Number.isInteger(maxPagesRequested) ? maxPagesRequested : 5))
      : 1
    : 1;

  const verificationModeRaw = cleanText(input.verificationMode != null ? input.verificationMode : previous.verificationMode, 40).toLowerCase();
  const allowedVerificationModes = new Set(["official", "internal", "manual", "identity_capture", "date_only"]);
  const verificationMode = key === "scfhs_license"
    ? "internal"
    : allowedVerificationModes.has(verificationModeRaw) ? verificationModeRaw : "internal";
  const officialEligibilityInput = key === "scfhs_license"
    ? false
    : input.officialVerificationEligible != null
      ? input.officialVerificationEligible === true
      : previous.officialVerificationEligible === true;
  const officialEligible = officialEligibilityInput || verificationMode === "official";
  if (officialEligible && !OFFICIAL_REQUIREMENT_KEYS.has(key)) throw new Error("official_verification_not_allowed");

  const bookingPolicyRaw = cleanText(input.bookingPolicy != null ? input.bookingPolicy : previous.bookingPolicy, 40).toLowerCase();
  const bookingPolicy = ["bookable", "not_bookable", "unconfigured"].includes(bookingPolicyRaw)
    ? bookingPolicyRaw
    : input.bookable === true
      ? "bookable"
      : input.bookable === false
        ? "not_bookable"
        : "unconfigured";
  if (key === "scfhs_license" && bookingPolicy === "bookable") throw new Error("scfhs_not_bookable");
  if (key === "fire_response_certificate" && bookingPolicy === "not_bookable") throw new Error("fire_response_must_be_bookable");

  const blockingBehaviorRaw = cleanText(input.blockingBehavior != null ? input.blockingBehavior : previous.blockingBehavior, 30).toLowerCase();
  const blockingBehavior = ["blocking", "non_blocking", "inherit"].includes(blockingBehaviorRaw)
    ? blockingBehaviorRaw
    : "inherit";

  return {
    key,
    displayName,
    enabled: input.enabled != null ? input.enabled !== false : previous.enabled !== false,
    expiryRequired: input.expiryRequired != null ? input.expiryRequired !== false : previous.expiryRequired !== false,
    documentRequired: input.documentRequired != null ? input.documentRequired !== false : previous.documentRequired !== false,
    documentType,
    maxPages,
    maxFileSizeBytes: ["pdf", "image_or_pdf"].includes(documentType) ? MAX_PDF_BYTES : 0,
    bookingPolicy,
    bookable: bookingPolicy === "bookable",
    verificationMode,
    officialVerificationEligible: OFFICIAL_REQUIREMENT_KEYS.has(key) && officialEligible,
    blockingBehavior,
    warningDays: warningDaysForRequirement(key, input.warningDays != null ? input.warningDays : previous.warningDays),
  };
}

function actorSummary(actor = {}) {
  return {
    uid: cleanText(actor.callerUid, 180),
    employeeId: cleanText(actor.employeeId, 100),
    employeeDocumentId: cleanText(actor.id, 300),
    role: cleanText(actor.role, 60),
    accessReason: cleanText(actor.accessReason, 60),
  };
}

function createPersonnelFilePlatform(options) {
  const {
    functionsV1,
    admin,
    db,
    HttpsError,
    resolveAuthenticatedEmployee,
    normalizeRole,
    canonicalEmployeeId,
    evaluateEmployeeAccess,
    todayIsoRiyadh,
  } = options;

  const FieldValue = admin.firestore.FieldValue;

  async function loadEffectiveDutySnapshot(dateKey) {
    const coverageIds = ["cc", "gc", "ambulatory", "admin"].map((type) => `${dateKey}_${type}`);
    const [coverageDocuments, lockSnapshot] = await Promise.all([
      Promise.all(coverageIds.map((id) => db.collection("rosterDailyCoverage").doc(id).get())),
      db.collection("shiftEventOperationalLocks").where("date", "==", dateKey).limit(DUTY_OPERATIONAL_LOCK_LIMIT + 1).get(),
    ]);
    if (lockSnapshot.size > DUTY_OPERATIONAL_LOCK_LIMIT) {
      throw new HttpsError("resource-exhausted", "Personnel File duty access could not be verified safely.");
    }
    const coverageDocs = coverageDocuments
      .filter((document) => document.exists)
      .map((document) => ({ id: document.id, ...(document.data() || {}) }));
    const locks = lockSnapshot.docs
      .map((document) => ({ id: document.id, ...(document.data() || {}) }))
      .filter((lock) => cleanText(lock.kind, 40).toLowerCase() === "employee");
    return applyOperationalLocksToDutySnapshot(buildDutyRosterSnapshot(coverageDocs), locks, canonicalEmployeeId);
  }

  async function resolveSelfActor(payload, context) {
    const employee = await resolveAuthenticatedEmployee(context, payload);
    const dateKey = todayIsoRiyadh();
    const access = evaluateEmployeeAccess(employee.data || {}, dateKey);
    if (!access.allowed) throw new HttpsError("permission-denied", "This employee account is not currently active.");
    let employeeId = "";
    try {
      employeeId = canonicalEmployeeId(employee.data?.employeeIdNormalized || employee.data?.employeeId || employee.id);
    } catch {
      employeeId = "";
    }
    if (!employeeId) throw new HttpsError("failed-precondition", "Employee identity could not be verified.");
    return { ...employee, employeeId, role: normalizeRole(employee.data?.role), todayDateKey: dateKey, accessReason: "self" };
  }

  async function resolveControlActor(payload, context) {
    const employee = await resolveSelfActor(payload, context);
    const dateKey = employee.todayDateKey;
    const employeeId = employee.employeeId;
    const role = employee.role;
    if (CONTROL_ROLES.has(role)) {
      return { ...employee, accessReason: role };
    }

    const duty = await loadEffectiveDutySnapshot(dateKey);
    const onDuty9Q = (duty?.staff || []).some((row) => {
      let rowId = "";
      try {
        rowId = canonicalEmployeeId(row?.employeeId || "");
      } catch {
        rowId = "";
      }
      return rowId === employeeId && isPersonnel9QCode(row?.shiftCode);
    });
    if (!onDuty9Q) throw new HttpsError("permission-denied", "Personnel File Control Center access is not active for this account.");
    return { ...employee, employeeId, role, todayDateKey: dateKey, accessReason: "duty_9q" };
  }

  function controlCapabilities(actor) {
    const configRole = actor.role === "owner" || actor.role === "operation";
    return {
      canReview: true,
      canViewCompliance: true,
      canManageCredentials: true,
      canAssignRequirements: true,
      canConfigureRequirements: configRole,
      canConfigureVerificationSources: configRole,
      canConfigureEnforcement: actor.role === "owner",
    };
  }

  function requireConfigurationActor(actor, label) {
    if (actor.role !== "owner" && actor.role !== "operation") {
      throw new HttpsError("permission-denied", `${label || "Personnel File configuration"} is available to Owner and Operation only.`);
    }
  }

  function requireOwnerActor(actor) {
    if (actor.role !== "owner") throw new HttpsError("permission-denied", "Personnel File enforcement settings are Owner-only.");
  }

  async function audit(actor, action, details = {}) {
    await db.collection(AUDIT_EVENTS).add({
      schemaVersion: PLATFORM_SCHEMA_VERSION,
      action: cleanText(action, 100),
      actor: actorSummary(actor),
      targetEmployeeId: cleanText(details.targetEmployeeId, 100),
      requirementKey: requirementKey(details.requirementKey),
      source: cleanText(details.source || "personnel_control_center", 80),
      details: details.safeDetails && typeof details.safeDetails === "object" ? details.safeDetails : {},
      createdAt: FieldValue.serverTimestamp(),
    });
  }

  async function loadSettings() {
    const snap = await db.doc(PERSONNEL_SETTINGS_PATH).get();
    return mergeSettings(snap.exists ? snap.data() || {} : {});
  }

  async function updateSettings(payload, actor) {
    const patch = sanitizeSettingsPatch(payload.patch || {});
    if (!Object.keys(patch).length) throw new HttpsError("invalid-argument", "No supported Personnel File settings were provided.");
    const ref = db.doc(PERSONNEL_SETTINGS_PATH);
    await ref.set({
      ...patch,
      platformSchemaVersion: PLATFORM_SCHEMA_VERSION,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: actor.employeeId,
      updatedByRole: actor.role || actor.accessReason,
    }, { merge: true });
    await audit(actor, "settings_updated", { safeDetails: { keys: Object.keys(patch).sort() } });
    return loadSettings();
  }

  async function listRequirementCatalog() {
    const snap = await db.collection(REQUIREMENT_CATALOG).limit(200).get();
    const merged = new Map(Object.entries(BUILTIN_REQUIREMENTS).map(([key, value]) => [key, { ...value, persisted: false }]));
    snap.docs.forEach((doc) => {
      const raw = doc.data() || {};
      const key = requirementKey(raw.key || doc.id);
      if (!key) return;
      const base = merged.get(key) || {};
      const next = { ...base, ...raw, key, persisted: true };
      if (HEART_IMAGE_REQUIREMENT_KEYS.has(key) && cleanText(next.documentType, 40) === "pdf") {
        next.documentType = "image_or_pdf";
      }
      if (key === "scfhs_license") {
        next.verificationMode = "internal";
        next.officialVerificationEligible = false;
        next.bookingPolicy = "not_bookable";
        next.bookable = false;
      }
      merged.set(key, next);
    });
    return Array.from(merged.values()).sort((a, b) => String(a.displayName || a.key).localeCompare(String(b.displayName || b.key)));
  }

  function publicPersonnelFileSummary(doc) {
    const data = doc.data ? doc.data() || {} : doc || {};
    const summary = data.summary || {};
    const restrictions = data.restrictions || {};
    return {
      employeeId: cleanText(data.employeeIdNormalized || data.employeeId || doc.id || "", 100),
      employeeName: cleanText(data.staffName || data.employeeName || data.employeeIdNormalized || doc.id || "Employee", 180),
      summary: {
        totalRecords: Number(summary.totalRecords || 0),
        active: Number(summary.active || 0),
        nearlyExpired: Number(summary.nearlyExpired || 0),
        expired: Number(summary.expired || 0),
        booked: Number(summary.booked || 0),
        missingRequired: Number(summary.missingRequired || 0),
        actionNeeded: Number(summary.actionNeeded || 0),
        blockingIssues: Number(summary.blockingIssues || 0),
        compliant: summary.compliant === true,
      },
      restrictions: {
        canRequestSwap: restrictions.canRequestSwap !== false,
        canRequestDaysOff: restrictions.canRequestDaysOff !== false,
        canRequestBooking: restrictions.canRequestBooking !== false,
      },
      updatedAt: data.updatedAt || data.lastSyncedAt || data.sourceUpdatedAt || null,
    };
  }

  async function loadComplianceReport() {
    const snap = await db.collection(PERSONNEL_FILES).limit(CONTROL_REPORT_LIMIT).get();
    const employees = snap.docs.map(publicPersonnelFileSummary)
      .sort((a, b) => a.employeeName.localeCompare(b.employeeName));
    const metrics = employees.reduce((acc, row) => {
      acc.employees += 1;
      if (row.summary.compliant) acc.compliantEmployees += 1;
      if (row.summary.actionNeeded > 0 || row.summary.blockingIssues > 0) acc.actionNeededEmployees += 1;
      acc.active += row.summary.active;
      acc.expiring += row.summary.nearlyExpired;
      acc.expired += row.summary.expired;
      acc.missing += row.summary.missingRequired;
      acc.booked += row.summary.booked;
      acc.blockingIssues += row.summary.blockingIssues;
      return acc;
    }, { employees: 0, compliantEmployees: 0, actionNeededEmployees: 0, active: 0, expiring: 0, expired: 0, missing: 0, booked: 0, blockingIssues: 0 });
    return { metrics, employees, truncated: snap.size >= CONTROL_REPORT_LIMIT, limit: CONTROL_REPORT_LIMIT };
  }

  async function loadEmployeeControlState(payload) {
    let employeeId = "";
    try { employeeId = canonicalEmployeeId(payload.employeeId || payload.employeeIdNormalized || ""); } catch { employeeId = ""; }
    if (!employeeId) throw new HttpsError("invalid-argument", "Employee ID is required.");
    const [fileSnap, assignmentSnap] = await Promise.all([
      db.collection(PERSONNEL_FILES).doc(employeeId).get(),
      db.collection(REQUIREMENT_ASSIGNMENTS).doc(employeeId).get(),
    ]);
    const file = fileSnap.exists ? fileSnap.data() || {} : null;
    const assignmentData = assignmentSnap.exists ? assignmentSnap.data() || {} : {};
    return {
      employeeId,
      file: file ? { ...file, employeeIdNormalized: employeeId } : null,
      requirements: assignmentData.requirements && typeof assignmentData.requirements === "object" ? assignmentData.requirements : {},
      requirementsUpdatedAt: assignmentData.updatedAt || null,
    };
  }

  async function listRecentAudit() {
    const snap = await db.collection(AUDIT_EVENTS).orderBy("createdAt", "desc").limit(CONTROL_AUDIT_LIMIT).get();
    return {
      events: snap.docs.map((doc) => {
        const data = doc.data() || {};
        return {
          id: doc.id,
          action: cleanText(data.action, 100),
          actor: data.actor && typeof data.actor === "object" ? {
            employeeId: cleanText(data.actor.employeeId, 100),
            role: cleanText(data.actor.role, 60),
            accessReason: cleanText(data.actor.accessReason, 60),
          } : {},
          targetEmployeeId: cleanText(data.targetEmployeeId, 100),
          requirementKey: requirementKey(data.requirementKey),
          source: cleanText(data.source, 80),
          details: data.details && typeof data.details === "object" ? data.details : {},
          createdAt: data.createdAt || null,
        };
      }),
      limit: CONTROL_AUDIT_LIMIT,
    };
  }

  async function upsertRequirement(payload, actor) {
    const key = requirementKey(payload.requirement?.key || payload.key);
    const existingRef = db.collection(REQUIREMENT_CATALOG).doc(key || "invalid");
    const existingSnap = key ? await existingRef.get() : null;
    const base = key && BUILTIN_REQUIREMENTS[key] ? BUILTIN_REQUIREMENTS[key] : {};
    let normalized;
    try {
      normalized = sanitizeRequirementInput(payload.requirement || payload, { ...base, ...(existingSnap?.exists ? existingSnap.data() || {} : {}) });
    } catch (error) {
      const code = String(error?.message || error);
      throw new HttpsError("invalid-argument", code.replace(/_/g, " "));
    }
    const ref = db.collection(REQUIREMENT_CATALOG).doc(normalized.key);
    await ref.set({
      ...normalized,
      schemaVersion: PLATFORM_SCHEMA_VERSION,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: actor.employeeId,
      createdAt: existingSnap?.exists ? existingSnap.data()?.createdAt || FieldValue.serverTimestamp() : FieldValue.serverTimestamp(),
    }, { merge: true });
    await audit(actor, existingSnap?.exists ? "requirement_updated" : "requirement_added", {
      requirementKey: normalized.key,
      safeDetails: { displayName: normalized.displayName, enabled: normalized.enabled },
    });
    return { requirement: { ...base, ...normalized, persisted: true } };
  }

  async function resolveTargetEmployee(payload) {
    const employeeDocumentId = cleanText(payload.employeeDocumentId, 300);
    let snapshot = employeeDocumentId ? await db.collection("employees").doc(employeeDocumentId).get() : null;
    if ((!snapshot || !snapshot.exists) && payload.employeeId) {
      let targetId = "";
      try { targetId = canonicalEmployeeId(payload.employeeId); } catch { targetId = ""; }
      if (targetId) {
        const direct = await db.collection("employees").doc(targetId).get();
        if (direct.exists) snapshot = direct;
        else {
          const query = await db.collection("employees").where("employeeIdNormalized", "==", targetId).limit(2).get();
          if (query.size === 1) snapshot = query.docs[0];
          if (query.size > 1) throw new HttpsError("failed-precondition", "Employee identity requires review.");
        }
      }
    }
    if (!snapshot || !snapshot.exists) throw new HttpsError("not-found", "Employee was not found.");
    const data = snapshot.data() || {};
    let employeeId = "";
    try { employeeId = canonicalEmployeeId(data.employeeIdNormalized || data.employeeId || snapshot.id); } catch { employeeId = ""; }
    if (!employeeId) throw new HttpsError("failed-precondition", "Employee identity could not be verified.");
    return { id: snapshot.id, data, employeeId };
  }

  async function resolveCredentialControlTarget(payload, actor) {
    const target = await resolveTargetEmployee(payload);
    if (target.data?.isActive === false) throw new HttpsError("failed-precondition", "Inactive employees cannot receive Personnel File credential updates.");
    return {
      id: target.id,
      data: target.data,
      employeeId: target.employeeId,
      role: normalizeRole(target.data?.role),
      callerUid: actor.callerUid,
      todayDateKey: actor.todayDateKey,
      accessReason: "personnel_control_target",
    };
  }

  async function loadEmployeeRequirements(payload) {
    const target = await resolveTargetEmployee(payload);
    const snap = await db.collection(REQUIREMENT_ASSIGNMENTS).doc(target.employeeId).get();
    const raw = snap.exists ? snap.data() || {} : {};
    const requirements = raw.requirements && typeof raw.requirements === "object" ? raw.requirements : {};
    return {
      employeeDocumentId: target.id,
      employeeId: target.employeeId,
      employeeName: cleanText(target.data.fullName || target.data.employeeName || target.data.name || target.employeeId, 180),
      requirements,
      updatedAt: raw.updatedAt || null,
    };
  }

  async function setEmployeeRequirement(payload, actor, assigned) {
    const target = await resolveTargetEmployee(payload);
    if (target.data?.isActive === false) throw new HttpsError("failed-precondition", "Inactive employees cannot receive active Personnel File requirements.");
    const key = requirementKey(payload.requirementKey || payload.key);
    if (!key) throw new HttpsError("invalid-argument", "Requirement is required.");
    const catalog = await listRequirementCatalog();
    const requirement = catalog.find((entry) => entry.key === key);
    if (!requirement || requirement.enabled === false) throw new HttpsError("failed-precondition", "Requirement is not active in the Personnel File catalog.");

    const assignmentRef = db.collection(REQUIREMENT_ASSIGNMENTS).doc(target.employeeId);
    const now = FieldValue.serverTimestamp();
    const state = assigned
      ? { assigned: true, assignedAt: now, assignedBy: actor.employeeId, removedAt: null, removedBy: "" }
      : { assigned: false, removedAt: now, removedBy: actor.employeeId };
    await assignmentRef.set({
      schemaVersion: PLATFORM_SCHEMA_VERSION,
      employeeId: target.employeeId,
      employeeDocumentId: target.id,
      requirements: { [key]: state },
      updatedAt: now,
      updatedBy: actor.employeeId,
    }, { merge: true });
    await audit(actor, assigned ? "employee_requirement_added" : "employee_requirement_removed", {
      targetEmployeeId: target.employeeId,
      requirementKey: key,
      safeDetails: { employeeDocumentId: target.id },
    });
    return loadEmployeeRequirements({ employeeDocumentId: target.id });
  }

  const submissionService = createPersonnelSubmissionService({
    admin,
    db,
    HttpsError,
    requirementKey,
    isoDateKey,
    resolvePersonnelCredentialStatus,
    builtinRequirements: BUILTIN_REQUIREMENTS,
    loadSettings,
    listRequirementCatalog,
    audit,
  });

  async function controlCenterHome(actor) {
    const [reviewQueue, lifecycle] = await Promise.all([
      submissionService.listReviewQueue(),
      submissionService.listLifecycleIssues(),
    ]);
    const submissions = Array.isArray(reviewQueue.submissions) ? reviewQueue.submissions : [];
    return {
      access: {
        allowed: true,
        reason: actor.accessReason,
        role: actor.role,
        todayDateKey: actor.todayDateKey,
        employeeId: actor.employeeId,
        capabilities: controlCapabilities(actor),
      },
      reviewQueue: submissions,
      reviewSummary: {
        total: submissions.length,
        credentials: submissions.filter((entry) => entry.submissionKind !== "booking").length,
        bookings: submissions.filter((entry) => entry.submissionKind === "booking").length,
        precheckSupported: submissions.filter((entry) => entry.precheck?.outcome === "auto_supported_needs_review").length,
      },
      lifecycleIssues: Array.isArray(lifecycle.issues) ? lifecycle.issues : [],
    };
  }

  async function handler(payload = {}, context = {}) {
    const action = cleanText(payload.action, 80).toLowerCase();
    if (submissionService.selfActions.has(action)) {
      const selfActor = await resolveSelfActor(payload, context);
      return submissionService.handleSelf(action, payload, selfActor);
    }
    const actor = await resolveControlActor(payload, context);
    if (action === "inspect_credential_for_employee") {
      const targetActor = await resolveCredentialControlTarget(payload, actor);
      return submissionService.inspectCredentialForEmployee(payload, targetActor);
    }
    if (action === "submit_credential_for_employee") {
      const targetActor = await resolveCredentialControlTarget(payload, actor);
      return submissionService.submitCredentialForEmployee(payload, targetActor, actor);
    }
    if (submissionService.controlActions.has(action)) {
      if (action === "upsert_verification_source") requireConfigurationActor(actor, "Verification source configuration");
      return submissionService.handleControl(action, payload, actor);
    }
    if (action === "access") {
      return { allowed: true, reason: actor.accessReason, role: actor.role, todayDateKey: actor.todayDateKey, employeeId: actor.employeeId, capabilities: controlCapabilities(actor) };
    }
    if (action === "control_center_home") return controlCenterHome(actor);
    if (action === "load_compliance_report") return loadComplianceReport();
    if (action === "load_employee_control_state") return loadEmployeeControlState(payload);
    if (action === "list_recent_audit") return listRecentAudit();
    if (action === "load_settings") return { settings: await loadSettings() };
    if (action === "update_settings") { requireOwnerActor(actor); return { settings: await updateSettings(payload, actor) }; }
    if (action === "list_requirement_catalog") return { requirements: await listRequirementCatalog() };
    if (action === "upsert_requirement") { requireConfigurationActor(actor, "Requirement configuration"); return upsertRequirement(payload, actor); }
    if (action === "load_employee_requirements") return loadEmployeeRequirements(payload);
    if (action === "assign_requirement") return setEmployeeRequirement(payload, actor, true);
    if (action === "remove_requirement") return setEmployeeRequirement(payload, actor, false);
    throw new HttpsError("invalid-argument", "Unsupported Personnel File Control action.");
  }

  async function purgeInactiveEmployee(change, context = {}) {
    if (!change?.after?.exists) return null;
    const before = change.before?.exists ? change.before.data() || {} : {};
    const after = change.after.data() || {};
    if (before.isActive === false || after.isActive !== false) return null;
    let employeeId = "";
    try { employeeId = canonicalEmployeeId(after.employeeIdNormalized || after.employeeId || context.params?.employeeDocId || ""); } catch { employeeId = ""; }
    if (!employeeId) return null;

    const submissionPurge = await submissionService.purgeEmployee(employeeId);
    const batch = db.batch();
    batch.delete(db.collection(PERSONNEL_FILES).doc(employeeId));
    batch.delete(db.collection(REQUIREMENT_ASSIGNMENTS).doc(employeeId));
    const auditRef = db.collection(AUDIT_EVENTS).doc();
    batch.set(auditRef, {
      schemaVersion: PLATFORM_SCHEMA_VERSION,
      action: "inactive_employee_personnel_purge",
      actor: { uid: "", employeeId: "system", employeeDocumentId: "", role: "system", accessReason: "employee_inactive" },
      targetEmployeeId: employeeId,
      requirementKey: "",
      source: "employee_status_trigger",
      details: {
        employeeDocumentId: cleanText(context.params?.employeeDocId, 300),
        deletedOperationalRoots: [PERSONNEL_FILES, REQUIREMENT_ASSIGNMENTS],
        deletedSubmissionCount: submissionPurge.submissionsDeleted,
        deletedStoragePrefix: `personnel-submissions/${employeeId}/`,
        historicalDutySyncReferencesPreserved: true,
      },
      createdAt: FieldValue.serverTimestamp(),
    });
    await batch.commit();
    return { purged: true, employeeId };
  }

  const inactiveTrigger = functionsV1.firestore
    .document("employees/{employeeDocId}")
    .onUpdate((change, context) => purgeInactiveEmployee(change, context));

  return {
    handler,
    inactiveTrigger,
    helpers: {
      loadSettings,
      listRequirementCatalog,
      resolveSelfActor,
      resolveControlActor,
      purgeInactiveEmployee,
    },
  };
}

module.exports = {
  PLATFORM_SCHEMA_VERSION,
  PERSONNEL_SETTINGS_PATH,
  PERSONNEL_FILES,
  REQUIREMENT_CATALOG,
  REQUIREMENT_ASSIGNMENTS,
  AUDIT_EVENTS,
  OFFICIAL_REQUIREMENT_KEYS,
  HEART_IMAGE_REQUIREMENT_KEYS,
  SIXTY_DAY_REQUIREMENT_KEYS,
  MAX_PDF_BYTES,
  BUILTIN_REQUIREMENTS,
  DEFAULT_BLOCKING,
  requirementKey,
  normalizeScheduleCode,
  isPersonnel9QCode,
  isoDateKey,
  dayDifference,
  warningDaysForRequirement,
  resolvePersonnelCredentialStatus,
  certificateReplacementAllowed,
  settingsDefaults,
  mergeSettings,
  sanitizeSettingsPatch,
  sanitizeRequirementInput,
  createPersonnelFilePlatform,
};
