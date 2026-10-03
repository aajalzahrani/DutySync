"use strict";

const crypto = require("crypto");
const { renderPdfPagesIsolated } = require("./personnelPdfRasterizer");

const MAX_DOCUMENT_TEXT_CHARS = 40000;
const MAX_STORED_TEXT_CHARS = 6000;
const LIFE_SUPPORT_KEYS = new Set(["bls_certificate", "acls_certificate", "pals_certificate", "nrp_certificate"]);
const NO_DERIVED_EXPIRY_KEYS = new Set([
  ...LIFE_SUPPORT_KEYS,
  "scfhs_license",
  "medical_malpractice_insurance",
  "kfmc_id",
]);
const NON_CREDENTIAL_KEYS = new Set(["national_id", "iqama", "booking_proof"]);

const REVIEW_REASON_COPY = Object.freeze({
  document_unreadable: "Document text could not be read",
  unsupported_document_structure: "Document structure could not be verified",
  credential_type_ambiguous: "Certificate type is ambiguous",
  credential_type_unconfirmed: "Certificate type could not be confirmed",
  employee_identity_mismatch: "Employee reference does not match",
  employee_name_mismatch: "Certificate holder does not match",
  employee_identity_ambiguous: "Employee identity could not be confirmed",
  employee_id_missing: "Employee reference was not found",
  employee_name_approximate_only: "Employee name needs confirmation",
  conflicting_dates: "Document dates conflict",
  duplicate_possible: "This document was already submitted",
  ocr_low_confidence: "Document text needs confirmation",
  official_source_unavailable: "The official verification service is temporarily unavailable",
  official_source_requires_manual_confirmation: "Official verification requires review",
  scfhs_manual_confirmation_required: "SCFHS document review is required",
  manual_review_required: "Manual review is required",
  issuer_unconfirmed: "Issuer could not be confirmed",
  expiry_not_detected: "Expiry date could not be confirmed automatically",
  expiry_ambiguous: "Expiry date needs confirmation",
});

const BUILTIN_TYPE_EVIDENCE = Object.freeze({
  bls_certificate: ["basic life support", "bls provider", "bls certificate"],
  acls_certificate: ["advanced cardiovascular life support", "advanced cardiac life support", "acls provider", "acls certificate"],
  pals_certificate: ["pediatric advanced life support", "pals provider", "pals certificate"],
  nrp_certificate: ["neonatal resuscitation program", "neonatal resuscitation", "nrp certificate"],
  scfhs_license: ["saudi commission for health specialties", "scfhs registration", "scfhs license"],
  medical_malpractice_insurance: ["medical malpractice insurance", "professional indemnity insurance", "malpractice policy"],
  fire_response_certificate: ["fire response", "fire safety training", "fire response certificate"],
  disaster_management_certificate: ["disaster management", "disaster preparedness"],
  basic_infection_control_skills_license_bicsl: ["basic infection control skills license", "bicsl"],
  cyber_security_certificate: ["cyber security", "cybersecurity awareness", "cybersecurity course"],
  isbar_certificate: ["isbar", "online competency"],
  basic_radiation_safety_certificate: ["basic radiation safety", "radiation safety"],
  bg_machine_certificate: ["bg machine", "blood gas machine", "blood gas analyzer"],
  kfmc_id: ["king fahad medical city id", "kfmc id"],
});

let pdfTextRuntimePromise = null;

function normalizeEvidenceCharacters(value) {
  return String(value == null ? "" : value)
    .normalize("NFKC")
    .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (digit) => String(digit.charCodeAt(0) - 0x06F0))
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[\u2044\u2215\uFF0F]/g, "/")
    .replace(/\uFF0E/g, ".")
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, "");
}

function escapeRegExp(value) {
  return String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function repairSplitEvidenceKeywords(value) {
  let text = String(value == null ? "" : value);
  const keywords = [
    "certificate", "completion", "completed", "expiration", "expiry", "employee",
    "effective", "insurance", "policy", "issuer", "provider", "registration",
    "reference", "credential", "successful", "training", "participant",
  ];
  for (const keyword of keywords) {
    for (let split = 2; split <= keyword.length - 1; split += 1) {
      const left = escapeRegExp(keyword.slice(0, split));
      const right = escapeRegExp(keyword.slice(split));
      text = text.replace(new RegExp(`\\b${left}\\s+${right}\\b`, "giu"), keyword);
    }
  }
  return text;
}

function cleanText(value, maxLength = MAX_DOCUMENT_TEXT_CHARS) {
  return repairSplitEvidenceKeywords(normalizeEvidenceCharacters(value)).replace(/\s+/g, " ").trim().slice(0, maxLength);
}

function normalizeRequirementKey(value) {
  return cleanText(value, 100).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function normalizeEmployeeReference(value) {
  const compact = cleanText(value, 100).toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!compact) return "";
  return /^\d+$/.test(compact) ? compact.replace(/^0+(?=\d)/, "") : compact;
}

function personNameScript(value) {
  const text = String(value || "");
  if (/[\u0600-\u06FF]/.test(text)) return "arabic";
  if (/[A-Za-z]/.test(text)) return "latin";
  return "unknown";
}

function normalizeArabicName(value, maxLength = 240) {
  return cleanText(value, maxLength)
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, "")
    .replace(/\u0640/g, "")
    .replace(/[\u0622\u0623\u0625]/g, "\u0627")
    .replace(/\u0649/g, "\u064A")
    .replace(/\u0629/g, "\u0647")
    .replace(/[^\u0621-\u063A\u0641-\u064A0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeLatinName(value, maxLength = 240) {
  return cleanText(value, maxLength)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizedName(value, script = personNameScript(value), maxLength = 240) {
  if (script === "arabic") return normalizeArabicName(value, maxLength);
  if (script === "latin") return normalizeLatinName(value, maxLength);
  return "";
}

function nameTokens(value) {
  return Array.from(new Set(String(value || "").split(/\s+/).filter((token) => token.length >= 2)));
}

function tokenOverlapMatched(leftValue, rightValue, threshold = 0.8) {
  const left = nameTokens(leftValue);
  const right = nameTokens(rightValue);
  if (left.length < 2 || right.length < 2) return false;
  const rightSet = new Set(right);
  const common = left.filter((token) => rightSet.has(token)).length;
  return common / Math.min(left.length, right.length) >= threshold;
}

function transliterateArabicName(value) {
  const letters = {
    "\u0621": "A", "\u0622": "A", "\u0623": "A", "\u0624": "W", "\u0625": "A", "\u0626": "Y", "\u0627": "A",
    "\u0628": "B", "\u0629": "H", "\u062A": "T", "\u062B": "TH", "\u062C": "J", "\u062D": "H", "\u062E": "KH",
    "\u062F": "D", "\u0630": "TH", "\u0631": "R", "\u0632": "Z", "\u0633": "S", "\u0634": "SH", "\u0635": "S",
    "\u0636": "D", "\u0637": "T", "\u0638": "Z", "\u0639": "A", "\u063A": "GH", "\u0641": "F", "\u0642": "Q",
    "\u0643": "K", "\u0644": "L", "\u0645": "M", "\u0646": "N", "\u0647": "H", "\u0648": "W", "\u0649": "A", "\u064A": "Y",
  };
  return normalizeArabicName(value)
    .split("")
    .map((letter) => letter === " " ? " " : (letters[letter] || ""))
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

function phoneticNameTokens(value) {
  return nameTokens(value).map((token) => token.replace(/[AEIOUWY]/g, "")).filter((token) => token.length >= 1);
}

function phoneticNameMatched(leftValue, rightValue) {
  const left = phoneticNameTokens(leftValue);
  const right = phoneticNameTokens(rightValue);
  if (left.length < 2 || right.length < 2) return false;
  const rightSet = new Set(right);
  const common = left.filter((token) => rightSet.has(token)).length;
  return common / Math.min(left.length, right.length) >= 0.67;
}

function comparePersonNameEvidence(expected, actual) {
  const leftRaw = cleanText(expected, 240);
  const rightRaw = cleanText(actual, 240);
  if (!leftRaw || !rightRaw) return { matched: null, mode: "unresolved", basis: "name_missing" };
  const leftScript = personNameScript(leftRaw);
  const rightScript = personNameScript(rightRaw);
  if (leftScript === "unknown" || rightScript === "unknown") return { matched: null, mode: "unresolved", basis: "unsupported_name_script" };

  if (leftScript === rightScript) {
    if (leftRaw === rightRaw) return { matched: true, mode: "exact", basis: "exact_full_name" };
    const left = normalizedName(leftRaw, leftScript);
    const right = normalizedName(rightRaw, rightScript);
    if (left && left === right) return { matched: true, mode: "normalized", basis: "normalized_full_name" };
    if (tokenOverlapMatched(left, right)) return { matched: true, mode: "approximate", basis: "normalized_token_overlap" };
    return { matched: false, mode: "unresolved", basis: "same_language_name_mismatch" };
  }

  const arabic = leftScript === "arabic" ? leftRaw : rightRaw;
  const latin = leftScript === "latin" ? leftRaw : rightRaw;
  const transliterated = normalizeLatinName(transliterateArabicName(arabic));
  const normalizedLatin = normalizeLatinName(latin);
  const compactTransliterated = transliterated.replace(/\s+/g, "");
  const compactLatin = normalizedLatin.replace(/\s+/g, "");
  const matched = !!transliterated && (
    compactTransliterated === compactLatin
    || tokenOverlapMatched(transliterated, normalizedLatin, 0.67)
    || phoneticNameMatched(transliterated, normalizedLatin)
  );
  return matched
    ? { matched: true, mode: "bilingual_transliteration", basis: "arabic_latin_transliteration" }
    : { matched: false, mode: "unresolved", basis: "bilingual_name_mismatch" };
}

function comparePersonName(expected, actual) {
  return comparePersonNameEvidence(expected, actual).matched;
}

function lastDayOfMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function validDateParts(year, month, day) {
  const numericYear = Number(year);
  const numericMonth = Number(month);
  const numericDay = Number(day);
  if (numericYear < 2000 || numericYear > 2200 || numericMonth < 1 || numericMonth > 12) return "";
  if (numericDay < 1 || numericDay > lastDayOfMonth(numericYear, numericMonth)) return "";
  return `${numericYear}-${String(numericMonth).padStart(2, "0")}-${String(numericDay).padStart(2, "0")}`;
}

function normalizeDateCandidate(value) {
  return cleanText(value, 120)
    .replace(/^[\s([{]+|[\s)\]}]+$/g, "")
    .replace(/\s*([-\/.])\s*/g, "$1")
    .replace(/\s*,\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function monthNumber(value) {
  const raw = cleanText(value, 30).toLowerCase().replace(/[.\s]/g, "");
  const months = {
    jan: 1, january: 1,
    feb: 2, february: 2,
    mar: 3, march: 3,
    apr: 4, april: 4,
    may: 5,
    jun: 6, june: 6,
    jul: 7, july: 7,
    aug: 8, august: 8,
    sep: 9, sept: 9, september: 9,
    oct: 10, october: 10,
    nov: 11, november: 11,
    dec: 12, december: 12,
    "يناير": 1,
    "فبراير": 2,
    "مارس": 3,
    "ابريل": 4,
    "أبريل": 4,
    "مايو": 5,
    "يونيو": 6,
    "يوليو": 7,
    "اغسطس": 8,
    "أغسطس": 8,
    "سبتمبر": 9,
    "اكتوبر": 10,
    "أكتوبر": 10,
    "نوفمبر": 11,
    "ديسمبر": 12,
  };
  return months[raw] || 0;
}

function parseDocumentDate(value) {
  const raw = normalizeDateCandidate(value).replace(/^(\d{1,2})(?:st|nd|rd|th)\b/i, "$1");
  if (!raw) return "";
  let match = raw.match(/^(\d{4})[-\/.]([01]?\d)[-\/.]([0-3]?\d)$/);
  if (match) return validDateParts(match[1], match[2], match[3]);
  match = raw.match(/^([0-3]?\d)[-\/.]([0-3]?\d)[-\/.](\d{4})$/);
  if (match) {
    const dayFirst = validDateParts(match[3], match[2], match[1]);
    if (dayFirst) return dayFirst;
    return validDateParts(match[3], match[1], match[2]);
  }
  match = raw.match(/^([0-3]?\d)(?:st|nd|rd|th)?[-\s]*([A-Za-z\u0600-\u06FF]{3,12})[-\s]*(\d{4})$/iu);
  if (match) return validDateParts(match[3], monthNumber(match[2]), match[1]);
  match = raw.match(/^([A-Za-z\u0600-\u06FF]{3,12})[-\s]*([0-3]?\d)(?:st|nd|rd|th)?[-,\s]*(\d{4})$/iu);
  if (match) return validDateParts(match[3], monthNumber(match[1]), match[2]);
  match = raw.match(/^([A-Za-z\u0600-\u06FF]{3,12})[-\s]*(\d{4})$/iu);
  if (match) {
    const month = monthNumber(match[1]);
    if (month) return validDateParts(match[2], month, lastDayOfMonth(Number(match[2]), month));
  }
  match = raw.match(/^([01]?\d)[-\/.\s]+(\d{4})$/);
  if (match) {
    const month = Number(match[1]);
    if (month >= 1 && month <= 12) return validDateParts(match[2], month, lastDayOfMonth(Number(match[2]), month));
  }
  return "";
}

function plusOneCalendarYear(dateKey) {
  const match = String(dateKey || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return "";
  const year = Number(match[1]) + 1;
  const month = Number(match[2]);
  const day = Math.min(Number(match[3]), lastDayOfMonth(year, month));
  return validDateParts(year, month, day);
}

function datePatternSource() {
  const wordMonth = "[A-Za-z\\u0600-\\u06FF]{3,12}";
  return `(?:\\d{4}\\s*[-\\/.]\\s*\\d{1,2}\\s*[-\\/.]\\s*\\d{1,2}|\\d{1,2}\\s*[-\\/.]\\s*\\d{1,2}\\s*[-\\/.]\\s*\\d{4}|\\d{1,2}(?:st|nd|rd|th)?\\s*[- ]?\\s*${wordMonth}\\s*[-, ]?\\s*\\d{4}|${wordMonth}\\s*[- ]?\\s*\\d{1,2}(?:st|nd|rd|th)?\\s*[, -]?\\s*\\d{4}|${wordMonth}\\s*[- ]?\\s*\\d{4}|\\d{1,2}\\s*[-\\/. ]\\s*\\d{4})`;
}

function dateCandidates(text) {
  const source = cleanText(text);
  const pattern = new RegExp(`(${datePatternSource()})`, "giu");
  const candidates = [];
  for (const match of source.matchAll(pattern)) {
    const parsed = parseDocumentDate(match[1]);
    if (parsed) candidates.push({ value: parsed, raw: match[1], index: Number(match.index || 0) });
  }
  return candidates;
}

function boundedLabelSource(label) {
  return `(?<![\\p{L}\\p{N}_])(?:${label})(?![\\p{L}\\p{N}_])`;
}

function extractDateForLabels(text, labels) {
  const source = cleanText(text);
  const dateSource = datePatternSource();
  for (const label of labels) {
    const boundedLabel = boundedLabelSource(label);
    const direct = source.match(new RegExp(`${boundedLabel}\\s*(?:date)?\\s*[:#-]?\\s*[\\(\\[]?\\s*(${dateSource})\\s*[\\)\\]]?`, "iu"));
    const parsed = parseDocumentDate(direct?.[1]);
    if (parsed) return parsed;
  }
  for (const label of labels) {
    const labelPattern = new RegExp(boundedLabelSource(label), "giu");
    for (const labelMatch of source.matchAll(labelPattern)) {
      const labelIndex = Number(labelMatch.index || 0);
      const windowStart = Math.max(0, labelIndex - 100);
      const windowEnd = Math.min(source.length, labelIndex + String(labelMatch[0] || "").length + 160);
      const nearby = dateCandidates(source.slice(windowStart, windowEnd));
      if (!nearby.length) continue;
      const labelCenter = labelIndex - windowStart + String(labelMatch[0] || "").length / 2;
      nearby.sort((left, right) => Math.abs(left.index - labelCenter) - Math.abs(right.index - labelCenter));
      if (nearby[0]?.value) return nearby[0].value;
    }
  }
  return "";
}

function extractGenericDateRange(text) {
  const source = cleanText(text);
  const dateSource = datePatternSource();
  const patterns = [
    new RegExp(`\\bfrom\\s*[\\(\\[]?\\s*(${dateSource})[\\s\\S]{0,180}?\\b(?:to|until|through|thru)\\s*[\\(\\[]?\\s*(${dateSource})`, "iu"),
    new RegExp(`\\bvalid\\s+from\\s*[\\(\\[]?\\s*(${dateSource})[\\s\\S]{0,180}?\\b(?:to|until|through|thru)\\s*[\\(\\[]?\\s*(${dateSource})`, "iu"),
  ];
  for (const pattern of patterns) {
    const match = source.match(pattern);
    const start = parseDocumentDate(match?.[1]);
    const end = parseDocumentDate(match?.[2]);
    if (start && end) return { start, end };
  }
  return { start: "", end: "" };
}

function extractDateRangeForLabels(text, labels) {
  const source = cleanText(text);
  const dateSource = datePatternSource();
  for (const label of labels) {
    const pattern = new RegExp(`(?:${label})\\s*[:#-]?\\s*(?:from\\s*)?[\\(\\[]?\\s*(${dateSource})\\s*[\\)\\]]?\\s*(?:to|until|through|thru|[-]|إلى|الى)\\s*[\\(\\[]?\\s*(${dateSource})`, "iu");
    const match = source.match(pattern);
    const start = parseDocumentDate(match?.[1]);
    const end = parseDocumentDate(match?.[2]);
    if (start && end) return { start, end };
  }
  return extractGenericDateRange(source);
}

function extractContextualCompletionDate(text, { excludeDates = [], allowSingleCandidateFallback = false } = {}) {
  const source = cleanText(text);
  const candidates = dateCandidates(source);
  if (!candidates.length) return "";
  const excluded = new Set((Array.isArray(excludeDates) ? excludeDates : []).filter(Boolean));
  const anchors = Array.from(source.matchAll(/(?:successful\s+(?:completion|completed)|completion|completed|course|held|awarded)/giu));
  const blockers = /(?:expiry|expiration|expires|valid\s+(?:until|through|to)|policy\s+expiry|coverage\s+end|renew\s+by|issuance|issue\s+date|issued\s+on|effective|inception|تاريخ\s+(?:الانتهاء|إنتهاء|انتهاء|الصلاحية|الاصدار|الإصدار))/iu;
  let best = null;
  for (const candidate of candidates) {
    if (excluded.has(candidate.value)) continue;
    for (const anchor of anchors) {
      const anchorStart = Number(anchor.index || 0);
      const anchorEnd = anchorStart + String(anchor[0] || "").length;
      const distance = candidate.index - anchorEnd;
      if (distance < -80 || distance > 520) continue;
      const betweenStart = Math.min(anchorEnd, candidate.index);
      const betweenEnd = Math.max(anchorEnd, candidate.index);
      const between = source.slice(betweenStart, betweenEnd);
      if (blockers.test(between)) continue;
      let score = 10;
      if (distance >= 0) score += 4;
      if (/\bon\s*[\(\[]?\s*$/iu.test(between.slice(-30))) score += 5;
      if (/\b(?:date|dated)\s*[:#-]?\s*$/iu.test(between.slice(-40))) score += 3;
      score -= Math.min(6, Math.floor(Math.abs(distance) / 90));
      if (!best || score > best.score || (score === best.score && Math.abs(distance) < Math.abs(best.distance))) {
        best = { value: candidate.value, score, distance };
      }
    }
  }
  if (best && best.score >= 8) return best.value;
  if (allowSingleCandidateFallback) {
    const remaining = candidates.filter((candidate) => !excluded.has(candidate.value));
    const uniqueValues = Array.from(new Set(remaining.map((candidate) => candidate.value)));
    if (uniqueValues.length === 1) return uniqueValues[0];
  }
  return "";
}

function explicitExpiryCuePresent(text) {
  return /(?:expiry|expiration|expires|valid\s+(?:until|through|to)|policy\s+expiry|coverage\s+end|renew\s+by|تاريخ\s+(?:الانتهاء|إنتهاء|انتهاء|الصلاحية))/iu.test(cleanText(text));
}

function extractLabeledValue(text, labels, maxLength = 180) {
  const stop = "employee|staff|holder|participant|student|full\\s+name|national\\s+(?:id|identity)|iqama|issuer|insurer|organization|training\\s+center|issue|issuance|completion|effective|inception|expiry|expiration|valid|certificate|credential|registration|policy|course|phone|email|nature\\s+of\\s+business|scope\\s+of\\s+medical\\s+practice|period\\s+of\\s+(?:insurance|coverage)";
  for (const label of labels) {
    const strict = new RegExp(`(?:${label})\\s*[:#-]\\s*(.{2,${maxLength}}?)(?=\\s+(?:${stop})\\b|$)`, "iu");
    const loose = new RegExp(`(?:${label})\\s+(?:[:#-]\\s*)?(.{2,${maxLength}}?)(?=\\s+(?:${stop})\\b|$)`, "iu");
    const value = cleanText(String(text || "").match(strict)?.[1] || String(text || "").match(loose)?.[1], maxLength);
    if (value) return value;
  }
  return "";
}

function extractIdentifierForLabels(text, labels, maxLength = 100) {
  for (const label of labels) {
    const match = String(text || "").match(new RegExp(`(?:${label})\\s*[:#-]?\\s*([A-Za-z0-9][A-Za-z0-9._\\/-]{1,${Math.max(2, maxLength - 1)}})`, "iu"));
    const value = cleanText(match?.[1], maxLength);
    if (value) return value;
  }
  return "";
}

function extractEmployeeReference(text, expectedEmployeeId = "") {
  const labels = [
    "employee\\s*(?:id|number|no\\.?|reference|code)",
    "staff\\s*(?:id|number|no\\.?|reference|code)",
    "kfmc\\s*(?:id|number|no\\.?|reference)",
  ];
  for (const label of labels) {
    const match = String(text || "").match(new RegExp(`(?:${label})\\s*[:#-]?\\s*([A-Za-z]?\\s*0*\\d{3,12}|[A-Za-z][A-Za-z0-9-]{3,20})`, "i"));
    if (match?.[1]) return cleanText(match[1], 80);
  }
  const expected = normalizeEmployeeReference(expectedEmployeeId);
  if (expected) {
    const exactCandidates = Array.from(String(text || "").matchAll(/(?:^|\s)([A-Za-z]?0*\d{3,12})(?=\s|$|[.,;:])/g))
      .map((match) => cleanText(match[1], 80))
      .filter((candidate) => normalizeEmployeeReference(candidate) === expected);
    if (exactCandidates.length === 1) return exactCandidates[0];
  }
  return "";
}

function expectedNameVisibleNearHolderLabel(text, expectedName) {
  const expected = cleanText(expectedName, 180);
  if (!expected) return false;
  const script = personNameScript(expected);
  if (script === "unknown") return false;
  const expectedTokens = nameTokens(normalizedName(expected, script));
  if (expectedTokens.length < 2) return false;
  const source = cleanText(text);
  const holderLabels = ["employee\\s*name", "holder\\s*name", "participant\\s*name", "student\\s*name", "full\\s*name", "اسم\\s*الموظف", "اسم\\s*حامل\\s*الشهاده", "الاسم\\s*بالكامل", "المتدرب"];
  for (const label of holderLabels) {
    const pattern = new RegExp(`(?:${label})`, "giu");
    for (const match of source.matchAll(pattern)) {
      const center = Number(match.index || 0);
      const window = source.slice(Math.max(0, center - 120), Math.min(source.length, center + String(match[0] || "").length + 160));
      const actualTokens = nameTokens(normalizedName(window, script, 600));
      let cursor = -1;
      let first = -1;
      let matched = true;
      for (const token of expectedTokens) {
        const found = actualTokens.findIndex((candidate, index) => index > cursor && candidate === token);
        if (found < 0) { matched = false; break; }
        if (first < 0) first = found;
        cursor = found;
      }
      if (matched && cursor - first <= expectedTokens.length + 8) return true;
    }
  }
  return false;
}

function holderCandidateIsBoilerplate(value) {
  const normalized = cleanText(value, 180).toLowerCase().replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
  if (!normalized) return false;
  return /\b(?:the\s+)?holder\s+of\s+this\s+card\b/.test(normalized)
    || /^(?:the\s+)?holder$/.test(normalized)
    || /^(?:the\s+)?student$/.test(normalized)
    || /^(?:the\s+)?participant$/.test(normalized)
    || /^certificate\s+holder$/.test(normalized);
}

function extractHolderName(text, expectedName = "") {
  const expected = cleanText(expectedName, 180);
  if (expected) {
    const script = personNameScript(expected);
    const normalizedExpected = normalizedName(expected, script);
    const normalizedDocument = normalizedName(text, script, MAX_DOCUMENT_TEXT_CHARS);
    if (normalizedExpected && normalizedDocument.includes(normalizedExpected)) return expected;
    if (expectedNameVisibleNearHolderLabel(text, expected)) return expected;
  }
  const labeled = extractLabeledValue(text, ["employee\\s*name", "holder\\s*name", "participant\\s*name", "student\\s*name", "full\\s*name", "اسم\\s*الموظف", "اسم\\s*حامل\\s*الشهاده", "الاسم\\s*بالكامل", "المتدرب"], 180);
  if (labeled && !holderCandidateIsBoilerplate(labeled) && /(?:[A-Za-z]{2}|[\u0600-\u06FF]{2})/.test(labeled) && !/\b(?:id|number|reference)\b/i.test(labeled)) return labeled;
  const patterns = [
    /\b([A-Z][A-Z .'-]{3,160})\s+Registration\s+ID\s*[:#]/,
    /(?:this\s+is\s+to\s+certify\s+that|awarded\s+to|presented\s+to|certifies\s+that)\s+([A-Za-z][A-Za-z .'-]{3,160}?)(?=\s+(?:id\s*#?|employee\b|staff\b|has\b|for\b|completed\b|successfully\b|on\b))/i,
    /(?:BLS|ACLS|PALS|NRP)\s+Provider(?:\s+Course)?(?:\s+American\s+Heart\s+Association)?\s+([A-Za-z][A-Za-z .'-]{3,160}?)\s+has\s+successfully\s+completed/i,
  ];
  for (const pattern of patterns) {
    const value = cleanText(String(text || "").match(pattern)?.[1], 180);
    if (value && !holderCandidateIsBoilerplate(value)) return value;
  }
  return "";
}

function extractInsuranceIssuer(text) {
  const labeled = extractLabeledValue(text, ["insurer", "insurance\\s+company", "takaful\\s+company"], 180);
  if (labeled) return labeled;
  const company = cleanText(String(text || "").match(/\b([A-Z][A-Za-z&.'-]*(?:\s+[A-Z][A-Za-z&.'-]*){0,8}\s+(?:Insurance|Takaful)\s+(?:Company|Co\.?))\b/i)?.[1], 180);
  if (company) return company;
  const standardPolicyBrand = cleanText(String(text || "").match(/\bas\s+per\s+([A-Z][A-Z0-9&.'-]{2,50})\s+standard\b/i)?.[1], 180);
  return standardPolicyBrand;
}

function extractIssuer(text, requirementKey = "") {
  const key = normalizeRequirementKey(requirementKey);
  const known = [
    "King Fahad Medical City",
    "Saudi Heart Association",
    "American Heart Association",
    "Saudi Commission for Health Specialties",
  ];
  const knownIssuer = known.find((value) => String(text || "").toLowerCase().includes(value.toLowerCase())) || "";
  if (knownIssuer) return knownIssuer;
  const labels = LIFE_SUPPORT_KEYS.has(key)
    ? ["issuer", "issued\\s+by", "organization"]
    : ["issuer", "issued\\s+by", "organization", "training\\s+center", "provider"];
  const labeled = extractLabeledValue(text, labels, 180);
  if (labeled) return labeled;
  if (key === "medical_malpractice_insurance") return extractInsuranceIssuer(text);
  return "";
}

function evidenceTerms(requirement) {
  const key = normalizeRequirementKey(requirement?.key);
  const configured = [
    ...(Array.isArray(requirement?.aliases) ? requirement.aliases : []),
    ...(Array.isArray(requirement?.keywords) ? requirement.keywords : []),
  ];
  const displayName = cleanText(requirement?.displayName, 140).toLowerCase();
  const keyPhrase = key.replace(/_(certificate|license|insurance)$/g, "").replace(/_/g, " ");
  return Array.from(new Set([
    ...(BUILTIN_TYPE_EVIDENCE[key] || []),
    ...configured,
    displayName,
    keyPhrase,
  ].map((value) => cleanText(value, 140).toLowerCase()).filter((value) => value.length >= 4 && !["certificate", "license", "document", "completion"].includes(value))));
}

function detectCertificateType(text, catalog, expectedKey) {
  const lower = cleanText(text).toLowerCase();
  const scored = (Array.isArray(catalog) ? catalog : [])
    .filter((entry) => entry && entry.enabled !== false)
    .map((entry) => {
      const key = normalizeRequirementKey(entry.key);
      const matches = evidenceTerms(entry).filter((term) => lower.includes(term));
      const score = matches.reduce((total, term) => total + (term.includes(" ") ? 4 : term.length <= 6 ? 5 : 3), 0);
      return { key, displayName: cleanText(entry.displayName, 140), score, evidence: matches };
    })
    .filter((entry) => entry.key && entry.score > 0)
    .sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
  const top = scored[0] || null;
  const second = scored[1] || null;
  const ambiguous = !!(top && second && second.score >= top.score - 1 && second.key !== top.key);
  const expected = scored.find((entry) => entry.key === normalizeRequirementKey(expectedKey)) || null;
  const matched = !!expected && expected.score >= 4 && !ambiguous && top?.key === expected.key;
  return {
    detectedKey: top?.key || "",
    detectedName: top?.displayName || "",
    expectedKey: normalizeRequirementKey(expectedKey),
    matched,
    ambiguous,
    confidence: !top ? "none" : ambiguous ? "ambiguous" : top.score >= 8 ? "high" : top.score >= 4 ? "medium" : "low",
    evidence: top?.evidence || [],
  };
}

function buildDocumentFacts({ text, requirement, catalog, expectedEmployee }) {
  const evidenceText = cleanText(text);
  const key = normalizeRequirementKey(requirement?.key);
  const holderName = extractHolderName(evidenceText, expectedEmployee?.employeeName);
  const employeeReference = extractEmployeeReference(evidenceText, expectedEmployee?.employeeId);
  const employeeReferenceNormalized = normalizeEmployeeReference(employeeReference);
  const expectedEmployeeId = normalizeEmployeeReference(expectedEmployee?.employeeId);
  const employeeIdMatched = employeeReferenceNormalized && expectedEmployeeId ? employeeReferenceNormalized === expectedEmployeeId : null;
  const nameEvidence = holderName
    ? comparePersonNameEvidence(expectedEmployee?.employeeName, holderName)
    : { matched: null, mode: "unresolved", basis: "holder_name_not_detected" };
  const nameMatched = nameEvidence.matched;
  const issueDate = extractDateForLabels(evidenceText, ["policy\\s+issuance", "issuance", "issue", "issued(?:\\s+on)?", "date\\s+of\\s+issue", "تاريخ\\s+(?:اصدار|إصدار)"]);
  const coverageRange = key === "medical_malpractice_insurance"
    ? extractDateRangeForLabels(evidenceText, ["period\\s+of\\s+insurance", "period\\s+of\\s+coverage", "coverage\\s+period", "policy\\s+period", "validity\\s+period"])
    : { start: "", end: "" };
  const effectiveDate = extractDateForLabels(evidenceText, ["effective", "coverage\\s+start", "inception(?:\\s+date\\s+of\\s+insurance\\s+coverage)?", "valid\\s+from", "تاريخ\\s+بدء\\s+(?:سريان|التغطية)"]) || coverageRange.start;
  const printedExpiryDate = extractDateForLabels(evidenceText, ["expiry", "expiration", "expires", "valid\\s+(?:until|through|to)", "policy\\s+expiry", "coverage\\s+end", "renew\\s+by", "تاريخ\\s+(?:الانتهاء|إنتهاء|انتهاء|الصلاحية)"]) || coverageRange.end;
  const renewByRaw = cleanText(evidenceText.match(/\bRenew\s+By\s*[:#-]?\s*([A-Za-z]{3,9})\s*(\d{4})/i)?.[0], 80);
  const printedExpiryPrecision = renewByRaw && printedExpiryDate ? "month" : (printedExpiryDate ? "day" : "");
  const labeledCompletionDate = extractDateForLabels(evidenceText, ["completion", "completed(?:\\s+on)?", "course\\s+date", "training\\s+date", "held\\s+on", "تاريخ\\s+(?:الاكمال|الإكمال|اتمام|إتمام)"]);
  const completionDate = labeledCompletionDate || extractContextualCompletionDate(evidenceText, {
    excludeDates: [issueDate, effectiveDate, printedExpiryDate],
    allowSingleCandidateFallback: !NO_DERIVED_EXPIRY_KEYS.has(key) && !NON_CREDENTIAL_KEYS.has(key),
  });
  let expiryDate = printedExpiryDate;
  let expirySource = printedExpiryDate ? "printed" : "";
  if (!expiryDate && !NO_DERIVED_EXPIRY_KEYS.has(key) && !NON_CREDENTIAL_KEYS.has(key)) {
    const sourceDate = completionDate || issueDate;
    if (sourceDate) {
      expiryDate = plusOneCalendarYear(sourceDate);
      expirySource = expiryDate ? "derived_issue_plus_one_year" : "";
    }
  }
  const certificateNumber = extractIdentifierForLabels(evidenceText, ["certificate\\s*(?:number|no\\.?|id)", "credential\\s*(?:number|no\\.?|id)"], 100);
  const registrationNumber = extractIdentifierForLabels(evidenceText, ["registration\\s*(?:number|no\\.?|id)"], 100);
  const policyNumber = extractIdentifierForLabels(evidenceText, ["policy\\s*(?:number|no\\.?|id)"], 100);
  const courseName = extractLabeledValue(evidenceText, ["course\\s*name", "program\\s*name"], 180);
  const insurer = key === "medical_malpractice_insurance" ? extractInsuranceIssuer(evidenceText) : "";
  const issuer = extractIssuer(evidenceText, key) || insurer;
  const type = detectCertificateType(evidenceText, catalog, key);
  const chronologyStart = completionDate || effectiveDate || issueDate;
  const dateConflict = !!(expiryDate && chronologyStart && expiryDate < chronologyStart);
  return {
    certificateType: type.detectedName || requirement?.displayName || "",
    certificateTypeKey: type.detectedKey,
    certificateTypeMatched: type.matched,
    certificateTypeAmbiguous: type.ambiguous,
    certificateTypeConfidence: type.confidence,
    certificateTypeEvidence: type.evidence,
    holderName,
    nameMatched,
    nameMatchMode: nameEvidence.mode,
    nameMatchBasis: nameEvidence.basis,
    employeeReference,
    employeeReferenceNormalized,
    employeeIdMatched,
    issuer,
    insurer,
    issueDate,
    completionDate,
    effectiveDate,
    coverageStartDate: effectiveDate,
    printedExpiryDate,
    expiryDate,
    expirySource,
    expiryPrecision: printedExpiryPrecision || (expiryDate ? "day" : ""),
    expiryRawText: renewByRaw,
    certificateNumber,
    credentialId: certificateNumber,
    registrationNumber,
    policyNumber,
    courseName,
    dateConflict,
    identityConflict: false,
    certificateTypeConflict: false,
    issuerConflict: false,
  };
}

function evidenceGapsForOcr({ facts, requirement, text = "" }) {
  const key = normalizeRequirementKey(requirement?.key);
  const gaps = [];
  if (!facts?.certificateTypeMatched || facts?.certificateTypeAmbiguous || facts?.certificateTypeConflict) gaps.push("credential_type");
  if (facts?.employeeIdMatched === false || facts?.nameMatched === false || (facts?.employeeIdMatched !== true && facts?.nameMatched !== true) || facts?.identityConflict) gaps.push("employee_identity");
  if (!facts?.issuer || facts?.issuerConflict) gaps.push("issuer");
  if (facts?.dateConflict) gaps.push("dates");
  if (requirement?.expiryRequired !== false && (!facts?.expiryDate || (facts?.expirySource === "derived_issue_plus_one_year" && explicitExpiryCuePresent(text)))) gaps.push("expiry");
  if (key === "medical_malpractice_insurance" && (!facts?.policyNumber || !facts?.effectiveDate)) gaps.push("insurance_details");
  return Array.from(new Set(gaps));
}

function issuerEvidenceCompatible(left, right) {
  const normalize = (value) => cleanText(value, 240).toUpperCase().replace(/[^A-Z0-9\u0600-\u06FF ]/g, " ").replace(/\s+/g, " ").trim();
  const a = normalize(left);
  const b = normalize(right);
  if (!a || !b) return true;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  const acronym = (value) => value.split(" ").filter((token) => token && !["OF", "THE", "AND", "FOR"].includes(token)).map((token) => token[0]).join("");
  const aAcronym = acronym(a);
  const bAcronym = acronym(b);
  return (aAcronym.length >= 3 && aAcronym === b) || (bAcronym.length >= 3 && bAcronym === a);
}

function criticalEvidenceConflicts(primaryFacts, secondaryFacts) {
  const normalize = (value) => cleanText(value, 240).toUpperCase();
  const dateFields = ["issueDate", "completionDate", "effectiveDate", "printedExpiryDate"];
  const dateConflictFields = dateFields.filter((field) => primaryFacts?.[field] && secondaryFacts?.[field] && primaryFacts[field] !== secondaryFacts[field]);
  const primaryRef = normalizeEmployeeReference(primaryFacts?.employeeReference);
  const secondaryRef = normalizeEmployeeReference(secondaryFacts?.employeeReference);
  const referenceConflict = !!(primaryRef && secondaryRef && primaryRef !== secondaryRef);
  const holderConflict = !!(primaryFacts?.holderName && secondaryFacts?.holderName && comparePersonNameEvidence(primaryFacts.holderName, secondaryFacts.holderName).matched === false);
  const idMatchStateConflict = (primaryFacts?.employeeIdMatched === true && secondaryFacts?.employeeIdMatched === false)
    || (primaryFacts?.employeeIdMatched === false && secondaryFacts?.employeeIdMatched === true);
  const nameMatchStateConflict = (primaryFacts?.nameMatched === true && secondaryFacts?.nameMatched === false)
    || (primaryFacts?.nameMatched === false && secondaryFacts?.nameMatched === true);
  const crossSignalConflict = (primaryFacts?.employeeIdMatched === true && secondaryFacts?.nameMatched === false)
    || (secondaryFacts?.employeeIdMatched === true && primaryFacts?.nameMatched === false);
  const identityConflict = referenceConflict || holderConflict || idMatchStateConflict || nameMatchStateConflict || crossSignalConflict;
  const typeConflict = !!(primaryFacts?.certificateTypeKey && secondaryFacts?.certificateTypeKey && primaryFacts.certificateTypeKey !== secondaryFacts.certificateTypeKey);
  const issuerConflict = !!(primaryFacts?.issuer && secondaryFacts?.issuer && !issuerEvidenceCompatible(primaryFacts.issuer, secondaryFacts.issuer));
  return { dateConflict: dateConflictFields.length > 0, identityConflict, typeConflict, issuerConflict };
}

function mergeEvidenceText(primary, secondary) {
  const first = cleanText(primary);
  const second = cleanText(secondary);
  if (!first) return second;
  if (!second || first === second || first.includes(second)) return first;
  if (second.includes(first)) return second;
  return cleanText(`${first} ${second}`);
}

function nativeTextSufficient(text) {
  const normalized = cleanText(text);
  const words = normalized.match(/[A-Za-z0-9\u0600-\u06FF]{2,}/g) || [];
  return normalized.length >= 40 && words.length >= 6;
}

async function loadPdfTextRuntime() {
  if (!pdfTextRuntimePromise) pdfTextRuntimePromise = import("pdfjs-dist/legacy/build/pdf.mjs");
  return pdfTextRuntimePromise;
}

async function renderPdfPreviewPages(options) {
  return renderPdfPagesIsolated(options);
}

function normalizeOcrResult(result) {
  if (typeof result === "string") return { text: cleanText(result), confidence: null };
  const confidence = Number(result?.confidence);
  return {
    text: cleanText(result?.text),
    confidence: Number.isFinite(confidence) ? Math.max(0, Math.min(1, confidence)) : null,
  };
}

async function defaultVisionOcr(images) {
  if (!Array.isArray(images) || !images.length) return { text: "", confidence: null };
  try {
    const { GoogleAuth } = require("google-auth-library");
    const auth = new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/cloud-platform"] });
    const client = await auth.getClient();
    const response = await client.request({
      url: "https://vision.googleapis.com/v1/images:annotate",
      method: "POST",
      data: {
        requests: images.map((image) => ({
          image: { content: image.buffer.toString("base64") },
          features: [{ type: "DOCUMENT_TEXT_DETECTION", maxResults: 1 }],
        })),
      },
      timeout: 45000,
    });
    const responses = response.data?.responses || [];
    const confidences = [];
    const collectConfidence = (node) => {
      if (!node || typeof node !== "object") return;
      const confidence = Number(node.confidence);
      if (Number.isFinite(confidence)) confidences.push(confidence);
      for (const key of ["pages", "blocks", "paragraphs", "words", "symbols"]) {
        const children = Array.isArray(node[key]) ? node[key] : [];
        children.forEach(collectConfidence);
      }
    };
    responses.forEach((entry) => collectConfidence(entry?.fullTextAnnotation));
    return {
      text: cleanText(responses.map((entry) => entry?.fullTextAnnotation?.text || entry?.textAnnotations?.[0]?.description || "").join(" ")),
      confidence: confidences.length ? confidences.reduce((sum, value) => sum + value, 0) / confidences.length : null,
    };
  } catch (error) {
    return { text: "", confidence: null };
  }
}

async function analyzePdf({ buffer, maxPages, ocrProvider = defaultVisionOcr, rasterProvider = renderPdfPagesIsolated }) {
  if (/\/Encrypt\b/.test(buffer.toString("latin1"))) throw new Error("pdf_password_protected");
  const pdfjs = await loadPdfTextRuntime();
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    disableFontFace: true,
    isEvalSupported: false,
    useSystemFonts: true,
  });
  let document;
  try {
    document = await loadingTask.promise;
    const pageCount = Number(document.numPages || 0);
    if (!pageCount) throw new Error("pdf_has_no_pages");
    if (pageCount > maxPages) {
      const error = new Error("pdf_page_limit_exceeded");
      error.pageCount = pageCount;
      throw error;
    }
    const nativeParts = [];
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent({ includeMarkedContent: false, disableNormalization: false });
      const pageText = cleanText((content.items || []).map((item) => typeof item?.str === "string" ? item.str : "").join(" "));
      if (pageText) nativeParts.push(pageText);
      if (typeof page.cleanup === "function") page.cleanup();
    }
    const nativeText = cleanText(nativeParts.join(" "));
    let ocrText = "";
    let ocrConfidence = null;
    let rasterizationError = "";
    let extractionMethod = "native_pdf_text";
    let previewPages = [];
    if (!nativeTextSufficient(nativeText)) {
      try {
        const rendered = await rasterProvider({ buffer, maxPages, scale: 2 });
        previewPages = Array.isArray(rendered?.previewPages) ? rendered.previewPages : [];
        const normalizedOcr = normalizeOcrResult(await ocrProvider(previewPages));
        ocrText = normalizedOcr.text;
        ocrConfidence = normalizedOcr.confidence;
        extractionMethod = ocrText ? "ocr_fallback" : "text_unavailable";
      } catch (error) {
        rasterizationError = cleanText(error?.code || error?.message || "renderer_failed", 80);
        extractionMethod = "text_unavailable";
      }
    }
    return {
      pageCount,
      nativeText,
      ocrText,
      text: cleanText(nativeTextSufficient(nativeText) ? nativeText : ocrText),
      extractionMethod,
      ocrConfidence,
      rasterizationError,
      previewPages,
    };
  } catch (error) {
    if (String(error?.name || "").toLowerCase().includes("password") || /password/i.test(String(error?.message || ""))) {
      const encrypted = new Error("pdf_password_protected");
      encrypted.cause = error;
      throw encrypted;
    }
    throw error;
  } finally {
    if (document && typeof document.cleanup === "function") {
      try { document.cleanup(); } catch { /* best-effort PDF.js cleanup */ }
    }
    if (loadingTask && typeof loadingTask.destroy === "function") {
      try { await loadingTask.destroy(); } catch { /* best-effort PDF.js cleanup */ }
    }
  }
}

function structuredReviewReason(code) {
  return { code, message: REVIEW_REASON_COPY[code] || REVIEW_REASON_COPY.manual_review_required };
}

function reviewReasonsForAnalysis({ facts, textAvailable, pageCountVerified, duplicate }) {
  const codes = [];
  if (!textAvailable) codes.push("document_unreadable");
  if (!pageCountVerified) codes.push("unsupported_document_structure");
  if (facts.certificateTypeAmbiguous) codes.push("credential_type_ambiguous");
  else if (!facts.certificateTypeMatched) codes.push("credential_type_unconfirmed");
  if (facts.employeeIdMatched === false) codes.push("employee_identity_mismatch");
  if (facts.nameMatched === false) codes.push("employee_name_mismatch");
  if (facts.employeeIdMatched == null && facts.nameMatched == null) codes.push("employee_identity_ambiguous");
  if (facts.identityConflict) codes.push("employee_identity_ambiguous");
  if (facts.certificateTypeConflict) codes.push("credential_type_ambiguous");
  if (facts.issuerConflict) codes.push("issuer_unconfirmed");
  if (["bilingual_transliteration", "approximate"].includes(facts.nameMatchMode) && facts.employeeIdMatched !== true) {
    codes.push("employee_name_approximate_only");
    if (!facts.employeeReferenceNormalized) codes.push("employee_id_missing");
  }
  if (facts.dateConflict) codes.push("conflicting_dates");
  if (duplicate) codes.push("duplicate_possible");
  return Array.from(new Set(codes));
}

function evaluateInternalAutoApproval({ requirement, facts, textAvailable, pageCountVerified, duplicate, extractionMethod, ocrConfidence }) {
  const key = normalizeRequirementKey(requirement?.key);
  const codes = reviewReasonsForAnalysis({ facts, textAvailable, pageCountVerified, duplicate });
  if (String(extractionMethod || "").includes("ocr") && !(Number.isFinite(Number(ocrConfidence)) && Number(ocrConfidence) >= 0.85)) codes.push("ocr_low_confidence");
  if (LIFE_SUPPORT_KEYS.has(key)) codes.push("official_source_requires_manual_confirmation");
  else if (key === "scfhs_license") codes.push("scfhs_manual_confirmation_required");
  else if (NON_CREDENTIAL_KEYS.has(key)) codes.push("manual_review_required");
  if (!facts.issuer) codes.push("issuer_unconfirmed");
  if (requirement?.expiryRequired !== false && !facts.expiryDate) codes.push("expiry_not_detected");
  const uniqueCodes = Array.from(new Set(codes));
  return {
    eligible: uniqueCodes.length === 0,
    codes: uniqueCodes,
    reasons: uniqueCodes.map((code) => structuredReviewReason(code).message),
    details: uniqueCodes.map(structuredReviewReason),
  };
}

async function analyzePersonnelDocument({ buffer, detectedFamily, requirement, catalog, expectedEmployee, maxPages, ocrProvider = defaultVisionOcr, rasterProvider = renderPdfPagesIsolated }) {
  const hash = crypto.createHash("sha256").update(buffer).digest("hex").toUpperCase();
  let parsed;
  if (detectedFamily === "pdf") {
    parsed = await analyzePdf({ buffer, maxPages, ocrProvider, rasterProvider });
  } else {
    const normalizedOcr = normalizeOcrResult(await ocrProvider([{ buffer, contentType: "image" }]));
    const ocrText = normalizedOcr.text;
    parsed = {
      pageCount: 1,
      nativeText: "",
      ocrText,
      text: ocrText,
      extractionMethod: ocrText ? "ocr_fallback" : "text_unavailable",
      ocrConfidence: normalizedOcr.confidence,
      rasterizationError: "",
      previewPages: [],
    };
  }

  let facts = buildDocumentFacts({ text: parsed.text, requirement, catalog, expectedEmployee });
  if (detectedFamily === "pdf" && parsed.nativeText && parsed.extractionMethod === "native_pdf_text" && evidenceGapsForOcr({ facts, requirement, text: parsed.nativeText }).length) {
    try {
      const rendered = await rasterProvider({ buffer, maxPages, scale: 2 });
      const normalizedOcr = normalizeOcrResult(await ocrProvider(rendered.previewPages));
      if (normalizedOcr.text) {
        const nativeFacts = facts;
        const ocrFacts = buildDocumentFacts({ text: normalizedOcr.text, requirement, catalog, expectedEmployee });
        const conflicts = criticalEvidenceConflicts(nativeFacts, ocrFacts);
        const combinedText = mergeEvidenceText(parsed.nativeText, normalizedOcr.text);
        facts = buildDocumentFacts({ text: combinedText, requirement, catalog, expectedEmployee });
        facts.dateConflict = facts.dateConflict || conflicts.dateConflict;
        facts.identityConflict = conflicts.identityConflict;
        facts.certificateTypeConflict = conflicts.typeConflict;
        facts.issuerConflict = conflicts.issuerConflict;
        parsed = {
          ...parsed,
          ocrText: normalizedOcr.text,
          text: combinedText,
          extractionMethod: "native_pdf_text_plus_ocr",
          ocrConfidence: normalizedOcr.confidence,
          previewPages: Array.isArray(rendered?.previewPages) ? rendered.previewPages : [],
        };
      }
    } catch (error) {
      parsed.rasterizationError = cleanText(error?.code || error?.message || "renderer_failed", 80);
    }
  }

  const pageCountVerified = Number.isInteger(parsed.pageCount) && parsed.pageCount > 0;
  const evaluation = evaluateInternalAutoApproval({ requirement, facts, textAvailable: !!parsed.text, pageCountVerified, duplicate: false, extractionMethod: parsed.extractionMethod, ocrConfidence: parsed.ocrConfidence });
  return {
    schemaVersion: 1,
    documentHash: hash,
    pageCount: parsed.pageCount,
    pageCountVerified,
    extractionMethod: parsed.extractionMethod,
    nativeTextAvailable: !!parsed.nativeText,
    ocrUsed: !!parsed.ocrText,
    ocrConfidence: parsed.ocrConfidence,
    rasterizationError: parsed.rasterizationError,
    extractedText: cleanText(parsed.text, MAX_STORED_TEXT_CHARS),
    facts,
    reviewReasonCodes: evaluation.codes,
    reviewReasonDetails: evaluation.details,
    reviewReasons: evaluation.reasons,
    internalAutoApprovalEligible: evaluation.eligible,
    previewPages: parsed.previewPages,
  };
}

module.exports = {
  LIFE_SUPPORT_KEYS,
  NO_DERIVED_EXPIRY_KEYS,
  NON_CREDENTIAL_KEYS,
  cleanText,
  normalizeEvidenceCharacters,
  repairSplitEvidenceKeywords,
  normalizeEmployeeReference,
  comparePersonNameEvidence,
  comparePersonName,
  parseDocumentDate,
  plusOneCalendarYear,
  detectCertificateType,
  buildDocumentFacts,
  extractContextualCompletionDate,
  explicitExpiryCuePresent,
  evidenceGapsForOcr,
  criticalEvidenceConflicts,
  issuerEvidenceCompatible,
  mergeEvidenceText,
  nativeTextSufficient,
  analyzePdf,
  renderPdfPreviewPages,
  analyzePersonnelDocument,
  evaluateInternalAutoApproval,
  structuredReviewReason,
  defaultVisionOcr,
  normalizeOcrResult,
};
