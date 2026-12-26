'use strict';
const PLATFORM_SCHEMA_VERSION = 2;
const PERSONNEL_SETTINGS_PATH = "settings/personnelFile";
const PERSONNEL_FILES = "personnelFiles";
const REQUIREMENT_CATALOG = "personnelRequirementCatalog";
const REQUIREMENT_ASSIGNMENTS = "personnelRequirementAssignments";
const AUDIT_EVENTS = "personnelAuditEvents";
const EMPLOYEE_DIRECTORY = "employeeDirectory";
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
const CONTROL_EMPLOYEE_SEARCH_LIMIT = 16;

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


function normalizeStatus(value) {
  const raw = cleanText(value, 80).toLowerCase();
  if (raw.includes("book")) return "booked";
  if (raw.includes("near") || raw.includes("soon") || raw.includes("expiring")) return "nearly_expired";
  if (raw.includes("active") || raw.includes("valid") || raw.includes("complete") || raw.includes("done")) return "active";
  if (raw.includes("missing") || raw.includes("required")) return "missing_required";
  if (raw.includes("expir")) return "expired";
  return raw.replace(/[^a-z0-9]+/g, "_");
}

function canonicalRequirementAlias(value, requirementKey) {
  const raw = requirementKey(value);
  const aliases = {
    bls: "bls_certificate",
    acls: "acls_certificate",
    pals: "pals_certificate",
    nrp: "nrp_certificate",
    scfhs: "scfhs_license",
    medical_malpractice: "medical_malpractice_insurance",
    fire_response: "fire_response_certificate",
    disaster_management: "disaster_management_certificate",
    basic_infection_control_skills_license: "basic_infection_control_skills_license_bicsl",
    bicsl: "basic_infection_control_skills_license_bicsl",
    cyber_security: "cyber_security_certificate",
    isbar: "isbar_certificate",
    basic_radiation_safety: "basic_radiation_safety_certificate",
    bg_machine: "bg_machine_certificate",
  };
  return aliases[raw] || raw;
}


function statusCounts(items) {
  const summary = {
    totalRecords: items.length,
    active: 0,
    nearlyExpired: 0,
    expired: 0,
    booked: 0,
    missingRequired: 0,
    actionNeeded: 0,
    blockingIssues: 0,
    compliant: true,
  };
  for (const item of items) {
    const status = normalizeStatus(item.status || item.employeeVisibleStatus);
    if (status === "active") summary.active += 1;
    if (status === "nearly_expired") { summary.nearlyExpired += 1; summary.actionNeeded += 1; }
    if (status === "expired") { summary.expired += 1; summary.actionNeeded += 1; }
    if (status === "booked") summary.booked += 1;
    if (status === "missing_required" || status === "missing") { summary.missingRequired += 1; summary.actionNeeded += 1; }
  }
  return summary;
}

function applyBlocking(items, settings, requirementKey, catalog = []) {
  const blockingReasons = [];
  const catalogByKey = new Map((catalog || []).map((entry) => [requirementKey(entry.key), entry]));
  const normalizedItems = items.map((item) => {
    const key = canonicalRequirementAlias(item.certificateKey || item.certificateName || item.certificate || "", requirementKey);
    const status = normalizeStatus(item.status || item.employeeVisibleStatus);
    const configuredBlocking = settings.blockingCertificateKeys?.[key];
    const catalogBehavior = cleanText(catalogByKey.get(key)?.blockingBehavior, 30);
    const blockingCertificate = typeof configuredBlocking === "boolean"
      ? configuredBlocking
      : catalogBehavior === "blocking";
    const bookedSafe = status === "booked" && !!item.bookingDate && settings.rules?.bookedDoesNotBlock !== false;
    const blocks = blockingCertificate && !bookedSafe && (
      (status === "expired" && settings.rules?.expiredBlocks !== false)
      || ((status === "missing_required" || status === "missing") && settings.rules?.missingRequiredBlocks !== false)
      || (status === "nearly_expired" && settings.rules?.nearlyExpiredBlocks === true)
    );
    if (blocks) blockingReasons.push(`${status}_${key}`);
    return {
      ...item,
      certificateKey: key || item.certificateKey,
      blocksSwap: blocks,
      blocksDaysOff: blocks,
      blocksBooking: blocks,
    };
  });
  const summary = statusCounts(normalizedItems);
  summary.blockingIssues = blockingReasons.length;
  summary.compliant = summary.blockingIssues === 0 && summary.actionNeeded === 0;
  return {
    items: normalizedItems,
    summary,
    restrictions: {
      canRequestSwap: summary.blockingIssues === 0,
      canRequestDaysOff: summary.blockingIssues === 0,
      canRequestBooking: settings.enforcement?.blockBooking === true ? summary.blockingIssues === 0 : true,
      blockingReasons: Array.from(new Set(blockingReasons)),
    },
  };
}


module.exports={requirementKey,canonicalRequirementAlias,normalizeStatus,mergeSettings,applyBlocking,BUILTIN_REQUIREMENTS};
