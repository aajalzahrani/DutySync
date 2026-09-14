"use strict";

const crypto = require("crypto");
const zlib = require("zlib");

const SUBMISSION_SCHEMA_VERSION = 1;
const CREDENTIAL_SUBMISSIONS = "personnelCredentialSubmissions";
const BOOKING_SUBMISSIONS = "personnelBookingSubmissions";
const VERIFICATION_SOURCES = "personnelVerificationSources";
const STORAGE_ROOT = "personnel-submissions";
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_OCR_CHARS = 6000;
const MAX_EMPLOYEE_SUBMISSIONS = 100;
const MAX_REVIEW_QUEUE = 100;
const MAX_LIFECYCLE_QUEUE = 100;
const MAX_VERIFICATION_SIGNAL_CHARS = 40000;
const MAX_VERIFIER_RESPONSE_CHARS = 300000;
const HEART_REQUIREMENT_KEYS = new Set(["bls_certificate", "acls_certificate", "pals_certificate", "nrp_certificate"]);
const SHA_SEARCH_URL = "https://shacpr.org.sa/Certificates/VerifyECertificate";
const AHA_VERIFY_URL = "https://ecards.heart.org/student/myecards";
const SCFHS_VERIFY_URL = "https://scfhs.org.sa/portaleservices/Pages/RegistrationValidity.aspx?lang=en-us";
const SHA_EXPECTED_COURSE = Object.freeze({
  bls_certificate: "bls",
  acls_certificate: "acls",
  pals_certificate: "pals",
  nrp_certificate: "nrp",
});
const DEFAULT_VERIFICATION_SOURCES = Object.freeze({
  bls_certificate: Object.freeze({ requirementKey: "bls_certificate", displayName: "BLS Certificate", officialUrl: SHA_SEARCH_URL, allowedHosts: ["shacpr.org.sa", "heart.org"], enabled: true, verificationMode: "auto_or_assisted", providerOptions: [Object.freeze({ provider: "sha", displayName: "Saudi Heart Association", officialUrl: SHA_SEARCH_URL }), Object.freeze({ provider: "aha", displayName: "American Heart Association", officialUrl: AHA_VERIFY_URL })] }),
  acls_certificate: Object.freeze({ requirementKey: "acls_certificate", displayName: "ACLS Certificate", officialUrl: SHA_SEARCH_URL, allowedHosts: ["shacpr.org.sa", "heart.org"], enabled: true, verificationMode: "auto_or_assisted", providerOptions: [Object.freeze({ provider: "sha", displayName: "Saudi Heart Association", officialUrl: SHA_SEARCH_URL }), Object.freeze({ provider: "aha", displayName: "American Heart Association", officialUrl: AHA_VERIFY_URL })] }),
  pals_certificate: Object.freeze({ requirementKey: "pals_certificate", displayName: "PALS Certificate", officialUrl: SHA_SEARCH_URL, allowedHosts: ["shacpr.org.sa", "heart.org"], enabled: true, verificationMode: "auto_or_assisted", providerOptions: [Object.freeze({ provider: "sha", displayName: "Saudi Heart Association", officialUrl: SHA_SEARCH_URL }), Object.freeze({ provider: "aha", displayName: "American Heart Association", officialUrl: AHA_VERIFY_URL })] }),
  nrp_certificate: Object.freeze({ requirementKey: "nrp_certificate", displayName: "NRP Certificate", officialUrl: SHA_SEARCH_URL, allowedHosts: ["shacpr.org.sa", "heart.org"], enabled: true, verificationMode: "auto_or_assisted", providerOptions: [Object.freeze({ provider: "sha", displayName: "Saudi Heart Association", officialUrl: SHA_SEARCH_URL }), Object.freeze({ provider: "aha", displayName: "American Heart Association", officialUrl: AHA_VERIFY_URL })] }),
  scfhs_license: Object.freeze({ requirementKey: "scfhs_license", displayName: "SCFHS License", officialUrl: SCFHS_VERIFY_URL, allowedHosts: ["scfhs.org.sa"], enabled: true, verificationMode: "assisted", providerOptions: [Object.freeze({ provider: "scfhs", displayName: "Saudi Commission for Health Specialties", officialUrl: SCFHS_VERIFY_URL })] }),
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
    return { href: parsed.href.slice(0, 1500), host: parsed.hostname.toLowerCase() };
  } catch {
    return null;
  }
}

function hostAllowed(host, allowedHosts) {
  const normalized = String(host || "").toLowerCase();
  return (allowedHosts || []).some((allowed) => normalized === allowed || normalized.endsWith(`.${allowed}`));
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

function extractPdfVerificationSignals(buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) return "";
  const parts = [];
  const raw = buffer.toString("latin1");
  const rawPrintable = printableSignalText(raw);
  if (rawPrintable) parts.push(rawPrintable.slice(0, 14000));
  const streamPattern = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match;
  let count = 0;
  let totalInflated = 0;
  while ((match = streamPattern.exec(raw)) && count < 40 && totalInflated < 2 * 1024 * 1024) {
    count += 1;
    const prefix = raw.slice(Math.max(0, match.index - 500), match.index);
    let content = Buffer.from(match[1], "latin1");
    try {
      if (/\/FlateDecode\b/.test(prefix)) content = zlib.inflateSync(content, { maxOutputLength: 1024 * 1024 });
    } catch {
      continue;
    }
    totalInflated += content.length;
    const text = printableSignalText(content.toString("latin1"));
    if (text) parts.push(text.slice(0, 10000));
  }
  return parts.join(" ").slice(0, MAX_VERIFICATION_SIGNAL_CHARS);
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
    /https:\/\/[A-Za-z0-9.-]+\/[A-Za-z0-9_~:/?#\[\]@!$&'()*+,;=%.-]*/gi,
    /(?:www\.)?shacpr\.org\.sa\/[A-Za-z0-9_~:/?#\[\]@!$&'()*+,;=%.-]*/gi,
    /(?:www\.)?ecards\.heart\.org\/[A-Za-z0-9_~:/?#\[\]@!$&'()*+,;=%.-]*/gi,
    /(?:www\.)?heart\.org\/[A-Za-z0-9_~:/?#\[\]@!$&'()*+,;=%.-]*/gi,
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
  return Array.from(new Set(String(value || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9 ]+/g, " ").split(/\s+/).filter((token) => token.length >= 2)));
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
  return `${match[3]}-${month}-${String(match[1]).padStart(2, "0")}`;
}

function htmlToCompactText(html) {
  return decodeHtmlEntities(String(html || ""))
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseSaudiHeartVerificationHtml(html) {
  const text = htmlToCompactText(html).slice(0, MAX_VERIFIER_RESPONSE_CHARS);
  if (/Invalid\s+eCertificate\s+ID/i.test(text) || /Invalid\s+Certificate/i.test(text)) {
    return { status: "invalid", holderName: "", courseName: "", validFrom: "", expiryDate: "" };
  }
  const holder = text.match(/Certificate\s+Holder\s+Name:\s*(.*?)\s+Course\s+Name:/i)?.[1] || "";
  const course = text.match(/Course\s+Name:\s*(.*?)\s+Certificate\s+Valid\s+From:/i)?.[1] || "";
  const validFromRaw = text.match(/Certificate\s+Valid\s+From:\s*(.*?)\s+Certificate\s+Expiry\s+Date:/i)?.[1] || "";
  const expiryRaw = text.match(/Certificate\s+Expiry\s+Date:\s*([^<]{1,80}?)(?:\s+About\s+Us|\s+Popular\s+Courses|\s+Search\s+E-Certificate|$)/i)?.[1] || "";
  if (!holder || !course || !expiryRaw) return { status: "inconclusive", holderName: cleanText(holder, 180), courseName: cleanText(course, 140), validFrom: parseShaDate(validFromRaw), expiryDate: parseShaDate(expiryRaw) };
  return { status: "found", holderName: cleanText(holder, 180), courseName: cleanText(course, 140), validFrom: parseShaDate(validFromRaw), expiryDate: parseShaDate(expiryRaw) };
}

function expectedCourseMatches(key, courseName) {
  const expected = SHA_EXPECTED_COURSE[key];
  return expected ? cleanText(courseName, 180).toLowerCase().includes(expected) : null;
}

function trustedShaResultUrl(raw) {
  const parsed = safeHttpsUrl(raw);
  if (!parsed || !hostAllowed(parsed.host, ["shacpr.org.sa"])) return null;
  const url = new URL(parsed.href);
  if (!/^\/Certificates\/VerifyCertificate$/i.test(url.pathname)) return null;
  if (!cleanText(url.searchParams.get("param"), 600)) return null;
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
    if (!response.ok) throw new Error(`sha_http_${response.status}`);
    const contentLength = Number(response.headers.get("content-length") || 0);
    if (contentLength > 1024 * 1024) throw new Error("sha_response_too_large");
    return (await response.text()).slice(0, MAX_VERIFIER_RESPONSE_CHARS);
  }
  throw new Error("sha_redirect_limit");
}

function extractLookupValue(text, provider) {
  const signal = String(text || "");
  if (provider === "aha") {
    return cleanText(signal.match(/\becard\s*(?:code|id)?\s*[:#]?\s*([A-Za-z0-9-]{6,40})\b/i)?.[1], 80);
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

function buildVerificationCandidate({ key, signalText, legacyVerificationUrl, source }) {
  if (!source || source.enabled === false) return null;
  const urls = extractVerificationUrls(signalText);
  const legacy = legacyVerificationUrl?.href ? legacyVerificationUrl : null;
  if (legacy) urls.unshift(legacy);
  const shaDirect = urls.map((value) => trustedShaResultUrl(value.href)).find(Boolean) || null;
  const lowerSignal = String(signalText || "").toLowerCase();
  if (key === "scfhs_license") {
    return { provider: "scfhs", providerName: "Saudi Commission for Health Specialties", mode: "assisted", status: "assisted", officialUrl: SCFHS_VERIFY_URL, directUrl: "", lookupLabel: "Registration / file number", lookupValue: extractLookupValue(signalText, "scfhs"), alternatives: [] };
  }
  if (!HEART_REQUIREMENT_KEYS.has(key)) return null;
  const ahaDetected = /american\s+heart\s+association|ecards\.heart\.org|heart\.org\/rqiverify|\baha\b/i.test(lowerSignal);
  const shaDetected = !!shaDirect || /saudi\s+heart\s+association|shacpr\.org\.sa|ksa\s*cpr|\bsha\s+(?:bls|acls|pals|nrp)/i.test(lowerSignal);
  if (shaDirect || (shaDetected && !ahaDetected)) {
    return { provider: "sha", providerName: "Saudi Heart Association", mode: shaDirect ? "automatic" : "assisted", status: shaDirect ? "auto_pending" : "assisted", officialUrl: shaDirect?.href || SHA_SEARCH_URL, directUrl: shaDirect?.href || "", lookupLabel: "eCertificate ID", lookupValue: "", alternatives: [{ provider: "aha", providerName: "American Heart Association", officialUrl: AHA_VERIFY_URL }] };
  }
  if (ahaDetected) {
    return { provider: "aha", providerName: "American Heart Association", mode: "assisted", status: "assisted", officialUrl: AHA_VERIFY_URL, directUrl: "", lookupLabel: "eCard code", lookupValue: extractLookupValue(signalText, "aha"), alternatives: [{ provider: "sha", providerName: "Saudi Heart Association", officialUrl: SHA_SEARCH_URL }] };
  }
  return { provider: "heart_unknown", providerName: "Heart certificate", mode: "assisted", status: "assisted", officialUrl: SHA_SEARCH_URL, directUrl: "", lookupLabel: "", lookupValue: "", alternatives: [{ provider: "aha", providerName: "American Heart Association", officialUrl: AHA_VERIFY_URL }] };
}

async function resolveSubmissionVerification({ key, buffer, ocrText, legacyVerificationUrl, source, employeeName, expiryDate }) {
  const signalText = `${cleanText(ocrText, MAX_OCR_CHARS)} ${extractPdfVerificationSignals(buffer)}`.slice(0, MAX_VERIFICATION_SIGNAL_CHARS);
  const candidate = buildVerificationCandidate({ key, signalText, legacyVerificationUrl, source });
  if (!candidate) return null;
  const result = { ...candidate, checkedAt: null, holderName: "", courseName: "", validFrom: "", expiryDate: "", nameMatched: null, courseMatched: null, expiryMatched: null, errorCode: "" };
  if (candidate.provider !== "sha" || !candidate.directUrl) return result;
  try {
    const html = await fetchTrustedShaHtml(candidate.directUrl);
    const parsed = parseSaudiHeartVerificationHtml(html);
    result.checkedAt = new Date().toISOString();
    result.holderName = parsed.holderName || "";
    result.courseName = parsed.courseName || "";
    result.validFrom = parsed.validFrom || "";
    result.expiryDate = parsed.expiryDate || "";
    if (parsed.status === "invalid") {
      result.status = "official_invalid";
      return result;
    }
    result.nameMatched = comparePersonName(employeeName, parsed.holderName);
    result.courseMatched = expectedCourseMatches(key, parsed.courseName);
    result.expiryMatched = parsed.expiryDate && expiryDate ? parsed.expiryDate === expiryDate : null;
    if (parsed.status === "found" && result.nameMatched === true && result.courseMatched === true && result.expiryMatched === true) {
      result.status = "officially_verified";
    } else if (parsed.status === "found" && (result.nameMatched === false || result.courseMatched === false || result.expiryMatched === false)) {
      result.status = "official_mismatch";
    } else {
      result.status = "needs_review";
    }
    return result;
  } catch (error) {
    result.status = "source_unavailable";
    result.errorCode = cleanText(error?.name === "AbortError" ? "timeout" : error?.message || "verification_unavailable", 100);
    return result;
  }
}

function requirementKeywords(key) {
  return OFFICIAL_KEYWORDS[key] || [];
}

function buildSubmissionPrecheck({ requirement, ocrText, employeeId, verificationUrl, verificationSource, fileFamily }) {
  const normalizedOcr = cleanText(ocrText, MAX_OCR_CHARS).toLowerCase();
  const keywords = requirementKeywords(requirement.key);
  const keywordMatched = keywords.length ? keywords.some((value) => normalizedOcr.includes(value)) : null;
  const employeeDigits = String(employeeId || "").replace(/\D/g, "");
  const ocrDigits = normalizedOcr.replace(/\D/g, "");
  const employeeIdMatched = employeeDigits ? ocrDigits.includes(employeeDigits) : null;
  const sourceHosts = Array.isArray(verificationSource?.allowedHosts)
    ? verificationSource.allowedHosts.map((value) => cleanText(value, 255).toLowerCase()).filter(Boolean)
    : [];
  const verificationSourceMatched = verificationUrl && sourceHosts.length
    ? hostAllowed(verificationUrl.host, sourceHosts)
    : false;
  const imageOcrAvailable = fileFamily === "image" && normalizedOcr.length > 0;
  const supported = imageOcrAvailable
    && (keywordMatched !== false)
    && (employeeIdMatched === true || verificationSourceMatched === true);
  return {
    outcome: supported ? "auto_supported_needs_review" : "needs_review",
    autoApproval: false,
    fileSignatureVerified: true,
    imageOcrAvailable,
    keywordMatched,
    employeeIdMatched,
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

function publicSubmission(doc) {
  const data = doc.data ? doc.data() : doc;
  const id = doc.id || data.id || "";
  return {
    id,
    submissionKind: cleanText(data.submissionKind, 30),
    requirementKey: cleanText(data.requirementKey, 90),
    requirementName: cleanText(data.requirementName, 140),
    status: cleanText(data.status, 40),
    expiryDate: data.expiryDate || null,
    bookingDate: data.bookingDate || null,
    fileName: cleanText(data.fileName, 140),
    contentType: cleanText(data.contentType, 80),
    byteSize: Number(data.byteSize || 0),
    verificationUrl: cleanText(data.verificationUrl, 1500),
    verification: data.verification && typeof data.verification === "object" ? data.verification : null,
    precheck: data.precheck || null,
    submittedAt: data.submittedAt || null,
    reviewedAt: data.reviewedAt || null,
    reviewReason: cleanText(data.reviewReason, 500),
    storageAvailable: !!data.storagePath,
    storageDeletionPending: data.storageDeletionPending === true,
    storageDeletionReason: cleanText(data.storageDeletionReason, 120),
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
  } = options;
  const FieldValue = admin.firestore.FieldValue;
  const Timestamp = admin.firestore.Timestamp;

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

  const selfActions = new Set(["portal_state", "submit_credential", "submit_booking", "cancel_submission", "get_my_submission_file"]);
  const controlActions = new Set(["list_review_queue", "review_submission", "list_verification_sources", "upsert_verification_source", "get_submission_file", "list_lifecycle_issues", "retry_storage_cleanup"]);

  async function assignmentState(employeeId) {
    const snap = await db.collection("personnelRequirementAssignments").doc(employeeId).get();
    return snap.exists && snap.data()?.requirements && typeof snap.data().requirements === "object" ? snap.data().requirements : {};
  }

  async function loadVerificationSource(key) {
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
      return {
        key,
        displayName: cleanText(requirement.displayName || key, 140),
        documentType: cleanText(requirement.documentType || "pdf", 40),
        expiryRequired: requirement.expiryRequired !== false,
        bookingPolicy: cleanText(requirement.bookingPolicy || "unconfigured", 40),
        bookable: requirement.bookingPolicy === "bookable" || requirement.bookable === true,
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

  async function resolveRequirement(actor, rawKey) {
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
    if (!builtin && !assigned && !current) throw new HttpsError("permission-denied", "This Personnel File requirement is not assigned to your account.");
    return { key, requirement, current, assigned, file };
  }

  async function pendingSubmissionExists(employeeId, key, collectionName) {
    const snap = await db.collection(collectionName).where("employeeId", "==", employeeId).limit(MAX_EMPLOYEE_SUBMISSIONS).get();
    return snap.docs.some((doc) => requirementKey(doc.data()?.requirementKey) === key && ["uploading", "needs_review"].includes(cleanText(doc.data()?.status, 40)));
  }

  async function submit(payload, actor, submissionKind) {
    const { key, requirement, current, assigned } = await resolveRequirement(actor, payload.requirementKey);
    if (submissionKind === "credential" && current && !submissionAllowedForStatus(current?.status || current?.employeeVisibleStatus, true)) {
      throw new HttpsError("failed-precondition", "This credential is current and is not yet eligible for replacement.");
    }
    if (submissionKind === "booking" && requirement.bookingPolicy !== "bookable" && requirement.bookable !== true) {
      throw new HttpsError("failed-precondition", "Booking evidence is not enabled for this requirement.");
    }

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
    const pdfPageCount = detected.family === "pdf" ? estimatePdfPageCount(buffer) : 0;
    const maxPages = Math.max(1, Math.min(5, Number(requirement.maxPages || 1)));
    if (pdfPageCount > 0 && pdfPageCount > maxPages) {
      throw new HttpsError("invalid-argument", `This requirement accepts up to ${maxPages} PDF page${maxPages === 1 ? "" : "s"}.`);
    }

    const today = actor.todayDateKey;
    let expiryDate = null;
    let bookingDate = null;
    if (submissionKind === "credential" && requirement.expiryRequired !== false) {
      expiryDate = isoDateKey(payload.expiryDate);
      if (!expiryDate) throw new HttpsError("invalid-argument", "Select the credential expiry date.");
      if (expiryDate < today) throw new HttpsError("invalid-argument", "The replacement credential expiry date cannot be in the past.");
    }
    if (submissionKind === "booking") {
      bookingDate = isoDateKey(payload.bookingDate);
      if (!bookingDate) throw new HttpsError("invalid-argument", "Select the confirmed booking date.");
      if (bookingDate < today) throw new HttpsError("invalid-argument", "The booking date cannot be in the past.");
    }

    const collectionName = submissionKind === "booking" ? BOOKING_SUBMISSIONS : CREDENTIAL_SUBMISSIONS;
    if (await pendingSubmissionExists(actor.employeeId, key, collectionName)) {
      throw new HttpsError("already-exists", "A submission for this item is already waiting for review.");
    }

    const verificationUrl = safeHttpsUrl(payload.verificationUrl);
    if (payload.verificationUrl && !verificationUrl) throw new HttpsError("invalid-argument", "Verification links must use HTTPS.");
    const verificationSource = await loadVerificationSource(key);
    const ocrText = cleanText(payload.ocrText, MAX_OCR_CHARS);
    const employeeName = cleanText(actor.data?.fullName || actor.data?.employeeName || actor.data?.name || actor.employeeId, 180);
    const verification = submissionKind === "credential" && verificationSource
      ? await resolveSubmissionVerification({ key, buffer, ocrText, legacyVerificationUrl: verificationUrl, source: verificationSource, employeeName, expiryDate })
      : null;
    const trustedVerificationUrl = safeHttpsUrl(verification?.directUrl || verification?.officialUrl || "");
    const precheck = {
      ...buildSubmissionPrecheck({ requirement: { ...requirement, key }, ocrText, employeeId: actor.employeeId, verificationUrl: trustedVerificationUrl, verificationSource, fileFamily: detected.family }),
      pdfPageCount: pdfPageCount || null,
      pdfPageCountVerified: detected.family === "pdf" ? pdfPageCount > 0 : null,
      maxPages,
      verificationStatus: cleanText(verification?.status, 60),
      verificationProvider: cleanText(verification?.provider, 40),
    };

    const ref = db.collection(collectionName).doc();
    const path = `${STORAGE_ROOT}/${actor.employeeId}/${submissionKind}/${key}/${ref.id}.${detected.extension}`;
    const file = personnelStorageBucket().file(path);
    const hash = crypto.createHash("sha256").update(buffer).digest("hex").toUpperCase();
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
      bookingDate,
      fileName,
      contentType: detected.contentType,
      byteSize: buffer.length,
      sha256: hash,
      storagePath: path,
      storageDeletionPending: false,
      ocrText,
      ocrMode: detected.family === "image" ? (ocrText ? "device_image_ocr" : "device_image_ocr_unavailable") : "pdf_no_device_ocr",
      verificationUrl: cleanText(verification?.directUrl || verificationUrl?.href || "", 1500),
      verificationHost: cleanText(trustedVerificationUrl?.host || verificationUrl?.host || "", 255),
      verification,
      precheck,
      submittedAt,
      submittedByUid: cleanText(actor.callerUid, 180),
      submittedByEmployeeId: actor.employeeId,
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
            requirementKey: key,
            submissionId: ref.id,
          },
        },
      });
      await ref.set({ status: "needs_review", uploadedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    } catch (error) {
      const cleanup = await cleanupStoredEvidence(ref, { storagePath: path }, "upload_failed");
      await ref.set({ status: "upload_failed", uploadFailure: cleanText(error?.code || error?.message || "upload_failed", 180), storageDeletionPending: cleanup.pending, updatedAt: FieldValue.serverTimestamp() }, { merge: true }).catch(() => null);
      throw error;
    }

    await audit(actor, submissionKind === "booking" ? "booking_evidence_submitted" : "credential_replacement_submitted", {
      targetEmployeeId: actor.employeeId,
      requirementKey: key,
      source: "personnel_self_service",
      safeDetails: { submissionId: ref.id, contentType: detected.contentType, byteSize: buffer.length, precheck: precheck.outcome, verificationStatus: cleanText(verification?.status, 60), verificationProvider: cleanText(verification?.provider, 40) },
    });
    return { submission: publicSubmission({ id: ref.id, ...({ submissionKind, requirementKey: key, requirementName: requirement.displayName, status: "needs_review", expiryDate, bookingDate, fileName, contentType: detected.contentType, byteSize: buffer.length, verificationUrl: cleanText(verification?.directUrl || verificationUrl?.href || "", 1500), verification, precheck }) }) };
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
    if (!storagePath) {
      if (data?.storageDeletionPending === true) {
        await ref.set({ storageDeletionPending: false, storageDeletionReason: "", storageCleanupLastError: "", updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      }
      return { deleted: true, pending: false };
    }
    try {
      await personnelStorageBucket().file(storagePath).delete({ ignoreNotFound: true });
      await ref.set({
        storagePath: "",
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

  async function getMySubmissionFile(payload, actor) {
    const submissionKind = cleanText(payload.submissionKind, 30) === "booking" ? "booking" : "credential";
    const { ref, snap } = await locateOwnSubmission(actor, payload.submissionId, submissionKind);
    return loadSubmissionFile(ref, snap.data() || {});
  }

  async function listReviewQueue() {
    const [credentialSnap, bookingSnap] = await Promise.all([
      db.collection(CREDENTIAL_SUBMISSIONS).where("status", "==", "needs_review").limit(MAX_REVIEW_QUEUE).get(),
      db.collection(BOOKING_SUBMISSIONS).where("status", "==", "needs_review").limit(MAX_REVIEW_QUEUE).get(),
    ]);
    return {
      submissions: [...credentialSnap.docs, ...bookingSnap.docs]
        .map((doc) => ({ ...publicSubmission(doc), employeeId: cleanText(doc.data()?.employeeId, 100), employeeName: cleanText(doc.data()?.employeeName, 180), ocrText: cleanText(doc.data()?.ocrText, MAX_OCR_CHARS) }))
        .sort((a, b) => timestampMillis(b.submittedAt) - timestampMillis(a.submittedAt))
        .slice(0, MAX_REVIEW_QUEUE),
    };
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

  async function supersedePreviousSubmission(previousId, collectionName, replacementId) {
    if (!previousId || previousId === replacementId) return { pending: false };
    const ref = db.collection(collectionName).doc(previousId);
    const snap = await ref.get();
    if (!snap.exists) return { pending: false };
    const data = snap.data() || {};
    await ref.set({ status: "superseded", supersededBy: replacementId, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    return cleanupStoredEvidence(ref, data, "superseded_evidence");
  }

  async function reviewSubmission(payload, actor) {
    const decision = cleanText(payload.decision, 40).toLowerCase();
    if (!["approve", "reject", "request_new_document"].includes(decision)) throw new HttpsError("invalid-argument", "Review decision must be approve, reject, or request a new document.");
    const reviewReason = cleanText(payload.reviewReason, 500);
    if (decision !== "approve" && reviewReason.length < 3) throw new HttpsError("invalid-argument", "Add a short review reason before returning or rejecting a document.");
    const { ref, snap, submissionKind } = await locateSubmissionForReview(payload);
    const submission = snap.data() || {};
    if (cleanText(submission.status, 40) !== "needs_review") throw new HttpsError("failed-precondition", "This submission has already been reviewed.");
    const targetEmployeeId = cleanText(submission.employeeId, 100);
    const key = requirementKey(submission.requirementKey);

    if (decision === "reject" || decision === "request_new_document") {
      const status = decision === "request_new_document" ? "changes_requested" : "rejected";
      await ref.set({
        status,
        reviewReason,
        reviewedAt: FieldValue.serverTimestamp(),
        reviewedBy: actor.employeeId,
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      const cleanup = await cleanupStoredEvidence(ref, submission, status);
      await audit(actor, decision === "request_new_document" ? "personnel_submission_changes_requested" : "personnel_submission_rejected", {
        targetEmployeeId,
        requirementKey: key,
        safeDetails: { submissionId: ref.id, submissionKind, reviewReason, storageCleanupPending: cleanup.pending },
      });
      return { reviewed: true, decision, submissionId: ref.id, storageCleanupPending: cleanup.pending };
    }

    if (!submission.storagePath) throw new HttpsError("failed-precondition", "The submitted evidence is no longer available. Request a new document instead.");
    const [evidenceExists] = await personnelStorageBucket().file(submission.storagePath).exists();
    if (!evidenceExists) throw new HttpsError("failed-precondition", "The submitted evidence is missing from secure storage. Request a new document instead.");

    const settings = await loadSettings();
    const catalog = await listRequirementCatalog();
    const requirement = catalog.find((entry) => requirementKey(entry.key) === key) || { key, displayName: submission.requirementName || key, warningDays: 30, expiryRequired: true };
    const fileRef = db.collection("personnelFiles").doc(targetEmployeeId);
    let previousEvidenceId = "";

    await db.runTransaction(async (transaction) => {
      const [freshSubmissionSnap, fileSnap] = await Promise.all([transaction.get(ref), transaction.get(fileRef)]);
      const freshSubmission = freshSubmissionSnap.data() || {};
      if (!freshSubmissionSnap.exists || cleanText(freshSubmission.status, 40) !== "needs_review") throw new HttpsError("aborted", "Submission changed during review. Reload and try again.");
      const file = fileSnap.exists ? fileSnap.data() || {} : {};
      const items = Array.isArray(file.items) ? [...file.items] : [];
      const index = items.findIndex((item) => itemKey(item) === key);
      const existing = index >= 0 ? { ...items[index] } : {};
      const verifiedAt = Timestamp.now();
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
          expiryRequired: requirement.expiryRequired !== false,
          expiryDate: freshSubmission.expiryDate,
        });
        previousEvidenceId = cleanText(existing.evidenceSubmissionId, 160);
        updated = {
          ...existing,
          certificateKey: key,
          certificateName: cleanText(existing.certificateName || existing.certificate || requirement.displayName || key, 140),
          certificate: cleanText(existing.certificate || existing.certificateName || requirement.displayName || key, 140),
          itemType: existing.itemType || (key === "scfhs_license" ? "License" : "Certificate"),
          required: existing.required !== false,
          expiryDate: freshSubmission.expiryDate || null,
          bookingDate: null,
          status: status.status,
          employeeVisibleStatus: status.status,
          evidenceSubmissionId: ref.id,
          verificationStatus: "verified",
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
        lastSelfServiceReviewAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      transaction.set(ref, {
        status: "approved",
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
    await audit(actor, "personnel_submission_approved", { targetEmployeeId, requirementKey: key, safeDetails: { submissionId: ref.id, submissionKind, previousEvidenceCleanupPending } });
    return { reviewed: true, decision: "approved", submissionId: ref.id, previousEvidenceCleanupPending };
  }

  async function listVerificationSources() {
    const snap = await db.collection(VERIFICATION_SOURCES).limit(100).get();
    const custom = new Map(snap.docs.map((doc) => [doc.id, { id: doc.id, ...(doc.data() || {}) }]));
    const keys = new Set([...Object.keys(DEFAULT_VERIFICATION_SOURCES), ...custom.keys()]);
    return { sources: Array.from(keys).map((key) => mergeVerificationSource(key, custom.get(key) || null)).filter(Boolean) };
  }

  async function upsertVerificationSource(payload, actor) {
    const key = requirementKey(payload.requirementKey || payload.key);
    if (!key) throw new HttpsError("invalid-argument", "Requirement is required.");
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

  async function handleSelf(action, payload, actor) {
    if (action === "portal_state") return portalState(actor);
    if (action === "submit_credential") return submit(payload, actor, "credential");
    if (action === "submit_booking") return submit(payload, actor, "booking");
    if (action === "cancel_submission") return cancelSubmission(payload, actor);
    if (action === "get_my_submission_file") return getMySubmissionFile(payload, actor);
    throw new HttpsError("invalid-argument", "Unsupported Personnel File self-service action.");
  }

  async function handleControl(action, payload, actor) {
    if (action === "list_review_queue") return listReviewQueue();
    if (action === "review_submission") return reviewSubmission(payload, actor);
    if (action === "list_verification_sources") return listVerificationSources();
    if (action === "upsert_verification_source") return upsertVerificationSource(payload, actor);
    if (action === "get_submission_file") return getSubmissionFileForControl(payload);
    if (action === "list_lifecycle_issues") return listLifecycleIssues();
    if (action === "retry_storage_cleanup") return retryStorageCleanup(payload, actor);
    throw new HttpsError("invalid-argument", "Unsupported Personnel File control action.");
  }

  return {
    selfActions,
    controlActions,
    handleSelf,
    handleControl,
    listReviewQueue,
    listLifecycleIssues,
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
  extractVerificationUrls,
  parseSaudiHeartVerificationHtml,
  buildVerificationCandidate,
  comparePersonName,
  parseShaDate,
  resolveSubmissionVerification,
  fetchTrustedShaHtml,
  decodeSubmissionBase64,
  safeHttpsUrl,
  buildSubmissionPrecheck,
  submissionAllowedForStatus,
  createPersonnelSubmissionService,
};
