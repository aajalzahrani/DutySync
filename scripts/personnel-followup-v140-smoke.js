"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.resolve(__dirname, "..");
let pass = 0;
function check(label, fn) {
  fn();
  pass += 1;
  console.log(`PASS ${String(pass).padStart(2, "0")} ${label}`);
}
function read(rel) { return fs.readFileSync(path.join(root, rel), "utf8"); }

const submissionSource = read("functions/personnelSubmission.js");
const intelligenceSource = read("functions/personnelDocumentIntelligence.js");
const selfUi = read("app/PersonnelFileScreen.tsx");
const controlUi = read("app/StaffPersonnelFileLookupScreen.tsx");
(read("app/personnelSubmissionService.ts"));

check("Control Center entry is placed before Personnel status metrics", () => {
  assert(selfUi.indexOf('testID="personnel-control-center-entry"') > 0);
  assert(selfUi.indexOf('testID="personnel-control-center-entry"') < selfUi.indexOf('testID="personnel-status-grid"'));
});
check("Control Center access remains server-authoritative", () => assert(selfUi.includes("controlAccess?.allowed === true")));
check("Life Support booking window is server-derived from the approved 42-day anchor", () => {
  assert(submissionSource.includes("const PERSONNEL_PERIOD_DAYS = 42;"));
  assert(submissionSource.includes("Date.UTC(2026, 0, 11)"));
  assert(submissionSource.includes("function fifthThursdayOfPeriod"));
  assert(submissionSource.includes("function lifeSupportBookingWindowForDate"));
});
check("Life Support booking attachment is required server-side only for Life Support", () => {
  assert(submissionSource.includes("const lifeSupportBooking = DOCUMENT_INTELLIGENCE_LIFE_SUPPORT_KEYS.has(key);"));
  assert(submissionSource.includes('validateEvidenceForRequirement(payload, { ...requirement, documentType: "image_or_pdf" })'));
  assert(submissionSource.includes('attachmentRequired: false, minimumBookingDate: actor.todayDateKey'));
});
check("Life Support booking minimum date is enforced server-side", () => assert(submissionSource.includes("if (bookingDate < minimumBookingDate)")));
check("New Life Support booking attachment is rechecked before approval without breaking legacy booking reconciliation", () => {
  assert(submissionSource.includes('submission?.bookingPolicyContext?.attachmentRequired === true'));
  assert(submissionSource.includes("The Life Support booking attachment is required before approval."));
});
check("Client requires attachment only when server bookingRules require it", () => {
  assert(selfUi.includes("requirement.bookingRules?.attachmentRequired === true"));
  assert(selfUi.includes("(!bookingAttachmentRequired || !!evidence)"));
  assert(selfUi.includes("bookingAttachmentRequired ? { documentType: 'image_or_pdf' } : requirement"));
  // Execute the current payload builder: stale attachment state must not leak
  // into a date-only Fire booking; credential/Life Support evidence is retained.
  require('./personnel-booking-payload-behavior-smoke.cjs');
});
check("Client date picker uses server-authoritative minimum booking date", () => {
  assert(selfUi.includes("minimumDate={bookingMinimumDate}"));
  assert(selfUi.includes("requirement.bookingRules?.minimumBookingDate"));
});
check("Booking card value is Needs Review only", () => {
  assert(controlUi.includes("const bookingReviewCountLabel"));
  assert(controlUi.includes("value={bookingReviewCountLabel}"));
  assert(!controlUi.includes("value={bookingCountLabel}"));
});
check("Approval comment is optional client-side", () => {
  assert(!controlUi.includes("A short note is required for the remaining review findings"));
  assert(controlUi.includes("Review note (optional for approval)"));
  assert(controlUi.includes("decision !== 'approve' && reason.trim().length < 3"));
});
check("Approval comment is optional server-side while reject still requires a reason", () => {
  assert(!submissionSource.includes("Add a short reviewer note for the remaining review findings before approving."));
  assert(submissionSource.includes('if (decision !== "approve" && reviewReason.length < 3)'));
});
check("Cyber Security stays on generic internal intelligence and adds only Cyber-specific course evidence", () => {
  assert(intelligenceSource.includes('cyber_security_certificate: ["cyber security", "cybersecurity awareness", "cybersecurity course"]'));
  assert(!submissionSource.includes('cyber_security_certificate: Object.freeze({ requirementKey'));
});

// Load the production intelligence helper with a stub rasterizer so this test has no native/PDF dependency.
const intelligencePath = path.join(root, "functions/personnelDocumentIntelligence.js");
const moduleBox = { exports: {} };
const sandbox = {
  module: moduleBox,
  exports: moduleBox.exports,
  require(request) {
    if (request === "crypto") return require("crypto");
    if (request === "./personnelPdfRasterizer") return { renderPdfPagesIsolated: async () => { throw new Error("not used"); } };
    return require(request);
  },
  __filename: intelligencePath,
  __dirname: path.dirname(intelligencePath),
  console,
  Buffer,
  process,
  URL,
  setTimeout,
  clearTimeout,
};
vm.runInNewContext(fs.readFileSync(intelligencePath, "utf8"), sandbox, { filename: intelligencePath });
const intelligence = moduleBox.exports;
const cyberRequirement = { key: "cyber_security_certificate", displayName: "Cyber Security Certificate", enabled: true, expiryRequired: true };
const catalog = [
  cyberRequirement,
  { key: "isbar_certificate", displayName: "ISBAR Certificate", enabled: true, expiryRequired: true },
  { key: "fire_response_certificate", displayName: "Fire Response Certificate", enabled: true, expiryRequired: true },
  { key: "disaster_management_certificate", displayName: "Disaster Management Certificate", enabled: true, expiryRequired: true },
];
const cyberText = "Test Employee 001234 Cybersecurity Course (English Version) On 9/24/2026 at King Fahad Medical City, Riyadh, Saudi Arabia.";
const facts = intelligence.buildDocumentFacts({
  text: cyberText,
  requirement: cyberRequirement,
  catalog,
  expectedEmployee: { employeeId: "1234", employeeName: "Test Employee" },
});
const decision = intelligence.evaluateInternalAutoApproval({ requirement: cyberRequirement, facts, textAvailable: true, pageCountVerified: true, duplicate: false, extractionMethod: "native_pdf_text", ocrConfidence: null });
check("Production-shaped Cyber Security text resolves the expected certificate type", () => {
  assert.equal(facts.certificateTypeKey, "cyber_security_certificate");
  assert.equal(facts.certificateTypeMatched, true);
});
check("Production-shaped Cyber Security text resolves identity, issuer and completion date", () => {
  assert.equal(facts.employeeIdMatched, true);
  assert.equal(facts.nameMatched, true);
  assert.equal(facts.issuer, "King Fahad Medical City");
  assert.equal(facts.completionDate, "2026-09-24");
});
check("Cyber Security uses the same derived one-year expiry convention as ISBAR internal credentials", () => {
  assert.equal(facts.expiryDate, "2027-09-24");
  assert.equal(facts.expirySource, "derived_issue_plus_one_year");
});
check("Clean production-shaped Cyber Security evidence is eligible for internal auto approval", () => {
  assert.equal(decision.eligible, true, JSON.stringify(decision));
  assert.deepEqual(Array.from(decision.codes), []);
});

// Extract booking helper without loading Firebase dependencies.
const helperStart = submissionSource.indexOf("const PERSONNEL_PERIOD_DAYS = 42;");
const helperEnd = submissionSource.indexOf("\nfunction normalizeStatus", helperStart);
assert(helperStart >= 0 && helperEnd > helperStart);
const helperModule = { exports: {} };
const helperSandbox = { module: helperModule, exports: helperModule.exports, console };
vm.runInNewContext(`
function cleanText(value, maxLength = 300) { return String(value == null ? "" : value).normalize("NFKC").replace(/\\s+/g, " ").trim().slice(0, maxLength); }
function strictIsoDateKey(value) { const raw = cleanText(value, 20); const match = raw.match(/^(\\d{4})-(\\d{2})-(\\d{2})$/); if (!match) return ""; const y=Number(match[1]), m=Number(match[2]), d=Number(match[3]); const dt=new Date(Date.UTC(y,m-1,d)); return dt.getUTCFullYear()===y && dt.getUTCMonth()===m-1 && dt.getUTCDate()===d ? raw : ""; }
${submissionSource.slice(helperStart, helperEnd)}
module.exports = { personnelPeriodForDate, fifthThursdayOfPeriod, lifeSupportBookingWindowForDate };
`, helperSandbox);
const booking = helperModule.exports;
check("Period 7 2026 resolves to 2026-09-20 through 2026-10-31", () => {
  const period = booking.personnelPeriodForDate("2026-09-28");
  assert.equal(period.period, 7);
  assert.equal(period.start, "2026-09-20");
  assert.equal(period.end, "2026-10-31");
});
check("Period 7 fifth Thursday cutoff is 2026-10-22", () => assert.equal(booking.fifthThursdayOfPeriod("2026-09-20"), "2026-10-22"));
check("Before or on cutoff, earliest Life Support booking is next period start 2026-11-01", () => {
  assert.equal(booking.lifeSupportBookingWindowForDate("2026-09-28").minimumBookingDate, "2026-11-01");
  assert.equal(booking.lifeSupportBookingWindowForDate("2026-10-22").minimumBookingDate, "2026-11-01");
});
check("After cutoff, earliest Life Support booking rolls to following period 2026-12-13", () => assert.equal(booking.lifeSupportBookingWindowForDate("2026-10-23").minimumBookingDate, "2026-12-13"));
check("Year boundary remains deterministic", () => {
  const result = booking.lifeSupportBookingWindowForDate("2026-12-31");
  assert(/^2027-/.test(result.minimumBookingDate));
});

console.log(`PERSONNEL FOLLOW-UP v1.4.0 SMOKE: ${pass} PASS, 0 FAIL`);
