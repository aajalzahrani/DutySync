"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
function read(relative) { return fs.readFileSync(path.join(ROOT, relative), "utf8"); }
function has(source, value) { assert(source.includes(value), `Missing: ${value}`); }
let count = 0;
function check(label, fn) { fn(); count += 1; console.log(`PASS ${String(count).padStart(2, "0")} ${label}`); }

const backend = read("functions/traineeAttendance.js");
const screen = read("app/TraineeAttendanceScreen.tsx");
const control = read("app/TraineeAttendanceControlPanelScreen.tsx");
const service = read("app/traineeAttendance/traineeAttendanceService.ts");
const types = read("app/traineeAttendance/traineeAttendanceTypes.ts");
const {
  ATTENDANCE_VERIFICATION_CONTRACT_VERSION,
  ATTENDANCE_VERIFICATION_DEFAULT_MODE,
  ATTENDANCE_VERIFICATION_MANAGER_IDS,
  ATTENDANCE_VERIFICATION_RANDOM_PERCENTAGE,
  ATTENDANCE_VERIFICATION_SETTINGS_DOCUMENT,
  directAttendanceAllowed,
  legacyAttendanceVerificationMode,
  normalizeAttendanceVerificationMode,
  normalizeAttendanceVerificationPolicy,
  qrAttendanceAllowed,
  randomAttendanceVerificationMethod,
  resolveAttendanceVerificationMethod,
  verificationModeForAction,
} = require(path.join(ROOT, "functions/traineeAttendance.js"));

const trainerBound = { sessionId: "session-trainer", selfAttendanceAllowed: false, entry: { orienteeCode: "9OL" } };
const independent = { sessionId: "session-independent", selfAttendanceAllowed: true, entry: { orienteeCode: "9OS" } };
const randomSecret = Buffer.from("duty-sync-random-verification-smoke-secret");

check("verification contract is v2 with independent Check In and Check Out modes", () => {
  assert.strictEqual(ATTENDANCE_VERIFICATION_CONTRACT_VERSION, 2);
  assert.strictEqual(ATTENDANCE_VERIFICATION_DEFAULT_MODE, "DIRECT");
  assert.deepStrictEqual(normalizeAttendanceVerificationPolicy({ mode: "QR" }), { checkInMode: "QR", checkOutMode: "QR" });
  assert.deepStrictEqual(normalizeAttendanceVerificationPolicy({ checkInMode: "RANDOM", checkOutMode: "DIRECT" }), { checkInMode: "RANDOM", checkOutMode: "DIRECT" });
});

check("Random is a first-class policy and is fixed at 50 percent", () => {
  assert.strictEqual(ATTENDANCE_VERIFICATION_RANDOM_PERCENTAGE, 50);
  assert.strictEqual(normalizeAttendanceVerificationMode("random"), "RANDOM");
  has(types, "'DIRECT' | 'QR' | 'RANDOM'");
});

check("legacy single-mode documents migrate in memory without a bulk backfill", () => {
  assert.deepStrictEqual(normalizeAttendanceVerificationPolicy({}), { checkInMode: "DIRECT", checkOutMode: "DIRECT" });
  assert.deepStrictEqual(normalizeAttendanceVerificationPolicy({ mode: "DIRECT" }), { checkInMode: "DIRECT", checkOutMode: "DIRECT" });
  assert.deepStrictEqual(normalizeAttendanceVerificationPolicy({ mode: "QR" }), { checkInMode: "QR", checkOutMode: "QR" });
});

check("legacy response remains Direct only when both operations are Direct", () => {
  assert.strictEqual(legacyAttendanceVerificationMode({ checkInMode: "DIRECT", checkOutMode: "DIRECT" }), "DIRECT");
  assert.strictEqual(legacyAttendanceVerificationMode({ checkInMode: "DIRECT", checkOutMode: "QR" }), "QR");
  assert.strictEqual(legacyAttendanceVerificationMode({ checkInMode: "RANDOM", checkOutMode: "DIRECT" }), "QR");
});

check("policy remains in one authoritative systemSettings document", () => {
  assert.strictEqual(ATTENDANCE_VERIFICATION_SETTINGS_DOCUMENT, "traineeAttendanceVerification");
  has(backend, 'db.collection("systemSettings").doc(ATTENDANCE_VERIFICATION_SETTINGS_DOCUMENT)');
});

check("only employee 7838 and 8994 can mutate verification policy", () => {
  assert.deepStrictEqual([...ATTENDANCE_VERIFICATION_MANAGER_IDS].sort(), ["7838", "8994"]);
  has(backend, 'ATTENDANCE_VERIFICATION_MANAGER_IDS = new Set(["7838", "8994"])');
  has(backend, 'if (!ATTENDANCE_VERIFICATION_MANAGER_IDS.has(currentActor.employeeId))');
});

check("Check In and Check Out mutations remain on the existing callable action", () => {
  has(backend, 'action === "attendance_verification_mode_set"');
  has(service, "'attendance_verification_mode_set'");
  has(service, "operation: 'check_in' | 'check_out'");
});

check("new client identifies verification contract v2 while old backend remains OTA-safe", () => {
  has(service, 'VERIFICATION_CONTRACT_VERSION = 2');
  has(service, 'verificationContractVersion: VERIFICATION_CONTRACT_VERSION');
  has(control, 'Number(settings.contractVersion || 0) >= 2');
  has(control, 'Method selection is temporarily unavailable.');
  assert(!control.includes('Attendance methods are updating. Your current selection remains active.'));
});

check("policy mutation is idempotent and audited with before and after operation modes", () => {
  has(backend, 'lastClientRequestId: clientRequestId');
  has(backend, 'db.collection("traineeAttendancePolicyAudits").doc(auditId)');
  has(backend, 'action: "attendance_verification_policy_changed"');
  has(backend, 'previousCheckInMode: current.checkInMode');
  has(backend, 'previousCheckOutMode: current.checkOutMode');
});

check("Direct and QR can be selected independently per operation", () => {
  assert.strictEqual(verificationModeForAction({ checkInMode: "DIRECT", checkOutMode: "QR" }, "check_in"), "DIRECT");
  assert.strictEqual(verificationModeForAction({ checkInMode: "DIRECT", checkOutMode: "QR" }, "check_out"), "QR");
  assert.strictEqual(resolveAttendanceVerificationMethod(trainerBound, "check_in", { checkInMode: "DIRECT", checkOutMode: "QR" }), "DIRECT");
  assert.strictEqual(resolveAttendanceVerificationMethod(trainerBound, "check_out", { checkInMode: "DIRECT", checkOutMode: "QR" }), "QR");
});

check("switching policy mid-shift controls Check Out immediately rather than pinning Check In method", () => {
  assert.strictEqual(resolveAttendanceVerificationMethod(trainerBound, "check_out", { checkInMode: "DIRECT", checkOutMode: "QR" }), "QR");
  assert.strictEqual(resolveAttendanceVerificationMethod(trainerBound, "check_out", { checkInMode: "QR", checkOutMode: "DIRECT" }), "DIRECT");
  has(backend, 'const verificationRef = attendanceVerificationRef();');
  has(backend, 'resolveAttendanceVerificationMethod(relationship, action, transactionVerificationSettings, verificationSecret)');
});

check("Random decision is server-secret deterministic for the same session and operation", () => {
  const first = randomAttendanceVerificationMethod(randomSecret, "session-123", "check_in");
  for (let index = 0; index < 20; index += 1) {
    assert.strictEqual(randomAttendanceVerificationMethod(randomSecret, "session-123", "check_in"), first);
  }
  assert(["DIRECT", "QR"].includes(first));
});

check("Random Check In and Random Check Out are independent decisions", () => {
  const values = new Set();
  for (let index = 0; index < 200; index += 1) {
    values.add(randomAttendanceVerificationMethod(randomSecret, `session-${index}`, "check_in"));
    values.add(randomAttendanceVerificationMethod(randomSecret, `session-${index}`, "check_out"));
  }
  assert(values.has("DIRECT"));
  assert(values.has("QR"));
  has(backend, 'attendance_verification_random_v1|${clean(sessionId, 100)}|${action}');
});

check("Random has no client-side Math.random enforcement", () => {
  assert(!screen.includes('Math.random() < 0.5'));
  assert(!control.includes('Math.random() < 0.5'));
  has(backend, 'crypto.createHmac("sha256", secret)');
});

check("independent 9OS and 9OH remain Direct regardless of policy", () => {
  assert.strictEqual(resolveAttendanceVerificationMethod(independent, "check_in", { checkInMode: "QR", checkOutMode: "RANDOM" }, randomSecret), "DIRECT");
  assert.strictEqual(resolveAttendanceVerificationMethod(independent, "check_out", { checkInMode: "RANDOM", checkOutMode: "QR" }, randomSecret), "DIRECT");
  assert.strictEqual(directAttendanceAllowed(independent, "QR"), true);
});

check("Early Leave remains QR-only and outside Random policy", () => {
  assert.strictEqual(resolveAttendanceVerificationMethod(trainerBound, "early_leave", { checkInMode: "RANDOM", checkOutMode: "RANDOM" }, randomSecret), "QR");
  assert.strictEqual(qrAttendanceAllowed("early_leave", null, { checkInMode: "DIRECT", checkOutMode: "DIRECT" }, trainerBound, randomSecret), true);
  has(screen, 'Scan Early Leave QR');
  has(backend, 'action === "early_leave" ? null : attendanceVerificationRef()');
});

check("server resolves Random requirements for trainee and trainer home surfaces", () => {
  has(backend, 'publicSessionWithVerification');
  has(backend, 'checkInVerificationRequired: resolveAttendanceVerificationMethod');
  has(backend, 'checkOutVerificationRequired: resolveAttendanceVerificationMethod');
  has(backend, 'attendanceVerificationUsesRandom(verificationSettings) ? await signingKey() : null');
});

check("Direct mutation rechecks current operation policy transactionally", () => {
  has(backend, 'transaction.get(verificationRef)');
  has(backend, 'transactionVerificationMethod !== "DIRECT"');
  has(backend, 'QR verification is required for this ${action === "check_in" ? "check-in" : "check-out"}.');
});

check("QR preview and confirmation both recheck current operation policy", () => {
  has(backend, 'qrAttendanceAllowed(action, attendance, verificationSettings, relationship, secret)');
  has(backend, 'qrAttendanceAllowed(action, existing, transactionVerificationSettings, relationship, secret)');
});

check("actual Check In and Check Out verification are stored separately for audit", () => {
  has(backend, 'checkInVerificationPolicy: verificationModeForAction(transactionVerificationSettings, "check_in")');
  has(backend, 'checkInVerificationMethod: "DIRECT"');
  has(backend, 'checkInVerificationMethod: "QR"');
  has(backend, 'checkOutVerificationPolicy: verificationModeForAction(transactionVerificationSettings, "check_out")');
  has(backend, 'checkOutVerificationMethod: "DIRECT"');
  has(backend, 'checkOutVerificationMethod: "QR"');
});

check("legacy attendanceVerificationMode remains historical compatibility evidence, not Check Out enforcement", () => {
  has(types, "attendanceVerificationMode: AttendanceVerificationMethod | '';");
  assert(!backend.includes('sessionVerificationMode !== "DIRECT"'));
  assert(!screen.includes("session.attendanceVerificationMode === 'DIRECT'"));
});

check("trainer QR bundle filters sessions by each operation current requirement", () => {
  has(backend, 'qrAttendanceAllowed(action, attendance, verificationSettings, item, verificationSecret)');
  has(backend, 'No orientee currently requires check-in QR verification.');
  has(backend, 'No orientee currently requires check-out QR verification.');
});

check("trainee UI uses server-resolved requirement separately for Check In and Check Out", () => {
  has(screen, 'session.checkInVerificationRequired');
  has(screen, 'session.checkOutVerificationRequired');
  has(screen, "canUseDirectAttendance(sessions[0], 'check_in')");
  has(screen, "canUseDirectAttendance(sessions[0], 'check_out')");
});

check("trainer station exposes QR only when a trainee currently requires it", () => {
  has(screen, 'qrCheckInSessions');
  has(screen, 'qrCheckedIn');
  has(screen, 'No orientee currently requires QR');
});

check("stale Direct UI refreshes after a server policy change", () => {
  has(screen, "reasonCode === 'attendance_verification_changed'");
  has(screen, 'legacy && /QR verification is required|Attendance verification changed/i.test(rawMessage)');
  has(screen, 'await load(true);');
  has(screen, 'Attendance method changed. Use the option now shown.');
});

check("Attendance Control exposes separate Direct QR Random selectors", () => {
  has(control, 'Attendance method');
  has(control, "renderOperation('check_in', 'Check In', checkInMode)");
  has(control, "renderOperation('check_out', 'Check Out', checkOutMode)");
  has(control, "(['DIRECT', 'QR', 'RANDOM'] as AttendanceVerificationMode[])");
  has(control, 'Method varies.');
});

check("Attendance Control does not expose a configurable Random percentage", () => {
  assert(!control.includes('50%'));
  assert(!control.includes('randomPercentage'));
  assert(!service.includes('randomPercentage'));
});

check("old Direct and QR helper semantics remain compatible for legacy tests", () => {
  assert.strictEqual(directAttendanceAllowed(trainerBound, "DIRECT"), true);
  assert.strictEqual(directAttendanceAllowed(trainerBound, "QR"), false);
  assert.strictEqual(qrAttendanceAllowed("check_in", null, "QR"), true);
  assert.strictEqual(qrAttendanceAllowed("check_out", { attendanceVerificationMode: "QR" }, "DIRECT"), false);
});

check("no new listener or polling path was introduced", () => {
  const combined = `${control}\n${service}`;
  assert(!/\bonSnapshot\s*\(/.test(combined));
  assert(!combined.includes('setInterval('));
});

console.log(`\nTrainee Attendance Verification Policy v2: ${count} PASS, 0 FAIL`);
