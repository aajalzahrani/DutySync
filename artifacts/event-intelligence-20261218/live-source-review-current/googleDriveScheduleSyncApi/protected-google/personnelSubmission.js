"use strict";
const { hasAsciiControl } = require("./shared/asciiControls");

const crypto = require("crypto");
const zlib = require("zlib");
const {
  LIFE_SUPPORT_KEYS: DOCUMENT_INTELLIGENCE_LIFE_SUPPORT_KEYS,
  analyzePersonnelDocument,
  renderPdfPreviewPages: renderPersonnelPdfPreviewPages,
  structuredReviewReason,
} = require("./personnelDocumentIntelligence");
const { decodeSubmissionQrValues } = require("./personnelQrDecoder");
const { buildNotificationDocument, notificationDocumentId } = require("./notificationReliability");

const SUBMISSION_SCHEMA_VERSION = 1;
const CREDENTIAL_SUBMISSIONS = "personnelCredentialSubmissions";
const BOOKING_SUBMISSIONS = "personnelBookingSubmissions";
const VERIFICATION_SOURCES = "personnelVerificationSources";
const STORAGE_ROOT = "personnel-submissions";
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_OCR_CHARS = 6000;
const MAX_EMPLOYEE_SUBMISSIONS = 100;
const MAX_REVIEW_QUEUE = 100;
const MAX_BOOKING_REGISTER_PAGE = 120;
const MAX_LIFECYCLE_QUEUE = 100;
const MAX_FILING_QUEUE = 100;
const MAX_VERIFICATION_SIGNAL_CHARS = 40000;
const MAX_VERIFIER_RESPONSE_CHARS = 300000;
const MAX_PREVIEW_PAGES = 5;
const MAX_PREVIEW_TOTAL_BYTES = 9 * 1024 * 1024;
const PREVIEW_GENERATION_LEASE_MS = 4 * 60 * 1000;
const PREVIEW_GENERATION_WAIT_MS = 15 * 1000;
const PREVIEW_GENERATION_POLL_MS = 250;
const HEART_REQUIREMENT_KEYS = new Set(["bls_certificate", "acls_certificate", "pals_certificate", "nrp_certificate"]);
const OFFICIAL_REJECTION_STATUSES = new Set([
  "official_invalid",
  "official_not_found",
  "official_revoked",
  "official_identity_mismatch",
  "official_credential_mismatch",
  "official_date_conflict",
  "official_mismatch",
  "not_found",
  "revoked",
  "identity_mismatch",
  "wrong_credential",
]);
const SHA_HOME_URL = "https://shacpr.org.sa/home/Index";
const SHA_LOOKUP_URL = "https://shacpr.org.sa/Certificates/VerifyECertificate";
const AHA_VERIFY_URL = "https://ecards.heart.org/student/myecards?pid=ahaecard.employerStudentSearch";
const AHA_RQI_VERIFY_URL = "https://heart.org/RQIverify";
const AAP_NRP_GUIDANCE_URL = "https://www.aap.org/en/pedialink/neonatal-resuscitation-program/nrp-frequently-asked-questions/nrp-general-information/";
const SHA_LEGACY_GUIDANCE_URL = "https://ksacpr.org.sa/Login.aspx";
const SHA_LEGACY_CUTOFF = "2024-04-18";
const SHA_OFFICIAL_HOSTS = new Set(["shacpr.org.sa", "www.shacpr.org.sa"]);
const AHA_ECARD_HOST = "ecards.heart.org";
const SHA_EXPECTED_COURSE = Object.freeze({
  bls_certificate: "bls",
  acls_certificate: "acls",
  pals_certificate: "pals",
  nrp_certificate: "nrp",
});
const DEFAULT_VERIFICATION_SOURCES = Object.freeze({
  bls_certificate: Object.freeze({ requirementKey: "bls_certificate", displayName: "BLS Certificate", officialUrl: SHA_HOME_URL, allowedHosts: ["shacpr.org.sa", "www.shacpr.org.sa", "ecards.heart.org", "heart.org", "www.heart.org"], enabled: true, verificationMode: "auto_or_assisted", providerOptions: [Object.freeze({ provider: "sha", displayName: "Saudi Heart Association", officialUrl: SHA_HOME_URL }), Object.freeze({ provider: "aha", displayName: "American Heart Association", officialUrl: AHA_VERIFY_URL })] }),
  acls_certificate: Object.freeze({ requirementKey: "acls_certificate", displayName: "ACLS Certificate", officialUrl: SHA_HOME_URL, allowedHosts: ["shacpr.org.sa", "www.shacpr.org.sa", "ecards.heart.org", "heart.org", "www.heart.org"], enabled: true, verificationMode: "auto_or_assisted", providerOptions: [Object.freeze({ provider: "sha", displayName: "Saudi Heart Association", officialUrl: SHA_HOME_URL }), Object.freeze({ provider: "aha", displayName: "American Heart Association", officialUrl: AHA_VERIFY_URL })] }),
  pals_certificate: Object.freeze({ requirementKey: "pals_certificate", displayName: "PALS Certificate", officialUrl: SHA_HOME_URL, allowedHosts: ["shacpr.org.sa", "www.shacpr.org.sa", "ecards.heart.org", "heart.org", "www.heart.org"], enabled: true, verificationMode: "auto_or_assisted", providerOptions: [Object.freeze({ provider: "sha", displayName: "Saudi Heart Association", officialUrl: SHA_HOME_URL }), Object.freeze({ provider: "aha", displayName: "American Heart Association", officialUrl: AHA_VERIFY_URL })] }),
  nrp_certificate: Object.freeze({ requirementKey: "nrp_certificate", displayName: "NRP Certificate", officialUrl: SHA_HOME_URL, allowedHosts: ["shacpr.org.sa", "www.shacpr.org.sa", "ecards.heart.org", "heart.org", "www.heart.org"], enabled: true, verificationMode: "auto_or_assisted", providerOptions: [Object.freeze({ provider: "sha", displayName: "Saudi Heart Association", officialUrl: SHA_HOME_URL }), Object.freeze({ provider: "aha", displayName: "American Heart Association", officialUrl: AHA_VERIFY_URL })] }),
});

const OFFICIAL_KEYWORDS = Object.freeze({
  bls_certificate: ["bls", "basic life support"],
  acls_certificate: ["acls", "advanced cardiovascular life support", "advanced cardiac life support"],
  pals_certificate: ["pals", "pediatric advanced life support"],
  nrp_certificate: ["nrp", "neonatal resuscitation"],
  scfhs_license: ["scfhs", "saudi commission for health specialties", "saudi commission"],
  kfmc_id: ["kfmc", "king fahad medical city"],
});

function cleanText(value, maxLength = 300) {
  return String(value == null ? "" : value).normalize("NFKC").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

const LEGACY_REVIEW_REASON_CODES = Object.freeze([
  ["document text could not be read", "document_unreadable"],
  ["document page count could not be verified", "unsupported_document_structure"],
  ["certificate type is ambiguous", "credential_type_ambiguous"],
  ["certificate type could not be confirmed", "credential_type_unconfirmed"],
  ["employee reference does not match", "employee_identity_mismatch"],
  ["certificate holder does not match", "employee_name_mismatch"],
  ["employee identity could not be confirmed", "employee_identity_ambiguous"],
  ["document dates conflict", "conflicting_dates"],
  ["already submitted", "duplicate_possible"],
  ["ocr confidence", "ocr_low_confidence"],
  ["verification service is temporarily unavailable", "official_source_unavailable"],
  ["official verification is required", "official_source_requires_manual_confirmation"],
  ["scfhs review is required", "scfhs_manual_confirmation_required"],
  ["outside certificate auto approval", "manual_review_required"],
  ["issuer could not be confirmed", "issuer_unconfirmed"],
  ["expiry could not be resolved", "expiry_not_detected"],
]);

function normalizeReviewReasonCode(value) {
  const code = cleanText(value, 100).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  return code && /^[a-z][a-z0-9_]{1,99}$/.test(code) ? code : "";
}

function normalizeReviewReasonCodes(values, legacyReason = "") {
  const codes = (Array.isArray(values) ? values : []).map(normalizeReviewReasonCode).filter(Boolean);
  const legacy = cleanText(legacyReason, 1000).toLowerCase();
  for (const [needle, code] of LEGACY_REVIEW_REASON_CODES) if (legacy.includes(needle)) codes.push(code);
  return Array.from(new Set(codes)).slice(0, 20);
}

function strictIsoDateKey(value) {
  const raw = cleanText(value, 20);
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return "";
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return "";
  return raw;
}

const PERSONNEL_PERIOD_DAYS = 42;
const PERSONNEL_PERIOD_MS = PERSONNEL_PERIOD_DAYS * 86400000;
const PERSONNEL_PERIOD_ANCHOR_UTC = Date.UTC(2026, 0, 11);

function personnelDateKeyFromUtc(date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function personnelDateKeyAddDays(dateKey, days) {
  const valid = strictIsoDateKey(dateKey);
  if (!valid) return "";
  const [year, month, day] = valid.split("-").map(Number);
  return personnelDateKeyFromUtc(new Date(Date.UTC(year, month - 1, day) + Number(days || 0) * 86400000));
}

function personnelPeriodIndex(dateKey) {
  const valid = strictIsoDateKey(dateKey);
  if (!valid) return null;
  const [year, month, day] = valid.split("-").map(Number);
  return Math.floor((Date.UTC(year, month - 1, day) - PERSONNEL_PERIOD_ANCHOR_UTC) / PERSONNEL_PERIOD_MS);
}

function personnelPeriodStartFromIndex(index) {
  return personnelDateKeyFromUtc(new Date(PERSONNEL_PERIOD_ANCHOR_UTC + Number(index) * PERSONNEL_PERIOD_MS));
}

function personnelFirstPeriodIndexOfYear(year) {
  const janIndex = personnelPeriodIndex(`${year}-01-01`);
  if (janIndex == null) return null;
  return Number(personnelPeriodStartFromIndex(janIndex).slice(0, 4)) === Number(year) ? janIndex : janIndex + 1;
}

function personnelPeriodForDate(dateKey) {
  const index = personnelPeriodIndex(dateKey);
  if (index == null) return null;
  const start = personnelPeriodStartFromIndex(index);
  const year = Number(start.slice(0, 4));
  const firstIndex = personnelFirstPeriodIndexOfYear(year);
  const period = index - firstIndex + 1;
  return {
    index,
    year,
    period,
    label: `Period ${period} ${year}`,
    start,
    end: personnelDateKeyAddDays(start, PERSONNEL_PERIOD_DAYS - 1),
  };
}

function fifthThursdayOfPeriod(periodStart) {
  const valid = strictIsoDateKey(periodStart);
  if (!valid) return "";
  const [year, month, day] = valid.split("-").map(Number);
  const start = new Date(Date.UTC(year, month - 1, day));
  const daysToFirstThursday = (4 - start.getUTCDay() + 7) % 7;
  return personnelDateKeyAddDays(valid, daysToFirstThursday + 28);
}

function lifeSupportBookingWindowForDate(todayDateKey) {
  const today = strictIsoDateKey(todayDateKey);
  const current = personnelPeriodForDate(today);
  if (!today || !current) return null;
  const intakeCutoffDate = fifthThursdayOfPeriod(current.start);
  const cutoffPassed = today > intakeCutoffDate;
  const target = personnelPeriodForDate(personnelPeriodStartFromIndex(current.index + (cutoffPassed ? 2 : 1)));
  if (!target) return null;
  return {
    policy: "life_support_period_window_v1",
    attachmentRequired: true,
    currentPeriodLabel: current.label,
    currentPeriodStart: current.start,
    currentPeriodEnd: current.end,
    intakeCutoffDate,
    cutoffPassed,
    targetPeriodLabel: target.label,
    minimumBookingDate: target.start,
  };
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

function detectSubmissionFileType(buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) return null;
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString("ascii") === "%PDF-") {
    return { contentType: "application/pdf", extension: "pdf", family: "pdf" };
  }
  if (buffer.length >= 8
    && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47
    && buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a) {
    return { contentType: "image/png", extension: "png", family: "image" };
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { contentType: "image/jpeg", extension: "jpg", family: "image" };
  }
  return null;
}

function estimatePdfPageCount(buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) return 0;
  const sample = buffer.toString("latin1");
  const matches = sample.match(/\/Type\s*\/Page\b/g);
  return Array.isArray(matches) ? matches.length : 0;
}

function decodeSubmissionBase64(value) {
  const raw = String(value || "").replace(/\s+/g, "");
  if (!raw || raw.length > Math.ceil(MAX_FILE_BYTES * 4 / 3) + 16) throw new Error("invalid_file_content");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) throw new Error("invalid_file_content");
  const buffer = Buffer.from(raw, "base64");
  if (!buffer.length || buffer.length > MAX_FILE_BYTES) throw new Error("invalid_file_size");
  return buffer;
}

function safeFileName(value, fallbackExtension = "bin") {
  const raw = String(value || "").split(/[\\/]/).pop() || "document";
  const sanitized = raw.normalize("NFKC").replace(/[^A-Za-z0-9._() -]+/g, "_").replace(/\s+/g, " ").trim().slice(0, 120);
  return sanitized || `document.${fallbackExtension}`;
}

function safeHttpsUrl(value) {
  const raw = cleanText(value, 1500);
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.port && parsed.port !== "443") return null;
    if (!parsed.hostname || (/\s/.test(parsed.hostname) || hasAsciiControl(parsed.hostname, true))) return null;
    return { href: parsed.href.slice(0, 1500), host: parsed.hostname.toLowerCase() };
  } catch {
    return null;
  }
}

function hostAllowed(host, allowedHosts) {
  const normalized = String(host || "").toLowerCase();
  return (allowedHosts || []).some((allowed) => normalized === String(allowed || "").toLowerCase());
}

function defaultVerificationSource(key) {
  const value = DEFAULT_VERIFICATION_SOURCES[key];
  return value ? JSON.parse(JSON.stringify(value)) : null;
}

function mergeVerificationSource(key, custom) {
  const base = defaultVerificationSource(key) || {};
  return custom ? { ...base, ...custom, requirementKey: key } : (Object.keys(base).length ? base : null);
}

function decodeHtmlEntities(value) {
  return String(value || "")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
}

function printableSignalText(value) {
  return decodeHtmlEntities(String(value || ""))
    .replace(/[^\x20-\x7E\r\n]+/g, " ")
    .replace(/\\([()\\])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function decodePdfLiteral(value) {
  return printableSignalText(String(value || "")
    .replace(/\\([nrtbf])/g, (_, code) => ({ n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" }[code] || " "))
    .replace(/\\([()\\])/g, "$1")
    .replace(/\\[0-7]{1,3}/g, " "));
}

function extractPdfAcroFormSignalsFromText(value) {
  const text = String(value || "");
  const fields = [];
  const seen = new Set();
  const fieldPattern = /\/T\(((?:\\.|[^\\()]){1,120})\)(?:(?!\/T\()[\s\S]){0,1800}?\/V\(((?:\\.|[^\\()]){0,600})\)/g;
  let match;
  while ((match = fieldPattern.exec(text)) && fields.length < 80) {
    const label = decodePdfLiteral(match[1]);
    const fieldValue = decodePdfLiteral(match[2]);
    if (!label || !fieldValue) continue;
    const key = `${label.toLowerCase()}|${fieldValue}`;
    if (seen.has(key)) continue;
    seen.add(key);
    fields.push(`${label}: ${fieldValue}`);
  }
  return fields.join(" ");
}

function decodePdfTextBytes(bytes) {
  if (!Buffer.isBuffer(bytes) || !bytes.length) return "";
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let value = "";
    for (let index = 2; index + 1 < bytes.length; index += 2) value += String.fromCharCode((bytes[index] << 8) | bytes[index + 1]);
    return printableSignalText(value);
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    let value = "";
    for (let index = 2; index + 1 < bytes.length; index += 2) value += String.fromCharCode(bytes[index] | (bytes[index + 1] << 8));
    return printableSignalText(value);
  }
  if (bytes.length >= 4 && bytes.length % 2 === 0) {
    let zeroHigh = 0;
    for (let index = 0; index < bytes.length; index += 2) if (bytes[index] === 0) zeroHigh += 1;
    if (zeroHigh >= Math.max(2, Math.floor(bytes.length / 4))) {
      let value = "";
      for (let index = 0; index + 1 < bytes.length; index += 2) value += String.fromCharCode((bytes[index] << 8) | bytes[index + 1]);
      return printableSignalText(value);
    }
  }
  return printableSignalText(bytes.toString("latin1"));
}

function parsePdfLiteralString(text, startIndex) {
  const bytes = [];
  let depth = 1;
  let index = startIndex + 1;
  while (index < text.length && depth > 0) {
    const code = text.charCodeAt(index) & 0xff;
    if (code === 0x5c) {
      index += 1;
      if (index >= text.length) break;
      const escaped = text[index];
      const escapedCode = text.charCodeAt(index) & 0xff;
      if (escaped === "n") bytes.push(0x0a);
      else if (escaped === "r") bytes.push(0x0d);
      else if (escaped === "t") bytes.push(0x09);
      else if (escaped === "b") bytes.push(0x08);
      else if (escaped === "f") bytes.push(0x0c);
      else if (escaped === "(" || escaped === ")" || escaped === "\\") bytes.push(escapedCode);
      else if (escaped === "\r" || escaped === "\n") {
        if (escaped === "\r" && text[index + 1] === "\n") index += 1;
      } else if (/[0-7]/.test(escaped)) {
        let octal = escaped;
        let consumed = 0;
        while (consumed < 2 && /[0-7]/.test(text[index + 1] || "")) {
          index += 1;
          consumed += 1;
          octal += text[index];
        }
        bytes.push(parseInt(octal, 8) & 0xff);
      } else {
        bytes.push(escapedCode);
      }
      index += 1;
      continue;
    }
    if (code === 0x28) {
      depth += 1;
      bytes.push(code);
      index += 1;
      continue;
    }
    if (code === 0x29) {
      depth -= 1;
      index += 1;
      if (depth === 0) break;
      bytes.push(code);
      continue;
    }
    bytes.push(code);
    index += 1;
  }
  return { value: decodePdfTextBytes(Buffer.from(bytes)), nextIndex: index };
}

function parsePdfHexString(text, startIndex) {
  let index = startIndex + 1;
  let hex = "";
  while (index < text.length && text[index] !== ">") {
    if (/[0-9A-Fa-f]/.test(text[index])) hex += text[index];
    index += 1;
  }
  if (hex.length % 2) hex += "0";
  const value = hex ? decodePdfTextBytes(Buffer.from(hex, "hex")) : "";
  return { value, nextIndex: Math.min(text.length, index + 1) };
}

function extractPdfTextOperatorSignals(value) {
  const text = String(value || "");
  const parts = [];
  const textObjectPattern = /\bBT\b([\s\S]*?)\bET\b/g;
  let objectMatch;
  while ((objectMatch = textObjectPattern.exec(text)) && parts.length < 600) {
    const segment = objectMatch[1];
    let index = 0;
    while (index < segment.length && parts.length < 600) {
      if (segment[index] === "(") {
        const parsed = parsePdfLiteralString(segment, index);
        if (parsed.value) parts.push(parsed.value);
        index = Math.max(index + 1, parsed.nextIndex);
        continue;
      }
      if (segment[index] === "<" && segment[index + 1] !== "<") {
        const parsed = parsePdfHexString(segment, index);
        if (parsed.value) parts.push(parsed.value);
        index = Math.max(index + 1, parsed.nextIndex);
        continue;
      }
      index += 1;
    }
  }
  return printableSignalText(parts.join(" "));
}

function extractPdfVerificationSignals(buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) return "";
  const priorityParts = [];
  const genericParts = [];
  const raw = buffer.toString("latin1");
  const rawFields = extractPdfAcroFormSignalsFromText(raw);
  if (rawFields) priorityParts.push(rawFields);
  const rawPrintable = printableSignalText(raw);
  if (rawPrintable) genericParts.push(rawPrintable.slice(0, 14000));
  const streamPattern = /stream(?:\r\n|\n|\r)([\s\S]*?)(?:\r\n|\n|\r)endstream/g;
  let match;
  let count = 0;
  let totalInflated = 0;
  while ((match = streamPattern.exec(raw)) && count < 60 && totalInflated < 2 * 1024 * 1024) {
    count += 1;
    const prefix = raw.slice(Math.max(0, match.index - 700), match.index);
    if (/\/Subtype\s*\/Image\b/.test(prefix)) continue;
    let content = Buffer.from(match[1], "latin1");
    try {
      if (/\/FlateDecode\b/.test(prefix)) content = zlib.inflateSync(content, { maxOutputLength: 1024 * 1024 });
    } catch {
      continue;
    }
    totalInflated += content.length;
    const latin = content.toString("latin1");
    const fields = extractPdfAcroFormSignalsFromText(latin);
    if (fields) priorityParts.push(fields);
    const textOperators = extractPdfTextOperatorSignals(latin);
    if (textOperators) priorityParts.push(textOperators);
    const text = printableSignalText(latin);
    if (text) genericParts.push(text.slice(0, 10000));
  }
  return [...priorityParts, ...genericParts].join(" ").slice(0, MAX_VERIFICATION_SIGNAL_CHARS);
}

function normalizeCandidateUrl(raw) {
  let value = decodeHtmlEntities(String(raw || "")).trim().replace(/[\])}>.,;]+$/g, "");
  if (!value) return null;
  if (!/^https:\/\//i.test(value)) value = `https://${value}`;
  return safeHttpsUrl(value);
}

function extractVerificationUrls(signalText) {
  const text = String(signalText || "");
  const patterns = [
    /https:\/\/[A-Za-z0-9.-]+\/[A-Za-z0-9_~:/?#[\]@!$&'()*+,;=%.-]*/gi,
    /(?:www\.)?shacpr\.org\.sa\/[A-Za-z0-9_~:/?#[\]@!$&'()*+,;=%.-]*/gi,
    /(?:www\.)?ecards\.heart\.org\/[A-Za-z0-9_~:/?#[\]@!$&'()*+,;=%.-]*/gi,
    /(?:www\.)?heart\.org\/[A-Za-z0-9_~:/?#[\]@!$&'()*+,;=%.-]*/gi,
  ];
  const results = [];
  const seen = new Set();
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const parsed = normalizeCandidateUrl(match[0]);
      if (!parsed || seen.has(parsed.href)) continue;
      seen.add(parsed.href);
      results.push(parsed);
      if (results.length >= 20) return results;
    }
  }
  return results;
}

function normalizePersonTokens(value) {
  return Array.from(new Set(String(value || "")
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .replace(/\u0640/g, "")
    .toUpperCase()
    .replace(/[^\p{L}\p{N} ]+/gu, " ")
    .split(/\s+/)
    .filter((token) => Array.from(token).length >= 2)));
}

function comparePersonName(expected, official) {
  const a = normalizePersonTokens(expected);
  const b = normalizePersonTokens(official);
  if (a.length < 2 || b.length < 2) return null;
  const bSet = new Set(b);
  const intersection = a.filter((token) => bSet.has(token)).length;
  return intersection / Math.min(a.length, b.length) >= 0.75;
}

function parseShaDate(value) {
  const raw = cleanText(value, 60);
  const match = raw.match(/^(\d{1,2})[-\s]([A-Za-z]{3,9})[-\s](\d{4})$/);
  if (!match) return "";
  const months = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12" };
  const month = months[match[2].slice(0, 3).toLowerCase()];
  if (!month) return "";
  const iso = `${match[3]}-${month}-${String(match[1]).padStart(2, "0")}`;
  return strictIsoDateKey(iso);
}

function htmlToCompactText(html) {
  return decodeHtmlEntities(String(html || ""))
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function shaCredentialStatusDisposition(value) {
  const normalized = cleanText(value, 80).toLowerCase();
  if (!normalized) return "missing";
  if (normalized === "active") return "acceptable";
  if (normalized === "revoked") return "revoked";
  return "review";
}

function parseSaudiHeartVerificationHtml(html) {
  const text = htmlToCompactText(html).slice(0, MAX_VERIFIER_RESPONSE_CHARS);
  const empty = (status) => ({ status, holderName: "", courseName: "", validFrom: "", expiryDate: "", credentialStatus: "" });
  if (/captcha|recaptcha|verify\s+you\s+are\s+human|challenge-platform|cloudflare/i.test(text)) return empty("captcha_required");
  if (/no\s+(?:matching\s+)?(?:e\s*)?certificate\s+(?:was\s+|is\s+)?found|no\s+certificate\s+records?\s+found|certificate\s+not\s+found/i.test(text)) return empty("not_found");
  if (/Invalid\s+eCertificate\s+ID/i.test(text) || /Invalid\s+Certificate/i.test(text)) return empty("invalid");

  const holder = text.match(/Certificate\s+Holder\s+Name:\s*(.*?)\s+Course\s+Name:/i)?.[1] || "";
  const course = text.match(/Course\s+Name:\s*(.*?)\s+Certificate\s+Valid\s+From:/i)?.[1] || "";
  const validFromRaw = text.match(/Certificate\s+Valid\s+From:\s*(.*?)\s+Certificate\s+Expiry\s+Date:/i)?.[1] || "";
  const expiryRaw = text.match(/Certificate\s+Expiry\s+Date:\s*(.*?)(?=\s+Certificate\s+Status:|\s+About\s+Us|\s+Popular\s+Courses|\s+Search\s+E-Certificate|$)/i)?.[1] || "";
  const credentialStatus = cleanText(text.match(/Certificate\s+Status:\s*(.*?)(?=\s+About\s+Us|\s+Popular\s+Courses|\s+Search\s+E-Certificate|$)/i)?.[1], 80);
  const statusDisposition = shaCredentialStatusDisposition(credentialStatus);
  const parsed = {
    holderName: cleanText(holder, 180),
    courseName: cleanText(course, 140),
    validFrom: parseShaDate(validFromRaw),
    expiryDate: parseShaDate(expiryRaw),
    credentialStatus,
  };
  if (statusDisposition === "revoked") return { ...parsed, status: "revoked" };
  if (!parsed.holderName || !parsed.courseName || !parsed.validFrom || !parsed.expiryDate) return { ...parsed, status: "inconclusive" };
  return { ...parsed, status: "found" };
}

const LIFE_SUPPORT_COURSE_PATTERNS = Object.freeze({
  BLS: [
    /\bBLS\b(?:\s+(?:Provider|Certificate|Course)){1,2}\b/i,
    /\bBasic\s+Life\s+Support(?:\s*\([^)]{0,80}\))?(?:\s+(?:Program|Course))?\b/i,
  ],
  ACLS: [
    /\bACLS\b(?:\s+(?:Provider|Certificate|Course)){1,2}\b/i,
    /\bAdvanced\s+(?:Cardiovascular|Cardiac)\s+Life\s+Support\b/i,
  ],
  PALS: [
    /\bPALS\b(?:\s+(?:Provider|Certificate|Course)){1,2}\b/i,
    /\bPediatric\s+Advanced\s+Life\s+Support\b/i,
  ],
  NRP: [
    /\bNRP\b(?:\s+(?:Provider|Certificate|Course)){1,2}\b/i,
    /\bNeonatal\s+Resuscitation(?:\s+Program)?\b/i,
  ],
});

function lifeSupportCourseFamily(value) {
  const text = cleanText(value, MAX_VERIFICATION_SIGNAL_CHARS);
  const matches = Object.entries(LIFE_SUPPORT_COURSE_PATTERNS)
    .filter(([, patterns]) => patterns.some((pattern) => pattern.test(text)))
    .map(([family]) => family);
  return matches.length === 1 ? matches[0] : "";
}

function expectedCourseMatches(key, courseName) {
  const expected = cleanText(SHA_EXPECTED_COURSE[key], 20).toUpperCase();
  const actual = lifeSupportCourseFamily(courseName);
  if (!expected || !actual) return null;
  return actual === expected;
}

function courseValuesMatch(left, right) {
  const a = lifeSupportCourseFamily(left);
  const b = lifeSupportCourseFamily(right);
  if (!a || !b) return null;
  return a === b;
}

function trustedShaResultUrl(raw) {
  const parsed = safeHttpsUrl(raw);
  if (!parsed || !SHA_OFFICIAL_HOSTS.has(parsed.host)) return null;
  const url = new URL(parsed.href);
  if (!/^\/Certificates\/VerifyCertificate$/i.test(url.pathname)) return null;
  if (!cleanText(url.searchParams.get("param"), 600)) return null;
  return parsed;
}

function trustedShaFormAction(raw) {
  const parsed = safeHttpsUrl(raw);
  if (!parsed || !SHA_OFFICIAL_HOSTS.has(parsed.host)) return null;
  const url = new URL(parsed.href);
  return /^\/Certificates\/VerifyECertificate\/?$/i.test(url.pathname) && !url.search && !url.hash ? parsed : null;
}

function trustedShaIdResultUrl(raw, expectedId = "") {
  const parsed = safeHttpsUrl(raw);
  if (!parsed || !SHA_OFFICIAL_HOSTS.has(parsed.host)) return null;
  const url = new URL(parsed.href);
  if (url.search || url.hash) return null;
  const match = url.pathname.match(/^\/Certificates\/VerifyECertificate\/([A-Za-z0-9-]{6,40})\/?$/i);
  if (!match) return null;
  const actualId = cleanText(match[1], 80);
  const requiredId = cleanText(expectedId, 80);
  if (requiredId && actualId.toUpperCase() !== requiredId.toUpperCase()) return null;
  return parsed;
}

async function fetchTrustedShaHtml(rawUrl) {
  let current = trustedShaResultUrl(rawUrl);
  if (!current) throw new Error("untrusted_sha_verification_url");
  for (let hop = 0; hop < 3; hop += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    let response;
    try {
      response = await fetch(current.href, { method: "GET", redirect: "manual", signal: controller.signal, headers: { accept: "text/html,application/xhtml+xml", "user-agent": "DutySync-Personnel-Verification/1.0" } });
    } finally {
      clearTimeout(timer);
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) throw new Error("sha_redirect_without_location");
      const next = new URL(location, current.href);
      current = trustedShaResultUrl(next.href);
      if (!current) throw new Error("sha_redirect_untrusted");
      continue;
    }
    if (response.status === 429) throw new Error("sha_rate_limited");
    if (!response.ok) throw new Error(`sha_http_${response.status}`);
    const contentLength = Number(response.headers.get("content-length") || 0);
    if (contentLength > 1024 * 1024) throw new Error("sha_response_too_large");
    return (await response.text()).slice(0, MAX_VERIFIER_RESPONSE_CHARS);
  }
  throw new Error("sha_redirect_limit");
}

function normalizeBarcodeValues(values) {
  return Array.from(new Set((Array.isArray(values) ? values : [])
    .map((value) => cleanText(value, 1500))
    .filter(Boolean)))
    .slice(0, 8);
}

function compactDigits(value, minLength, maxLength) {
  const digits = String(value || "").replace(/\D/g, "");
  return digits.length >= minLength && digits.length <= maxLength ? digits : "";
}

const AHA_ROUTE_TOKENS = new Set([
  "student", "myecards", "employer", "verify", "verification", "ecard", "ecards",
  "rqiverify", "certificate", "certificates", "international", "openecard", "api", "relay",
]);

function plausibleAhaCode(value) {
  const cleaned = cleanText(value, 80).replace(/\s+/g, "");
  if (!/^[A-Za-z0-9-]{6,40}$/.test(cleaned)) return "";
  if (!/\d/.test(cleaned)) return "";
  if (AHA_ROUTE_TOKENS.has(cleaned.toLowerCase())) return "";
  return cleaned;
}

function extractUniqueAhaNumericCode(text) {
  const signal = String(text || "");
  const matches = [];
  const labeled = /\becard\s*(?:code|id)?\s*[:#]?\s*((?:\d[\s-]*){6,40})(?!\d)/gi;
  let match;
  while ((match = labeled.exec(signal))) {
    const value = compactDigits(match[1], 6, 40);
    if (value) matches.push(value);
  }
  const unique = Array.from(new Set(matches));
  return unique.length === 1 ? unique[0] : "";
}

function extractLookupValue(text, provider) {
  const signal = String(text || "");
  if (provider === "sha") {
    const patterns = [
      /\be\s*certificate\s*(?:id|number|no\.?)\s*[:#]?\s*([A-Za-z0-9-]{6,40})\b/i,
      /\becertificate\s*(?:id|number|no\.?)\s*[:#]?\s*([A-Za-z0-9-]{6,40})\b/i,
    ];
    for (const pattern of patterns) {
      const value = cleanText(signal.match(pattern)?.[1], 80);
      if (value) return value;
    }
    const spaced = signal.match(/\be\s*certificate\s*(?:id|number|no\.?)\s*[:#]?\s*((?:\d[\s-]*){8,18})/i)
      || signal.match(/\becertificate\s*(?:id|number|no\.?)\s*[:#]?\s*((?:\d[\s-]*){8,18})/i);
    return compactDigits(spaced?.[1], 8, 18);
  }
  if (provider === "aha") {
    const patterns = [
      /\becard\s*(?:code|id)?\s*[:#]?\s*([A-Za-z0-9-]{6,40})\b/i,
      /\b(?:card|certificate)\s*(?:code|id)\s*[:#]?\s*([A-Za-z0-9-]{6,40})\b/i,
    ];
    for (const pattern of patterns) {
      const value = plausibleAhaCode(signal.match(pattern)?.[1]);
      if (value) return value;
    }
    const spaced = signal.match(/\becard\s*(?:code|id)?\s*[:#]?\s*((?:\d[\s-]*){6,40})(?!\d)/i)
      || signal.match(/\b(?:card|certificate)\s*(?:code|id)\s*[:#]?\s*((?:\d[\s-]*){6,40})(?!\d)/i);
    return compactDigits(spaced?.[1], 6, 40);
  }
  if (provider === "scfhs") {
    const patterns = [
      /\bscfhs\s+(?:registration\s+)?(?:no\.?|number|id)\s*[:#]?\s*([A-Za-z0-9-]{4,30})\b/i,
      /\bregistration\s+(?:no\.?|number|id)\s*[:#]?\s*([A-Za-z0-9-]{4,30})\b/i,
      /\bfile\s+(?:no\.?|number|id)\s*[:#]?\s*([A-Za-z0-9-]{4,30})\b/i,
    ];
    for (const pattern of patterns) {
      const value = cleanText(signal.match(pattern)?.[1], 80);
      if (value) return value;
    }
    return "";
  }
  return "";
}

function lastDayOfMonth(year, month) {
  return String(new Date(Date.UTC(year, month, 0)).getUTCDate()).padStart(2, "0");
}

function parseDocumentDate(value) {
  const raw = cleanText(value, 80).replace(/[,]/g, " ").replace(/\s+/g, " ").trim();
  if (!raw) return { date: "", precision: "" };
  let match = raw.match(/^(\d{4})[-/]([01]?\d)[-/]([0-3]?\d)$/);
  if (match) return { date: `${match[1]}-${String(match[2]).padStart(2, "0")}-${String(match[3]).padStart(2, "0")}`, precision: "day" };
  match = raw.match(/^([0-3]?\d)[-/]([01]?\d)[-/](\d{4})$/);
  if (match) return { date: `${match[3]}-${String(match[2]).padStart(2, "0")}-${String(match[1]).padStart(2, "0")}`, precision: "day" };
  const months = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12" };
  match = raw.match(/^([0-3]?\d)[-\s]([A-Za-z]{3,9})[-\s](\d{4})$/);
  if (match) {
    const month = months[match[2].slice(0, 3).toLowerCase()];
    if (month) return { date: `${match[3]}-${month}-${String(match[1]).padStart(2, "0")}`, precision: "day" };
  }
  match = raw.match(/^([A-Za-z]{3,9})\s+([0-3]?\d)\s+(\d{4})$/);
  if (match) {
    const month = months[match[1].slice(0, 3).toLowerCase()];
    if (month) return { date: `${match[3]}-${month}-${String(match[2]).padStart(2, "0")}`, precision: "day" };
  }
  match = raw.match(/^([A-Za-z]{3,9})\s*(\d{4})$/);
  if (match) {
    const month = months[match[1].slice(0, 3).toLowerCase()];
    if (month) return { date: `${match[2]}-${month}-${lastDayOfMonth(Number(match[2]), Number(month))}`, precision: "month" };
  }
  match = raw.match(/^([01]?\d)[\s/-](\d{4})$/);
  if (match) {
    const monthNumber = Number(match[1]);
    if (monthNumber >= 1 && monthNumber <= 12) {
      const month = String(monthNumber).padStart(2, "0");
      return { date: `${match[2]}-${month}-${lastDayOfMonth(Number(match[2]), monthNumber)}`, precision: "month" };
    }
  }
  match = raw.match(/^(\d{4})[\s/-]([01]?\d)$/);
  if (match) {
    const monthNumber = Number(match[2]);
    if (monthNumber >= 1 && monthNumber <= 12) {
      const month = String(monthNumber).padStart(2, "0");
      return { date: `${match[1]}-${month}-${lastDayOfMonth(Number(match[1]), monthNumber)}`, precision: "month" };
    }
  }
  return { date: "", precision: "" };
}

function extractExpiryFromSignals(signalText) {
  const text = cleanText(signalText, MAX_VERIFICATION_SIGNAL_CHARS);
  const patterns = [
    /Certificate\s+Expiry\s+Date\s*[:#]?\s*([0-9A-Za-z/-]+(?:\s+[A-Za-z]+)?(?:\s+\d{4})?)/i,
    /\bExpired\s*[:#]?\s*([A-Za-z]{3,9}\s+[0-3]?\d\s+\d{4}|[0-3]?\d\s+[A-Za-z]{3,9}\s+\d{4}|\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{4})/i,
    /\bExpires?\s*[:#]?\s*([0-9A-Za-z/-]+(?:\s+[A-Za-z]+)?(?:\s+\d{4})?)/i,
    /\bExpiry\s*(?:Date)?\s*[:#]?\s*([0-9A-Za-z/-]+(?:\s+[A-Za-z]+)?(?:\s+\d{4})?)/i,
    /\bExpiration\s*(?:Date)?\s*[:#]?\s*([0-9A-Za-z/-]+(?:\s+[A-Za-z]+)?(?:\s+\d{4})?)/i,
    /\bValid\s+(?:Until|Through|To)\s*[:#]?\s*([0-9A-Za-z/-]+(?:\s+[A-Za-z]+)?(?:\s+\d{4})?)/i,
    /\bRenew\s+By\s*[:#]?\s*([A-Za-z]{3,9}\s+\d{4}|[01]?\d[\s/-]\d{4}|\d{4}[\s/-][01]?\d|[0-9A-Za-z/-]+)/i,
  ];
  for (const pattern of patterns) {
    const raw = cleanText(text.match(pattern)?.[1], 80);
    const parsed = parseDocumentDate(raw);
    if (parsed.date) return parsed;
  }
  return { date: "", precision: "" };
}

function holderNameIsBoilerplate(value) {
  const normalized = cleanText(value, 180).toLowerCase().replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
  if (!normalized) return false;
  return /^(?:the\s+)?holder(?:\s+of\s+this\s+card)?$/.test(normalized)
    || /^(?:the\s+)?student$/.test(normalized)
    || /^(?:the\s+)?participant$/.test(normalized)
    || /^certificate\s+holder$/.test(normalized);
}

function explicitHolderName(signalText) {
  const text = cleanText(signalText, MAX_VERIFICATION_SIGNAL_CHARS);
  const patterns = [
    /Certificate\s+Holder\s+Name\s*[:#]?\s*(.{2,140}?)(?=\s+Course\s+Name|\s+Certificate\s+Valid|$)/i,
    /\b([A-Z][A-Z .'-]{3,120})\s+Registration\s+ID\s*[:#]/,
    /Student\s+Name\s*[:#]?\s*([A-Za-z][A-Za-z .'-]{3,140})(?=\s+(?:Issue\s+Date|Renew\s+By|Training\s+Center|Instructor|eCard\s+Code)|$)/i,
    /(?:BLS|ACLS|PALS|NRP)\s+Provider(?:\s+Course)?(?:\s+American\s+Heart\s+Association)?\s+(.{2,140}?)\s+has\s+successfully\s+completed/i,
    /\bName\s*[:#]\s*([A-Za-z][A-Za-z .'-]{3,120})(?=\s+(?:Registration|SCFHS|License|Classification|Expiry|Expires|Issue|Valid)|$)/i,
  ];
  for (const pattern of patterns) {
    const value = cleanText(text.match(pattern)?.[1], 180);
    if (value && !holderNameIsBoilerplate(value)) return value;
  }
  return "";
}

function detectedCourseName(key, signalText) {
  const text = cleanText(signalText, MAX_VERIFICATION_SIGNAL_CHARS);
  if (HEART_REQUIREMENT_KEYS.has(key)) {
    const family = lifeSupportCourseFamily(text);
    return family ? `${family} Provider` : "";
  }
  const lower = text.toLowerCase();
  if (key === "scfhs_license" && OFFICIAL_KEYWORDS.scfhs_license.some((value) => lower.includes(value))) return "SCFHS Registration";
  return "";
}

function extractIssueDateFromSignals(signalText) {
  const match = String(signalText || "").match(/(?:issue\s*date|date\s*issued|issued(?:\s*on)?)\s*[:#-]?\s*(\d{1,2}\s*[A-Za-z]{3,9}\s*\d{4}|[A-Za-z]{3,9}\s*\d{1,2},?\s*\d{4}|\d{1,2}[/.-]\d{1,2}[/.-]\d{4}|\d{4}[/.-]\d{1,2}[/.-]\d{1,2})/i);
  return match ? parseDocumentDate(match[1]) : { date: "", precision: "" };
}

function trustedAhaBarcodeUrl(raw) {
  const parsed = safeHttpsUrl(raw);
  if (!parsed) return null;
  const nativeUrl = new URL(parsed.href);
  const host = parsed.host.toLowerCase();
  const path = nativeUrl.pathname.toLowerCase().replace(/\/+$/, "") || "/";
  if (host === "ecards.heart.org") {
    const allowed = [
      "/student/myecards",
      "/student/myecards/openecard",
      "/student/ecards",
      "/international",
      "/verify/status",
      "/api/relay/v1/ecard/getfullpdf",
      "/api/relay/v1/ecard/getwalletpdf",
    ];
    return allowed.includes(path) ? parsed : null;
  }
  if (host === "heart.org" || host === "www.heart.org") {
    return ["/rqiverify", "/cpr/mycards"].includes(path) ? parsed : null;
  }
  return null;
}

function extractAhaCodeFromTrustedUrl(raw) {
  const trusted = trustedAhaBarcodeUrl(raw);
  if (!trusted) return "";
  const url = new URL(trusted.href);
  const preferredKeys = ["ecardcode", "ecard_code", "code", "certificatecode", "certificate_code"];
  for (const key of preferredKeys) {
    const value = plausibleAhaCode(url.searchParams.get(key));
    if (value) return value;
  }
  const pathCandidates = url.pathname.split("/")
    .map((value) => plausibleAhaCode(decodeURIComponent(value)))
    .filter((value) => value && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value));
  const uniquePath = Array.from(new Set(pathCandidates));
  return uniquePath.length === 1 ? uniquePath[0] : "";
}

function extractAhaQrCardUid(raw) {
  const trusted = trustedAhaBarcodeUrl(raw);
  if (!trusted) return "";
  const url = new URL(trusted.href);
  for (const key of ["eCardGuid", "eCardUId", "cid"]) {
    const value = cleanText(url.searchParams.get(key), 120);
    if (value) return value;
  }
  return "";
}

function trustedAhaOfficialCardUrl(raw) {
  const parsed = safeHttpsUrl(raw);
  if (!parsed) return null;
  const url = new URL(parsed.href);
  const host = parsed.host.toLowerCase();
  const path = url.pathname.toLowerCase();
  if (host !== "ecards.heart.org") return null;

  if (path === "/student/myecards/openecard") {
    const guid = cleanText(url.searchParams.get("eCardGuid"), 80);
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(guid) ? parsed : null;
  }

  if (path === "/api/relay/v1/ecard/getfullpdf" || path === "/api/relay/v1/ecard/getwalletpdf") {
    const guid = cleanText(url.searchParams.get("eCardUId"), 80);
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(guid) ? parsed : null;
  }
  return null;
}

function trustedAhaEmployerActionUrl(raw) {
  const parsed = safeHttpsUrl(raw);
  if (!parsed || parsed.host !== AHA_ECARD_HOST) return null;
  const url = new URL(parsed.href);
  return /^\/student\/myecards\/?$/i.test(url.pathname) ? parsed : null;
}

async function fetchTrustedAhaOfficialCard(rawUrl) {
  let current = trustedAhaOfficialCardUrl(rawUrl);
  if (!current) throw new Error("untrusted_aha_card_url");
  for (let hop = 0; hop < 3; hop += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    let response;
    try {
      response = await fetch(current.href, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: { accept: "text/html,application/xhtml+xml,application/pdf", "user-agent": "DutySync-Personnel-Verification/1.1.6" },
      });
    } finally {
      clearTimeout(timer);
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) throw new Error("aha_redirect_without_location");
      const next = new URL(location, current.href);
      current = trustedAhaOfficialCardUrl(next.href);
      if (!current) throw new Error("aha_redirect_untrusted");
      continue;
    }
    if (response.status === 429) throw new Error("aha_rate_limited");
    if (!response.ok) throw new Error(`aha_http_${response.status}`);
    const contentLength = Number(response.headers.get("content-length") || 0);
    if (contentLength > 1024 * 1024) throw new Error("aha_response_too_large");
    const contentType = String(response.headers.get("content-type") || "").toLowerCase();
    if (contentType.includes("application/pdf")) {
      const body = Buffer.from(await response.arrayBuffer());
      if (body.length > 1024 * 1024) throw new Error("aha_response_too_large");
      return { signalText: extractPdfVerificationSignals(body), directUrl: current.href, contentType: "application/pdf" };
    }
    const html = (await response.text()).slice(0, MAX_VERIFIER_RESPONSE_CHARS);
    return { signalText: htmlToCompactText(html), directUrl: current.href, contentType: "text/html" };
  }
  throw new Error("aha_redirect_limit");
}



function buildCertificateFacts({ key, signalText, employeeName, barcodeValues }) {
  const expiry = extractExpiryFromSignals(signalText);
  const issue = extractIssueDateFromSignals(signalText);
  const holder = explicitHolderName(signalText);
  const course = detectedCourseName(key, signalText);
  const nameMatched = holder ? comparePersonName(employeeName, holder) : comparePersonName(employeeName, signalText);
  const courseMatched = HEART_REQUIREMENT_KEYS.has(key) ? expectedCourseMatches(key, course || signalText) : (course ? true : null);
  const bars = normalizeBarcodeValues(barcodeValues);
  const signalUrls = extractVerificationUrls(signalText);
  const trustedAhaQr = bars.map((value) => trustedAhaBarcodeUrl(value)).find(Boolean) || null;
  const trustedShaQr = bars.map((value) => trustedShaResultUrl(value)).find(Boolean) || null;
  const printedAhaUrl = signalUrls.map((value) => trustedAhaBarcodeUrl(value.href)).find(Boolean) || null;
  const printedShaUrl = signalUrls.map((value) => trustedShaResultUrl(value.href)).find(Boolean) || null;
  const qrUrls = bars.map((value) => ({ raw: value, parsed: safeHttpsUrl(value) })).filter((entry) => entry.parsed);
  const ahaBranding = /american\s+heart\s+association|\baha\b/i.test(String(signalText || ""));
  const shaBranding = /saudi\s+heart\s+association|shacpr\.org\.sa|ksa\s*cpr/i.test(String(signalText || ""));
  const suspiciousAhaQr = ahaBranding && qrUrls.some((entry) => !trustedAhaBarcodeUrl(entry.raw));
  const suspiciousShaQr = shaBranding && qrUrls.some((entry) => !trustedShaResultUrl(entry.raw));
  const suspiciousLink = suspiciousAhaQr || suspiciousShaQr;
  const suspiciousHosts = qrUrls
    .filter((entry) => (ahaBranding && !trustedAhaBarcodeUrl(entry.raw)) || (shaBranding && !trustedShaResultUrl(entry.raw)))
    .map((entry) => entry.parsed.host);
  return {
    holderName: holder || (nameMatched === true ? cleanText(employeeName, 180) : ""),
    courseName: course,
    issuerName: ahaBranding ? "American Heart Association" : (shaBranding ? "Saudi Heart Association" : ""),
    issueDate: issue.date,
    issuePrecision: issue.precision,
    expiryDate: expiry.date,
    expiryPrecision: expiry.precision,
    nameMatched,
    courseMatched,
    barcodeDetected: bars.length > 0,
    barcodeTrusted: bars.length ? (!!trustedAhaQr || !!trustedShaQr) && !suspiciousLink : null,
    barcodeValue: cleanText((trustedAhaQr || trustedShaQr)?.href || bars[0] || "", 1500),
    trustedAhaUrl: trustedAhaQr?.href || "",
    trustedShaUrl: trustedShaQr?.href || "",
    printedOfficialUrl: cleanText((printedAhaUrl || printedShaUrl)?.href || "", 1500),
    securityEvidence: {
      qrPresent: bars.length > 0,
      qrHostTrusted: bars.length ? (!!trustedAhaQr || !!trustedShaQr) && !suspiciousLink : null,
      suspiciousLink,
      qrNormalizedHosts: Array.from(new Set(qrUrls.map((entry) => entry.parsed.host))).slice(0, 8),
      suspiciousHosts: Array.from(new Set(suspiciousHosts)).slice(0, 8),
      qrPayloads: bars,
      redirectTrusted: null,
    },
  };
}

function buildVerificationCandidate({ key, signalText, legacyVerificationUrl, source, barcodeValues }) {
  if (!source || source.enabled === false) return null;
  const urls = extractVerificationUrls(signalText);
  for (const value of normalizeBarcodeValues(barcodeValues)) {
    const parsed = normalizeCandidateUrl(value);
    if (parsed) urls.unshift(parsed);
  }
  const legacy = legacyVerificationUrl?.href ? legacyVerificationUrl : null;
  if (legacy) urls.unshift(legacy);
  const shaDirect = urls.map((value) => trustedShaResultUrl(value.href)).find(Boolean) || null;
  const ahaBarcode = normalizeBarcodeValues(barcodeValues).map((value) => trustedAhaBarcodeUrl(value)).find(Boolean)
    || urls.map((value) => trustedAhaBarcodeUrl(value.href)).find(Boolean)
    || null;
  const lowerSignal = `${String(signalText || "")} ${normalizeBarcodeValues(barcodeValues).join(" ")}`.toLowerCase();
  if (!HEART_REQUIREMENT_KEYS.has(key)) return null;
  const ahaDetected = !!ahaBarcode || !!extractLookupValue(signalText, "aha") || /american\s+heart\s+association|ecards\.heart\.org|heart\.org\/rqiverify|\baha\b/i.test(lowerSignal);
  const shaId = extractLookupValue(signalText, "sha");
  const shaDetected = !!shaDirect || !!shaId || /saudi\s+heart\s+association|shacpr\.org\.sa|ksa\s*cpr|\bsha\s+(?:bls|acls|pals|nrp)/i.test(lowerSignal);
  const aapNrpDetected = key === "nrp_certificate" && /american\s+academy\s+of\s+pediatrics|\baap\b|neonatal\s+resuscitation\s+program/i.test(lowerSignal);
  if (aapNrpDetected && !shaDetected) {
    return { provider: "aap_nrp", providerName: "American Academy of Pediatrics / NRP", mode: "assisted", status: "official_unsupported", officialUrl: AAP_NRP_GUIDANCE_URL, directUrl: "", lookupLabel: "NRP eCard", lookupValue: "", alternatives: [] };
  }
  if (shaDirect || (shaDetected && !ahaDetected)) {
    const issueMatch = String(signalText || "").match(/(?:issue\s*date|date\s*issued|issued(?:\s*on)?)\s*[:#-]?\s*(\d{1,2}\s*[A-Za-z]{3,9}\s*\d{4}|[A-Za-z]{3,9}\s*\d{1,2},?\s*\d{4}|\d{1,2}[/.-]\d{1,2}[/.-]\d{4}|\d{4}[/.-]\d{1,2}[/.-]\d{1,2})/i);
    const issueDate = issueMatch ? parseDocumentDate(issueMatch[1]).date : "";
    const legacy = !!issueDate && issueDate < SHA_LEGACY_CUTOFF;
    return { provider: "sha", providerName: "Saudi Heart Association", mode: legacy ? "assisted" : ((shaDirect || shaId) ? "automatic" : "assisted"), status: legacy ? "official_unsupported" : ((shaDirect || shaId) ? "auto_pending" : "assisted"), officialUrl: legacy ? SHA_LEGACY_GUIDANCE_URL : SHA_HOME_URL, directUrl: legacy ? "" : (shaDirect?.href || ""), lookupLabel: "eCertificate ID", lookupValue: shaId, legacy, issueDate, alternatives: [{ provider: "aha", providerName: "American Heart Association", officialUrl: AHA_VERIFY_URL }] };
  }
  if (ahaDetected) {
    const printedLookupValue = extractLookupValue(signalText, "aha") || extractUniqueAhaNumericCode(signalText);
    const qrLookupValue = extractAhaCodeFromTrustedUrl(ahaBarcode?.href || "");
    const qrCardUid = extractAhaQrCardUid(ahaBarcode?.href || "");
    const ahaLookupValue = printedLookupValue || qrLookupValue;
    const officialCardUrl = trustedAhaOfficialCardUrl(ahaBarcode?.href || "");
    const isRqiCode = !!ahaLookupValue && /[A-Za-z]/.test(ahaLookupValue);
    return {
      provider: "aha",
      providerName: "American Heart Association",
      mode: officialCardUrl ? "automatic" : (ahaBarcode ? "preliminary_barcode" : "assisted"),
      status: officialCardUrl ? "auto_pending" : (ahaBarcode ? "preliminary_pending" : "assisted"),
      officialUrl: isRqiCode ? AHA_RQI_VERIFY_URL : AHA_VERIFY_URL,
      directUrl: officialCardUrl?.href || "",
      lookupLabel: "eCard Code",
      lookupValue: ahaLookupValue,
      printedLookupValue,
      qrLookupValue,
      qrCardUid,
      identifierConflict: !!printedLookupValue && !!qrLookupValue && printedLookupValue.toUpperCase() !== qrLookupValue.toUpperCase(),
      alternatives: [{ provider: "sha", providerName: "Saudi Heart Association", officialUrl: SHA_HOME_URL }],
    };
  }
  return { provider: "heart_unknown", providerName: "Heart certificate", mode: "assisted", status: "assisted", officialUrl: SHA_HOME_URL, directUrl: "", lookupLabel: "", lookupValue: "", alternatives: [{ provider: "aha", providerName: "American Heart Association", officialUrl: AHA_VERIFY_URL }] };
}

function htmlAttribute(tag, name) {
  const pattern = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
  const match = String(tag || "").match(pattern);
  return decodeHtmlEntities(match?.[1] ?? match?.[2] ?? match?.[3] ?? "");
}

function shaFormDescriptor(html) {
  const source = String(html || "");
  const forms = source.match(/<form\b[\s\S]*?<\/form>/gi) || [];
  for (const form of forms) {
    if (!/e\s*certificate/i.test(form) && !/Enter\s+eCertificate\s+ID/i.test(form)) continue;
    const openTag = form.match(/<form\b[^>]*>/i)?.[0] || "";
    const actionRaw = htmlAttribute(openTag, "action") || SHA_LOOKUP_URL;
    let actionUrl;
    try { actionUrl = new URL(actionRaw, SHA_HOME_URL); }
    catch { continue; }
    const trustedAction = trustedShaFormAction(actionUrl.href);
    if (!trustedAction) continue;

    const hidden = [];
    let certificateField = "";
    let submitField = null;
    const inputs = form.match(/<input\b[^>]*>/gi) || [];
    for (const tag of inputs) {
      const type = htmlAttribute(tag, "type").toLowerCase();
      const name = htmlAttribute(tag, "name");
      const value = htmlAttribute(tag, "value");
      const placeholder = htmlAttribute(tag, "placeholder");
      const id = htmlAttribute(tag, "id");
      const label = `${name} ${id} ${placeholder}`.toLowerCase();
      if (type === "hidden" && name) hidden.push([name, value]);
      if (!certificateField && type !== "hidden" && /certificate/.test(label) && /(id|number|no|certificate)/.test(label)) certificateField = name;
      if (!submitField && (type === "submit" || type === "button") && name) submitField = [name, value || "Verify"];
    }
    if (!certificateField) {
      const named = inputs.map((tag) => ({ name: htmlAttribute(tag, "name"), placeholder: htmlAttribute(tag, "placeholder") }))
        .find((entry) => entry.name && /e\s*certificate/i.test(entry.placeholder));
      certificateField = named?.name || "";
    }
    return {
      actionUrl: trustedAction.href,
      certificateField,
      hidden,
      submitField,
      discovered: true,
    };
  }
  return { actionUrl: SHA_LOOKUP_URL, certificateField: "", hidden: [], submitField: null, discovered: false };
}

function responseCookieHeader(headers) {
  const list = typeof headers?.getSetCookie === "function" ? headers.getSetCookie() : [];
  const raw = list.length ? list : [headers?.get?.("set-cookie") || ""];
  return raw
    .flatMap((value) => String(value || "").split(/,(?=\s*[^;,=\s]+=[^;,]+)/g))
    .map((value) => value.split(";", 1)[0].trim())
    .filter((value) => /^[^=;\s]+=[^;]+$/.test(value))
    .join("; ");
}

function extractShaDirectUrlFromHtml(html) {
  const urls = extractVerificationUrls(String(html || ""));
  return urls.map((value) => trustedShaResultUrl(value.href)).find(Boolean) || null;
}

async function fetchShaHomeContext() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const response = await fetch(SHA_HOME_URL, {
      method: "GET",
      redirect: "manual",
      signal: controller.signal,
      headers: { accept: "text/html,application/xhtml+xml", "user-agent": "DutySync-Personnel-Verification/1.2" },
    });
    if (response.status === 429) throw new Error("sha_rate_limited");
    if (!response.ok) throw new Error(`sha_home_http_${response.status}`);
    const html = (await response.text()).slice(0, MAX_VERIFIER_RESPONSE_CHARS);
    return { html, cookies: responseCookieHeader(response.headers), form: shaFormDescriptor(html) };
  } finally {
    clearTimeout(timer);
  }
}

async function postShaCertificateForm({ actionUrl, fieldName, hidden, submitField, cookies, id }) {
  const parsedAction = trustedShaFormAction(new URL(actionUrl || SHA_LOOKUP_URL, SHA_HOME_URL).href);
  if (!parsedAction) throw new Error("sha_lookup_untrusted_action");
  const body = new URLSearchParams();
  for (const [name, value] of Array.isArray(hidden) ? hidden : []) {
    if (cleanText(name, 180)) body.append(String(name), String(value || ""));
  }
  body.set(fieldName, id);
  if (submitField?.[0]) body.set(submitField[0], submitField[1] || "Verify");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const headers = {
      "content-type": "application/x-www-form-urlencoded;charset=UTF-8",
      accept: "text/html,application/xhtml+xml",
      origin: "https://shacpr.org.sa",
      referer: SHA_HOME_URL,
      "user-agent": "DutySync-Personnel-Verification/1.2",
    };
    if (cookies) headers.cookie = cookies;
    const response = await fetch(parsedAction.href, { method: "POST", redirect: "manual", signal: controller.signal, headers, body: body.toString() });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) throw new Error("sha_lookup_redirect_without_location");
      const next = new URL(location, parsedAction.href);
      const direct = trustedShaResultUrl(next.href);
      if (!direct) throw new Error("sha_lookup_redirect_untrusted");
      return { html: await fetchTrustedShaHtml(direct.href), directUrl: direct.href, lookupMode: "id" };
    }
    if (response.status === 429) throw new Error("sha_rate_limited");
    if (!response.ok) throw new Error(`sha_lookup_http_${response.status}`);
    const html = (await response.text()).slice(0, MAX_VERIFIER_RESPONSE_CHARS);
    const direct = extractShaDirectUrlFromHtml(html);
    if (direct) return { html: await fetchTrustedShaHtml(direct.href), directUrl: direct.href, lookupMode: "id" };
    return { html, directUrl: "", lookupMode: "id" };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchTrustedShaIdResult(eCertificateId) {
  const id = cleanText(eCertificateId, 80);
  if (!/^[A-Za-z0-9-]{6,40}$/.test(id)) throw new Error("invalid_sha_ecertificate_id");
  let current = trustedShaIdResultUrl(`${SHA_LOOKUP_URL}/${encodeURIComponent(id)}`, id);
  if (!current) throw new Error("sha_id_result_url_invalid");
  for (let hop = 0; hop < 3; hop += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    let response;
    try {
      response = await fetch(current.href, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: { accept: "text/html,application/xhtml+xml", "user-agent": "DutySync-Personnel-Verification/1.4" },
      });
    } finally {
      clearTimeout(timer);
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) throw new Error("sha_id_redirect_without_location");
      const next = new URL(location, current.href);
      const nextId = trustedShaIdResultUrl(next.href, id);
      if (nextId) {
        current = nextId;
        continue;
      }
      const direct = trustedShaResultUrl(next.href);
      if (!direct) throw new Error("sha_id_redirect_untrusted");
      return { html: await fetchTrustedShaHtml(direct.href), directUrl: direct.href, lookupMode: "id_redirect_qr" };
    }
    if (response.status === 429) throw new Error("sha_rate_limited");
    if (!response.ok) throw new Error(`sha_id_http_${response.status}`);
    const contentLength = Number(response.headers.get("content-length") || 0);
    if (contentLength > 1024 * 1024) throw new Error("sha_response_too_large");
    return { html: (await response.text()).slice(0, MAX_VERIFIER_RESPONSE_CHARS), directUrl: current.href, lookupMode: "id" };
  }
  throw new Error("sha_id_redirect_limit");
}

async function fetchTrustedShaById(eCertificateId) {
  const id = cleanText(eCertificateId, 80);
  if (!/^[A-Za-z0-9-]{6,40}$/.test(id)) throw new Error("invalid_sha_ecertificate_id");

  try {
    const direct = await fetchTrustedShaIdResult(id);
    const parsed = parseSaudiHeartVerificationHtml(direct.html);
    if (["invalid", "not_found", "revoked", "captcha_required"].includes(parsed.status)) return direct;
    if (parsed.status === "found" && shaCredentialStatusDisposition(parsed.credentialStatus) !== "missing") return direct;
  } catch (error) {
    const message = cleanText(error?.message || error?.code, 120).toLowerCase();
    if (!/sha_id_http_(?:404|405)/.test(message)) throw error;
  }

  const context = await fetchShaHomeContext();
  const discoveredField = cleanText(context.form?.certificateField, 180);
  const candidates = discoveredField
    ? [discoveredField]
    : ["eCertificateID", "eCertificateId", "ECertificateID", "certificateId"];
  let last = null;
  for (const fieldName of candidates) {
    const result = await postShaCertificateForm({
      actionUrl: context.form?.actionUrl || SHA_LOOKUP_URL,
      fieldName,
      hidden: context.form?.hidden || [],
      submitField: context.form?.submitField || null,
      cookies: context.cookies,
      id,
    });
    const parsed = parseSaudiHeartVerificationHtml(result.html);
    if (["found", "invalid", "not_found", "revoked", "captcha_required"].includes(parsed.status)) return result;
    last = result;
    if (discoveredField) return result;
  }
  return last || { html: "", directUrl: "", lookupMode: "id" };
}


function ahaFormDescriptor(html) {
  const source = String(html || "");
  const forms = source.match(/<form\b[\s\S]*?<\/form>/gi) || [];
  for (const form of forms) {
    if (!/employer/i.test(form) && !/verify\s+aha\s+ecards/i.test(form)) continue;
    const openTag = form.match(/<form\b[^>]*>/i)?.[0] || "";
    const actionRaw = htmlAttribute(openTag, "action") || AHA_VERIFY_URL;
    let actionUrl;
    try { actionUrl = new URL(actionRaw, AHA_VERIFY_URL); }
    catch { continue; }
    const trustedAction = trustedAhaEmployerActionUrl(actionUrl.href);
    if (!trustedAction) continue;
    const hidden = [];
    let codeField = "";
    let submitField = null;
    for (const tag of form.match(/<(?:input|textarea)\b[^>]*>/gi) || []) {
      const type = htmlAttribute(tag, "type").toLowerCase();
      const name = htmlAttribute(tag, "name");
      const value = htmlAttribute(tag, "value");
      const placeholder = htmlAttribute(tag, "placeholder");
      const id = htmlAttribute(tag, "id");
      const label = `${name} ${id} ${placeholder}`.toLowerCase();
      if (type === "hidden" && name) hidden.push([name, value]);
      if (!codeField && name && /ecard/.test(label) && /(code|ecard)/.test(label)) codeField = name;
      if (!submitField && (type === "submit" || type === "button") && name) submitField = [name, value || "Verify"];
    }
    if (codeField) return { actionUrl: trustedAction.href, codeField, hidden, submitField, discovered: true };
  }
  return { actionUrl: AHA_VERIFY_URL, codeField: "", hidden: [], submitField: null, discovered: false };
}

function ahaChallengeDetected(html) {
  const text = htmlToCompactText(html).toLowerCase();
  return /captcha|recaptcha|verify you are human|challenge-platform|cloudflare/.test(text);
}

function parseAhaEmployerVerificationHtml(html, requestedCode) {
  const source = String(html || "");
  if (ahaChallengeDetected(source)) return { status: "captcha_required" };
  const pageText = htmlToCompactText(source);
  if (/no\s+(?:matching\s+)?(?:aha\s+)?e?cards?\s+(?:were\s+|was\s+|are\s+|is\s+)?found|no\s+records?\s+found|unable\s+to\s+locate\s+(?:an?\s+)?e?card/i.test(pageText)) {
    return { status: "not_found" };
  }
  const normalizedCode = cleanText(requestedCode, 80).replace(/\s+/g, "").toUpperCase();
  const rows = source.match(/<tr\b[\s\S]*?<\/tr>/gi) || [];
  for (const row of rows) {
    const text = htmlToCompactText(row);
    const compact = text.replace(/\s+/g, "").toUpperCase();
    if (!normalizedCode || !compact.includes(normalizedCode)) continue;
    const cells = (row.match(/<t[dh]\b[\s\S]*?<\/t[dh]>/gi) || []).map((cell) => htmlToCompactText(cell));
    const lower = text.toLowerCase();
    if (/\binvalid\b/.test(lower)) return { status: "invalid", credentialStatus: "invalid", rowText: text };
    if (/\brevoked\b/.test(lower)) return { status: "revoked", credentialStatus: "revoked", rowText: text };
    const direct = extractVerificationUrls(row).map((entry) => trustedAhaOfficialCardUrl(entry.href)).find(Boolean) || null;
    const holderName = cleanText(cells.find((value) => value && value !== requestedCode && /^[A-Za-z][A-Za-z .,'-]{3,120}$/.test(value) && !/active|valid|claimed|emailed|invalid|revoked/i.test(value)) || "", 180);
    const courseName = cleanText(cells.find((value) => /\b(?:BLS|ACLS|PALS|NRP)\b|life support|resuscitation/i.test(value)) || "", 180);
    const expiry = cells.map((value) => parseDocumentDate(value)).find((value) => value.date) || { date: "", precision: "" };
    if (/\bactive\b|\bvalid\b|\bclaimed\b|\bemailed\b/.test(lower) || direct) {
      return { status: "found", credentialStatus: cleanText(cells.find((value) => /active|valid|claimed|emailed/i.test(value)) || "found", 40), holderName, courseName, expiryDate: expiry.date, expiryPrecision: expiry.precision, directUrl: direct?.href || "", rowText: text };
    }
    return { status: "inconclusive", credentialStatus: "", holderName, courseName, expiryDate: expiry.date, expiryPrecision: expiry.precision, directUrl: direct?.href || "", rowText: text };
  }
  return { status: "inconclusive" };
}

async function fetchAhaHomeContext() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const response = await fetch(AHA_VERIFY_URL, { method: "GET", redirect: "manual", signal: controller.signal, headers: { accept: "text/html,application/xhtml+xml", "user-agent": "DutySync-Personnel-Verification/1.3" } });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) throw new Error("aha_home_redirect_without_location");
      const next = safeHttpsUrl(new URL(location, AHA_VERIFY_URL).href);
      if (!next || next.host !== "ecards.heart.org") throw new Error("aha_home_redirect_untrusted");
      throw new Error("aha_home_redirect_unsupported");
    }
    if (response.status === 429) throw new Error("aha_rate_limited");
    if (!response.ok) throw new Error(`aha_home_http_${response.status}`);
    const html = (await response.text()).slice(0, MAX_VERIFIER_RESPONSE_CHARS);
    return { html, cookies: responseCookieHeader(response.headers), form: ahaFormDescriptor(html) };
  } finally { clearTimeout(timer); }
}

async function fetchTrustedAhaByCode(eCardCode) {
  const code = cleanText(eCardCode, 80).replace(/\s+/g, "");
  if (!plausibleAhaCode(code) || /[A-Za-z]/.test(code)) return { status: "unsupported" };
  const context = await fetchAhaHomeContext();
  if (ahaChallengeDetected(context.html)) return { status: "captcha_required" };
  const fieldName = cleanText(context.form?.codeField, 180);
  if (!context.form?.discovered || !fieldName) return { status: "unsupported" };
  const action = trustedAhaEmployerActionUrl(context.form.actionUrl);
  if (!action) throw new Error("aha_lookup_untrusted_action");
  const body = new URLSearchParams();
  for (const [name, value] of context.form.hidden || []) if (cleanText(name, 180)) body.append(String(name), String(value || ""));
  body.set(fieldName, code);
  if (context.form.submitField?.[0]) body.set(context.form.submitField[0], context.form.submitField[1] || "Verify");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const headers = { "content-type": "application/x-www-form-urlencoded;charset=UTF-8", accept: "text/html,application/xhtml+xml", origin: "https://ecards.heart.org", referer: AHA_VERIFY_URL, "user-agent": "DutySync-Personnel-Verification/1.3" };
    if (context.cookies) headers.cookie = context.cookies;
    const response = await fetch(action.href, { method: "POST", redirect: "manual", signal: controller.signal, headers, body: body.toString() });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) throw new Error("aha_lookup_redirect_without_location");
      const next = safeHttpsUrl(new URL(location, action.href).href);
      if (!next || next.host !== "ecards.heart.org") throw new Error("aha_lookup_redirect_untrusted");
      const fetched = await fetchTrustedAhaOfficialCard(next.href).catch(() => null);
      if (fetched) return { ...parseAhaEmployerVerificationHtml(fetched.signalText, code), directUrl: fetched.directUrl };
      return { status: "inconclusive" };
    }
    if (response.status === 429) throw new Error("aha_rate_limited");
    if (!response.ok) throw new Error(`aha_lookup_http_${response.status}`);
    const html = (await response.text()).slice(0, MAX_VERIFIER_RESPONSE_CHARS);
    return parseAhaEmployerVerificationHtml(html, code);
  } finally { clearTimeout(timer); }
}

function officialFailureFromError(error) {
  const message = cleanText(error?.message || error?.code || "verification_unavailable", 120).toLowerCase();
  if (error?.name === "AbortError" || /timeout|timed\s*out|deadline/.test(message)) {
    return { status: "official_timeout", officialStatus: "timeout", errorCode: "timeout" };
  }
  if (/rate[_\s-]?limited|http_429|too\s+many\s+requests/.test(message)) {
    return { status: "official_rate_limited", officialStatus: "rate_limited", errorCode: "rate_limited" };
  }
  if (/captcha|challenge/.test(message)) {
    return { status: "official_captcha_required", officialStatus: "captcha_required", errorCode: "captcha_required" };
  }
  return { status: "source_unavailable", officialStatus: "source_unavailable", errorCode: message || "verification_unavailable" };
}

function expiryValuesMatch(documentDate, documentPrecision, officialDate, officialPrecision) {
  const left = cleanText(documentDate, 20);
  const right = cleanText(officialDate, 20);
  if (!left || !right) return null;
  if (documentPrecision === "month" || officialPrecision === "month") return left.slice(0, 7) === right.slice(0, 7);
  if (documentPrecision === "year" || officialPrecision === "year") return left.slice(0, 4) === right.slice(0, 4);
  return left === right;
}

function reconcileDocumentAndOfficial(documentEvidence, officialEvidence) {
  const documentHolderMatched = documentEvidence?.holder && officialEvidence?.holderName
    ? comparePersonName(documentEvidence.holder, officialEvidence.holderName)
    : null;
  const documentCredentialMatched = documentEvidence?.credential && officialEvidence?.courseName
    ? courseValuesMatch(documentEvidence.credential, officialEvidence.courseName)
    : null;
  const documentIssueDateMatched = documentEvidence?.issueDate && officialEvidence?.validFrom
    ? expiryValuesMatch(documentEvidence.issueDate, documentEvidence.issuePrecision || "day", officialEvidence.validFrom, "day")
    : null;
  const documentExpiryMatched = documentEvidence?.expiry && officialEvidence?.expiryDate
    ? expiryValuesMatch(documentEvidence.expiry, documentEvidence.expiryPrecision || "day", officialEvidence.expiryDate, "day")
    : null;
  const conflict = [documentHolderMatched, documentCredentialMatched, documentIssueDateMatched, documentExpiryMatched].some((value) => value === false);
  return { documentHolderMatched, documentCredentialMatched, documentIssueDateMatched, documentExpiryMatched, conflict };
}

async function resolveSubmissionVerification({ key, buffer, ocrText, barcodeValues, legacyVerificationUrl, source, employeeName, documentExpiryDate, detectedFamily = "", previewPages = [], maxPages = 5, rasterProvider = renderPersonnelPdfPreviewPages, qrDecoder = decodeSubmissionQrValues }) {
  let qrValues = [];
  let qrDecodeError = "";
  try {
    qrValues = await qrDecoder({ buffer, detectedFamily, previewPages, rasterProvider, maxPages });
  } catch (error) {
    qrDecodeError = cleanText(error?.code || error?.message || "qr_decode_unavailable", 100);
  }
  const bars = normalizeBarcodeValues([...(Array.isArray(barcodeValues) ? barcodeValues : []), ...qrValues]);
  const documentSignalText = `${cleanText(ocrText, MAX_OCR_CHARS)} ${extractPdfVerificationSignals(buffer)}`.slice(0, MAX_VERIFICATION_SIGNAL_CHARS);
  const facts = buildCertificateFacts({ key, signalText: documentSignalText, employeeName, barcodeValues: bars });
  if (qrDecodeError && facts.securityEvidence) facts.securityEvidence.qrDecodeError = qrDecodeError;
  const candidate = buildVerificationCandidate({ key, signalText: documentSignalText, legacyVerificationUrl, source, barcodeValues: bars });
  const printedIdentifier = candidate?.provider === "aha"
    ? (candidate.printedLookupValue || extractLookupValue(documentSignalText, "aha") || extractUniqueAhaNumericCode(documentSignalText))
    : (candidate?.provider === "sha" ? extractLookupValue(documentSignalText, "sha") : "");
  const documentEvidence = {
    holder: facts.holderName || "",
    credential: facts.courseName || "",
    issuer: facts.issuerName || candidate?.providerName || "",
    issueDate: facts.issueDate || "",
    issuePrecision: facts.issuePrecision || "",
    expiry: facts.expiryDate || "",
    expiryPrecision: facts.expiryPrecision || "",
    printedIdentifier,
    qrIdentifier: candidate?.qrLookupValue || "",
    qrCardUid: candidate?.qrCardUid || "",
  };
  if (!candidate) return { ...facts, provider: "", providerName: "", status: facts.securityEvidence?.suspiciousLink ? "suspicious_verification_link" : "needs_review", summary: facts.securityEvidence?.suspiciousLink ? "The verification link in the submitted certificate could not be trusted." : "Document details were read, but no official verification source was recognized.", expirySource: facts.expiryDate ? "document" : "", documentEvidence, officialEvidence: { attempted: false, status: "not_performed" } };
  const result = {
    ...candidate,
    ...facts,
    checkedAt: null,
    validFrom: "",
    expiryMatched: null,
    identifierConflict: candidate.identifierConflict === true,
    errorCode: "",
    summary: "",
    expirySource: facts.expiryDate ? "document" : "",
    documentEvidence,
    officialEvidence: { attempted: false, source: candidate.provider, status: "not_performed", credentialStatus: "", returnedHolder: "", returnedCredential: "", returnedIssueDate: "", returnedExpiry: "", identifierType: candidate.lookupLabel || "", identifierValue: candidate.lookupValue || "" },
  };

  if (candidate.provider === "sha" && candidate.legacy) {
    result.status = facts.securityEvidence?.suspiciousLink ? "suspicious_verification_link" : "official_unsupported";
    result.officialEvidence.status = "unsupported";
    result.summary = facts.securityEvidence?.suspiciousLink ? "The verification link in the submitted certificate could not be trusted." : "This legacy Saudi Heart Association certificate requires reviewer confirmation through the official legacy service.";
    return result;
  }

  if (candidate.provider === "aap_nrp") {
    result.status = facts.securityEvidence?.suspiciousLink ? "suspicious_verification_link" : "official_unsupported";
    result.officialEvidence.status = "unsupported";
    result.summary = facts.securityEvidence?.suspiciousLink ? "The verification link in the submitted certificate could not be trusted." : "NRP verification requires reviewer confirmation through the issuing organization's official system.";
    return result;
  }

  if (candidate.provider === "sha" && (candidate.directUrl || candidate.lookupValue)) {
    try {
      const fetched = candidate.lookupValue
        ? await fetchTrustedShaById(candidate.lookupValue)
        : { html: await fetchTrustedShaHtml(candidate.directUrl), directUrl: candidate.directUrl, lookupMode: "qr" };
      const parsed = parseSaudiHeartVerificationHtml(fetched.html);
      const credentialStatusDisposition = shaCredentialStatusDisposition(parsed.credentialStatus);
      result.checkedAt = new Date().toISOString();
      result.officialEvidence.attempted = true;
      result.officialEvidence.status = parsed.status === "invalid" ? "invalid" : parsed.status;
      result.officialEvidence.credentialStatus = parsed.credentialStatus || "";
      result.officialCredentialStatusAcceptable = credentialStatusDisposition === "acceptable";
      if (fetched.directUrl) result.directUrl = fetched.directUrl;
      if (["invalid", "not_found", "revoked"].includes(parsed.status)) {
        result.status = parsed.status === "not_found" ? "official_not_found" : (parsed.status === "revoked" ? "official_revoked" : "official_invalid");
        result.nameMatched = null;
        result.courseMatched = null;
        result.expiryMatched = null;
        result.summary = parsed.status === "revoked" ? "The issuing organization reports that this credential is no longer valid." : "This certificate could not be confirmed by the issuing organization.";
        return result;
      }
      if (parsed.status === "captcha_required") {
        result.status = "official_captcha_required";
        result.summary = "The official verification requires manual confirmation.";
        return result;
      }
      if (parsed.holderName) result.holderName = parsed.holderName;
      if (parsed.courseName) result.courseName = parsed.courseName;
      result.validFrom = parsed.validFrom || "";
      if (parsed.expiryDate) { result.expiryDate = parsed.expiryDate; result.expiryPrecision = "day"; result.expirySource = "official_sha"; }
      result.officialEvidence.returnedHolder = parsed.holderName || "";
      result.officialEvidence.returnedCredential = parsed.courseName || "";
      result.officialEvidence.returnedIssueDate = parsed.validFrom || "";
      result.officialEvidence.returnedExpiry = parsed.expiryDate || "";
      result.nameMatched = parsed.holderName ? comparePersonName(employeeName, parsed.holderName) : null;
      result.courseMatched = parsed.courseName ? expectedCourseMatches(key, parsed.courseName) : null;

      const reconciled = reconcileDocumentAndOfficial(documentEvidence, parsed);
      result.documentHolderMatched = reconciled.documentHolderMatched;
      result.documentCredentialMatched = reconciled.documentCredentialMatched;
      result.documentIssueDateMatched = reconciled.documentIssueDateMatched;
      result.documentExpiryMatched = reconciled.documentExpiryMatched;
      result.documentEvidenceConflict = reconciled.conflict;
      result.expiryMatched = reconciled.documentExpiryMatched;

      if (parsed.status === "found" && result.nameMatched === false) result.status = "official_identity_mismatch";
      else if (parsed.status === "found" && result.courseMatched === false) result.status = "official_credential_mismatch";
      else if (parsed.status === "found" && reconciled.documentHolderMatched === false) result.status = "official_identity_mismatch";
      else if (parsed.status === "found" && reconciled.documentCredentialMatched === false) result.status = "official_credential_mismatch";
      else if (parsed.status === "found" && (reconciled.documentIssueDateMatched === false || reconciled.documentExpiryMatched === false)) result.status = "official_date_conflict";
      else if (parsed.status === "found" && credentialStatusDisposition !== "acceptable") result.status = "official_inconclusive";
      else if (parsed.status === "found" && result.nameMatched === true && result.courseMatched === true && !reconciled.conflict && !facts.securityEvidence?.suspiciousLink && !result.identifierConflict) result.status = "officially_verified";
      else result.status = facts.securityEvidence?.suspiciousLink ? "suspicious_verification_link" : (result.identifierConflict || parsed.status === "inconclusive" ? "official_inconclusive" : "needs_review");
      result.summary = result.status === "officially_verified" ? "Verified with Saudi Heart Association." : result.status === "suspicious_verification_link" ? "The verification link in the submitted certificate could not be trusted." : "The official result needs review before approval.";
      return result;
    } catch (error) {
      const failure = officialFailureFromError(error);
      result.status = failure.status;
      result.errorCode = failure.errorCode;
      result.officialEvidence.attempted = true;
      result.officialEvidence.status = failure.officialStatus;
      result.summary = "The issuing organization's verification service is temporarily unavailable.";
      return result;
    }
  }


  if (candidate.provider === "aha") {
    result.checkedAt = new Date().toISOString();
    const copyableCode = cleanText(candidate.lookupValue, 80);

    if (candidate.directUrl && trustedAhaOfficialCardUrl(candidate.directUrl)) {
      try {
        const fetched = await fetchTrustedAhaOfficialCard(candidate.directUrl);
        const officialFacts = buildCertificateFacts({ key, signalText: fetched.signalText, employeeName, barcodeValues: [] });
        const officialCode = extractLookupValue(fetched.signalText, "aha") || copyableCode;
        result.officialEvidence.attempted = true;
        result.officialEvidence.status = "found";
        result.officialEvidence.returnedHolder = officialFacts.holderName || "";
        result.officialEvidence.returnedCredential = officialFacts.courseName || "";
        result.officialEvidence.returnedExpiry = officialFacts.expiryDate || "";
        if (officialFacts.holderName) result.holderName = officialFacts.holderName;
        if (officialFacts.courseName) result.courseName = officialFacts.courseName;
        if (officialFacts.expiryDate) { result.expiryDate = officialFacts.expiryDate; result.expiryPrecision = officialFacts.expiryPrecision || "month"; result.expirySource = "official_aha"; }
        if (officialCode) result.lookupValue = officialCode;
        result.directUrl = fetched.directUrl;
        result.nameMatched = officialFacts.holderName ? officialFacts.nameMatched : null;
        result.courseMatched = officialFacts.courseName ? officialFacts.courseMatched : null;
        const documentExpiry = cleanText(documentExpiryDate || facts.expiryDate, 20);
        result.expiryMatched = expiryValuesMatch(documentExpiry, facts.expiryPrecision, result.expiryDate, officialFacts.expiryPrecision);
        const codeMatched = copyableCode && officialCode ? copyableCode.toUpperCase() === officialCode.toUpperCase() : null;
        if (result.nameMatched === false) result.status = "official_identity_mismatch";
        else if (result.courseMatched === false || codeMatched === false) result.status = "official_credential_mismatch";
        else if (result.expiryMatched === false) result.status = "official_date_conflict";
        else if (result.nameMatched === true && result.courseMatched === true && result.expiryMatched !== false && !facts.securityEvidence?.suspiciousLink && !result.identifierConflict) result.status = "officially_verified";
        else result.status = facts.securityEvidence?.suspiciousLink ? "suspicious_verification_link" : (result.identifierConflict ? "official_inconclusive" : "needs_review");
        result.summary = result.status === "officially_verified" ? "Verified with American Heart Association." : result.status === "suspicious_verification_link" ? "The verification link in the submitted certificate could not be trusted." : "The official AHA result needs review before approval.";
        return result;
      } catch (error) {
        result.errorCode = officialFailureFromError(error).errorCode;
      }
    }

    if (copyableCode && !/[A-Za-z]/.test(copyableCode)) {
      try {
        const official = await fetchTrustedAhaByCode(copyableCode);
        result.officialEvidence.attempted = official.status !== "unsupported";
        result.officialEvidence.status = official.status;
        result.officialEvidence.credentialStatus = official.credentialStatus || "";
        result.officialEvidence.returnedHolder = official.holderName || "";
        result.officialEvidence.returnedCredential = official.courseName || "";
        result.officialEvidence.returnedExpiry = official.expiryDate || "";
        if (official.status === "invalid") { result.status = "official_invalid"; result.nameMatched = null; result.courseMatched = null; result.expiryMatched = null; result.summary = "This certificate could not be confirmed by the issuing organization."; return result; }
        if (official.status === "not_found") { result.status = "official_not_found"; result.nameMatched = null; result.courseMatched = null; result.expiryMatched = null; result.summary = "This certificate could not be confirmed by the issuing organization."; return result; }
        if (official.status === "revoked") { result.status = "official_revoked"; result.nameMatched = null; result.courseMatched = null; result.expiryMatched = null; result.summary = "The issuing organization reports that this credential is no longer valid."; return result; }
        if (official.status === "captcha_required") { result.status = "official_captcha_required"; result.summary = "The official verification requires manual confirmation."; return result; }
        if (official.status === "unsupported") { result.status = facts.securityEvidence?.suspiciousLink ? "suspicious_verification_link" : "official_unsupported"; result.summary = facts.securityEvidence?.suspiciousLink ? "The verification link in the submitted certificate could not be trusted." : "The official verification page requires reviewer confirmation."; return result; }
        if (official.status === "found") {
          if (official.directUrl) result.directUrl = official.directUrl;
          if (official.holderName) result.holderName = official.holderName;
          if (official.courseName) result.courseName = official.courseName;
          if (official.expiryDate) { result.expiryDate = official.expiryDate; result.expiryPrecision = official.expiryPrecision || "month"; result.expirySource = "official_aha"; }
          result.nameMatched = official.holderName ? comparePersonName(employeeName, official.holderName) : null;
          result.courseMatched = official.courseName ? expectedCourseMatches(key, official.courseName) : null;
          const documentExpiry = cleanText(documentExpiryDate || facts.expiryDate, 20);
          result.expiryMatched = expiryValuesMatch(documentExpiry, facts.expiryPrecision, official.expiryDate, official.expiryPrecision);
          if (result.nameMatched === false) result.status = "official_identity_mismatch";
          else if (result.courseMatched === false) result.status = "official_credential_mismatch";
          else if (result.expiryMatched === false) result.status = "official_date_conflict";
          else if (result.nameMatched === true && result.courseMatched === true && !facts.securityEvidence?.suspiciousLink && !result.identifierConflict) result.status = "officially_verified";
          else result.status = facts.securityEvidence?.suspiciousLink ? "suspicious_verification_link" : "official_inconclusive";
          result.summary = result.status === "officially_verified" ? "Verified with American Heart Association." : result.status === "suspicious_verification_link" ? "The verification link in the submitted certificate could not be trusted." : "The official result needs review before approval.";
          return result;
        }
        result.status = facts.securityEvidence?.suspiciousLink ? "suspicious_verification_link" : "official_inconclusive";
        result.summary = facts.securityEvidence?.suspiciousLink ? "The verification link in the submitted certificate could not be trusted." : "The official result could not be completed automatically.";
        return result;
      } catch (error) {
        const failure = officialFailureFromError(error);
        result.status = failure.status;
        result.errorCode = failure.errorCode;
        result.officialEvidence.attempted = true;
        result.officialEvidence.status = failure.officialStatus;
        result.summary = failure.status === "official_captcha_required" ? "The official verification requires manual confirmation." : "The issuing organization's verification service is temporarily unavailable.";
        return result;
      }
    }

    result.status = facts.securityEvidence?.suspiciousLink ? "suspicious_verification_link" : (copyableCode && /[A-Za-z]/.test(copyableCode) ? "official_unsupported" : "needs_review");
    result.summary = facts.securityEvidence?.suspiciousLink ? "The verification link in the submitted certificate could not be trusted." : "The official verification requires reviewer confirmation.";
    return result;
  }

  result.summary = "Official verification requires reviewer confirmation.";
  return result;
}



function officialVerificationDisposition(status) {
  const normalized = cleanText(status, 60).toLowerCase();
  if (normalized === "officially_verified") return "approve";
  if (OFFICIAL_REJECTION_STATUSES.has(normalized)) return "reject";
  return "review";
}

function officialAutoApprovalEligibleForSubmission({ key, verification, duplicate }) {
  if (!DOCUMENT_INTELLIGENCE_LIFE_SUPPORT_KEYS.has(key)) return false;
  if (officialVerificationDisposition(verification?.status) !== "approve") return false;
  if (verification?.officialEvidence?.attempted !== true || cleanText(verification?.officialEvidence?.status, 60).toLowerCase() !== "found") return false;
  if (duplicate === true) return false;
  if (verification?.nameMatched !== true || verification?.courseMatched !== true) return false;
  if (verification?.securityEvidence?.suspiciousLink === true || verification?.identifierConflict === true || verification?.documentEvidenceConflict === true) return false;
  if (!strictIsoDateKey(verification?.expiryDate)) return false;
  if (verification?.provider === "sha" && verification?.officialCredentialStatusAcceptable !== true) return false;
  return true;
}

function internalAutoApprovalEligibleForSubmission({ key, analysis, duplicate }) {
  if (duplicate === true) return false;
  if (DOCUMENT_INTELLIGENCE_LIFE_SUPPORT_KEYS.has(key)) return false;
  return analysis?.internalAutoApprovalEligible === true;
}

function buildSubmissionPrecheck({ documentAnalysis, verificationUrl, verificationSource, fileFamily }) {
  const facts = documentAnalysis?.facts || {};
  const keywordMatched = typeof facts.certificateTypeMatched === "boolean" ? facts.certificateTypeMatched : null;
  const employeeIdMatched = typeof facts.employeeIdMatched === "boolean" ? facts.employeeIdMatched : null;
  const sourceHosts = Array.isArray(verificationSource?.allowedHosts)
    ? verificationSource.allowedHosts.map((value) => cleanText(value, 255).toLowerCase()).filter(Boolean)
    : [];
  const verificationSourceMatched = verificationUrl && sourceHosts.length
    ? hostAllowed(verificationUrl.host, sourceHosts)
    : false;
  const imageOcrAvailable = fileFamily === "image" && documentAnalysis?.extractionMethod === "ocr_fallback";
  const supported = documentAnalysis?.internalAutoApprovalEligible === true;
  return {
    outcome: supported ? "auto_approval_eligible" : "needs_review",
    autoApproval: supported,
    fileSignatureVerified: true,
    imageOcrAvailable,
    keywordMatched,
    employeeIdMatched,
    employeeNameMatched: typeof facts.nameMatched === "boolean" ? facts.nameMatched : null,
    certificateTypeAmbiguous: facts.certificateTypeAmbiguous === true,
    extractionMethod: cleanText(documentAnalysis?.extractionMethod, 40),
    verificationSourceMatched,
    verificationSourceConfigured: sourceHosts.length > 0,
  };
}

function submissionAllowedForStatus(status, hasCurrent) {
  if (!hasCurrent) return true;
  return ["nearly_expired", "booked", "expired", "missing_required", "missing"].includes(normalizeStatus(status));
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

function publicVerification(value) {
  if (!value || typeof value !== "object") return null;
  const officialStatus = cleanText(value.officialEvidence?.status, 60);
  const suspicious = value.securityEvidence?.suspiciousLink === true || cleanText(value.status, 60) === "suspicious_verification_link";
  const securityState = suspicious ? "suspicious" : (value.securityEvidence?.qrHostTrusted === true ? "trusted" : (value.securityEvidence?.qrPresent === true ? "untrusted" : "not_present"));
  return {
    provider: cleanText(value.provider, 40),
    providerName: cleanText(value.providerName, 120),
    mode: cleanText(value.mode, 60),
    status: cleanText(value.status, 60),
    officialStatus,
    securityState,
    officialUrl: cleanText(value.officialUrl, 1500),
    directUrl: cleanText(value.directUrl, 1500),
    lookupLabel: cleanText(value.lookupLabel, 80),
    lookupValue: cleanText(value.lookupValue, 120),
    holderName: cleanText(value.holderName, 180),
    courseName: cleanText(value.courseName, 180),
    validFrom: cleanText(value.validFrom, 30),
    expiryDate: cleanText(value.expiryDate, 30),
    expiryPrecision: cleanText(value.expiryPrecision, 20),
    expirySource: cleanText(value.expirySource, 40),
    summary: cleanText(value.summary, 500),
    barcodeDetected: value.barcodeDetected === true,
    barcodeTrusted: typeof value.barcodeTrusted === "boolean" ? value.barcodeTrusted : null,
    nameMatched: typeof value.nameMatched === "boolean" ? value.nameMatched : null,
    courseMatched: typeof value.courseMatched === "boolean" ? value.courseMatched : null,
    expiryMatched: typeof value.expiryMatched === "boolean" ? value.expiryMatched : null,
    alternatives: Array.isArray(value.alternatives) ? value.alternatives.slice(0, 4).map((entry) => ({ provider: cleanText(entry?.provider, 40), providerName: cleanText(entry?.providerName, 120), officialUrl: cleanText(entry?.officialUrl, 1500) })) : [],
    checkedAt: value.checkedAt || null,
  };
}

function acknowledgementKey(employeeId) {
  const value = cleanText(employeeId, 100);
  return value ? crypto.createHash("sha256").update(value).digest("hex").slice(0, 32) : "";
}

function publicSubmission(doc, actorEmployeeId = "") {
  const data = doc.data ? doc.data() : doc;
  const id = doc.id || data.id || "";
  const reviewReasonCodes = normalizeReviewReasonCodes(data.reviewReasonCodes, data.reviewReason);
  const acknowledgements = data.controlAcknowledgements && typeof data.controlAcknowledgements === "object" ? data.controlAcknowledgements : {};
  const actorAck = acknowledgements[acknowledgementKey(actorEmployeeId)] || null;
  return {
    id,
    submissionKind: cleanText(data.submissionKind, 30),
    requirementKey: cleanText(data.requirementKey, 90),
    requirementName: cleanText(data.requirementName, 140),
    status: cleanText(data.status, 40),
    expiryDate: data.expiryDate || null,
    detectedExpiryDate: data.detectedExpiryDate || null,
    expiryOverride: data.expiryOverride === true,
    expiryRequired: cleanText(data.submissionKind, 30) === "booking" ? false : data.expiryRequired !== false,
    expirySource: cleanText(data.expirySource, 40),
    reviewerConfirmedExpiryDate: strictIsoDateKey(data.reviewerConfirmedExpiryDate) || null,
    bookingDate: data.bookingDate || null,
    fileName: cleanText(data.fileName, 140),
    contentType: cleanText(data.contentType, 80),
    byteSize: Number(data.byteSize || 0),
    verificationUrl: cleanText(data.verificationUrl, 1500),
    verification: publicVerification(data.verification),
    precheck: data.precheck || null,
    documentDetails: data.documentDetails && typeof data.documentDetails === "object" ? data.documentDetails : null,
    documentProcessing: data.documentProcessing && typeof data.documentProcessing === "object" ? data.documentProcessing : null,
    previewAvailable: Array.isArray(data.previewPages) && data.previewPages.length > 0,
    previewPageCount: Array.isArray(data.previewPages) ? data.previewPages.length : 0,
    submittedAt: data.submittedAt || null,
    submittedByEmployeeId: cleanText(data.submittedByEmployeeId, 100),
    submittedOnBehalf: data.submittedOnBehalf === true,
    reviewedAt: data.reviewedAt || null,
    reviewedBy: cleanText(data.reviewedBy, 100),
    approvalMode: cleanText(data.approvalMode, 60),
    acknowledgedByMe: !!actorAck,
    acknowledgedAt: actorAck?.acknowledgedAt || null,
    acknowledgementCount: Object.keys(acknowledgements).length,
    reviewReason: cleanText(data.reviewReason, 500),
    reviewReasonCodes,
    reviewReasonDetails: reviewReasonCodes.map(structuredReviewReason),
    storageAvailable: !!data.storagePath,
    storageDeletionPending: data.storageDeletionPending === true,
    storageDeletionReason: cleanText(data.storageDeletionReason, 120),
    filingStatus: cleanText(data.filingStatus, 40),
    filedAt: data.filedAt || null,
    filedBy: cleanText(data.filedBy, 100),
    reconciliationSource: cleanText(data.reconciliationSource, 80),
    reconciliationVersion: Number(data.reconciliationVersion || 0),
    reconciliationRelease: cleanText(data.reconciliationRelease, 120),
  };
}

function timestampMillis(value) {
  if (!value) return 0;
  if (typeof value.toMillis === "function") return Number(value.toMillis() || 0);
  if (Number.isFinite(Number(value._seconds))) return Number(value._seconds) * 1000 + Math.floor(Number(value._nanoseconds || 0) / 1000000);
  if (Number.isFinite(Number(value.seconds))) return Number(value.seconds) * 1000 + Math.floor(Number(value.nanoseconds || 0) / 1000000);
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

function createPersonnelSubmissionService(options) {
  const {
    admin,
    db,
    HttpsError,
    requirementKey,
    isoDateKey,
    resolvePersonnelCredentialStatus,
    builtinRequirements,
    loadSettings,
    listRequirementCatalog,
    audit,
    analyzeDocument = analyzePersonnelDocument,
    renderPreviewPages = renderPersonnelPdfPreviewPages,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    nowMs = () => Date.now(),
  } = options;
  const FieldValue = admin.firestore.FieldValue;
  const Timestamp = admin.firestore.Timestamp;

  function personnelDecisionNotificationDescriptor({ submission, submissionKind, decision }) {
    const kind = cleanText(submissionKind, 40).toLowerCase();
    const normalizedDecision = cleanText(decision, 40).toLowerCase();
    const requirementKeyValue = requirementKey(submission?.requirementKey);
    const requirementName = cleanText(submission?.requirementName || submission?.certificateName || requirementKeyValue || "certificate", 140);
    const bookingDate = strictIsoDateKey(submission?.bookingDate);

    if (kind === "credential" && normalizedDecision === "request_new_document") {
      return {
        notificationKind: "certificate_returned",
        status: "changes_requested",
        title: "Certificate Update Required",
        body: `Your ${requirementName} certificate was returned for an update. Tap to review the feedback.`,
        filter: "all",
      };
    }
    if (kind === "credential" && normalizedDecision === "reject") {
      return {
        notificationKind: "certificate_rejected",
        status: "rejected",
        title: "Certificate Rejected",
        body: `Your ${requirementName} certificate was not approved. Tap to review the feedback.`,
        filter: "all",
      };
    }
    if (kind === "booking" && normalizedDecision === "approve") {
      return {
        notificationKind: "booking_approved",
        status: "approved",
        title: "Booking Approved",
        body: bookingDate
          ? `Your ${requirementName} booking for ${bookingDate} has been approved.`
          : `Your ${requirementName} booking has been approved.`,
        filter: "booked",
      };
    }
    if (kind === "booking" && normalizedDecision === "reject") {
      return {
        notificationKind: "booking_rejected",
        status: "rejected",
        title: "Booking Not Approved",
        body: `Your ${requirementName} booking was not approved. Tap to review the feedback.`,
        filter: "all",
      };
    }
    return null;
  }

  async function stagePersonnelDecisionNotification(transaction, { submission, submissionId, submissionKind, decision }) {
    const descriptor = personnelDecisionNotificationDescriptor({ submission, submissionId, submissionKind, decision });
    if (!descriptor) return { created: false, reason: "not_required" };

    const recipientEmployeeId = cleanText(submission?.employeeId, 100);
    const requirementKeyValue = requirementKey(submission?.requirementKey);
    if (!recipientEmployeeId || !requirementKeyValue || !submissionId) {
      throw new HttpsError("failed-precondition", "Personnel notification identity is incomplete.");
    }

    const eventKey = `personnel_decision:${submissionKind}:${submissionId}:${decision}`;
    const notificationId = notificationDocumentId(eventKey);
    const notificationRef = db.collection("notifications").doc(notificationId);
    const existing = await transaction.get(notificationRef);
    if (existing.exists) return { created: false, reason: "duplicate", id: notificationId };
    let binding;
    try {
      binding = await require('./notificationRecipientAuthority').resolveNotificationRecipientAuthority({
        db, tx: transaction, recipientEmployeeId,
      });
    } catch (error) {
      if (error?.code !== 'notification-recipient-unverified') throw error;
      console.warn('R3_PERSONNEL_NOTIFICATION_QUARANTINED', error.reasonCode || 'unknown');
      return { created: false, reason: 'recipient_unverified' };
    }

    const document = buildNotificationDocument({
      admin,
      notificationId,
      eventKey,
      recipientEmployeeId,
      type: "personnel",
      title: descriptor.title,
      body: descriptor.body,
      pushTitle: descriptor.title,
      pushBody: descriptor.body,
      entityType: "personnel_submission_decision",
      entityId: submissionId,
      targetRoute: "PersonnelFile",
      data: {
        personnelNotificationKind: descriptor.notificationKind,
        personnelSubmissionKind: submissionKind,
        personnelSubmissionId: submissionId,
        personnelRequirementKey: requirementKeyValue,
        personnelFilter: descriptor.filter,
        bookingDate: strictIsoDateKey(submission?.bookingDate),
        relatedId: requirementKeyValue,
        status: descriptor.status,
        delivery: { inApp: true, push: true },
        shouldPush: true,
        priority: "normal",
        ...binding,
      },
    });
    if (!document) throw new HttpsError("internal", "Personnel notification could not be created.");
    transaction.set(notificationRef, document);
    return { created: true, reason: "created", id: notificationId };
  }

  function personnelStorageBucket() {
    const appOptions = admin.app()?.options || {};
    let firebaseConfig = {};
    try {
      firebaseConfig = JSON.parse(process.env.FIREBASE_CONFIG || "{}");
    } catch {
      firebaseConfig = {};
    }
    const projectId = cleanText(appOptions.projectId || firebaseConfig.projectId || process.env.GCLOUD_PROJECT || "", 180);
    const bucketName = cleanText(
      appOptions.storageBucket
        || firebaseConfig.storageBucket
        || (projectId === "staff-request-app" ? "staff-request-app.firebasestorage.app" : ""),
      255,
    );
    if (!bucketName) throw new HttpsError("failed-precondition", "Personnel Storage is not configured for this project.");
    return admin.storage().bucket(bucketName);
  }

  const selfActions = new Set(["portal_state", "inspect_submission_evidence", "submit_credential", "submit_booking", "cancel_submission", "get_my_submission_file", "get_my_submission_preview"]);
  const controlActions = new Set(["list_review_queue", "list_booking_register", "acknowledge_submission", "record_submission_share", "review_submission", "recheck_submission_verification", "list_verification_sources", "upsert_verification_source", "get_submission_file", "get_submission_preview", "list_lifecycle_issues", "retry_storage_cleanup", "list_filing_queue", "mark_submission_filed"]);

  async function assignmentState(employeeId) {
    const snap = await db.collection("personnelRequirementAssignments").doc(employeeId).get();
    return snap.exists && snap.data()?.requirements && typeof snap.data().requirements === "object" ? snap.data().requirements : {};
  }

  async function loadVerificationSource(key) {
    if (key === "scfhs_license") return null;
    const snap = await db.collection(VERIFICATION_SOURCES).doc(key).get();
    return mergeVerificationSource(key, snap.exists ? { id: snap.id, ...(snap.data() || {}) } : null);
  }

  async function employeeSubmissionDocs(employeeId) {
    const [credentialSnap, bookingSnap] = await Promise.all([
      db.collection(CREDENTIAL_SUBMISSIONS).where("employeeId", "==", employeeId).limit(MAX_EMPLOYEE_SUBMISSIONS).get(),
      db.collection(BOOKING_SUBMISSIONS).where("employeeId", "==", employeeId).limit(MAX_EMPLOYEE_SUBMISSIONS).get(),
    ]);
    return [...credentialSnap.docs, ...bookingSnap.docs];
  }

  function itemKey(item) {
    return canonicalRequirementAlias(item?.certificateKey || item?.certificateName || item?.certificate || item?.displayName || "", requirementKey);
  }

  async function portalState(actor) {
    const [fileSnap, assignments, catalog, docs] = await Promise.all([
      db.collection("personnelFiles").doc(actor.employeeId).get(),
      assignmentState(actor.employeeId),
      listRequirementCatalog(),
      employeeSubmissionDocs(actor.employeeId),
    ]);
    const file = fileSnap.exists ? fileSnap.data() || {} : {};
    const items = Array.isArray(file.items) ? file.items : [];
    const keys = new Set(items.map(itemKey).filter(Boolean));
    Object.entries(assignments).forEach(([key, value]) => { if (value?.assigned === true) keys.add(requirementKey(key)); });
    docs.forEach((doc) => { const key = requirementKey(doc.data()?.requirementKey); if (key) keys.add(key); });
    const byKey = new Map(catalog.map((entry) => [requirementKey(entry.key), entry]));
    const requirements = Array.from(keys).map((key) => {
      const requirement = byKey.get(key) || { key, displayName: key.replace(/_/g, " "), enabled: true, documentType: "pdf", expiryRequired: true, bookingPolicy: "unconfigured" };
      const current = items.find((item) => itemKey(item) === key) || null;
      const assigned = assignments[key]?.assigned === true;
      const bookable = requirement.bookingPolicy === "bookable" || requirement.bookable === true;
      const lifeSupportBooking = bookable && DOCUMENT_INTELLIGENCE_LIFE_SUPPORT_KEYS.has(key);
      return {
        key,
        displayName: cleanText(requirement.displayName || key, 140),
        documentType: cleanText(requirement.documentType || "pdf", 40),
        expiryRequired: requirement.expiryRequired !== false,
        bookingPolicy: cleanText(requirement.bookingPolicy || "unconfigured", 40),
        bookable,
        bookingRules: bookable
          ? (lifeSupportBooking
            ? lifeSupportBookingWindowForDate(actor.todayDateKey)
            : { policy: "standard_future_v1", attachmentRequired: false, minimumBookingDate: actor.todayDateKey })
          : null,
        verificationMode: cleanText(requirement.verificationMode || "internal", 40),
        officialVerificationEligible: requirement.officialVerificationEligible === true,
        assigned,
        currentStatus: current ? cleanText(current.status || current.employeeVisibleStatus, 80) : "Missing Required",
        currentExists: !!current,
        canSubmitReplacement: submissionAllowedForStatus(current?.status || current?.employeeVisibleStatus || "missing_required", !!current),
      };
    }).sort((a, b) => a.displayName.localeCompare(b.displayName));
    const submissions = docs.map(publicSubmission).sort((a, b) => timestampMillis(b.submittedAt) - timestampMillis(a.submittedAt));
    return { requirements, submissions };
  }

  async function resolveRequirement(actor, rawKey, options = {}) {
    const key = requirementKey(rawKey);
    if (!key) throw new HttpsError("invalid-argument", "Requirement is required.");
    const [catalog, assignments, fileSnap] = await Promise.all([
      listRequirementCatalog(),
      assignmentState(actor.employeeId),
      db.collection("personnelFiles").doc(actor.employeeId).get(),
    ]);
    const requirement = catalog.find((entry) => requirementKey(entry.key) === key);
    if (!requirement || requirement.enabled === false) throw new HttpsError("failed-precondition", "This Personnel File requirement is not active.");
    const file = fileSnap.exists ? fileSnap.data() || {} : {};
    const current = (Array.isArray(file.items) ? file.items : []).find((item) => itemKey(item) === key) || null;
    const builtin = !!builtinRequirements[key];
    const assigned = assignments[key]?.assigned === true;
    if (!options.allowUnassigned && !builtin && !assigned && !current) throw new HttpsError("permission-denied", "This Personnel File requirement is not assigned to your account.");
    return { key, requirement, current, assigned, file };
  }

  async function submissionState(employeeId, key, collectionName, documentHash = "") {
    const snap = await db.collection(collectionName).where("employeeId", "==", employeeId).limit(MAX_EMPLOYEE_SUBMISSIONS).get();
    const records = snap.docs.map((doc) => doc.data() || {});
    return {
      pending: records.some((data) => requirementKey(data.requirementKey) === key && ["uploading", "needs_review"].includes(cleanText(data.status, 40))),
      duplicate: !!documentHash && records.some((data) => cleanText(data.sha256, 80).toUpperCase() === documentHash && !["upload_failed", "cancelled", "rejected", "changes_requested"].includes(cleanText(data.status, 40))),
    };
  }

  async function storePreviewPages(bucket, root, pages, metadata) {
    const stored = [];
    for (let index = 0; index < pages.length; index += 1) {
      const page = pages[index];
      const path = `${root}/page-${String(index + 1).padStart(2, "0")}.jpg`;
      await bucket.file(path).save(page.buffer, {
        resumable: false,
        validation: "md5",
        metadata: {
          contentType: "image/jpeg",
          cacheControl: "private, no-store, max-age=0",
          metadata: { ...metadata, dutysyncKind: "personnel_submission_preview", previewPage: String(index + 1) },
        },
      });
      stored.push({
        path,
        pageNumber: index + 1,
        width: Number(page.width || 0),
        height: Number(page.height || 0),
        byteSize: page.buffer.length,
        contentType: "image/jpeg",
      });
    }
    return stored;
  }

  function validateEvidenceForRequirement(payload, requirement) {
    let buffer;
    try { buffer = decodeSubmissionBase64(payload.fileContentBase64); }
    catch (error) {
      const reason = String(error?.message || "invalid_file");
      throw new HttpsError("invalid-argument", reason === "invalid_file_size" ? "The selected file must be 5 MB or smaller." : "The selected file could not be validated.");
    }
    const detected = detectSubmissionFileType(buffer);
    if (!detected) throw new HttpsError("invalid-argument", "Only PDF, JPG, JPEG, or PNG files are accepted.");
    const documentType = cleanText(requirement.documentType || "pdf", 40);
    if (documentType === "pdf" && detected.family !== "pdf") throw new HttpsError("invalid-argument", "This requirement accepts PDF documents only.");
    if (!["pdf", "image_or_pdf"].includes(documentType)) throw new HttpsError("failed-precondition", "This requirement does not accept a document upload.");
    const maxPages = Math.max(1, Math.min(5, Number(requirement.maxPages || 1)));
    return { buffer, detected, estimatedPdfPageCount: detected.family === "pdf" ? estimatePdfPageCount(buffer) : 0, maxPages };
  }

  async function analyzeValidatedEvidence({ buffer, detected, maxPages, requirement, actor }) {
    const catalog = await listRequirementCatalog();
    const employeeName = cleanText(actor.data?.fullName || actor.data?.employeeName || actor.data?.name || actor.employeeId, 180);
    try {
      const analysis = await analyzeDocument({
        buffer,
        detectedFamily: detected.family,
        requirement,
        catalog,
        expectedEmployee: { employeeId: actor.employeeId, employeeName },
        maxPages,
      });
      return { analysis, catalog, employeeName };
    } catch (error) {
      const code = cleanText(error?.message || error, 120);
      if (code === "pdf_page_limit_exceeded") {
        throw new HttpsError("invalid-argument", `This requirement accepts up to ${maxPages} PDF page${maxPages === 1 ? "" : "s"}.`);
      }
      if (code === "pdf_password_protected") {
        throw new HttpsError("invalid-argument", "Password-protected PDF documents are not accepted.");
      }
      throw new HttpsError("invalid-argument", "The PDF structure could not be validated. Choose an unencrypted PDF and try again.");
    }
  }

  async function inspectSubmissionEvidence(payload, actor, allowUnassigned = false) {
    const { key, requirement } = await resolveRequirement(actor, payload.requirementKey, { allowUnassigned });
    const { buffer, detected, maxPages } = validateEvidenceForRequirement(payload, requirement);
    const { analysis, employeeName } = await analyzeValidatedEvidence({ buffer, detected, maxPages, requirement: { ...requirement, key }, actor });
    const verificationSource = await loadVerificationSource(key);
    const barcodeValues = normalizeBarcodeValues(payload.barcodeValues);
    const signalText = `${analysis.extractedText} ${barcodeValues.join(" ")}`.slice(0, MAX_VERIFICATION_SIGNAL_CHARS);
    const facts = buildCertificateFacts({ key, signalText, employeeName, barcodeValues });
    const verification = verificationSource
      ? await resolveSubmissionVerification({ key, buffer, ocrText: analysis.extractedText, barcodeValues, legacyVerificationUrl: null, source: verificationSource, employeeName, documentExpiryDate: facts.expiryDate || analysis.facts?.expiryDate, detectedFamily: detected.family, previewPages: analysis.previewPages, maxPages, rasterProvider: renderPreviewPages })
      : {
        ...analysis.facts,
        provider: "dutysync_internal",
        providerName: "Document review",
        mode: "internal_document_intelligence",
        status: analysis.internalAutoApprovalEligible ? "internal_match" : "needs_review",
        summary: analysis.internalAutoApprovalEligible
          ? "The certificate details and employee identity matched."
          : (analysis.reviewReasons[0] || "The document needs review."),
      };
    const expiryDate = cleanText(verification?.expiryDate || analysis.facts?.expiryDate || facts.expiryDate, 20);
    return {
      inspection: {
        ...verification,
        expiryDate,
        expiryPrecision: cleanText(verification?.expiryPrecision || facts.expiryPrecision || (expiryDate ? "day" : ""), 20),
        expirySource: cleanText(verification?.expirySource || analysis.facts?.expirySource || (expiryDate ? "printed" : ""), 40),
        pdfPageCount: analysis.pageCount || null,
        maxPages,
        fileFamily: detected.family,
        documentDetails: analysis.facts,
        documentProcessing: {
          extractionMethod: analysis.extractionMethod,
          nativeTextAvailable: analysis.nativeTextAvailable,
          ocrUsed: analysis.ocrUsed,
          pageCount: analysis.pageCount,
        },
      },
    };
  }

  async function submit(payload, actor, submissionKind, controlActor = null) {
    const submittedOnBehalf = !!controlActor;
    const submittingActor = controlActor || actor;
    const { key, requirement, current } = await resolveRequirement(actor, payload.requirementKey, { allowUnassigned: submittedOnBehalf });
    if (!submittedOnBehalf && submissionKind === "credential" && current && !submissionAllowedForStatus(current?.status || current?.employeeVisibleStatus, true)) {
      throw new HttpsError("failed-precondition", "This credential is current and is not yet eligible for replacement.");
    }
    if (submissionKind === "booking" && requirement.bookingPolicy !== "bookable" && requirement.bookable !== true) {
      throw new HttpsError("failed-precondition", "Booking is not enabled for this requirement.");
    }

    const today = actor.todayDateKey;
    if (submissionKind === "booking") {
      const bookingDate = isoDateKey(payload.bookingDate);
      if (!bookingDate) throw new HttpsError("invalid-argument", "Select the confirmed booking date.");
      const lifeSupportBooking = DOCUMENT_INTELLIGENCE_LIFE_SUPPORT_KEYS.has(key);
      const lifeSupportWindow = lifeSupportBooking ? lifeSupportBookingWindowForDate(today) : null;
      const minimumBookingDate = lifeSupportWindow?.minimumBookingDate || today;
      if (bookingDate < minimumBookingDate) {
        throw new HttpsError(
          "invalid-argument",
          lifeSupportBooking
            ? `Life Support bookings are currently available from ${minimumBookingDate}.`
            : "The booking date cannot be in the past.",
        );
      }
      const currentBookingDate = strictIsoDateKey(current?.bookingDate);
      const currentBookingEvidenceId = cleanText(current?.bookingEvidenceSubmissionId, 160);
      const currentBookingVerificationStatus = cleanText(current?.bookingVerificationStatus, 40).toLowerCase();
      if (currentBookingDate && currentBookingDate >= today && !currentBookingEvidenceId && currentBookingVerificationStatus !== "verified") {
        throw new HttpsError("already-exists", "A booking is already recorded and waiting for Personnel review.");
      }
      if ((await submissionState(actor.employeeId, key, BOOKING_SUBMISSIONS)).pending) {
        throw new HttpsError("already-exists", "A booking for this item is already waiting for review.");
      }

      let bookingEvidence = null;
      if (lifeSupportBooking) {
        const validated = validateEvidenceForRequirement(payload, { ...requirement, documentType: "image_or_pdf" });
        bookingEvidence = {
          ...validated,
          hash: crypto.createHash("sha256").update(validated.buffer).digest("hex").toUpperCase(),
          fileName: safeFileName(payload.fileName, validated.detected.extension),
        };
      }

      const ref = db.collection(BOOKING_SUBMISSIONS).doc();
      const submittedAt = FieldValue.serverTimestamp();
      const employeeName = cleanText(actor.data?.fullName || actor.data?.employeeName || actor.data?.name || actor.employeeId, 180);
      const storagePath = bookingEvidence ? `${STORAGE_ROOT}/${actor.employeeId}/booking/${key}/${ref.id}.${bookingEvidence.detected.extension}` : "";
      const previewRoot = bookingEvidence ? `${STORAGE_ROOT}/${actor.employeeId}/booking/${key}/${ref.id}/preview` : "";
      const bookingRecord = {
        schemaVersion: SUBMISSION_SCHEMA_VERSION,
        submissionKind: "booking",
        employeeId: actor.employeeId,
        employeeDocumentId: cleanText(actor.id, 300),
        employeeName,
        requirementKey: key,
        requirementName: cleanText(requirement.displayName || key, 140),
        status: bookingEvidence ? "uploading" : "needs_review",
        expiryDate: null,
        expiryRequired: false,
        expirySource: "",
        bookingDate,
        bookingPolicyContext: lifeSupportWindow,
        fileName: bookingEvidence?.fileName || "",
        contentType: bookingEvidence?.detected.contentType || "",
        byteSize: bookingEvidence?.buffer.length || 0,
        sha256: bookingEvidence?.hash || "",
        storagePath,
        previewRoot,
        storageDeletionPending: false,
        ocrText: "",
        ocrMode: "not_applicable",
        barcodeValues: [],
        barcodeMode: "not_applicable",
        verificationUrl: "",
        verificationHost: "",
        verification: null,
        precheck: null,
        reviewReasonCodes: [],
        reviewReasonDetails: [],
        previewStatus: bookingEvidence?.detected.family === "pdf" ? "pending" : "not_applicable",
        previewPages: [],
        submittedAt,
        submittedByUid: cleanText(submittingActor.callerUid, 180),
        submittedByEmployeeId: submittingActor.employeeId,
        submittedOnBehalf,
        updatedAt: submittedAt,
      };
      await ref.create(bookingRecord);

      if (bookingEvidence) {
        try {
          await personnelStorageBucket().file(storagePath).save(bookingEvidence.buffer, {
            resumable: false,
            validation: "md5",
            metadata: {
              contentType: bookingEvidence.detected.contentType,
              cacheControl: "private, no-store, max-age=0",
              metadata: {
                dutysyncKind: "personnel_booking_attachment",
                employeeId: actor.employeeId,
                submittedByEmployeeId: submittingActor.employeeId,
                requirementKey: key,
                submissionId: ref.id,
              },
            },
          });
          await ref.set({ status: "needs_review", uploadedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        } catch (error) {
          const cleanup = await cleanupStoredEvidence(ref, { storagePath, previewRoot }, "upload_failed");
          await ref.set({ status: "upload_failed", uploadFailure: cleanText(error?.code || error?.message || "upload_failed", 180), storageDeletionPending: cleanup.pending, updatedAt: FieldValue.serverTimestamp() }, { merge: true }).catch(() => null);
          throw error;
        }
      }

      await audit(submittingActor, bookingEvidence ? "booking_evidence_submitted" : "booking_date_submitted", {
        targetEmployeeId: actor.employeeId,
        requirementKey: key,
        source: submittedOnBehalf ? "personnel_control_center" : "personnel_self_service",
        safeDetails: { submissionId: ref.id, bookingDate, attachmentRequired: lifeSupportBooking, targetPeriodLabel: lifeSupportWindow?.targetPeriodLabel || "" },
      });
      const refreshed = await ref.get();
      return { submission: publicSubmission(refreshed) };
    }

    const { buffer, detected, maxPages } = validateEvidenceForRequirement(payload, requirement);
    const { analysis, employeeName } = await analyzeValidatedEvidence({ buffer, detected, maxPages, requirement: { ...requirement, key }, actor });
    analysis.requirement = { key, expiryRequired: requirement.expiryRequired !== false };
    const verificationUrl = safeHttpsUrl(payload.verificationUrl);
    if (payload.verificationUrl && !verificationUrl) throw new HttpsError("invalid-argument", "Verification links must use HTTPS.");
    const verificationSource = await loadVerificationSource(key);
    const barcodeValues = normalizeBarcodeValues(payload.barcodeValues);
    const signalText = `${analysis.extractedText} ${barcodeValues.join(" ")}`.slice(0, MAX_VERIFICATION_SIGNAL_CHARS);
    const facts = buildCertificateFacts({ key, signalText, employeeName, barcodeValues });
    const verification = submissionKind === "credential" && verificationSource
      ? await resolveSubmissionVerification({ key, buffer, ocrText: analysis.extractedText, barcodeValues, legacyVerificationUrl: verificationUrl, source: verificationSource, employeeName, documentExpiryDate: facts.expiryDate || analysis.facts?.expiryDate, detectedFamily: detected.family, previewPages: analysis.previewPages, maxPages, rasterProvider: renderPreviewPages })
      : {
        ...analysis.facts,
        provider: "dutysync_internal",
        providerName: "Document review",
        mode: "internal_document_intelligence",
        status: analysis.internalAutoApprovalEligible ? "internal_match" : "needs_review",
        summary: analysis.internalAutoApprovalEligible
          ? "The certificate details and employee identity matched."
          : (analysis.reviewReasons[0] || "The document needs review."),
      };

    let expiryDate = null;
    let detectedExpiryDate = null;
    let expirySource = "";
    let expiryOverrideApplied = false;
    const bookingDate = null;
    if (requirement.expiryRequired !== false) {
      const automaticExpiry = isoDateKey(verification?.expiryDate || analysis.facts?.expiryDate || facts.expiryDate);
      const manualFallback = isoDateKey(payload.expiryDate);
      const requestedOverride = submittedOnBehalf && payload.expiryOverride === true && !!manualFallback;
      detectedExpiryDate = automaticExpiry || null;
      expiryOverrideApplied = requestedOverride && manualFallback !== automaticExpiry;
      expiryDate = requestedOverride ? manualFallback : (automaticExpiry || manualFallback);
      expirySource = expiryOverrideApplied
        ? "control_override"
        : automaticExpiry
          ? cleanText(verification?.expirySource || analysis.facts?.expirySource || "printed", 40)
          : (manualFallback ? "manual" : "");
      if (expiryDate && expiryDate < today) throw new HttpsError("invalid-argument", "The replacement credential expiry date cannot be in the past.");
    }
    const collectionName = CREDENTIAL_SUBMISSIONS;
    const currentSubmissionState = await submissionState(actor.employeeId, key, CREDENTIAL_SUBMISSIONS, analysis.documentHash);
    if (currentSubmissionState.pending) {
      throw new HttpsError("already-exists", "A submission for this item is already waiting for review.");
    }

    const documentReviewReasonCodes = normalizeReviewReasonCodes(analysis.reviewReasonCodes);
    if (currentSubmissionState.duplicate) {
      documentReviewReasonCodes.push("duplicate_possible");
    }
    const verificationStatus = cleanText(verification?.status, 60).toLowerCase();
    if (verificationSource && verificationStatus === "source_unavailable") documentReviewReasonCodes.push("official_source_unavailable");
    else if (verificationSource && ["assisted", "needs_review", "preliminary_match", "preliminary_mismatch", "auto_pending"].includes(verificationStatus)) documentReviewReasonCodes.push("official_source_requires_manual_confirmation");
    const uniqueReviewReasonCodes = Array.from(new Set(documentReviewReasonCodes));
    const documentReviewReasons = uniqueReviewReasonCodes.map((code) => structuredReviewReason(code).message);
    const internalAutoApprovalEligible = internalAutoApprovalEligibleForSubmission({ key, analysis, duplicate: currentSubmissionState.duplicate });
    const officialDisposition = officialVerificationDisposition(verification?.status);
    const officialAutoApprovalEligible = officialAutoApprovalEligibleForSubmission({ key, verification, duplicate: currentSubmissionState.duplicate });
    const officialAutoRejectionEligible = DOCUMENT_INTELLIGENCE_LIFE_SUPPORT_KEYS.has(key)
      && officialDisposition === "reject";
    const autoApprovalEligible = officialAutoApprovalEligible || internalAutoApprovalEligible;

    const trustedVerificationUrl = safeHttpsUrl(verification?.directUrl || verification?.officialUrl || "");
    const precheck = {
      ...buildSubmissionPrecheck({ requirement: { ...requirement, key }, documentAnalysis: { ...analysis, internalAutoApprovalEligible }, verificationUrl: trustedVerificationUrl, verificationSource, fileFamily: detected.family }),
      outcome: officialAutoRejectionEligible ? "auto_rejection_eligible" : autoApprovalEligible ? "auto_approval_eligible" : "needs_review",
      autoApproval: autoApprovalEligible,
      autoRejection: officialAutoRejectionEligible,
      pdfPageCount: analysis.pageCount || null,
      pdfPageCountVerified: analysis.pageCountVerified === true,
      maxPages,
      verificationStatus: cleanText(verification?.status, 60),
      verificationProvider: cleanText(verification?.provider, 40),
      expirySource,
      barcodeDetected: verification?.barcodeDetected === true,
      barcodeTrusted: verification?.barcodeTrusted ?? null,
      duplicate: currentSubmissionState.duplicate,
    };

    const ref = db.collection(collectionName).doc();
    const path = `${STORAGE_ROOT}/${actor.employeeId}/${submissionKind}/${key}/${ref.id}.${detected.extension}`;
    const previewRoot = `${STORAGE_ROOT}/${actor.employeeId}/${submissionKind}/${key}/${ref.id}/preview`;
    const file = personnelStorageBucket().file(path);
    const hash = analysis.documentHash;
    const fileName = safeFileName(payload.fileName, detected.extension);
    const submittedAt = FieldValue.serverTimestamp();

    await ref.create({
      schemaVersion: SUBMISSION_SCHEMA_VERSION,
      submissionKind,
      employeeId: actor.employeeId,
      employeeDocumentId: cleanText(actor.id, 300),
      employeeName,
      requirementKey: key,
      requirementName: cleanText(requirement.displayName || key, 140),
      status: "uploading",
      expiryDate,
      expiryRequired: requirement.expiryRequired !== false,
      detectedExpiryDate,
      expiryOverride: expiryOverrideApplied,
      expirySource,
      bookingDate,
      fileName,
      contentType: detected.contentType,
      byteSize: buffer.length,
      sha256: hash,
      storagePath: path,
      previewRoot,
      storageDeletionPending: false,
      ocrText: analysis.extractedText,
      ocrMode: cleanText(analysis.extractionMethod, 60),
      barcodeValues,
      barcodeMode: cleanText(payload.barcodeMode || (detected.family === "image" ? (barcodeValues.length ? "device_image_barcode" : "device_image_barcode_unavailable") : "pdf_no_device_barcode"), 60),
      verificationUrl: cleanText(verification?.directUrl || verificationUrl?.href || "", 1500),
      verificationHost: cleanText(trustedVerificationUrl?.host || verificationUrl?.host || "", 255),
      verification,
      precheck,
      documentDetails: {
        ...analysis.facts,
        pageCount: analysis.pageCount,
        fileName,
        contentType: detected.contentType,
        byteSize: buffer.length,
      },
      documentProcessing: {
        schemaVersion: analysis.schemaVersion,
        extractionMethod: analysis.extractionMethod,
        nativeTextAvailable: analysis.nativeTextAvailable,
        ocrUsed: analysis.ocrUsed,
        ocrConfidence: Number.isFinite(Number(analysis.ocrConfidence)) ? Number(analysis.ocrConfidence) : null,
        processingIssue: cleanText(analysis.rasterizationError, 80),
        processedAt: submittedAt,
      },
      reviewReason: autoApprovalEligible
        ? ""
        : cleanText(officialAutoRejectionEligible ? verification?.summary : documentReviewReasons.join("; "), 500),
      reviewReasonCodes: autoApprovalEligible ? [] : uniqueReviewReasonCodes,
      reviewReasonDetails: autoApprovalEligible ? [] : uniqueReviewReasonCodes.map(structuredReviewReason),
      previewStatus: detected.family === "pdf" ? "pending" : "not_applicable",
      previewPages: [],
      submittedAt,
      submittedByUid: cleanText(submittingActor.callerUid, 180),
      submittedByEmployeeId: submittingActor.employeeId,
      submittedOnBehalf,
      updatedAt: submittedAt,
    });

    try {
      await file.save(buffer, {
        resumable: false,
        validation: "md5",
        metadata: {
          contentType: detected.contentType,
          cacheControl: "private, no-store, max-age=0",
          metadata: {
            dutysyncKind: "personnel_submission",
            employeeId: actor.employeeId,
            submittedByEmployeeId: submittingActor.employeeId,
            requirementKey: key,
            submissionId: ref.id,
          },
        },
      });
      await ref.set({
        status: "needs_review",
        uploadedAt: FieldValue.serverTimestamp(),
        previewStatus: detected.family === "pdf" ? "pending" : "not_applicable",
        previewPages: [],
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
    } catch (error) {
      const cleanup = await cleanupStoredEvidence(ref, { storagePath: path, previewRoot }, "upload_failed");
      await ref.set({ status: "upload_failed", uploadFailure: cleanText(error?.code || error?.message || "upload_failed", 180), storageDeletionPending: cleanup.pending, updatedAt: FieldValue.serverTimestamp() }, { merge: true }).catch(() => null);
      throw error;
    }

    await audit(submittingActor, submittedOnBehalf ? "credential_update_submitted_on_behalf" : (submissionKind === "booking" ? "booking_evidence_submitted" : "credential_replacement_submitted"), {
      targetEmployeeId: actor.employeeId,
      requirementKey: key,
      source: submittedOnBehalf ? "personnel_control_center" : "personnel_self_service",
      safeDetails: {
        submissionId: ref.id,
        contentType: detected.contentType,
        byteSize: buffer.length,
        precheck: precheck.outcome,
        verificationStatus: cleanText(verification?.status, 60),
        verificationProvider: cleanText(verification?.provider, 40),
        expirySource,
        detectedExpiryDate,
        expiryOverrideApplied,
        submittedByEmployeeId: submittingActor.employeeId,
        autoApprovalEligible,
        autoRejectionEligible: officialAutoRejectionEligible,
      },
    });
    if (officialAutoRejectionEligible) {
      await reviewSubmission({
        submissionId: ref.id,
        submissionKind,
        decision: "reject",
        reviewReason: cleanText(verification?.summary || "Official verification rejected this certificate.", 500),
        automated: true,
      }, {
        ...submittingActor,
        employeeId: "system:official_verification",
        role: "system",
        accessReason: "official_verification",
        todayDateKey: actor.todayDateKey,
      });
    } else if (autoApprovalEligible) {
      await reviewSubmission({
        submissionId: ref.id,
        submissionKind,
        decision: "approve",
        reviewReason: officialAutoApprovalEligible
          ? "Approved automatically after official verification."
          : "Approved automatically after document verification.",
        automated: true,
      }, {
        ...submittingActor,
        employeeId: officialAutoApprovalEligible ? "system:official_verification" : "system:document_intelligence",
        role: "system",
        accessReason: officialAutoApprovalEligible ? "official_verification" : "document_intelligence",
        todayDateKey: actor.todayDateKey,
      });
    }
    const refreshed = await ref.get();
    return { submission: publicSubmission(refreshed) };
  }

  async function locateOwnSubmission(actor, submissionId, submissionKind) {
    const collectionName = submissionKind === "booking" ? BOOKING_SUBMISSIONS : CREDENTIAL_SUBMISSIONS;
    const ref = db.collection(collectionName).doc(cleanText(submissionId, 160));
    const snap = await ref.get();
    if (!snap.exists || cleanText(snap.data()?.employeeId, 100) !== actor.employeeId) throw new HttpsError("not-found", "Submission was not found.");
    return { ref, snap, collectionName };
  }

  async function cleanupStoredEvidence(ref, data, reason) {
    const storagePath = cleanText(data?.storagePath, 800);
    const previewRoot = cleanText(data?.previewRoot, 800);
    if (!storagePath && !previewRoot) {
      if (data?.storageDeletionPending === true) {
        await ref.set({ storageDeletionPending: false, storageDeletionReason: "", storageCleanupLastError: "", updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      }
      return { deleted: true, pending: false };
    }
    try {
      const bucket = personnelStorageBucket();
      if (storagePath) await bucket.file(storagePath).delete({ ignoreNotFound: true });
      if (previewRoot) await bucket.deleteFiles({ prefix: `${previewRoot}/`, force: true });
      await ref.set({
        storagePath: "",
        previewRoot: "",
        previewPages: [],
        previewStatus: "removed",
        storageDeletionPending: false,
        storageDeletionReason: "",
        storageCleanupLastError: "",
        storageDeletedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      return { deleted: true, pending: false };
    } catch (error) {
      await ref.set({
        storageDeletionPending: true,
        storageDeletionReason: cleanText(reason, 120),
        storageCleanupLastError: cleanText(error?.code || error?.message || "storage_delete_failed", 180),
        storageCleanupAttemptedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true }).catch(() => null);
      return { deleted: false, pending: true };
    }
  }

  async function cancelSubmission(payload, actor) {
    const submissionKind = cleanText(payload.submissionKind, 30) === "booking" ? "booking" : "credential";
    const { ref, snap } = await locateOwnSubmission(actor, payload.submissionId, submissionKind);
    const data = snap.data() || {};
    if (cleanText(data.status, 40) !== "needs_review") throw new HttpsError("failed-precondition", "Only a submission waiting for review can be cancelled.");
    await ref.set({ status: "cancelled", cancelledAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    const cleanup = await cleanupStoredEvidence(ref, data, "cancelled_submission");
    await audit(actor, "personnel_submission_cancelled", { targetEmployeeId: actor.employeeId, requirementKey: data.requirementKey, source: "personnel_self_service", safeDetails: { submissionId: ref.id, submissionKind, storageCleanupPending: cleanup.pending } });
    return { cancelled: true, submissionId: ref.id, storageCleanupPending: cleanup.pending };
  }

  async function loadSubmissionFile(ref, data) {
    if (!data.storagePath) throw new HttpsError("not-found", "The submitted file is no longer available.");
    const [buffer] = await personnelStorageBucket().file(data.storagePath).download();
    if (buffer.length > MAX_FILE_BYTES) throw new HttpsError("resource-exhausted", "The submitted file is larger than the supported review limit.");
    return { fileName: cleanText(data.fileName, 140), contentType: cleanText(data.contentType, 80), byteSize: buffer.length, fileContentBase64: buffer.toString("base64") };
  }

  function derivePreviewRoot(ref, data) {
    const configured = cleanText(data?.previewRoot, 800);
    if (configured) return configured;
    const storagePath = cleanText(data?.storagePath, 800);
    if (storagePath) {
      const slashIndex = storagePath.lastIndexOf("/");
      const dotIndex = storagePath.lastIndexOf(".");
      if (dotIndex > slashIndex) return `${storagePath.slice(0, dotIndex)}/preview`;
      return `${storagePath}/preview`;
    }
    const employeeId = cleanText(data?.employeeId, 100) || "unknown";
    const requirement = requirementKey(data?.requirementKey) || "document";
    const kind = cleanText(data?.submissionKind, 30) === "booking" || ref?.parent?.id === BOOKING_SUBMISSIONS ? "booking" : "credential";
    return `${STORAGE_ROOT}/${employeeId}/${kind}/${requirement}/${ref.id}/preview`;
  }

  function previewMetadataReady(data) {
    return cleanText(data?.previewStatus, 40) === "ready"
      && Array.isArray(data?.previewPages)
      && data.previewPages.length > 0;
  }

  function previewGenerationError(code) {
    const normalized = cleanText(code, 120).toLowerCase();
    if (normalized === "source_missing") return new HttpsError("not-found", "The original PDF is no longer available.");
    if (normalized === "pdf_password_protected") return new HttpsError("failed-precondition", "The stored PDF is password-protected and cannot be previewed.");
    if (normalized === "pdf_page_limit_exceeded") return new HttpsError("failed-precondition", `The stored PDF has more than ${MAX_PREVIEW_PAGES} pages and cannot be previewed in-app.`);
    if (normalized === "pdf_corrupt" || normalized === "renderer_output_invalid") return new HttpsError("failed-precondition", "The stored PDF is damaged and cannot be previewed.");
    if (normalized === "renderer_timeout") return new HttpsError("deadline-exceeded", "The document preview took too long to prepare. Try again.");
    if (normalized === "renderer_crashed" || normalized === "renderer_failed" || normalized === "renderer_start_failed") return new HttpsError("unavailable", "The document preview renderer stopped unexpectedly. Try again.");
    if (normalized === "not_pdf") return new HttpsError("failed-precondition", "An in-app preview is available for PDF documents only.");
    return new HttpsError("unavailable", "The document preview could not be prepared. Try again.");
  }

  function previewLeaseActive(data) {
    if (cleanText(data?.previewStatus, 40) !== "generating") return false;
    const startedAt = timestampMillis(data?.previewGenerationStartedAt);
    return startedAt > 0 && (nowMs() - startedAt) < PREVIEW_GENERATION_LEASE_MS;
  }

  async function readSubmissionSnapshot(ref) {
    const snap = await ref.get();
    if (!snap.exists) throw new HttpsError("not-found", "Submission was not found.");
    return snap.data() || {};
  }

  async function claimPreviewGeneration(ref, fallbackData, { force = false, reason = "legacy_lazy_backfill" } = {}) {
    const token = `${ref.id}-${crypto.randomUUID()}`;
    if (typeof db.runTransaction !== "function") {
      const current = fallbackData || {};
      if (!force && previewMetadataReady(current)) return { state: "ready", data: current };
      if (previewLeaseActive(current)) return { state: "busy", data: current };
      const previewRoot = derivePreviewRoot(ref, current);
      await ref.set({
        previewRoot,
        previewStatus: "generating",
        previewGenerationToken: token,
        previewGenerationReason: cleanText(reason, 80),
        previewGenerationStartedAt: Timestamp.now(),
        previewGenerationAttempts: FieldValue.increment(1),
        previewLastError: "",
      }, { merge: true });
      return { state: "claimed", data: { ...current, previewRoot, previewStatus: "generating", previewGenerationToken: token }, previewRoot, token };
    }

    return db.runTransaction(async (transaction) => {
      const snap = await transaction.get(ref);
      if (!snap.exists) throw new HttpsError("not-found", "Submission was not found.");
      const current = snap.data() || {};
      if (!force && previewMetadataReady(current)) return { state: "ready", data: current };
      if (previewLeaseActive(current)) return { state: "busy", data: current };
      const previewRoot = derivePreviewRoot(ref, current);
      transaction.set(ref, {
        previewRoot,
        previewStatus: "generating",
        previewGenerationToken: token,
        previewGenerationReason: cleanText(reason, 80),
        previewGenerationStartedAt: Timestamp.now(),
        previewGenerationAttempts: FieldValue.increment(1),
        previewLastError: "",
      }, { merge: true });
      return { state: "claimed", data: { ...current, previewRoot, previewStatus: "generating", previewGenerationToken: token }, previewRoot, token };
    });
  }

  async function waitForPreviewGeneration(ref) {
    const deadline = nowMs() + PREVIEW_GENERATION_WAIT_MS;
    let current = await readSubmissionSnapshot(ref);
    while (nowMs() < deadline) {
      if (previewMetadataReady(current)) return current;
      const status = cleanText(current?.previewStatus, 40);
      if (status === "source_missing") throw previewGenerationError("source_missing");
      if (status === "failed") throw previewGenerationError(current?.previewLastError);
      if (!previewLeaseActive(current)) return null;
      await sleep(PREVIEW_GENERATION_POLL_MS);
      current = await readSubmissionSnapshot(ref);
    }
    return null;
  }

  async function markPreviewFailure(ref, previewRoot, token, failure) {
    const update = {
      previewRoot,
      previewPages: [],
      previewStatus: failure === "source_missing" ? "source_missing" : "failed",
      previewLastError: failure,
      previewGenerationFailedAt: FieldValue.serverTimestamp(),
      previewGenerationToken: "",
    };
    if (typeof db.runTransaction !== "function") {
      await ref.set(update, { merge: true }).catch(() => null);
      return;
    }
    await db.runTransaction(async (transaction) => {
      const snap = await transaction.get(ref);
      if (!snap.exists) return;
      const current = snap.data() || {};
      if (cleanText(current.previewGenerationToken, 180) !== token) return;
      transaction.set(ref, update, { merge: true });
    }).catch(() => null);
  }

  async function persistPreviewReady(ref, data, previewRoot, token, stored, reason) {
    const update = {
      previewRoot,
      previewPages: stored,
      previewStatus: "ready",
      previewPageCount: stored.length,
      previewSchemaVersion: 1,
      previewGeneratedAt: FieldValue.serverTimestamp(),
      previewGenerationReason: cleanText(reason, 80),
      previewGenerationToken: "",
      previewLastError: "",
    };
    if (typeof db.runTransaction !== "function") {
      await ref.set(update, { merge: true });
      return { ...data, ...update, previewPages: stored, previewStatus: "ready" };
    }
    let persisted = false;
    await db.runTransaction(async (transaction) => {
      const snap = await transaction.get(ref);
      if (!snap.exists) throw new HttpsError("not-found", "Submission was not found.");
      const current = snap.data() || {};
      if (cleanText(current.previewGenerationToken, 180) !== token) return;
      transaction.set(ref, update, { merge: true });
      persisted = true;
    });
    if (!persisted) {
      const current = await readSubmissionSnapshot(ref);
      if (previewMetadataReady(current)) return current;
      throw new HttpsError("aborted", "The document preview changed while it was being prepared. Try again.");
    }
    return { ...data, ...update, previewPages: stored, previewStatus: "ready" };
  }

  async function ensureSubmissionPreview(ref, data, options = {}) {
    if (!options.force && previewMetadataReady(data)) return data;
    const reason = cleanText(options.reason || (data?.previewStatus ? "repair_existing_preview" : "legacy_lazy_backfill"), 80);
    let claim = await claimPreviewGeneration(ref, data, { force: options.force === true, reason });
    if (claim.state === "ready") return claim.data;
    if (claim.state === "busy") {
      const completed = await waitForPreviewGeneration(ref);
      if (completed) return completed;
      const refreshed = await readSubmissionSnapshot(ref);
      claim = await claimPreviewGeneration(ref, refreshed, { force: options.force === true, reason });
      if (claim.state === "ready") return claim.data;
      if (claim.state === "busy") throw new HttpsError("aborted", "The document preview is already being prepared. Try again in a moment.");
    }

    const current = claim.data || data || {};
    const previewRoot = claim.previewRoot || derivePreviewRoot(ref, current);
    const token = claim.token;
    const storagePath = cleanText(current?.storagePath, 800);
    if (!storagePath) {
      await markPreviewFailure(ref, previewRoot, token, "source_missing");
      throw previewGenerationError("source_missing");
    }

    const bucket = personnelStorageBucket();
    const original = bucket.file(storagePath);
    let buffer;
    try {
      [buffer] = await original.download();
    } catch (error) {
      const code = String(error?.code || error?.message || "").toLowerCase();
      if (code.includes("404") || code.includes("not found") || code.includes("no such object")) {
        await markPreviewFailure(ref, previewRoot, token, "source_missing");
        throw previewGenerationError("source_missing");
      }
      await markPreviewFailure(ref, previewRoot, token, "storage_download_failed");
      throw new HttpsError("unavailable", "The original PDF could not be loaded from secure storage. Try again.");
    }
    if (!buffer?.length) {
      await markPreviewFailure(ref, previewRoot, token, "source_missing");
      throw previewGenerationError("source_missing");
    }
    if (buffer.length > MAX_FILE_BYTES) {
      await markPreviewFailure(ref, previewRoot, token, "file_too_large");
      throw new HttpsError("resource-exhausted", "The stored PDF is larger than the supported preview limit.");
    }
    const detected = detectSubmissionFileType(buffer);
    if (!detected || detected.family !== "pdf") {
      await markPreviewFailure(ref, previewRoot, token, "not_pdf");
      throw previewGenerationError("not_pdf");
    }

    try {
      const rendered = await renderPreviewPages({ buffer, maxPages: MAX_PREVIEW_PAGES });
      const previewPages = Array.isArray(rendered?.previewPages) ? rendered.previewPages : [];
      if (!previewPages.length) throw new Error("preview_render_empty");
      await bucket.deleteFiles({ prefix: `${previewRoot}/`, force: true }).catch(() => null);
      const stored = await storePreviewPages(bucket, previewRoot, previewPages, {
        employeeId: cleanText(current?.employeeId, 100),
        requirementKey: cleanText(current?.requirementKey, 90),
        submissionId: ref.id,
        submissionKind: cleanText(current?.submissionKind, 30) || (ref?.parent?.id === BOOKING_SUBMISSIONS ? "booking" : "credential"),
      });
      return persistPreviewReady(ref, current, previewRoot, token, stored, reason);
    } catch (error) {
      await bucket.deleteFiles({ prefix: `${previewRoot}/`, force: true }).catch(() => null);
      const failure = cleanText(error?.code || error?.message || "preview_generation_failed", 120);
      await markPreviewFailure(ref, previewRoot, token, failure);
      throw previewGenerationError(failure);
    }
  }

  async function readStoredPreview(data) {
    const entries = Array.isArray(data.previewPages) ? data.previewPages.slice(0, MAX_PREVIEW_PAGES) : [];
    if (!entries.length || cleanText(data.previewStatus, 40) !== "ready") {
      throw new HttpsError("not-found", "The document preview is not available.");
    }
    let totalBytes = 0;
    const pages = [];
    for (const entry of entries) {
      const path = cleanText(entry?.path, 800);
      if (!path) throw new HttpsError("not-found", "A document preview page is unavailable.");
      let buffer;
      try {
        [buffer] = await personnelStorageBucket().file(path).download();
      } catch (error) {
        const code = String(error?.code || error?.message || "").toLowerCase();
        if (code.includes("404") || code.includes("not found") || code.includes("no such object")) {
          throw new HttpsError("not-found", "A document preview page is unavailable.");
        }
        throw new HttpsError("unavailable", "A document preview page could not be loaded. Try again.");
      }
      totalBytes += buffer.length;
      if (totalBytes > MAX_PREVIEW_TOTAL_BYTES) throw new HttpsError("resource-exhausted", "The document preview is too large to open safely.");
      pages.push({
        pageNumber: Number(entry.pageNumber || pages.length + 1),
        width: Number(entry.width || 0),
        height: Number(entry.height || 0),
        contentType: "image/jpeg",
        byteSize: buffer.length,
        fileContentBase64: buffer.toString("base64"),
      });
    }
    return {
      fileName: cleanText(data.fileName, 140),
      pageCount: pages.length,
      pages,
    };
  }

  async function loadSubmissionPreview(ref, data) {
    let current = data || {};
    if (!previewMetadataReady(current)) {
      current = await ensureSubmissionPreview(ref, current, { reason: "legacy_lazy_backfill" });
    }
    try {
      return await readStoredPreview(current);
    } catch (error) {
      if (error?.code !== "not-found" || !cleanText(current?.storagePath, 800)) throw error;
      const repaired = await ensureSubmissionPreview(ref, current, { force: true, reason: "preview_self_repair" });
      return readStoredPreview(repaired);
    }
  }

  async function getMySubmissionFile(payload, actor) {
    const submissionKind = cleanText(payload.submissionKind, 30) === "booking" ? "booking" : "credential";
    const { ref, snap } = await locateOwnSubmission(actor, payload.submissionId, submissionKind);
    return loadSubmissionFile(ref, snap.data() || {});
  }

  async function getMySubmissionPreview(payload, actor) {
    const submissionKind = cleanText(payload.submissionKind, 30) === "booking" ? "booking" : "credential";
    const { ref, snap } = await locateOwnSubmission(actor, payload.submissionId, submissionKind);
    return loadSubmissionPreview(ref, snap.data() || {});
  }

  async function listReviewQueue(actor = {}, options = {}) {
    const includeBookings = options.includeBookings !== false;
    const credentialPromise = db.collection(CREDENTIAL_SUBMISSIONS)
      .where("status", "==", "needs_review")
      .limit(MAX_REVIEW_QUEUE)
      .get();
    const bookingPromise = includeBookings
      ? db.collection(BOOKING_SUBMISSIONS).where("status", "==", "needs_review").limit(MAX_REVIEW_QUEUE).get()
      : Promise.resolve({ docs: [] });
    const [credentialSnap, bookingSnap] = await Promise.all([credentialPromise, bookingPromise]);
    return {
      submissions: [...credentialSnap.docs, ...bookingSnap.docs]
        .map((doc) => ({ ...publicSubmission(doc, actor.employeeId), employeeId: cleanText(doc.data()?.employeeId, 100), employeeName: cleanText(doc.data()?.employeeName, 180), ocrText: cleanText(doc.data()?.ocrText, MAX_OCR_CHARS) }))
        .sort((a, b) => timestampMillis(b.submittedAt) - timestampMillis(a.submittedAt))
        .slice(0, MAX_REVIEW_QUEUE),
    };
  }

  async function listBookingRegister(actor = {}, payload = {}) {
    const todayDateKey = strictIsoDateKey(actor.todayDateKey);
    if (!todayDateKey) throw new HttpsError("failed-precondition", "Personnel booking date context is unavailable.");
    const cursorId = cleanText(payload.afterId, 160);
    if (cursorId === "__DONE__") {
      return { submissions: [], hasMore: false, nextCursor: "__DONE__", limit: MAX_BOOKING_REGISTER_PAGE, pendingTruncated: false };
    }

    // Pending booking decisions must never disappear merely because their booked date has passed.
    // The upcoming register is a separate bounded date query so approved future bookings remain visible
    // without requiring a composite status + date index.
    const pendingPromise = cursorId
      ? Promise.resolve({ docs: [], size: 0 })
      : db.collection(BOOKING_SUBMISSIONS)
        .where("status", "==", "needs_review")
        .limit(MAX_REVIEW_QUEUE + 1)
        .get();

    let upcomingQuery = db.collection(BOOKING_SUBMISSIONS)
      .where("bookingDate", ">=", todayDateKey)
      .orderBy("bookingDate", "asc");
    if (cursorId) {
      const cursorSnap = await db.collection(BOOKING_SUBMISSIONS).doc(cursorId).get();
      if (!cursorSnap.exists) throw new HttpsError("failed-precondition", "Personnel bookings changed. Refresh and try again.");
      upcomingQuery = upcomingQuery.startAfter(cursorSnap);
    }

    const [pendingSnap, upcomingSnap] = await Promise.all([
      pendingPromise,
      upcomingQuery.limit(MAX_BOOKING_REGISTER_PAGE + 1).get(),
    ]);
    const pendingDocs = pendingSnap.docs.slice(0, MAX_REVIEW_QUEUE);
    const pageDocs = upcomingSnap.docs.slice(0, MAX_BOOKING_REGISTER_PAGE);
    const hasMore = upcomingSnap.docs.length > MAX_BOOKING_REGISTER_PAGE;
    const activeStatuses = new Set(["needs_review", "approved"]);
    const merged = new Map();
    [...pendingDocs, ...pageDocs]
      .filter((doc) => activeStatuses.has(cleanText(doc.data()?.status, 40)))
      .forEach((doc) => merged.set(doc.id, doc));

    const submissions = Array.from(merged.values())
      .map((doc) => ({
        ...publicSubmission(doc, actor.employeeId),
        employeeId: cleanText(doc.data()?.employeeId, 100),
        employeeName: cleanText(doc.data()?.employeeName, 180),
      }))
      .sort((a, b) => {
        const leftPending = a.status === "needs_review" ? 0 : 1;
        const rightPending = b.status === "needs_review" ? 0 : 1;
        if (leftPending !== rightPending) return leftPending - rightPending;
        const dateCompare = cleanText(a.bookingDate, 20).localeCompare(cleanText(b.bookingDate, 20));
        if (dateCompare) return dateCompare;
        return timestampMillis(a.submittedAt) - timestampMillis(b.submittedAt);
      });

    return {
      submissions,
      hasMore,
      nextCursor: hasMore && pageDocs.length ? pageDocs[pageDocs.length - 1].id : "__DONE__",
      limit: MAX_BOOKING_REGISTER_PAGE,
      pendingTruncated: pendingSnap.docs.length > MAX_REVIEW_QUEUE,
    };
  }

  async function hydrateCurrentFileItems(items, actor = {}) {
    const source = Array.isArray(items) ? items.slice(0, 200) : [];
    const descriptors = [];
    source.forEach((item, index) => {
      const credentialId = cleanText(item?.evidenceSubmissionId, 160);
      const bookingId = cleanText(item?.bookingEvidenceSubmissionId, 160);
      if (credentialId) descriptors.push({ index, kind: "credential", id: credentialId, ref: db.collection(CREDENTIAL_SUBMISSIONS).doc(credentialId) });
      if (bookingId) descriptors.push({ index, kind: "booking", id: bookingId, ref: db.collection(BOOKING_SUBMISSIONS).doc(bookingId) });
    });
    if (!descriptors.length) return source;
    const snaps = await db.getAll(...descriptors.map((entry) => entry.ref));
    const activityByIndex = new Map();
    descriptors.forEach((entry, descriptorIndex) => {
      const snap = snaps[descriptorIndex];
      if (!snap?.exists) return;
      const publicRecord = publicSubmission(snap, actor.employeeId);
      const current = activityByIndex.get(entry.index) || {};
      current[entry.kind] = {
        id: entry.id,
        submissionKind: entry.kind,
        status: publicRecord.status,
        acknowledgedByMe: publicRecord.acknowledgedByMe === true,
        acknowledgedAt: publicRecord.acknowledgedAt || null,
        acknowledgementCount: Number(publicRecord.acknowledgementCount || 0),
      };
      activityByIndex.set(entry.index, current);
    });
    return source.map((item, index) => ({ ...item, controlActivity: activityByIndex.get(index) || {} }));
  }

  async function acknowledgeSubmission(payload, actor) {
    const { ref, submissionKind } = await locateSubmissionForReview(payload);
    const key = acknowledgementKey(actor.employeeId);
    if (!key) throw new HttpsError("failed-precondition", "Reviewer identity could not be verified.");
    await db.runTransaction(async (transaction) => {
      const current = await transaction.get(ref);
      if (!current.exists) throw new HttpsError("not-found", "Submission was not found.");
      const data = current.data() || {};
      const status = cleanText(data.status, 40);
      if (!['needs_review', 'approved'].includes(status)) throw new HttpsError("failed-precondition", "This Personnel record no longer needs acknowledgement.");
      const existingAcknowledgements = data.controlAcknowledgements && typeof data.controlAcknowledgements === "object" ? data.controlAcknowledgements : {};
      if (existingAcknowledgements[key]) return;
      transaction.update(ref, {
        [`controlAcknowledgements.${key}`]: {
          employeeId: cleanText(actor.employeeId, 100),
          displayName: cleanText(actor.data?.fullName || actor.data?.employeeName || actor.data?.name, 180),
          acknowledgedAt: FieldValue.serverTimestamp(),
        },
        lastAcknowledgedAt: FieldValue.serverTimestamp(),
        lastAcknowledgedBy: cleanText(actor.employeeId, 100),
        updatedAt: FieldValue.serverTimestamp(),
      });
      await audit(actor, "personnel_submission_acknowledged", {
        targetEmployeeId: cleanText(data.employeeId, 100),
        requirementKey: data.requirementKey,
        safeDetails: { submissionId: ref.id, submissionKind, status },
      }, transaction);
    });
    const refreshed = await ref.get();
    const refreshedData = refreshed.data() || {};
    return { submission: { ...publicSubmission(refreshed, actor.employeeId), employeeId: cleanText(refreshedData.employeeId, 100), employeeName: cleanText(refreshedData.employeeName, 180) } };
  }

  async function recordSubmissionShare(payload, actor) {
    const { ref, snap, submissionKind } = await locateSubmissionForReview(payload);
    const data = snap.data() || {};
    const channel = cleanText(payload.channel, 20).toLowerCase();
    if (!['email', 'share'].includes(channel)) throw new HttpsError("invalid-argument", "A supported sharing method is required.");
    if (!data.storagePath) throw new HttpsError("failed-precondition", "The original document is not available for sharing.");
    await audit(actor, "personnel_document_shared", {
      targetEmployeeId: cleanText(data.employeeId, 100),
      requirementKey: data.requirementKey,
      safeDetails: { submissionId: ref.id, submissionKind, channel, status: cleanText(data.status, 40) },
    });
    return { recorded: true, submissionId: ref.id, submissionKind, channel };
  }

  async function listLifecycleIssues() {
    const [credentialSnap, bookingSnap] = await Promise.all([
      db.collection(CREDENTIAL_SUBMISSIONS).where("storageDeletionPending", "==", true).limit(MAX_LIFECYCLE_QUEUE).get(),
      db.collection(BOOKING_SUBMISSIONS).where("storageDeletionPending", "==", true).limit(MAX_LIFECYCLE_QUEUE).get(),
    ]);
    return {
      issues: [...credentialSnap.docs, ...bookingSnap.docs]
        .map((doc) => ({
          ...publicSubmission(doc),
          employeeId: cleanText(doc.data()?.employeeId, 100),
          employeeName: cleanText(doc.data()?.employeeName, 180),
        }))
        .sort((a, b) => timestampMillis(b.reviewedAt || b.submittedAt) - timestampMillis(a.reviewedAt || a.submittedAt))
        .slice(0, MAX_LIFECYCLE_QUEUE),
    };
  }

  async function listFilingQueue(actor = {}) {
    const snap = await db.collection(CREDENTIAL_SUBMISSIONS).where("filingStatus", "==", "pending").limit(MAX_FILING_QUEUE).get();
    return {
      submissions: snap.docs
        .map((doc) => ({
          ...publicSubmission(doc, actor.employeeId),
          employeeId: cleanText(doc.data()?.employeeId, 100),
          employeeName: cleanText(doc.data()?.employeeName, 180),
        }))
        .filter((entry) => entry.status === "approved")
        .sort((a, b) => timestampMillis(a.reviewedAt || a.submittedAt) - timestampMillis(b.reviewedAt || b.submittedAt))
        .slice(0, MAX_FILING_QUEUE),
      limit: MAX_FILING_QUEUE,
      truncated: snap.size >= MAX_FILING_QUEUE,
    };
  }

  async function markSubmissionFiled(payload, actor) {
    const submissionId = cleanText(payload.submissionId, 160);
    if (!submissionId) throw new HttpsError("invalid-argument", "A Personnel record is required.");
    const ref = db.collection(CREDENTIAL_SUBMISSIONS).doc(submissionId);
    await db.runTransaction(async (transaction) => {
      const current = await transaction.get(ref);
      if (!current.exists) throw new HttpsError("not-found", "Personnel record was not found.");
      const data = current.data() || {};
      if (cleanText(data.status, 40) !== "approved") throw new HttpsError("failed-precondition", "Only an approved certificate can be filed.");
      const filingStatus = cleanText(data.filingStatus, 40);
      if (filingStatus === "filed") return;
      if (filingStatus !== "pending") throw new HttpsError("failed-precondition", "This Personnel record is not waiting for filing.");
      transaction.update(ref, {
        filingStatus: "filed",
        filedAt: FieldValue.serverTimestamp(),
        filedBy: cleanText(actor.employeeId, 100),
        updatedAt: FieldValue.serverTimestamp(),
      });
      await audit(actor, "personnel_submission_filed", {
        targetEmployeeId: cleanText(data.employeeId, 100),
        requirementKey: data.requirementKey,
        safeDetails: { submissionId: ref.id, submissionKind: "credential" },
      }, transaction);
    });
    const refreshed = await ref.get();
    const refreshedData = refreshed.data() || {};
    return {
      filed: true,
      submission: {
        ...publicSubmission(refreshed, actor.employeeId),
        employeeId: cleanText(refreshedData.employeeId, 100),
        employeeName: cleanText(refreshedData.employeeName, 180),
      },
    };
  }

  async function retryStorageCleanup(payload, actor) {
    const { ref, snap, submissionKind } = await locateSubmissionForReview(payload);
    const data = snap.data() || {};
    if (!data.storagePath) {
      await ref.set({ storageDeletionPending: false, storageDeletionReason: "", storageCleanupLastError: "", updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      return { cleaned: true, submissionId: ref.id, submissionKind };
    }
    const cleanup = await cleanupStoredEvidence(ref, data, "control_center_retry");
    await audit(actor, cleanup.pending ? "personnel_storage_cleanup_retry_failed" : "personnel_storage_cleanup_completed", {
      targetEmployeeId: cleanText(data.employeeId, 100),
      requirementKey: data.requirementKey,
      safeDetails: { submissionId: ref.id, submissionKind },
    });
    if (cleanup.pending) throw new HttpsError("unavailable", "The stored evidence could not be cleaned up yet. Try again later.");
    return { cleaned: true, submissionId: ref.id, submissionKind };
  }

  async function locateSubmissionForReview(payload) {
    const submissionKind = cleanText(payload.submissionKind, 30) === "booking" ? "booking" : "credential";
    const collectionName = submissionKind === "booking" ? BOOKING_SUBMISSIONS : CREDENTIAL_SUBMISSIONS;
    const ref = db.collection(collectionName).doc(cleanText(payload.submissionId, 160));
    const snap = await ref.get();
    if (!snap.exists) throw new HttpsError("not-found", "Submission was not found.");
    return { ref, snap, submissionKind };
  }

  async function getSubmissionFileForControl(payload) {
    const { ref, snap } = await locateSubmissionForReview(payload);
    return loadSubmissionFile(ref, snap.data() || {});
  }

  async function getSubmissionPreviewForControl(payload) {
    const { ref, snap } = await locateSubmissionForReview(payload);
    return loadSubmissionPreview(ref, snap.data() || {});
  }

  async function recheckSubmissionVerification(payload, actor) {
    const { ref, snap, submissionKind } = await locateSubmissionForReview(payload);
    if (submissionKind !== "credential") throw new HttpsError("failed-precondition", "Verification refresh is available for credential submissions only.");
    const submission = snap.data() || {};
    if (cleanText(submission.status, 40) !== "needs_review") throw new HttpsError("failed-precondition", "Only a submission waiting for review can be rechecked.");
    const key = requirementKey(submission.requirementKey);
    if (!key) throw new HttpsError("failed-precondition", "The submission requirement could not be resolved.");
    if (!submission.storagePath) throw new HttpsError("failed-precondition", "The submitted evidence is no longer available.");

    const verificationSource = await loadVerificationSource(key);
    if (!verificationSource || verificationSource.enabled === false) throw new HttpsError("failed-precondition", "No active verification source is configured for this requirement.");

    const [buffer] = await personnelStorageBucket().file(submission.storagePath).download();
    if (!buffer.length || buffer.length > MAX_FILE_BYTES) throw new HttpsError("resource-exhausted", "The submitted evidence is outside the supported verification size.");

    const employeeName = cleanText(submission.employeeName || submission.employeeId, 180);
    const ocrText = cleanText(submission.ocrText, MAX_OCR_CHARS);
    const barcodeValues = normalizeBarcodeValues(submission.barcodeValues);
    const legacyVerificationUrl = safeHttpsUrl(submission.verificationUrl);
    const detected = detectSubmissionFileType(buffer);
    const verification = await resolveSubmissionVerification({
      key,
      buffer,
      ocrText,
      barcodeValues,
      legacyVerificationUrl,
      source: verificationSource,
      employeeName,
      documentExpiryDate: cleanText(submission.expiryDate, 20),
      detectedFamily: detected?.family || "",
      previewPages: [],
      maxPages: Math.max(1, Math.min(5, Number(submission.documentDetails?.pageCount || 1))),
      rasterProvider: renderPreviewPages,
    });
    const nextExpiry = isoDateKey(verification?.expiryDate) || isoDateKey(submission.expiryDate) || null;
    const nextExpirySource = cleanText(verification?.expirySource || submission.expirySource || (nextExpiry ? "document" : ""), 40);
    const trustedVerificationUrl = safeHttpsUrl(verification?.directUrl || verification?.officialUrl || submission.verificationUrl || "");
    const nextPrecheck = {
      ...(submission.precheck && typeof submission.precheck === "object" ? submission.precheck : {}),
      verificationStatus: cleanText(verification?.status, 60),
      verificationProvider: cleanText(verification?.provider, 40),
      expirySource: nextExpirySource,
      barcodeDetected: verification?.barcodeDetected === true,
      barcodeTrusted: verification?.barcodeTrusted ?? null,
    };

    await ref.set({
      verification,
      verificationUrl: cleanText(verification?.directUrl || submission.verificationUrl || "", 1500),
      verificationHost: cleanText(trustedVerificationUrl?.host || "", 255),
      expiryDate: nextExpiry,
      expirySource: nextExpirySource,
      precheck: nextPrecheck,
      verificationRecheckedAt: FieldValue.serverTimestamp(),
      verificationRecheckedBy: actor.employeeId,
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });

    await audit(actor, "personnel_submission_verification_rechecked", {
      targetEmployeeId: cleanText(submission.employeeId, 100),
      requirementKey: key,
      safeDetails: {
        submissionId: ref.id,
        provider: cleanText(verification?.provider, 40),
        status: cleanText(verification?.status, 60),
      },
    });

    const refreshed = await ref.get();
    return {
      submission: {
        ...publicSubmission(refreshed),
        employeeId: cleanText(refreshed.data()?.employeeId, 100),
        employeeName: cleanText(refreshed.data()?.employeeName, 180),
        ocrText: cleanText(refreshed.data()?.ocrText, MAX_OCR_CHARS),
      },
    };
  }

  async function supersedePreviousSubmission(previousId, collectionName, replacementId) {
    if (!previousId || previousId === replacementId) return { pending: false };
    const ref = db.collection(collectionName).doc(previousId);
    const snap = await ref.get();
    if (!snap.exists) return { pending: false };
    const data = snap.data() || {};
    await ref.set({ status: "superseded", filingStatus: "superseded", supersededBy: replacementId, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    return cleanupStoredEvidence(ref, data, "superseded_evidence");
  }

  function isLegacyBookingReconciliation(data = {}) {
    return cleanText(data.reconciliationSource, 80).toLowerCase() === "legacy_personnel_file";
  }

  async function resolveLegacyBookingRejection({ ref, actor, reviewReason }) {
    const status = "rejected";
    const settings = await loadSettings();
    const catalog = await listRequirementCatalog();

    let targetEmployeeId = "";
    let key = "";

    await db.runTransaction(async (transaction) => {
      const freshSubmissionSnap = await transaction.get(ref);
      if (!freshSubmissionSnap.exists) throw new HttpsError("not-found", "Booking submission was not found.");
      const freshSubmission = freshSubmissionSnap.data() || {};
      if (cleanText(freshSubmission.status, 40) !== "needs_review") throw new HttpsError("aborted", "Booking changed during review. Reload and try again.");
      if (!isLegacyBookingReconciliation(freshSubmission)) throw new HttpsError("failed-precondition", "This booking is not a legacy reconciliation record.");

      targetEmployeeId = cleanText(freshSubmission.employeeId, 100);
      key = requirementKey(freshSubmission.requirementKey);
      const expectedBookingDate = strictIsoDateKey(freshSubmission.bookingDate);
      if (!targetEmployeeId || !key || !expectedBookingDate) throw new HttpsError("failed-precondition", "The reconciled booking identity is incomplete.");

      const fileRef = db.collection("personnelFiles").doc(targetEmployeeId);
      const fileSnap = await transaction.get(fileRef);
      if (!fileSnap.exists) throw new HttpsError("failed-precondition", "The employee Personnel File is no longer available.");
      const file = fileSnap.data() || {};
      const items = Array.isArray(file.items) ? [...file.items] : [];
      const index = items.findIndex((item) => itemKey(item) === key);
      if (index < 0) throw new HttpsError("failed-precondition", "The existing booking changed. Reload before reviewing it.");

      const existing = { ...items[index] };
      const canonicalBookingDate = strictIsoDateKey(existing.bookingDate);
      const canonicalEvidenceId = cleanText(existing.bookingEvidenceSubmissionId, 160);
      const canonicalVerificationStatus = cleanText(existing.bookingVerificationStatus, 40).toLowerCase();
      if (canonicalBookingDate !== expectedBookingDate) throw new HttpsError("failed-precondition", "The existing booking date changed. Reload before reviewing it.");
      if (canonicalEvidenceId && canonicalEvidenceId !== ref.id) throw new HttpsError("failed-precondition", "The existing booking was linked to a different review. Reload before continuing.");
      if (canonicalVerificationStatus === "verified" && canonicalEvidenceId !== ref.id) throw new HttpsError("failed-precondition", "The existing booking was already verified. Reload before continuing.");

      const requirement = catalog.find((entry) => requirementKey(entry.key) === key) || { key, warningDays: 30, expiryRequired: true };
      await stagePersonnelDecisionNotification(transaction, {
        submission: freshSubmission,
        submissionId: ref.id,
        submissionKind: "booking",
        decision: "reject",
      });
      const resolved = resolvePersonnelCredentialStatus({
        asOfDate: actor.todayDateKey,
        requirementKey: key,
        warningDays: requirement.warningDays,
        required: existing.required !== false,
        hasCredential: true,
        expiryRequired: requirement.expiryRequired !== false,
        expiryDate: existing.expiryDate,
        bookingApproved: false,
        bookingDate: null,
      });

      items[index] = {
        ...existing,
        bookingDate: null,
        bookingEvidenceSubmissionId: null,
        bookingVerificationStatus: "",
        bookingVerifiedAt: null,
        bookingVerifiedBy: "",
        status: resolved.status,
        employeeVisibleStatus: resolved.status,
      };

      const recalculated = applyBlocking(items, settings, requirementKey, catalog);
      transaction.set(fileRef, {
        items: recalculated.items,
        summary: recalculated.summary,
        restrictions: recalculated.restrictions,
        updatedAt: FieldValue.serverTimestamp(),
        sourceUpdatedAt: FieldValue.serverTimestamp(),
        lastPersonnelReviewAt: FieldValue.serverTimestamp(),
      }, { merge: true });

      transaction.set(ref, {
        status,
        reviewReason,
        reviewedAt: FieldValue.serverTimestamp(),
        reviewedBy: actor.employeeId,
        reconciliationCanonicalCleared: true,
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });

      await audit(actor, "personnel_submission_rejected", {
        targetEmployeeId,
        requirementKey: key,
        safeDetails: {
          submissionId: ref.id,
          submissionKind: "booking",
          reviewReason,
          reconciliationSource: "legacy_personnel_file",
          canonicalBookingCleared: true,
        },
      }, transaction);
    });

    return { reviewed: true, decision: "reject", submissionId: ref.id, storageCleanupPending: false, reconciliationCanonicalCleared: true };
  }

  async function reviewSubmission(payload, actor) {
    const decision = cleanText(payload.decision, 40).toLowerCase();
    const automated = payload.automated === true && actor?.role === "system";
    if (!["approve", "reject", "request_new_document"].includes(decision)) throw new HttpsError("invalid-argument", "Review decision must be approve, reject, or request a new document.");
    const reviewReason = cleanText(payload.reviewReason, 500);
    const reviewerExpiryInput = cleanText(payload.reviewerExpiryDate, 20);
    const reviewerExpiryDate = reviewerExpiryInput ? strictIsoDateKey(reviewerExpiryInput) : "";
    if (reviewerExpiryInput && !reviewerExpiryDate) throw new HttpsError("invalid-argument", "Select a valid expiry date.");
    if (reviewerExpiryInput && decision !== "approve") throw new HttpsError("invalid-argument", "An expiry date can only be confirmed while approving a credential.");
    if (decision !== "approve" && reviewReason.length < 3) throw new HttpsError("invalid-argument", "Add a short review reason before returning or rejecting a document.");
    const { ref, snap, submissionKind } = await locateSubmissionForReview(payload);
    const submission = snap.data() || {};
    if (cleanText(submission.status, 40) !== "needs_review") throw new HttpsError("failed-precondition", "This submission has already been reviewed.");
    if (submissionKind === "booking" && decision === "request_new_document") {
      throw new HttpsError("invalid-argument", "Booking review decision must be approve or reject.");
    }
    const targetEmployeeId = cleanText(submission.employeeId, 100);
    const key = requirementKey(submission.requirementKey);

    if (decision === "reject" || decision === "request_new_document") {
      if (submissionKind === "booking" && isLegacyBookingReconciliation(submission)) {
        return resolveLegacyBookingRejection({ ref, actor, reviewReason });
      }
      const status = decision === "request_new_document" ? "changes_requested" : "rejected";
      await db.runTransaction(async (transaction) => {
        const freshSubmissionSnap = await transaction.get(ref);
        if (!freshSubmissionSnap.exists) throw new HttpsError("not-found", "Personnel submission was not found.");
        const freshSubmission = freshSubmissionSnap.data() || {};
        if (cleanText(freshSubmission.status, 40) !== "needs_review") throw new HttpsError("aborted", "Submission changed during review. Reload and try again.");

        await stagePersonnelDecisionNotification(transaction, {
          submission: freshSubmission,
          submissionId: ref.id,
          submissionKind,
          decision,
        });

        transaction.set(ref, {
          status,
          reviewReason,
          reviewedAt: FieldValue.serverTimestamp(),
          reviewedBy: actor.employeeId,
          updatedAt: FieldValue.serverTimestamp(),
        }, { merge: true });

      });
      const cleanup = await cleanupStoredEvidence(ref, submission, status);
      await audit(actor, decision === "request_new_document" ? "personnel_submission_changes_requested" : automated ? "personnel_submission_auto_rejected" : "personnel_submission_rejected", {
        targetEmployeeId,
        requirementKey: key,
        safeDetails: { submissionId: ref.id, submissionKind, reviewReason, storageCleanupPending: cleanup.pending, automated },
      });
      return { reviewed: true, decision, submissionId: ref.id, storageCleanupPending: cleanup.pending };
    }

    const bookingAttachmentRequired = submissionKind === "booking" && submission?.bookingPolicyContext?.attachmentRequired === true;
    if (submissionKind !== "booking" || bookingAttachmentRequired) {
      if (!submission.storagePath) throw new HttpsError("failed-precondition", bookingAttachmentRequired ? "The Life Support booking attachment is required before approval." : "The submitted evidence is no longer available. Request a new document instead.");
      const [evidenceExists] = await personnelStorageBucket().file(submission.storagePath).exists();
      if (!evidenceExists) throw new HttpsError("failed-precondition", bookingAttachmentRequired ? "The Life Support booking attachment is missing from secure storage." : "The submitted evidence is missing from secure storage. Request a new document instead.");
    }

    const settings = await loadSettings();
    const catalog = await listRequirementCatalog();
    const requirement = catalog.find((entry) => requirementKey(entry.key) === key) || { key, displayName: submission.requirementName || key, warningDays: 30, expiryRequired: true };
    const expiryRequired = submissionKind !== "booking" && requirement.expiryRequired !== false;
    if (reviewerExpiryDate && submissionKind === "booking") throw new HttpsError("invalid-argument", "Booking reviews do not accept a credential expiry date.");
    if (reviewerExpiryDate && !expiryRequired) throw new HttpsError("failed-precondition", "This requirement does not use an expiry date.");
    if (reviewerExpiryDate && reviewerExpiryDate < actor.todayDateKey) throw new HttpsError("invalid-argument", "The confirmed expiry date cannot be in the past.");
    const fileRef = db.collection("personnelFiles").doc(targetEmployeeId);
    let previousEvidenceId = "";
    let reviewResolution = null;

    await db.runTransaction(async (transaction) => {
      const [freshSubmissionSnap, fileSnap] = await Promise.all([transaction.get(ref), transaction.get(fileRef)]);
      const freshSubmission = freshSubmissionSnap.data() || {};
      if (!freshSubmissionSnap.exists || cleanText(freshSubmission.status, 40) !== "needs_review") throw new HttpsError("aborted", "Submission changed during review. Reload and try again.");
      const file = fileSnap.exists ? fileSnap.data() || {} : {};
      const items = Array.isArray(file.items) ? [...file.items] : [];
      const index = items.findIndex((item) => itemKey(item) === key);
      const existing = index >= 0 ? { ...items[index] } : {};
      if (submissionKind === "booking" && isLegacyBookingReconciliation(freshSubmission)) {
        const expectedBookingDate = strictIsoDateKey(freshSubmission.bookingDate);
        const canonicalBookingDate = strictIsoDateKey(existing.bookingDate);
        const canonicalEvidenceId = cleanText(existing.bookingEvidenceSubmissionId, 160);
        const canonicalVerificationStatus = cleanText(existing.bookingVerificationStatus, 40).toLowerCase();
        if (index < 0 || !expectedBookingDate || canonicalBookingDate !== expectedBookingDate) {
          throw new HttpsError("failed-precondition", "The existing booking changed. Reload before reviewing it.");
        }
        if (canonicalEvidenceId && canonicalEvidenceId !== ref.id) {
          throw new HttpsError("failed-precondition", "The existing booking was linked to a different review. Reload before continuing.");
        }
        if (canonicalVerificationStatus === "verified" && canonicalEvidenceId !== ref.id) {
          throw new HttpsError("failed-precondition", "The existing booking was already verified. Reload before continuing.");
        }
      }
      const verifiedAt = Timestamp.now();
      const originalReviewReasonCodes = normalizeReviewReasonCodes(freshSubmission.reviewReasonCodes, freshSubmission.reviewReason);
      const currentExpiryDate = strictIsoDateKey(freshSubmission.expiryDate);
      if (reviewerExpiryDate && currentExpiryDate) throw new HttpsError("failed-precondition", "An expiry date is already recorded for this submission. Reload before reviewing it.");
      const appliedExpiryDate = reviewerExpiryDate || currentExpiryDate;
      const appliedExpirySource = reviewerExpiryDate ? "reviewer_confirmed" : cleanText(freshSubmission.expirySource, 40);
      if (expiryRequired && !appliedExpiryDate) throw new HttpsError("failed-precondition", "Confirm the expiry date shown on the submitted document before approving.");
      if (expiryRequired && appliedExpiryDate < actor.todayDateKey) throw new HttpsError("failed-precondition", "This credential is already expired and cannot be applied as a current Personnel record.");
      const resolvedReviewReasonCodes = reviewerExpiryDate
        ? originalReviewReasonCodes.filter((code) => code === "expiry_not_detected" || code === "expiry_ambiguous")
        : [];
      const remainingReviewReasonCodes = originalReviewReasonCodes.filter((code) => !resolvedReviewReasonCodes.includes(code));
      if (reviewerExpiryDate && remainingReviewReasonCodes.length && reviewReason.length < 3) {
        throw new HttpsError("invalid-argument", "Add a reviewer note addressing the remaining document findings.");
      }
      const expiryReviewEvidence = reviewerExpiryDate ? {
        source: "reviewer_confirmed",
        previousExpiryDate: currentExpiryDate || null,
        detectedExpiryDate: strictIsoDateKey(freshSubmission.detectedExpiryDate) || null,
        appliedExpiryDate,
        reviewerEmployeeId: actor.employeeId,
        reviewedAt: verifiedAt,
        decision: "approve",
      } : null;
      reviewResolution = {
        originalReviewReasonCodes,
        resolvedReviewReasonCodes,
        remainingReviewReasonCodes,
        reviewerConfirmedExpiry: !!reviewerExpiryDate,
        previousExpiryDate: currentExpiryDate || null,
        detectedExpiryDate: strictIsoDateKey(freshSubmission.detectedExpiryDate) || null,
        appliedExpiryDate: appliedExpiryDate || null,
        appliedExpirySource: appliedExpirySource || "",
        expiryReviewEvidence,
      };
      if (submissionKind === "booking") {
        await stagePersonnelDecisionNotification(transaction, {
          submission: freshSubmission,
          submissionId: ref.id,
          submissionKind,
          decision: "approve",
        });
      }
      let updated;
      if (submissionKind === "booking") {
        if (requirement.bookingPolicy !== "bookable" && requirement.bookable !== true) throw new HttpsError("failed-precondition", "Booking is no longer enabled for this requirement.");
        const status = resolvePersonnelCredentialStatus({
          asOfDate: actor.todayDateKey,
          requirementKey: key,
          warningDays: requirement.warningDays,
          required: existing.required !== false,
          hasCredential: index >= 0,
          expiryRequired: requirement.expiryRequired !== false,
          expiryDate: existing.expiryDate,
          bookingApproved: true,
          bookingDate: freshSubmission.bookingDate,
        });
        previousEvidenceId = cleanText(existing.bookingEvidenceSubmissionId, 160);
        updated = {
          ...existing,
          certificateKey: key,
          certificateName: cleanText(existing.certificateName || existing.certificate || requirement.displayName || key, 140),
          certificate: cleanText(existing.certificate || existing.certificateName || requirement.displayName || key, 140),
          itemType: existing.itemType || "Certificate",
          required: existing.required !== false,
          bookingDate: freshSubmission.bookingDate,
          status: status.status,
          employeeVisibleStatus: status.status,
          bookingEvidenceSubmissionId: ref.id,
          bookingVerificationStatus: "verified",
          bookingVerifiedAt: verifiedAt,
          bookingVerifiedBy: actor.employeeId,
        };
      } else {
        const status = resolvePersonnelCredentialStatus({
          asOfDate: actor.todayDateKey,
          requirementKey: key,
          warningDays: requirement.warningDays,
          required: existing.required !== false,
          hasCredential: true,
          expiryRequired,
          expiryDate: appliedExpiryDate,
        });
        previousEvidenceId = cleanText(existing.evidenceSubmissionId, 160);
        updated = {
          ...existing,
          certificateKey: key,
          certificateName: cleanText(existing.certificateName || existing.certificate || requirement.displayName || key, 140),
          certificate: cleanText(existing.certificate || existing.certificateName || requirement.displayName || key, 140),
          itemType: existing.itemType || (key === "scfhs_license" ? "License" : "Certificate"),
          required: existing.required !== false,
          expiryDate: appliedExpiryDate || null,
          expirySource: appliedExpirySource,
          expiryReviewEvidence,
          bookingDate: null,
          status: status.status,
          employeeVisibleStatus: status.status,
          evidenceSubmissionId: ref.id,
          verificationStatus: freshSubmission.verification?.status === "officially_verified"
            ? "officially_verified"
            : automated ? "internally_verified" : "verified",
          verificationMethod: freshSubmission.verification?.status === "officially_verified"
            ? "official_source"
            : automated ? "internal_document_intelligence" : "personnel_review",
          documentDetails: freshSubmission.documentDetails && typeof freshSubmission.documentDetails === "object"
            ? {
              ...freshSubmission.documentDetails,
              appliedExpiryDate: appliedExpiryDate || null,
              appliedExpirySource,
            }
            : null,
          verifiedAt,
          verifiedBy: actor.employeeId,
        };
      }
      if (index >= 0) items[index] = updated; else items.push(updated);
      const recalculated = applyBlocking(items, settings, requirementKey, catalog);
      transaction.set(fileRef, {
        employeeId: targetEmployeeId,
        employeeIdNormalized: targetEmployeeId,
        staffName: cleanText(file.staffName || freshSubmission.employeeName || targetEmployeeId, 180),
        items: recalculated.items,
        summary: recalculated.summary,
        restrictions: recalculated.restrictions,
        updatedAt: FieldValue.serverTimestamp(),
        sourceUpdatedAt: FieldValue.serverTimestamp(),
        lastPersonnelReviewAt: FieldValue.serverTimestamp(),
        ...(freshSubmission.submittedOnBehalf === true ? {} : { lastSelfServiceReviewAt: FieldValue.serverTimestamp() }),
      }, { merge: true });
      transaction.set(ref, {
        status: "approved",
        filingStatus: submissionKind === "booking" ? "not_required" : "pending",
        filedAt: null,
        filedBy: "",
        approvalMode: automated ? (freshSubmission.verification?.status === "officially_verified" ? "official_auto_approval" : "internal_auto_approval") : "human_review",
        ...(reviewerExpiryDate ? {
          expiryDate: appliedExpiryDate,
          expirySource: "reviewer_confirmed",
          reviewerConfirmedExpiryDate: appliedExpiryDate,
          expiryReviewEvidence,
        } : {}),
        reviewResolution: {
          resolvedReasonCodes: resolvedReviewReasonCodes,
          remainingReasonCodes: remainingReviewReasonCodes,
          reviewerConfirmedExpiry: !!reviewerExpiryDate,
        },
        reviewReason,
        reviewedAt: FieldValue.serverTimestamp(),
        reviewedBy: actor.employeeId,
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
    });

    let previousEvidenceCleanupPending = false;
    if (previousEvidenceId) {
      const cleanup = await supersedePreviousSubmission(previousEvidenceId, submissionKind === "booking" ? BOOKING_SUBMISSIONS : CREDENTIAL_SUBMISSIONS, ref.id);
      previousEvidenceCleanupPending = cleanup.pending === true;
    }
    await audit(actor, automated ? "personnel_submission_auto_approved" : "personnel_submission_approved", {
      targetEmployeeId,
      requirementKey: key,
      safeDetails: {
        submissionId: ref.id,
        submissionKind,
        previousEvidenceCleanupPending,
        approvalMode: automated ? (submission.verification?.status === "officially_verified" ? "official_auto_approval" : "internal_auto_approval") : "human_review",
        reviewerConfirmedExpiry: reviewResolution?.reviewerConfirmedExpiry === true,
        previousExpiryDate: reviewResolution?.previousExpiryDate || null,
        detectedExpiryDate: reviewResolution?.detectedExpiryDate || null,
        appliedExpiryDate: reviewResolution?.appliedExpiryDate || null,
        appliedExpirySource: reviewResolution?.appliedExpirySource || "",
        resolvedReviewReasonCodes: reviewResolution?.resolvedReviewReasonCodes || [],
        remainingReviewReasonCodes: reviewResolution?.remainingReviewReasonCodes || [],
      },
    });
    return { reviewed: true, decision: "approved", submissionId: ref.id, previousEvidenceCleanupPending };
  }

  async function listVerificationSources() {
    const snap = await db.collection(VERIFICATION_SOURCES).limit(100).get();
    const custom = new Map(snap.docs
      .filter((doc) => requirementKey(doc.id) !== "scfhs_license")
      .map((doc) => [doc.id, { id: doc.id, ...(doc.data() || {}) }]));
    const keys = new Set([...Object.keys(DEFAULT_VERIFICATION_SOURCES), ...custom.keys()]);
    return { sources: Array.from(keys).map((key) => mergeVerificationSource(key, custom.get(key) || null)).filter(Boolean) };
  }

  async function upsertVerificationSource(payload, actor) {
    const key = requirementKey(payload.requirementKey || payload.key);
    if (!key) throw new HttpsError("invalid-argument", "Requirement is required.");
    if (key === "scfhs_license") throw new HttpsError("failed-precondition", "Online verification is disabled for SCFHS in DutySync.");
    const hosts = Array.from(new Set((Array.isArray(payload.allowedHosts) ? payload.allowedHosts : [])
      .map((value) => cleanText(value, 255).toLowerCase().replace(/^https?:\/\//, "").split("/")[0])
      .filter((value) => /^[a-z0-9.-]+$/.test(value))))
      .slice(0, 12);
    const official = safeHttpsUrl(payload.officialUrl);
    if (payload.officialUrl && !official) throw new HttpsError("invalid-argument", "Official verification URL must use HTTPS.");
    if (official && hosts.length && !hostAllowed(official.host, hosts)) throw new HttpsError("invalid-argument", "Official verification URL must match an allowed host.");
    const ref = db.collection(VERIFICATION_SOURCES).doc(key);
    await ref.set({
      schemaVersion: SUBMISSION_SCHEMA_VERSION,
      requirementKey: key,
      displayName: cleanText(payload.displayName || key.replace(/_/g, " "), 140),
      allowedHosts: hosts,
      officialUrl: official?.href || "",
      enabled: payload.enabled !== false,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: actor.employeeId,
    }, { merge: true });
    await audit(actor, "verification_source_updated", { requirementKey: key, safeDetails: { allowedHosts: hosts, enabled: payload.enabled !== false } });
    return { source: { requirementKey: key, displayName: cleanText(payload.displayName || key.replace(/_/g, " "), 140), allowedHosts: hosts, officialUrl: official?.href || "", enabled: payload.enabled !== false } };
  }

  async function purgeEmployee(employeeId) {
    const [credentialSnap, bookingSnap] = await Promise.all([
      db.collection(CREDENTIAL_SUBMISSIONS).where("employeeId", "==", employeeId).get(),
      db.collection(BOOKING_SUBMISSIONS).where("employeeId", "==", employeeId).get(),
    ]);
    const docs = [...credentialSnap.docs, ...bookingSnap.docs];
    // Delete the employee storage prefix first. If secure storage cleanup fails,
    // keep Firestore metadata so no untracked/orphaned Personnel object is created.
    await personnelStorageBucket().deleteFiles({ prefix: `${STORAGE_ROOT}/${employeeId}/`, force: true });
    for (let index = 0; index < docs.length; index += 400) {
      const batch = db.batch();
      docs.slice(index, index + 400).forEach((doc) => batch.delete(doc.ref));
      await batch.commit();
    }
    return { submissionsDeleted: docs.length };
  }

  async function inspectCredentialForEmployee(payload, targetActor) {
    return inspectSubmissionEvidence(payload, targetActor, true);
  }

  async function submitCredentialForEmployee(payload, targetActor, controlActor) {
    return submit(payload, targetActor, "credential", controlActor);
  }

  async function handleSelf(action, payload, actor) {
    if (action === "portal_state") return portalState(actor);
    if (action === "inspect_submission_evidence") return inspectSubmissionEvidence(payload, actor);
    if (action === "submit_credential") return submit(payload, actor, "credential");
    if (action === "submit_booking") return submit(payload, actor, "booking");
    if (action === "cancel_submission") return cancelSubmission(payload, actor);
    if (action === "get_my_submission_file") return getMySubmissionFile(payload, actor);
    if (action === "get_my_submission_preview") return getMySubmissionPreview(payload, actor);
    throw new HttpsError("invalid-argument", "Unsupported Personnel File self-service action.");
  }

  async function handleControl(action, payload, actor) {
    if (action === "list_review_queue") return listReviewQueue(actor);
    if (action === "list_booking_register") return listBookingRegister(actor, payload);
    if (action === "acknowledge_submission") return acknowledgeSubmission(payload, actor);
    if (action === "record_submission_share") return recordSubmissionShare(payload, actor);
    if (action === "review_submission") return reviewSubmission(payload, actor);
    if (action === "recheck_submission_verification") return recheckSubmissionVerification(payload, actor);
    if (action === "list_verification_sources") return listVerificationSources();
    if (action === "upsert_verification_source") return upsertVerificationSource(payload, actor);
    if (action === "get_submission_file") return getSubmissionFileForControl(payload);
    if (action === "get_submission_preview") return getSubmissionPreviewForControl(payload);
    if (action === "list_lifecycle_issues") return listLifecycleIssues();
    if (action === "retry_storage_cleanup") return retryStorageCleanup(payload, actor);
    if (action === "list_filing_queue") return listFilingQueue(actor);
    if (action === "mark_submission_filed") return markSubmissionFiled(payload, actor);
    throw new HttpsError("invalid-argument", "Unsupported Personnel File control action.");
  }

  return {
    selfActions,
    controlActions,
    handleSelf,
    handleControl,
    listReviewQueue,
    listBookingRegister,
    hydrateCurrentFileItems,
    listFilingQueue,
    markSubmissionFiled,
    listLifecycleIssues,
    inspectCredentialForEmployee,
    submitCredentialForEmployee,
    purgeEmployee,
  };
}

module.exports = {
  SUBMISSION_SCHEMA_VERSION,
  CREDENTIAL_SUBMISSIONS,
  BOOKING_SUBMISSIONS,
  VERIFICATION_SOURCES,
  STORAGE_ROOT,
  MAX_FILE_BYTES,
  detectSubmissionFileType,
  estimatePdfPageCount,
  DEFAULT_VERIFICATION_SOURCES,
  extractPdfVerificationSignals,
  extractPdfAcroFormSignalsFromText,
  extractPdfTextOperatorSignals,
  extractVerificationUrls,
  parseSaudiHeartVerificationHtml,
  shaCredentialStatusDisposition,
  lifeSupportCourseFamily,
  buildVerificationCandidate,
  comparePersonName,
  parseShaDate,
  parseDocumentDate,
  extractLookupValue,
  buildCertificateFacts,
  officialVerificationDisposition,
  officialAutoApprovalEligibleForSubmission,
  internalAutoApprovalEligibleForSubmission,
  trustedAhaBarcodeUrl,
  trustedAhaOfficialCardUrl,
  trustedAhaEmployerActionUrl,
  trustedShaResultUrl,
  trustedShaFormAction,
  trustedShaIdResultUrl,
  extractAhaCodeFromTrustedUrl,
  extractAhaQrCardUid,
  fetchTrustedAhaOfficialCard,
  ahaFormDescriptor,
  parseAhaEmployerVerificationHtml,
  fetchTrustedAhaByCode,
  shaFormDescriptor,
  responseCookieHeader,
  fetchTrustedShaById,
  fetchTrustedShaIdResult,
  resolveSubmissionVerification,
  fetchTrustedShaHtml,
  decodeSubmissionBase64,
  safeHttpsUrl,
  buildSubmissionPrecheck,
  publicVerification,
  submissionAllowedForStatus,
  lifeSupportBookingWindowForDate,
  fifthThursdayOfPeriod,
  personnelPeriodForDate,
  createPersonnelSubmissionService,
};
