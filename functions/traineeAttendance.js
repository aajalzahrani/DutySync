"use strict";

const crypto = require("crypto");
const {
  collectEducationOrientees,
  collectTrainerPool,
  findManualAssignment,
  findTrainerForManualAssignment,
  findUniqueTrainerMatch,
  normalizeArea,
  normalizeShift,
  orienteeKey,
  resolveTargetContext,
  trainerMatchesShift,
} = require("./orienteeMatching");
const {
  EDUCATION_WEEKEND_MIN_9D_DAYS,
  classifyScheduleCode,
  educationWeekendWorkweekDateKeys,
  isEducation9DCode,
  isOrienteeCode,
  normalizeScheduleCode,
} = require("./shared/domain/scheduleCodes");
const {
  getDailyClinicalTemplate,
  normalizeDailyClinicalArea,
  resolveAmbulatoryTrack: resolveDailyClinicalAmbulatoryTrack,
  isDailyClinicalSubmittedStatus,
  dailyClinicalTraineeKey,
  dailyClinicalProgressRecordId,
} = require("./shared/domain/dailyClinicalProgress");
const {
  TRAINEE_EVENT_COVERAGE_COLLECTION,
  MAX_EVENT_COVERAGE_CHAIN,
  educatorSupersededCoverageEventIds,
  coverageDocumentId,
  resolveEventCoverageRelationship,
  resolveSourceVerifiedOrphanCoverage,
} = require("./eventTraineeCoverage");
const viewAsConfig = require("./shared/viewAsConfig.json");
const { resolveActingSupervisorEffectiveAccess, resolveActingSupervisorInTransaction, slotAllowed } = require("./actingSupervisorAccess");
const { resolveChangeRoute } = require('./educationPreceptorChange');
const { readSchedulePin } = require('./scheduleOperationGuard.cjs');
const { resolveNotificationRecipientAuthority } = require('./notificationRecipientAuthority');
const { buildNotificationDocument, notificationDocumentId } = require('./notificationReliability');

const QR_NAMESPACE = "DSTA1";
const ATTENDANCE_SCHEMA_VERSION = 1;
const QR_TOKEN_MS = 15 * 1000;
const QR_TOKEN_OVERLAP_MS = 0;
const QR_BUNDLE_SIZE = 6;
const CONFIRMATION_TOKEN_MS = 90 * 1000;
const LATE_CHECK_IN_THRESHOLD_MS = 60 * 1000;
const LATE_CHECK_IN_CONFIRMATION_MS = 10 * 60 * 1000;
const CHECK_IN_QR_EARLY_MINUTES = 30;
// Normal checkout opens at the scheduled shift end and remains available for this bounded grace period.
const NORMAL_CHECKOUT_WINDOW_MINUTES = 60;
const BREAK_ALLOWANCE_MINUTES = 60;
const BREAK_ALLOWANCE_MS = BREAK_ALLOWANCE_MINUTES * 60 * 1000;
const TRAINER_HOME_LIMIT = 80;
const CONTROL_REPORT_LIMIT = 220;
const CONTROL_ATTEMPT_LIMIT = 440;
const CONTROL_SEARCH_LIMIT = 20;
const TRAINEE_HISTORY_LIMIT = 400;
const TRAINEE_HISTORY_MAX_DAYS = 366;
const MANUAL_CORRECTION_PADDING_HOURS = 12;
const ATTENDANCE_CONTROL_EMPLOYEE_ID = "8994";
const ATTENDANCE_VERIFICATION_SETTINGS_DOCUMENT = "traineeAttendanceVerification";
const ATTENDANCE_VERIFICATION_CONTRACT_VERSION = 2;
const ATTENDANCE_VERIFICATION_DEFAULT_MODE = "DIRECT";
const ATTENDANCE_VERIFICATION_MODES = new Set(["DIRECT", "QR", "RANDOM"]);
const ATTENDANCE_VERIFICATION_RANDOM_PERCENTAGE = 50;
const ATTENDANCE_VERIFICATION_MANAGER_IDS = new Set(["7838", "8994"]);
const MANUAL_ASSIGNMENT_LIMIT = 200;
const OPERATIONAL_LOCK_LIMIT = 320;
const EVENT_TRAINER_COVERAGE_LIMIT = 80;
const TRAINEE_EVENT_DAY_LIMIT = 200;
const TRAINEE_EVENT_REPORT_LIMIT = 500;
const TRAINEE_EVENT_UNAVAILABLE_TYPES = new Set(["sick_leave", "emergency_leave", "death_leave", "absence"]);
const TRAINEE_EVENT_TIMING_TYPES = new Set(["early_leave", "late_coming"]);
const MANAGEMENT_ASSIGNMENT_ROLES = new Set(["owner", "operation", "line_manager", "supervisor"]);
const ACTIONS = new Set(["check_in", "check_out", "early_leave"]);
const ATTENDANCE_VIEW_AS_READ_ACTIONS = new Set(["trainer_home", "trainee_home", "home_coverage"]);
const FINAL_STATUSES = new Set(["CHECKED_OUT", "EARLY_LEAVE_APPROVED", "AUTO_CHECKED_OUT"]);
const LATENESS_REVIEW_STATUSES = new Set(["PENDING", "ACCEPTED", "REJECTED", "NOT_LATE"]);
const RIYADH_OFFSET = "+03:00";
const QR_ACTION_CODES = Object.freeze({ check_in: 1, check_out: 2, early_leave: 3 });
const QR_ACTION_NAMES = Object.freeze({ 1: "check_in", 2: "check_out", 3: "early_leave" });
const QR_COMPACT_BYTES = 54;
const QR_SIGNATURE_BYTES = 16;
const QR_TAG_BYTES = 8;
const QR_SESSION_TAG_BYTES = 10;
const QR_EPOCH_MS = Date.UTC(2020, 0, 1);

function clean(value, max = 500) {
  return String(value == null ? "" : value).trim().slice(0, max);
}

function cleanEmail(value) {
  return clean(value, 320).toLowerCase();
}

function normalizeAttendanceVerificationMode(value) {
  const mode = clean(value, 20).toUpperCase();
  return ATTENDANCE_VERIFICATION_MODES.has(mode) ? mode : ATTENDANCE_VERIFICATION_DEFAULT_MODE;
}

function normalizeAttendanceVerificationPolicy(raw = {}) {
  const legacyMode = normalizeAttendanceVerificationMode(raw?.mode);
  const checkInMode = ATTENDANCE_VERIFICATION_MODES.has(clean(raw?.checkInMode, 20).toUpperCase())
    ? clean(raw?.checkInMode, 20).toUpperCase()
    : legacyMode;
  const checkOutMode = ATTENDANCE_VERIFICATION_MODES.has(clean(raw?.checkOutMode, 20).toUpperCase())
    ? clean(raw?.checkOutMode, 20).toUpperCase()
    : legacyMode;
  return { checkInMode, checkOutMode };
}

function legacyAttendanceVerificationMode(policy = {}) {
  const normalized = normalizeAttendanceVerificationPolicy(policy);
  return normalized.checkInMode === "DIRECT" && normalized.checkOutMode === "DIRECT" ? "DIRECT" : "QR";
}

function verificationModeForAction(settings, action) {
  const normalized = normalizeAttendanceVerificationPolicy(settings);
  if (action === "check_in") return normalized.checkInMode;
  if (action === "check_out") return normalized.checkOutMode;
  return "QR";
}

function attendanceSessionVerificationMode(attendance) {
  const historicalMethod = clean(attendance?.checkInVerificationMethod, 20).toUpperCase();
  if (historicalMethod === "DIRECT" || historicalMethod === "QR") return historicalMethod;
  const storedMode = clean(attendance?.attendanceVerificationMode, 20).toUpperCase();
  if (storedMode === "DIRECT" || storedMode === "QR") return storedMode;
  const checkInMethod = clean(attendance?.checkInMethod, 80).toLowerCase();
  if (checkInMethod === "trainer_qr") return "QR";
  if (checkInMethod === "direct_attendance" || checkInMethod === "self_attendance") return "DIRECT";
  if (Number(attendance?.checkInAtMs || 0) > 0) return "QR";
  return "";
}

function isIndependentSelfAttendanceRelationship(relationship) {
  const effectiveCode = normalizeScheduleCode(relationship?.entry?.orienteeCode || relationship?.entry?.shiftCode);
  return relationship?.selfAttendanceAllowed === true && ["9OS", "9OH"].some((prefix) => effectiveCode.startsWith(prefix));
}

function randomAttendanceVerificationMethod(secret, sessionId, action) {
  if (!secret || !clean(sessionId, 100) || (action !== "check_in" && action !== "check_out")) {
    throw new Error("Random attendance verification requires a server secret, session, and operation.");
  }
  const digest = crypto.createHmac("sha256", secret)
    .update(`attendance_verification_random_v1|${clean(sessionId, 100)}|${action}`, "utf8")
    .digest();
  return (digest[0] & 1) === 0 ? "DIRECT" : "QR";
}

function resolveAttendanceVerificationMethod(relationship, action, settings, secret = null) {
  if (action === "early_leave") return "QR";
  if (isIndependentSelfAttendanceRelationship(relationship)) return "DIRECT";
  const mode = verificationModeForAction(settings, action);
  if (mode === "DIRECT" || mode === "QR") return mode;
  if (mode === "RANDOM") return randomAttendanceVerificationMethod(secret, relationship?.sessionId, action);
  return ATTENDANCE_VERIFICATION_DEFAULT_MODE;
}

function directAttendanceAllowed(relationship, verification, action = "check_in", secret = null) {
  if (isIndependentSelfAttendanceRelationship(relationship)) return true;
  if (typeof verification === "string") return normalizeAttendanceVerificationMode(verification) === "DIRECT";
  return resolveAttendanceVerificationMethod(relationship, action, verification, secret) === "DIRECT";
}

function qrAttendanceAllowed(action, attendance, verification, relationship = null, secret = null) {
  if (action === "early_leave") return true;
  if (relationship && verification && typeof verification === "object") {
    return resolveAttendanceVerificationMethod(relationship, action, verification, secret) === "QR";
  }
  return normalizeAttendanceVerificationMode(verification) === "QR";
}

function normalizeCheckInAttemptErrorCode(error) {
  const value = clean(error?.code || error?.details?.code, 80)
    .toLowerCase()
    .replace(/^functions\//, "")
    .replace(/[^a-z0-9_-]/g, "");
  const allowed = new Set([
    "aborted",
    "already-exists",
    "cancelled",
    "deadline-exceeded",
    "failed-precondition",
    "internal",
    "invalid-argument",
    "not-found",
    "permission-denied",
    "resource-exhausted",
    "unauthenticated",
    "unavailable",
    "unknown",
  ]);
  return allowed.has(value) ? value : "unknown";
}

function classifyCheckInAttemptFailure(error) {
  const errorCode = normalizeCheckInAttemptErrorCode(error);
  if (["deadline-exceeded", "internal", "resource-exhausted", "unavailable", "unknown"].includes(errorCode)) {
    return { failureKind: "technical", errorCode };
  }
  if (["aborted", "cancelled", "failed-precondition"].includes(errorCode)) {
    return { failureKind: "retry_required", errorCode };
  }
  return { failureKind: "not_completed", errorCode };
}

function emptyCheckInAttemptSummary() {
  return {
    status: "NONE",
    attemptCount: 0,
    lastAttemptAtMs: 0,
    lastServerReceivedAtMs: 0,
    failureKind: "",
    errorCode: "",
  };
}

function mergeCheckInAttemptsIntoSessions(sessions, records) {
  const bySession = new Map();
  for (const raw of Array.isArray(records) ? records : []) {
    if (!raw || clean(raw.recordType, 80) !== "trainee_attendance_attempt") continue;
    const action = clean(raw.action, 80);
    if (action !== "check_in_attempt_received" && action !== "check_in_attempt_failed") continue;
    const sessionId = clean(raw.attendanceSessionId, 100);
    const clientRequestId = clean(raw.clientRequestId, 200);
    if (!sessionId || !clientRequestId) continue;
    if (!bySession.has(sessionId)) bySession.set(sessionId, new Map());
    const requests = bySession.get(sessionId);
    const request = requests.get(clientRequestId) || { received: null, failed: null };
    const key = action === "check_in_attempt_received" ? "received" : "failed";
    const rawTime = Number(raw.attemptedAtMs || raw.failedAtMs || raw.changedAtMs || 0);
    const existingTime = Number(request[key]?.attemptedAtMs || request[key]?.failedAtMs || request[key]?.changedAtMs || 0);
    if (!request[key] || rawTime >= existingTime) request[key] = raw;
    requests.set(clientRequestId, request);
  }

  return (Array.isArray(sessions) ? sessions : []).map((session) => {
    const requests = bySession.get(clean(session?.sessionId, 100));
    if (!requests?.size) return { ...session, checkInAttempt: emptyCheckInAttemptSummary() };
    const attempts = [...requests.values()].map((request) => {
      const receivedAtMs = Number(request.received?.attemptedAtMs || request.failed?.attemptedAtMs || 0);
      const capturedAtMs = Number(request.received?.capturedCheckInAtMs || request.failed?.capturedCheckInAtMs || 0);
      const failedAtMs = Number(request.failed?.failedAtMs || 0);
      return {
        ...request,
        receivedAtMs,
        capturedAtMs,
        sortAtMs: receivedAtMs || capturedAtMs || failedAtMs,
      };
    }).sort((left, right) => right.sortAtMs - left.sortAtMs);
    const latest = attempts[0];
    const failed = latest?.failed;
    let status = "RECEIVED";
    if (Number(session?.checkInAtMs || 0) > 0) status = "COMPLETED";
    else if (clean(failed?.failureKind, 40) === "technical") status = "TECHNICAL_FAILURE";
    else if (clean(failed?.failureKind, 40) === "retry_required") status = "RETRY_REQUIRED";
    else if (failed) status = "NOT_COMPLETED";
    return {
      ...session,
      checkInAttempt: {
        status,
        attemptCount: attempts.length,
        lastAttemptAtMs: Number(latest?.capturedAtMs || latest?.receivedAtMs || latest?.sortAtMs || 0),
        lastServerReceivedAtMs: Number(latest?.receivedAtMs || 0),
        failureKind: clean(failed?.failureKind, 40),
        errorCode: failed ? normalizeCheckInAttemptErrorCode({ code: failed.errorCode }) : "",
      },
    };
  });
}

const VIEW_AS_OWNER_EMAIL = cleanEmail(viewAsConfig.ownerEmail);

function sha256(value) {
  return crypto.createHash("sha256").update(String(value), "utf8").digest("hex");
}

function base64url(value) {
  return Buffer.from(value, "utf8").toString("base64url");
}

function parseBase64url(value) {
  return Buffer.from(String(value), "base64url").toString("utf8");
}

function secureEqual(left, right) {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function signPayload(secret, payload) {
  const body = base64url(JSON.stringify(payload));
  const signature = crypto.createHmac("sha256", secret).update(`${QR_NAMESPACE}.${body}`, "utf8").digest("base64url");
  return `${QR_NAMESPACE}.${body}.${signature}`;
}

function qrTag(secret, value, bytes = QR_TAG_BYTES) {
  return crypto.createHmac("sha256", secret).update(String(value), "utf8").digest().subarray(0, bytes);
}

function scopeTag(relationships) {
  return crypto.createHash("sha256").update((relationships || []).map((item) => item.sessionId).sort().join("|"), "utf8").digest().subarray(0, QR_TAG_BYTES);
}

function sessionTag(sessionId) {
  const normalized = clean(sessionId, 100);
  return /^[a-f0-9]{64}$/i.test(normalized)
    ? Buffer.from(normalized, "hex").subarray(0, QR_SESSION_TAG_BYTES)
    : Buffer.alloc(QR_SESSION_TAG_BYTES);
}

function dateDays(dateKey) {
  const parsed = Date.parse(`${clean(dateKey, 20)}T00:00:00Z`);
  const value = Math.floor((parsed - QR_EPOCH_MS) / 86400000);
  return Number.isInteger(value) && value >= 0 && value <= 0xffff ? value : -1;
}

function dateFromDays(value) {
  return new Date(QR_EPOCH_MS + Number(value) * 86400000).toISOString().slice(0, 10);
}

function signCompactQr(secret, claims, HttpsError = Error) {
  const actionCode = QR_ACTION_CODES[claims.action];
  const days = dateDays(claims.dateKey);
  const dateStartMs = Date.parse(`${clean(claims.dateKey, 20)}T00:00:00${RIYADH_OFFSET}`);
  const validFromOffsetMs = Number(claims.validFromMs) - dateStartMs;
  const expiresAtOffsetMs = Number(claims.expiresAtMs) - dateStartMs;
  if (!actionCode || days < 0 || !Number.isFinite(dateStartMs)
    || !Number.isInteger(validFromOffsetMs) || validFromOffsetMs < 0 || validFromOffsetMs > 0xffffffff
    || !Number.isInteger(expiresAtOffsetMs) || expiresAtOffsetMs <= validFromOffsetMs || expiresAtOffsetMs > 0xffffffff
    || expiresAtOffsetMs - validFromOffsetMs !== QR_TOKEN_MS) {
    throw new HttpsError("invalid-argument", "Attendance QR claims are invalid.");
  }
  const buffer = Buffer.alloc(QR_COMPACT_BYTES);
  buffer.writeUInt8(actionCode, 0);
  buffer.writeUInt8(2, 1);
  buffer.writeUInt16BE(days, 2);
  qrTag(secret, claims.issuerEmployeeId).copy(buffer, 4);
  qrTag(secret, claims.issuerAuthUid).copy(buffer, 12);
  scopeTag(claims.relationships).copy(buffer, 20);
  sessionTag(claims.sessionId).copy(buffer, 28);
  buffer.writeUInt32BE(validFromOffsetMs, 38);
  buffer.writeUInt32BE(expiresAtOffsetMs, 42);
  const reference = Buffer.isBuffer(claims.reference) ? claims.reference : crypto.randomBytes(8);
  reference.subarray(0, 8).copy(buffer, 46);
  const body = buffer.toString("base64url");
  const signature = crypto.createHmac("sha256", secret).update(`${QR_NAMESPACE}.${body}`, "utf8").digest().subarray(0, QR_SIGNATURE_BYTES).toString("base64url");
  return `${QR_NAMESPACE}.${body}.${signature}`;
}

function verifyCompactQr(secret, token, nowMs, HttpsError) {
  const parts = clean(token, 500).split(".");
  if (parts.length !== 3 || parts[0] !== QR_NAMESPACE) throw new HttpsError("invalid-argument", "This attendance code is not valid.");
  const expected = crypto.createHmac("sha256", secret).update(`${parts[0]}.${parts[1]}`, "utf8").digest().subarray(0, QR_SIGNATURE_BYTES).toString("base64url");
  if (!secureEqual(expected, parts[2])) throw new HttpsError("permission-denied", "This attendance code could not be verified.");
  let buffer;
  try { buffer = Buffer.from(parts[1], "base64url"); } catch { throw new HttpsError("invalid-argument", "This attendance code is not valid."); }
  if (buffer.length !== QR_COMPACT_BYTES) throw new HttpsError("invalid-argument", "This attendance code is not valid.");
  const version = buffer.readUInt8(1);
  if (version !== 1 && version !== 2) throw new HttpsError("invalid-argument", "This attendance code is not valid.");
  const action = QR_ACTION_NAMES[buffer.readUInt8(0)];
  if (!action) throw new HttpsError("permission-denied", "This attendance code has the wrong purpose.");
  const dateKey = dateFromDays(buffer.readUInt16BE(2));
  const dateStartMs = Date.parse(`${dateKey}T00:00:00${RIYADH_OFFSET}`);
  const validFromMs = version === 2
    ? dateStartMs + buffer.readUInt32BE(38)
    : buffer.readUInt32BE(38) * 1000;
  const encodedExpiresAtMs = version === 2
    ? dateStartMs + buffer.readUInt32BE(42)
    : buffer.readUInt32BE(42) * 1000 + 999;
  const expiresAtMs = version === 2
    ? encodedExpiresAtMs
    : Math.min(encodedExpiresAtMs, validFromMs + QR_TOKEN_MS);
  if (nowMs >= expiresAtMs) throw new HttpsError("deadline-exceeded", "This attendance code has expired. Scan the latest code.");
  if (nowMs < validFromMs) throw new HttpsError("failed-precondition", "This attendance code is not active yet. Scan the latest code.");
  return {
    action,
    dateKey,
    version,
    issuerTag: buffer.subarray(4, 12).toString("base64url"),
    issuerUidTag: buffer.subarray(12, 20).toString("base64url"),
    scopeTag: buffer.subarray(20, 28).toString("base64url"),
    sessionTag: buffer.subarray(28, 38).toString("base64url"),
    validFromMs,
    expiresAtMs,
    jti: buffer.subarray(46, 54).toString("hex"),
  };
}

function verifySignedPayload(secret, token, nowMs, expectedType, HttpsError) {
  const parts = clean(token, 8000).split(".");
  if (parts.length !== 3 || parts[0] !== QR_NAMESPACE) throw new HttpsError("invalid-argument", "This attendance code is not valid.");
  const expected = crypto.createHmac("sha256", secret).update(`${parts[0]}.${parts[1]}`, "utf8").digest("base64url");
  if (!secureEqual(expected, parts[2])) throw new HttpsError("permission-denied", "This attendance code could not be verified.");
  let payload;
  try { payload = JSON.parse(parseBase64url(parts[1])); } catch { throw new HttpsError("invalid-argument", "This attendance code is not valid."); }
  if (payload?.v !== QR_NAMESPACE || payload?.typ !== expectedType) throw new HttpsError("permission-denied", "This attendance code has the wrong purpose.");
  if (!Number.isFinite(payload?.exp) || nowMs > Number(payload.exp)) throw new HttpsError("deadline-exceeded", "This attendance code has expired. Scan the latest code.");
  if (Number.isFinite(payload?.nbf) && nowMs + 1000 < Number(payload.nbf)) throw new HttpsError("failed-precondition", "This attendance code is not active yet. Scan the latest code.");
  return payload;
}

function normalizedEmployeeId(value, canonicalEmployeeId) {
  try { return canonicalEmployeeId(value); } catch { return ""; }
}

function identityValues(value) {
  return Array.from(new Set([
    value?.orienteeId,
    value?.employeeIdNormalized,
    value?.employeeId,
    value?.staffId,
    value?.badgeNumber,
    value?.id,
    value?.kfmcEmail,
    value?.email,
    value?.workEmail,
  ].map((item) => clean(item, 320).toLowerCase()).filter(Boolean)));
}

function identityMatches(value, identities, canonicalEmployeeId) {
  const wanted = new Set((identities || []).flatMap((item) => {
    const raw = clean(item, 320).toLowerCase();
    const employeeId = normalizedEmployeeId(item, canonicalEmployeeId);
    return [raw, employeeId].filter(Boolean);
  }));
  return identityValues(value).some((item) => wanted.has(item) || wanted.has(normalizedEmployeeId(item, canonicalEmployeeId)));
}

function trainerId(trainer, canonicalEmployeeId) {
  return normalizedEmployeeId(trainer?.employeeIdNormalized || trainer?.employeeId || trainer?.staffId || trainer?.id, canonicalEmployeeId);
}

function traineeId(entry, canonicalEmployeeId) {
  return normalizedEmployeeId(entry?.employeeIdNormalized || entry?.employeeId || entry?.orienteeId || entry?.staffId || entry?.id, canonicalEmployeeId);
}

function trainerDisplayName(trainer) {
  return clean(trainer?.employeeName || trainer?.fullName || trainer?.displayName || trainer?.name || trainerId(trainer, (value) => String(value)), 250);
}

function traineeDisplayName(entry) {
  return clean(entry?.employeeName || entry?.orienteeName || entry?.traineeName || entry?.fullName || entry?.displayName || entry?.name, 250);
}

function traineeEventImpactKind(raw) {
  const type = clean(raw?.eventType, 80).toLowerCase();
  if (TRAINEE_EVENT_UNAVAILABLE_TYPES.has(type)) return "unavailable";
  if (type === "code_change") return "code_change";
  if (TRAINEE_EVENT_TIMING_TYPES.has(type)) return "timing";
  return clean(raw?.impactKind, 40).toLowerCase() || "other";
}

function normalizeTraineeEvent(id, raw) {
  const startDate = clean(raw?.startDate, 20);
  return {
    id: clean(id || raw?.id, 180),
    eventType: clean(raw?.eventType, 80).toLowerCase(),
    eventTypeLabel: clean(raw?.eventTypeLabel || raw?.eventType || "Orientee Event", 160),
    impactKind: traineeEventImpactKind(raw),
    status: clean(raw?.status, 40).toLowerCase(),
    orienteeId: clean(raw?.orienteeId, 120),
    directoryId: clean(raw?.directoryId, 300),
    traineeEmail: cleanEmail(raw?.traineeEmail),
    startDate,
    endDate: clean(raw?.endDate || startDate, 20),
    affectedDates: Array.isArray(raw?.affectedDates) ? raw.affectedDates.map((value) => clean(value, 20)).filter(Boolean) : [],
    originalShiftCode: clean(raw?.originalShiftCode, 80),
    newShiftCode: clean(raw?.newShiftCode, 80).toUpperCase(),
    shift: normalizeShift(raw?.shift),
    newShift: normalizeShift(raw?.newShift),
    area: normalizeArea(raw?.area),
    hours: Math.max(0, Number(raw?.hours || 0)),
    reason: clean(raw?.reason, 500),
    revision: Math.max(1, Number(raw?.revision || 1)),
    createdAtMs: Math.max(0, Number(raw?.createdAtMs || 0)),
    updatedAtMs: Math.max(0, Number(raw?.updatedAtMs || 0)),
    source: clean(raw?.source, 80),
  };
}

function traineeEventMatchesEntry(event, entry, canonicalEmployeeId) {
  if (!event || event.status !== "active") return false;
  const eventId = normalizedEmployeeId(event.orienteeId, canonicalEmployeeId);
  const entryId = traineeId(entry, canonicalEmployeeId);
  if (eventId && entryId && eventId === entryId) return true;
  const identities = identityValues(entry);
  if (event.directoryId && identities.includes(event.directoryId.toLowerCase())) return true;
  if (event.traineeEmail && identities.includes(event.traineeEmail)) return true;
  return false;
}

function traineeEventPriority(event) {
  const weights = { unavailable: 4, code_change: 3, timing: 2, support: 1, other: 0 };
  return weights[event?.impactKind] || 0;
}

function orderedTraineeEvents(events) {
  return [...(events || [])].sort((left, right) => traineeEventPriority(right) - traineeEventPriority(left)
    || Number(right?.updatedAtMs || right?.createdAtMs || 0) - Number(left?.updatedAtMs || left?.createdAtMs || 0)
    || clean(left?.id, 180).localeCompare(clean(right?.id, 180), "en"));
}

function publicTraineeEvent(event) {
  if (!event) return null;
  return {
    id: event.id,
    eventType: event.eventType,
    eventTypeLabel: event.eventTypeLabel,
    impactKind: event.impactKind,
    revision: event.revision,
    originalShiftCode: event.originalShiftCode,
    newShiftCode: event.newShiftCode,
    shift: event.shift,
    newShift: event.newShift,
    hours: event.hours,
    reason: event.reason,
  };
}

function lockShift(value) {
  const shift = normalizeShift(value);
  return shift === "day" || shift === "night" ? shift : "";
}

// One authoritative trainer pool for Home, the Education picker and the save API.
// Key by verified identity AND duty shift: a night row must never overwrite
// the same employee's day row. Conflicting rows in the SAME shift fail closed.
function trainerDutyShift(member) {
  const explicit = normalizeShift(member?.shift || member?.sourceShift);
  if (explicit === "day" || explicit === "night") return explicit;
  const day = trainerMatchesShift(member, "day");
  const night = trainerMatchesShift(member, "night");
  return day !== night ? (day ? "day" : "night") : "";
}

function effectiveTrainerPool(coverageDocs, locks, canonicalEmployeeId) {
  const byIdentityShift = new Map();
  const ambiguous = new Set();
  for (const member of collectTrainerPool(coverageDocs)) {
    const id = trainerId(member, canonicalEmployeeId);
    const shift = trainerDutyShift(member);
    if (!id || !shift) continue; // Never infer a trainer from display name.
    const key = `${id}|${shift}`;
    const area = normalizeArea(member?.rosterType || member?.category || member?.area);
    const code = clean(member?.shiftCode, 80).replace(/\s+/g, "").toUpperCase();
    const signature = `${code}|${area}`;
    const existing = byIdentityShift.get(key);
    if (existing && existing.signature !== signature) {
      ambiguous.add(key);
      continue;
    }
    if (!existing) byIdentityShift.set(key, { member: { ...member, shift }, signature });
  }
  for (const key of ambiguous) byIdentityShift.delete(key);
  for (const lock of locks || []) {
    if (clean(lock?.kind, 40).toLowerCase() !== "employee") continue;
    const id = normalizedEmployeeId(lock?.employeeIdNormalized || lock?.employeeId, canonicalEmployeeId);
    if (!id) continue;
    const shift = lockShift(lock?.shift);
    const keys = shift ? [`${id}|${shift}`] : [`${id}|day`, `${id}|night`];
    for (const key of keys) {
      const current = byIdentityShift.get(key)?.member;
      if (!current) continue; // A lock never invents a duty assignment.
      if (lock?.conflicted === true || lock?.traineeCoverageUnavailable === true
        || clean(lock?.removeEventId, 180) || !clean(lock?.reservedCode, 80)) {
        byIdentityShift.delete(key);
        continue;
      }
      const area = normalizeArea(lock?.reservedGroup || current?.rosterType || current?.category || current?.area);
      byIdentityShift.set(key, {
        member: {
          ...current,
          shift: shift || trainerDutyShift(current),
          sourceShift: shift || trainerDutyShift(current),
          shiftCode: clean(lock.reservedCode, 80).toUpperCase(),
          rosterType: area, category: area, area,
        },
        signature: `${clean(lock.reservedCode, 80).toUpperCase()}|${area}`,
      });
    }
  }
  return Array.from(byIdentityShift.values(), ({ member }) => member);
}

function eligibleTrainersForShift(trainerPool, targetShift, canonicalEmployeeId) {
  const shift = normalizeShift(targetShift);
  if (shift !== "day" && shift !== "night") return [];
  const byId = new Map();
  const duplicates = new Set();
  for (const member of trainerPool || []) {
    if (!trainerMatchesShift(member, shift)) continue;
    const id = trainerId(member, canonicalEmployeeId);
    if (!id) continue;
    if (byId.has(id)) duplicates.add(id);
    else byId.set(id, member);
  }
  for (const id of duplicates) byId.delete(id);
  return Array.from(byId.values());
}

function publicEligibleTrainers(trainerPool, canonicalEmployeeId) {
  const result = [];
  for (const shift of ["day", "night"]) {
    for (const member of eligibleTrainersForShift(trainerPool, shift, canonicalEmployeeId)) {
      result.push({
        employeeId: trainerId(member, canonicalEmployeeId),
        employeeName: trainerDisplayName(member),
        shiftCode: clean(member?.shiftCode, 80).toUpperCase(),
        shift,
        area: normalizeArea(member?.rosterType || member?.category || member?.area),
      });
    }
  }
  return result.sort((a, b) => a.employeeId.localeCompare(b.employeeId) || a.shift.localeCompare(b.shift));
}

function trainerEligibilityReason({ coverageDocs, locks, trainerPool }, requestedTrainerId, targetShift, canonicalEmployeeId) {
  if (!requestedTrainerId) return "IDENTITY_REQUIRED";
  const onRoster = collectTrainerPool(coverageDocs).filter((member) => trainerId(member, canonicalEmployeeId) === requestedTrainerId);
  if (!onRoster.length) return "NOT_IN_AUTHORITATIVE_DUTY";
  if (!onRoster.some((member) => trainerMatchesShift(member, targetShift))) return "SHIFT_MISMATCH";
  if ((locks || []).some((lock) => clean(lock?.kind, 40).toLowerCase() === "employee"
    && normalizedEmployeeId(lock?.employeeIdNormalized || lock?.employeeId, canonicalEmployeeId) === requestedTrainerId
    && (!lockShift(lock?.shift) || lockShift(lock?.shift) === normalizeShift(targetShift))
    && (lock?.conflicted === true || lock?.traineeCoverageUnavailable === true
      || clean(lock?.removeEventId, 180) || !clean(lock?.reservedCode, 80)))) return "OPERATIONAL_LOCK";
  const candidates = eligibleTrainersForShift(trainerPool, targetShift, canonicalEmployeeId)
    .filter((member) => trainerId(member, canonicalEmployeeId) === requestedTrainerId);
  return candidates.length === 1 ? "AVAILABLE" : "AMBIGUOUS_IDENTITY";
}

function relationshipStatus(manual, manualTrainer, automaticTrainer, selfAttendanceAllowed = false) {
  if (selfAttendanceAllowed) return "SELF_ATTENDANCE";
  if (manualTrainer) return "manual";
  if (manual) return "TRAINER_REASSIGNMENT_REQUIRED";
  if (automaticTrainer) return "matched";
  return "TRAINER_NOT_ASSIGNED";
}

function sessionIdentity(entry, context, canonicalEmployeeId) {
  return sha256([
    "trainee_attendance_v1",
    context.date,
    traineeId(entry, canonicalEmployeeId),
    normalizeArea(context.targetArea),
    normalizeShift(context.targetShift),
    clean(entry?.orienteeCode || entry?.shiftCode, 80).toUpperCase(),
  ].join("|"));
}

function assignmentDocumentId(date, key) {
  const suffix = clean(key, 500).replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 120) || "orientee";
  return `${date}_${suffix}`;
}

function educatorEventCoverageFingerprint(state) {
  if (!state) return sha256("educator_event_coverage_v1:none");
  const layers = Array.isArray(state.layers) ? state.layers.map((layer) => JSON.stringify([
    layer?.sourceEventId ?? null, layer?.sourceEventRevision ?? null,
    layer?.displacedTrainerEmployeeId ?? null, layer?.replacementTrainerEmployeeId ?? null,
    layer?.eventEmployeeId ?? null, layer?.eventType ?? null, layer?.targetShift ?? null, layer?.targetArea ?? null,
    layer?.educatorAssignmentRevision ?? null,
  ])).sort() : null;
  return sha256(JSON.stringify(["educator_event_coverage_v1", state.date ?? null,
    state.orienteeKey ?? null, state.traineeEmployeeId ?? null, state.revision ?? null, layers]));
}

function resolveRelationships({ coverageDocs, manualAssignments, locks, dateKey, canonicalEmployeeId, traineeEvents = [] }) {
  const entries = collectEducationOrientees(coverageDocs, dateKey);
  const pool = effectiveTrainerPool(coverageDocs, locks, canonicalEmployeeId);
  return entries.map((baseEntry) => {
    const selectedShift = normalizeShift(baseEntry?.targetShift || baseEntry?.trainerShift || baseEntry?.sourceShift) || "day";
    const baseContext = resolveTargetContext(baseEntry, dateKey, selectedShift, baseEntry?.sourceRosterType || baseEntry?.rosterType || baseEntry?.targetArea);
    const matchingEvents = orderedTraineeEvents((traineeEvents || []).filter((event) => traineeEventMatchesEntry(event, baseEntry, canonicalEmployeeId)));
    const primaryTraineeEvent = matchingEvents[0] || null;
    const codeChangeEvent = matchingEvents.find((event) => event.impactKind === "code_change" && event.newShiftCode) || null;
    const unavailableEvent = matchingEvents.find((event) => event.impactKind === "unavailable") || null;
    const effectiveShift = codeChangeEvent?.newShift === "day" || codeChangeEvent?.newShift === "night"
      ? codeChangeEvent.newShift
      : baseContext.targetShift || selectedShift;
    const effectiveEntry = codeChangeEvent ? {
      ...baseEntry,
      orienteeCode: codeChangeEvent.newShiftCode,
      shiftCode: codeChangeEvent.newShiftCode,
      code: codeChangeEvent.newShiftCode,
      sourceShift: effectiveShift,
      shift: effectiveShift,
      targetArea: "",
      targetShift: "",
      targetDurationHours: 0,
      derivedTargetTrainerCode: "",
      trainerNumber: "",
      targetResolutionType: "",
      startTime: "",
      endTime: "",
    } : baseEntry;
    const context = resolveTargetContext(effectiveEntry, dateKey, effectiveShift, baseContext.sourceArea || baseEntry?.sourceRosterType || baseEntry?.rosterType);
    const selfAttendanceAllowed = context.targetResolutionType === "self_attendance";
    const manual = selfAttendanceAllowed ? null : findManualAssignment(baseEntry, baseContext, manualAssignments);
    const manualTrainer = selfAttendanceAllowed ? null : findTrainerForManualAssignment(manual, pool, context.targetShift);
    const automaticTrainer = selfAttendanceAllowed || manual ? null : findUniqueTrainerMatch(pool, effectiveEntry, context.targetArea, context.targetShift);
    const trainer = selfAttendanceAllowed ? null : manualTrainer || automaticTrainer;
    const key = orienteeKey(baseEntry, baseContext);
    return {
      entry: effectiveEntry,
      baseEntry,
      context,
      baseContext,
      orienteeKey: key,
      assignmentDocumentId: clean(manual?.id, 180) || assignmentDocumentId(dateKey, key),
      manual: manual || null,
      trainer: trainer || null,
      trainerEmployeeId: trainerId(trainer, canonicalEmployeeId),
      traineeEmployeeId: traineeId(baseEntry, canonicalEmployeeId),
      status: relationshipStatus(manual, manualTrainer, automaticTrainer, selfAttendanceAllowed),
      selfAttendanceAllowed,
      sessionId: sessionIdentity(baseEntry, baseContext, canonicalEmployeeId),
      authorityRevision: manual ? Math.max(1, Number(manual.revision || 1)) : 0,
      traineeEvents: matchingEvents,
      primaryTraineeEvent,
      codeChangeEvent,
      unavailableEvent,
      attendanceExpected: !unavailableEvent,
      eventAttendanceOutcome: unavailableEvent?.eventType === "absence" ? "ABSENT" : unavailableEvent ? "EVENT_ADJUSTED" : "",
    };
  });
}

function scheduleTimes(relationship, attendance = null) {
  const storedStartMs = Number(attendance?.scheduledStartMs || 0);
  const storedEndMs = Number(attendance?.scheduledEndMs || 0);
  if (Number.isFinite(storedStartMs) && Number.isFinite(storedEndMs) && storedStartMs > 0 && storedEndMs > storedStartMs) {
    const timeInRiyadh = (value) => new Date(value + 3 * 60 * 60 * 1000).toISOString().slice(11, 16);
    return {
      startTime: timeInRiyadh(storedStartMs),
      endTime: timeInRiyadh(storedEndMs),
      startMs: storedStartMs,
      endMs: storedEndMs,
      scheduledStart: clean(attendance?.scheduledStart, 80) || new Date(storedStartMs).toISOString(),
      scheduledEnd: clean(attendance?.scheduledEnd, 80) || new Date(storedEndMs).toISOString(),
    };
  }
  const entry = relationship.entry || {};
  const shift = normalizeShift(relationship.context?.targetShift || entry.targetShift || entry.sourceShift);
  const duration = Number(relationship.context?.targetDurationHours || entry.targetDurationHours || 0);
  const startTime = clean(entry.startTime, 5) || (shift === "night" ? "19:00" : duration === 6 ? "10:00" : "07:00");
  const endTime = clean(entry.endTime, 5) || (shift === "night" ? "07:00" : duration === 6 || duration === 9 ? "16:00" : "19:00");
  const startMs = Date.parse(`${relationship.context.date}T${startTime}:00${RIYADH_OFFSET}`);
  let endMs = Date.parse(`${relationship.context.date}T${endTime}:00${RIYADH_OFFSET}`);
  if (endMs <= startMs) endMs += 24 * 60 * 60 * 1000;
  return { startTime, endTime, startMs, endMs, scheduledStart: new Date(startMs).toISOString(), scheduledEnd: new Date(endMs).toISOString() };
}

function checkInLateness(startMs, checkInAtMs) {
  const captured = Number(checkInAtMs || 0);
  const scheduled = Number(startMs || 0);
  const isLate = Number.isFinite(captured) && Number.isFinite(scheduled) && captured >= scheduled + LATE_CHECK_IN_THRESHOLD_MS;
  return {
    isLate,
    actualLateMinutes: isLate ? Math.max(1, Math.floor((captured - scheduled) / 60000)) : 0,
  };
}

function latenessState(attendance, scheduledStartMs) {
  const lateness = checkInLateness(scheduledStartMs, Number(attendance?.checkInAtMs || 0));
  if (!lateness.isLate) {
    return {
      actualLateMinutes: 0,
      countedLateMinutes: 0,
      reviewStatus: "NOT_LATE",
      justification: "",
    };
  }
  const rawStatus = clean(attendance?.latenessReviewStatus, 40).toUpperCase();
  const reviewStatus = LATENESS_REVIEW_STATUSES.has(rawStatus) && rawStatus !== "NOT_LATE" ? rawStatus : "PENDING";
  return {
    actualLateMinutes: lateness.actualLateMinutes,
    countedLateMinutes: reviewStatus === "REJECTED" ? lateness.actualLateMinutes : 0,
    reviewStatus,
    justification: clean(attendance?.lateJustification, 500),
  };
}

function attendanceDateSpanDays(fromDate, toDate) {
  const start = Date.parse(`${clean(fromDate, 20)}T00:00:00Z`);
  const end = Date.parse(`${clean(toDate, 20)}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0;
  return Math.floor((end - start) / 86400000) + 1;
}

function addIsoDays(dateKey, count) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean(dateKey, 20));
  if (!match) return "";
  const value = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  value.setUTCDate(value.getUTCDate() + count);
  return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, "0")}-${String(value.getUTCDate()).padStart(2, "0")}`;
}

function relationshipWindowScore(relationship, nowMs) {
  const times = scheduleTimes(relationship);
  if (nowMs >= times.startMs && nowMs <= times.endMs) return 3;
  if (nowMs >= times.startMs - 90 * 60 * 1000 && nowMs < times.startMs) return 2;
  if (nowMs > times.endMs && nowMs <= times.endMs + 4 * 60 * 60 * 1000) return 1;
  return 0;
}

function effectiveEarlyLeaveRequestStatus(relationship, attendance = null, nowMs = Date.now()) {
  const raw = clean(attendance?.earlyLeaveRequestStatus, 60).toUpperCase();
  if (!raw) return "";
  const times = scheduleTimes(relationship, attendance);
  if ((raw === "PENDING" || raw === "APPROVED_WAITING_SCAN") && nowMs >= times.endMs) return "EXPIRED";
  if (raw === "APPROVED_WAITING_SCAN"
    && clean(attendance?.earlyLeaveDecisionByEmployeeId, 120) !== relationship.trainerEmployeeId) {
    return "PENDING";
  }
  return raw;
}

function publicEarlyLeaveRequest(relationship, attendance = null, nowMs = Date.now()) {
  const status = effectiveEarlyLeaveRequestStatus(relationship, attendance, nowMs);
  if (!status) return null;
  return {
    status,
    revision: Number(attendance?.earlyLeaveRequestRevision || 0),
    reason: clean(attendance?.earlyLeaveRequestReason, 500),
    requestedAtMs: Number(attendance?.earlyLeaveRequestedAtMs || 0),
    requestedByEmployeeId: clean(attendance?.earlyLeaveRequestedByEmployeeId, 120),
    decisionAtMs: Number(attendance?.earlyLeaveDecisionAtMs || 0),
    decisionByEmployeeId: clean(attendance?.earlyLeaveDecisionByEmployeeId, 120),
    decisionByName: clean(attendance?.earlyLeaveDecisionByName, 250),
    approvedAtMs: Number(attendance?.earlyLeaveApprovedAtMs || 0),
    completedAtMs: Number(attendance?.earlyLeaveCompletedAtMs || 0),
    cancelledAtMs: Number(attendance?.earlyLeaveCancelledAtMs || 0),
  };
}

function normalizeBreakEntries(attendance) {
  const raw = Array.isArray(attendance?.breaks) ? attendance.breaks : [];
  return raw.map((item, index) => ({
    id: clean(item?.id, 120) || `break_${index + 1}`,
    startedAtMs: Math.max(0, Number(item?.startedAtMs || 0)),
    endedAtMs: Math.max(0, Number(item?.endedAtMs || 0)),
    durationMs: Math.max(0, Number(item?.durationMs || 0)),
    endReason: clean(item?.endReason, 40),
    autoEnded: item?.autoEnded === true,
  })).filter((item) => item.startedAtMs > 0);
}

function completedBreakUsedMs(attendance) {
  const storedRaw = attendance?.breakUsedMs;
  const stored = Number(storedRaw);
  if (storedRaw !== undefined && storedRaw !== null && Number.isFinite(stored) && stored >= 0) {
    return Math.min(BREAK_ALLOWANCE_MS, stored);
  }
  return Math.min(BREAK_ALLOWANCE_MS, normalizeBreakEntries(attendance)
    .filter((item) => item.endedAtMs > 0)
    .reduce((sum, item) => sum + Math.max(0, Number(item.durationMs || item.endedAtMs - item.startedAtMs || 0)), 0));
}

function breakState(attendance, scheduledEndMs, nowMs = Date.now()) {
  const breaks = normalizeBreakEntries(attendance);
  const completedUsedMs = completedBreakUsedMs(attendance);
  const activeBreakId = clean(attendance?.activeBreakId, 120);
  const activeBreakStartedAtMs = Math.max(0, Number(attendance?.activeBreakStartedAtMs || 0));
  const storedAutoEndAtMs = Math.max(0, Number(attendance?.activeBreakAutoEndAtMs || 0));
  const remainingBeforeActiveMs = Math.max(0, BREAK_ALLOWANCE_MS - completedUsedMs);
  const allowanceEndAtMs = activeBreakStartedAtMs > 0 ? activeBreakStartedAtMs + remainingBeforeActiveMs : 0;
  const shiftEndAtMs = Number(scheduledEndMs || attendance?.scheduledEndMs || 0);
  const derivedAutoEndAtMs = activeBreakStartedAtMs > 0
    ? Math.min(
      allowanceEndAtMs,
      Number.isFinite(shiftEndAtMs) && shiftEndAtMs > activeBreakStartedAtMs ? shiftEndAtMs : allowanceEndAtMs,
    )
    : 0;
  const activeBreakAutoEndAtMs = activeBreakStartedAtMs > 0
    ? Math.min(storedAutoEndAtMs > activeBreakStartedAtMs ? storedAutoEndAtMs : derivedAutoEndAtMs, derivedAutoEndAtMs)
    : 0;
  const activePersisted = !!activeBreakId && activeBreakStartedAtMs > 0 && activeBreakAutoEndAtMs > activeBreakStartedAtMs;
  const effectiveActiveEndMs = activePersisted ? Math.min(Math.max(activeBreakStartedAtMs, Number(nowMs || 0)), activeBreakAutoEndAtMs) : 0;
  const activeElapsedMs = activePersisted ? Math.max(0, effectiveActiveEndMs - activeBreakStartedAtMs) : 0;
  const usedMs = Math.min(BREAK_ALLOWANCE_MS, completedUsedMs + activeElapsedMs);
  const remainingMs = Math.max(0, BREAK_ALLOWANCE_MS - usedMs);
  const onBreak = activePersisted && Number(nowMs || 0) < activeBreakAutoEndAtMs;
  const publicBreaks = breaks.map((item) => {
    if (!activePersisted || item.id !== activeBreakId || item.endedAtMs > 0) return item;
    if (onBreak) return { ...item, durationMs: activeElapsedMs };
    return {
      ...item,
      endedAtMs: activeBreakAutoEndAtMs,
      durationMs: Math.max(0, activeBreakAutoEndAtMs - activeBreakStartedAtMs),
      endReason: usedMs >= BREAK_ALLOWANCE_MS ? "limit_reached" : "shift_end",
      autoEnded: true,
    };
  });
  return {
    allowanceMs: BREAK_ALLOWANCE_MS,
    usedMs,
    completedUsedMs,
    remainingMs,
    onBreak,
    activeBreakId: onBreak ? activeBreakId : "",
    activeBreakStartedAtMs: onBreak ? activeBreakStartedAtMs : 0,
    activeBreakAutoEndAtMs: onBreak ? activeBreakAutoEndAtMs : 0,
    breaks: publicBreaks,
  };
}

function closeActiveBreakFields(attendance, endAtMs, endReason = "trainee", scheduledEndMs = 0) {
  const activeBreakId = clean(attendance?.activeBreakId, 120);
  const activeBreakStartedAtMs = Math.max(0, Number(attendance?.activeBreakStartedAtMs || 0));
  if (!activeBreakId || !activeBreakStartedAtMs) return { update: {}, closed: null };
  const completedUsed = completedBreakUsedMs(attendance);
  const remainingBefore = Math.max(0, BREAK_ALLOWANCE_MS - completedUsed);
  const allowanceEndAtMs = activeBreakStartedAtMs + remainingBefore;
  const storedAutoEndAtMs = Math.max(0, Number(attendance?.activeBreakAutoEndAtMs || 0));
  const shiftEndAtMs = Number(scheduledEndMs || attendance?.scheduledEndMs || 0);
  const maxEndAtMs = Math.min(
    storedAutoEndAtMs > activeBreakStartedAtMs ? storedAutoEndAtMs : allowanceEndAtMs,
    allowanceEndAtMs,
    Number.isFinite(shiftEndAtMs) && shiftEndAtMs > activeBreakStartedAtMs ? shiftEndAtMs : allowanceEndAtMs,
  );
  const effectiveEndAtMs = Math.max(activeBreakStartedAtMs, Math.min(Number(endAtMs || 0) || activeBreakStartedAtMs, maxEndAtMs));
  const durationMs = Math.max(0, effectiveEndAtMs - activeBreakStartedAtMs);
  const totalUsedMs = Math.min(BREAK_ALLOWANCE_MS, completedUsed + durationMs);
  const limitReached = totalUsedMs >= BREAK_ALLOWANCE_MS;
  const shiftEnded = Number.isFinite(shiftEndAtMs) && shiftEndAtMs > 0 && effectiveEndAtMs >= shiftEndAtMs;
  const resolvedReason = limitReached ? "limit_reached" : shiftEnded ? "shift_end" : endReason;
  const autoEnded = resolvedReason === "limit_reached" || resolvedReason === "shift_end";
  const breaks = normalizeBreakEntries(attendance);
  const index = breaks.findIndex((item) => item.id === activeBreakId && item.endedAtMs <= 0);
  const closed = { id: activeBreakId, startedAtMs: activeBreakStartedAtMs, endedAtMs: effectiveEndAtMs, durationMs, endReason: resolvedReason, autoEnded };
  if (index >= 0) breaks[index] = closed; else breaks.push(closed);
  return {
    update: { breaks, breakUsedMs: totalUsedMs, activeBreakId: "", activeBreakStartedAtMs: 0, activeBreakAutoEndAtMs: 0 },
    closed,
  };
}

function publicSession(relationship, attendance = null, nowMs = Date.now()) {
  const times = scheduleTimes(relationship, attendance);
  const storedStatus = clean(attendance?.status, 50);
  const checkInAtMs = Number(attendance?.checkInAtMs || 0);
  const autoCheckoutOccurred = attendance?.autoCheckoutOccurred === true || storedStatus === "AUTO_CHECKED_OUT";
  const lifecycleCutoffMs = times.endMs + NORMAL_CHECKOUT_WINDOW_MINUTES * 60 * 1000;
  const derivedStatus = !relationship.attendanceExpected
    ? (relationship.eventAttendanceOutcome || "EVENT_ADJUSTED")
    : nowMs >= lifecycleCutoffMs ? "ABSENT" : "NOT_CHECKED_IN";
  const status = storedStatus || derivedStatus;
  const lateness = latenessState(attendance, times.startMs);
  const storedEventContext = attendance?.eventContext && typeof attendance.eventContext === "object" ? attendance.eventContext : null;
  const storedEventContexts = Array.isArray(attendance?.eventContexts) ? attendance.eventContexts : null;
  const eventContext = storedEventContext || publicTraineeEvent(relationship.primaryTraineeEvent);
  const eventContexts = storedEventContexts || (relationship.traineeEvents || []).map(publicTraineeEvent);
  const attendanceOutcome = checkInAtMs > 0
    ? "PRESENT"
    : status === "ABSENT" ? "ABSENT"
      : status === "EVENT_ADJUSTED" ? "EVENT_ADJUSTED"
        : "PENDING";
  const breaks = breakState(attendance, times.endMs, nowMs);
  const breakAvailable = status === "CHECKED_IN" && nowMs < times.endMs && !breaks.onBreak && breaks.remainingMs > 0;
  return {
    sessionId: relationship.sessionId,
    date: relationship.context.date,
    traineeEmployeeId: relationship.traineeEmployeeId,
    traineeName: traineeDisplayName(relationship.entry),
    area: normalizeArea(attendance?.targetArea || relationship.context.targetArea),
    shift: normalizeShift(attendance?.shift || relationship.context.targetShift),
    shiftCode: clean(attendance?.shiftCode || relationship.entry?.orienteeCode || relationship.entry?.shiftCode, 80),
    baseShiftCode: clean(attendance?.baseShiftCode || relationship.baseEntry?.orienteeCode || relationship.baseEntry?.shiftCode || relationship.entry?.orienteeCode || relationship.entry?.shiftCode, 80),
    scheduledStart: times.scheduledStart,
    scheduledEnd: times.scheduledEnd,
    scheduledStartMs: times.startMs,
    scheduledEndMs: times.endMs,
    lifecycleCutoffMs,
    checkInQrOpensAtMs: times.startMs - CHECK_IN_QR_EARLY_MINUTES * 60 * 1000,
    checkInQrClosesAtMs: times.endMs,
    normalCheckoutOpensAtMs: times.endMs,
    normalCheckoutClosesAtMs: lifecycleCutoffMs,
    startTime: times.startTime,
    endTime: times.endTime,
    trainerEmployeeId: relationship.trainerEmployeeId,
    trainerName: trainerDisplayName(relationship.trainer),
    authorityStatus: relationship.status,
    selfAttendanceAllowed: relationship.selfAttendanceAllowed === true,
    attendanceExpected: relationship.attendanceExpected !== false,
    attendanceOutcome,
    status,
    revision: Number(attendance?.revision || 0),
    checkInAtMs,
    checkOutAtMs: Number(attendance?.checkOutAtMs || 0),
    attendanceVerificationMode: attendanceSessionVerificationMode(attendance),
    checkInVerificationPolicy: clean(attendance?.checkInVerificationPolicy, 20).toUpperCase(),
    checkInVerificationMethod: clean(attendance?.checkInVerificationMethod, 20).toUpperCase(),
    checkOutVerificationPolicy: clean(attendance?.checkOutVerificationPolicy, 20).toUpperCase(),
    checkOutVerificationMethod: clean(attendance?.checkOutVerificationMethod, 20).toUpperCase(),
    checkInVerificationRequired: "",
    checkOutVerificationRequired: "",
    checkInMethod: clean(attendance?.checkInMethod, 80),
    checkoutMethod: clean(attendance?.checkoutMethod, 80),
    autoCheckoutOccurred,
    autoCheckoutDueAtMs: Number(attendance?.autoCheckoutDueAtMs || 0),
    autoCheckoutAtMs: Number(attendance?.autoCheckoutAtMs || 0),
    autoCheckoutReason: clean(attendance?.autoCheckoutReason, 80),
    breakAllowanceMs: breaks.allowanceMs,
    breakUsedMs: breaks.usedMs,
    breakRemainingMs: breaks.remainingMs,
    breakOnGoing: breaks.onBreak,
    breakAvailable,
    activeBreakId: breaks.activeBreakId,
    activeBreakStartedAtMs: breaks.activeBreakStartedAtMs,
    activeBreakAutoEndAtMs: breaks.activeBreakAutoEndAtMs,
    breaks: breaks.breaks,
    actualLateMinutes: lateness.actualLateMinutes,
    countedLateMinutes: lateness.countedLateMinutes,
    latenessReviewStatus: lateness.reviewStatus,
    lateJustification: lateness.justification,
    latenessReviewedAtMs: Number(attendance?.latenessReviewedAtMs || 0),
    latenessReviewedByEmployeeId: clean(attendance?.latenessReviewedByEmployeeId, 120),
    latenessReviewedByName: clean(attendance?.latenessReviewedByName, 250),
    earlyLeaveMinutes: Number(attendance?.earlyLeaveMinutes || 0),
    earlyLeaveNote: clean(attendance?.earlyLeaveReason, 500),
    earlyLeaveRequest: publicEarlyLeaveRequest(relationship, attendance, nowMs),
    eventContext,
    eventContexts,
    eventAdjusted: !!eventContext && ["unavailable", "code_change"].includes(clean(eventContext.impactKind, 40)),
    lastManualCorrectionAtMs: Number(attendance?.lastManualCorrectionAtMs || 0),
    lastManualCorrectionByEmployeeId: clean(attendance?.lastManualCorrectionByEmployeeId, 120),
    lastManualCorrectionByName: clean(attendance?.lastManualCorrectionByName, 250),
    lastManualCorrectionNote: clean(attendance?.lastManualCorrectionNote, 500),
    checkInAttempt: emptyCheckInAttemptSummary(),
  };
}

function publicSessionWithVerification(relationship, attendance, nowMs, verificationSettings, secret = null) {
  const session = publicSession(relationship, attendance, nowMs);
  return {
    ...session,
    checkInVerificationRequired: resolveAttendanceVerificationMethod(relationship, "check_in", verificationSettings, secret),
    checkOutVerificationRequired: resolveAttendanceVerificationMethod(relationship, "check_out", verificationSettings, secret),
  };
}

function attendanceVerificationUsesRandom(settings) {
  const normalized = normalizeAttendanceVerificationPolicy(settings);
  return normalized.checkInMode === "RANDOM" || normalized.checkOutMode === "RANDOM";
}

function scopeDigest(relationships) {
  return sha256((relationships || []).map((item) => item.sessionId).sort().join("|"));
}

function tokenIdentity(secret, value) {
  return crypto.createHmac("sha256", secret).update(clean(value, 300), "utf8").digest("base64url");
}

function attendanceStateAllows(action, attendance, relationship, nowMs, HttpsError) {
  const status = clean(attendance?.status, 50) || "NOT_CHECKED_IN";
  const times = scheduleTimes(relationship, attendance);
  const checkInOpensAtMs = times.startMs - CHECK_IN_QR_EARLY_MINUTES * 60 * 1000;
  const checkoutClosesAtMs = times.endMs + NORMAL_CHECKOUT_WINDOW_MINUTES * 60 * 1000;
  if (relationship.attendanceExpected === false && !Number(attendance?.checkInAtMs || 0)) {
    const eventLabel = clean(relationship.unavailableEvent?.eventTypeLabel, 160) || "Orientee Event";
    throw new HttpsError("failed-precondition", `${eventLabel} is active for this duty. Attendance scanning is not required.`);
  }
  if (action === "check_in") {
    if (status === "CHECKED_IN" || FINAL_STATUSES.has(status)) return "idempotent";
    if (status !== "NOT_CHECKED_IN") throw new HttpsError("failed-precondition", "Attendance is not available for this session state.");
    if (nowMs < checkInOpensAtMs) throw new HttpsError("failed-precondition", "Check-in opens 30 minutes before the shift starts.");
    if (nowMs >= times.endMs) throw new HttpsError("failed-precondition", "Check-in closed when the shift ended.");
    return;
  }
  if (action === "check_out") {
    if (FINAL_STATUSES.has(status)) return "idempotent";
    if (status !== "CHECKED_IN") throw new HttpsError("failed-precondition", "Check in before checking out.");
    if (nowMs < times.endMs) throw new HttpsError("failed-precondition", "Normal check-out opens when the shift ends. Leaving early requires preceptor approval.");
    if (nowMs >= checkoutClosesAtMs) throw new HttpsError("failed-precondition", "The normal check-out window has closed. Contact Education for an attendance correction.");
    return;
  }
  if (action === "early_leave") {
    if (FINAL_STATUSES.has(status)) return "idempotent";
    if (status !== "CHECKED_IN") throw new HttpsError("failed-precondition", "Check in before completing Early Leave.");
    if (nowMs < times.startMs) throw new HttpsError("failed-precondition", "Early Leave is available only after the shift starts.");
    if (nowMs >= times.endMs) throw new HttpsError("failed-precondition", "The shift has ended. Use normal check-out while its window is open.");
    return;
  }
  throw new HttpsError("invalid-argument", "Unsupported attendance action.");
}

function attendancePreview(action, relationship, attendance, nowMs, capturedCheckInAtMs = 0, confirmationExpiresAtMs = 0) {
  const session = publicSession(relationship, attendance, nowMs);
  const times = scheduleTimes(relationship, attendance);
  const captured = action === "check_in" ? Number(capturedCheckInAtMs || nowMs) : 0;
  const captureLateness = action === "check_in" ? checkInLateness(times.startMs, captured) : { isLate: false, actualLateMinutes: 0 };
  return {
    ...session,
    action,
    serverNow: new Date(nowMs).toISOString(),
    serverNowMs: nowMs,
    capturedCheckInAtMs: captured,
    requiresLateJustification: captureLateness.isLate,
    actualLateMinutes: action === "check_in" ? captureLateness.actualLateMinutes : session.actualLateMinutes,
    confirmationExpiresAtMs: Number(confirmationExpiresAtMs || 0),
    earlyLeaveMinutes: action === "early_leave" ? Math.max(0, Math.ceil((times.endMs - nowMs) / 60000)) : 0,
  };
}

function createTraineeAttendanceAutoCheckoutFunctions({ admin, db, getFunctions, createNotificationOnce = null, now = () => Date.now() }) {
  if (!admin || !db || typeof getFunctions !== "function") throw new Error("Orientee Attendance Auto Checkout requires Firebase Admin, Firestore, and Cloud Tasks.");

  async function notifyAutoCheckout(record, sessionId, dueAtMs) {
    if (typeof createNotificationOnce !== "function") return;
    const recipientEmployeeId = clean(record?.traineeEmployeeId, 120);
    if (!recipientEmployeeId) return;
    const eventKey = `attendance:auto_checkout:${sessionId}:${dueAtMs}`;
    try {
      await createNotificationOnce({
        db,
        admin,
        eventKey,
        recipientEmployeeId,
        type: "attendance",
        title: "Shift Closed Automatically",
        body: "Your shift was closed automatically because no checkout was recorded.",
        pushTitle: "Shift Closed Automatically",
        pushBody: "Your shift was closed automatically because no checkout was recorded.",
        entityType: "trainee_attendance",
        entityId: sessionId,
        targetRoute: "TraineeAttendance",
        data: {
          sessionId,
          relatedId: sessionId,
          status: "AUTO_CHECKED_OUT",
          category: "trainee_attendance",
          delivery: { inApp: true, push: true },
          shouldPush: true,
        },
      });
    } catch (error) {
      console.log("Orientee Attendance Auto Checkout notification error:", eventKey, error);
      throw error;
    }
  }

  async function onTask(payload = {}) {
    const sessionId = clean(payload?.sessionId, 100);
    if (!sessionId) return { skipped: "invalid_task" };
    const recordRef = db.collection("traineeAttendance").doc(sessionId);
    const taskNowMs = now();
    const taskType = clean(payload?.taskType, 40).toLowerCase();
    if (taskType === "break_timeout") {
      const activeBreakId = clean(payload?.activeBreakId, 120);
      const requestedDueAtMs = Number(payload?.dueAtMs || 0);
      if (!activeBreakId || !Number.isFinite(requestedDueAtMs) || requestedDueAtMs <= 0) return { skipped: "invalid_break_task" };
      const result = await db.runTransaction(async (transaction) => {
        const snapshot = await transaction.get(recordRef);
        if (!snapshot.exists) return { skipped: "missing_record" };
        const existing = snapshot.data() || {};
        if (clean(existing.activeBreakId, 120) !== activeBreakId || Number(existing.activeBreakStartedAtMs || 0) <= 0) {
          return { skipped: "break_already_closed", record: existing };
        }
        const dueAtMs = Math.min(Number(existing.activeBreakAutoEndAtMs || requestedDueAtMs), requestedDueAtMs);
        if (!Number.isFinite(dueAtMs) || dueAtMs <= 0) return { skipped: "missing_break_due_time" };
        if (taskNowMs < dueAtMs) return { rescheduleAtMs: dueAtMs, record: existing, activeBreakId };
        const revisionBefore = Math.max(0, Number(existing.revision || 0));
        const revision = revisionBefore + 1;
        const closedBreak = closeActiveBreakFields(existing, dueAtMs, "auto", Number(existing.scheduledEndMs || 0));
        if (!closedBreak.closed) return { skipped: "break_already_closed", record: existing };
        const auditId = `break_auto_end_${sha256(`${sessionId}|${activeBreakId}|${dueAtMs}`).slice(0, 40)}`;
        const update = {
          ...closedBreak.update,
          revision,
          lastAction: "break_auto_end",
          updatedAtMs: taskNowMs,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        };
        transaction.set(recordRef, update, { merge: true });
        transaction.set(db.collection("traineeAttendanceAudits").doc(auditId), {
          schemaVersion: ATTENDANCE_SCHEMA_VERSION,
          recordType: "trainee_attendance_audit",
          action: "break_auto_end",
          attendanceSessionId: sessionId,
          traineeEmployeeId: clean(existing.traineeEmployeeId, 120),
          breakId: activeBreakId,
          breakStartedAtMs: Number(closedBreak.closed.startedAtMs || 0),
          breakEndedAtMs: Number(closedBreak.closed.endedAtMs || 0),
          breakDurationMs: Number(closedBreak.closed.durationMs || 0),
          breakUsedMs: Number(update.breakUsedMs || 0),
          breakRemainingMs: Math.max(0, BREAK_ALLOWANCE_MS - Number(update.breakUsedMs || 0)),
          breakEndReason: clean(closedBreak.closed.endReason, 40),
          revisionBefore,
          revisionAfter: revision,
          changedByEmployeeId: "SYSTEM",
          changedByName: "DutySync",
          changedAtMs: taskNowMs,
          changedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: false });
        return { updated: true, record: { ...existing, ...update }, dueAtMs };
      });
      if (result?.rescheduleAtMs) {
        const queue = getFunctions().taskQueue("processTraineeAttendanceAutoCheckoutTask");
        await queue.enqueue(
          { sessionId, dueAtMs: result.rescheduleAtMs, taskType: "break_timeout", activeBreakId },
          { scheduleTime: new Date(result.rescheduleAtMs), dispatchDeadlineSeconds: 120 },
        );
        return { rescheduled: true };
      }
      return result?.updated ? { ok: true, status: "BREAK_ENDED" } : { skipped: result?.skipped || "no_change" };
    }
    const result = await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(recordRef);
      if (!snapshot.exists) return { skipped: "missing_record" };
      const existing = snapshot.data() || {};
      const dueAtMs = Number(existing.autoCheckoutDueAtMs || (Number(existing.scheduledEndMs || 0) + NORMAL_CHECKOUT_WINDOW_MINUTES * 60 * 1000));
      if (!Number.isFinite(dueAtMs) || dueAtMs <= 0) return { skipped: "missing_due_time" };
      if (taskNowMs < dueAtMs) return { rescheduleAtMs: dueAtMs, record: existing, dueAtMs };
      const status = clean(existing.status, 50);
      if (status !== "CHECKED_IN" || Number(existing.checkOutAtMs || 0) > 0) {
        return { skipped: status === "AUTO_CHECKED_OUT" ? "already_auto_checked_out" : "attendance_already_closed", record: existing, dueAtMs };
      }
      const revisionBefore = Math.max(0, Number(existing.revision || 0));
      const revision = revisionBefore + 1;
      const auditId = `auto_checkout_${sha256(`${sessionId}|${dueAtMs}`).slice(0, 40)}`;
      const auditDocument = db.collection("traineeAttendanceAudits").doc(auditId);
      const closedBreak = closeActiveBreakFields(existing, Math.min(taskNowMs, Number(existing.scheduledEndMs || taskNowMs)), "auto", Number(existing.scheduledEndMs || 0));
      const update = {
        ...closedBreak.update,
        status: "AUTO_CHECKED_OUT",
        revision,
        checkOutAtMs: 0,
        checkoutMethod: "system_auto",
        autoCheckoutOccurred: true,
        autoCheckoutDueAtMs: dueAtMs,
        autoCheckoutAtMs: taskNowMs,
        autoCheckoutAt: admin.firestore.FieldValue.serverTimestamp(),
        autoCheckoutReason: "NO_CHECKOUT_SCAN",
        lastAction: "auto_checkout",
        updatedAtMs: taskNowMs,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };
      transaction.set(recordRef, update, { merge: true });
      transaction.set(auditDocument, {
        schemaVersion: ATTENDANCE_SCHEMA_VERSION,
        recordType: "trainee_attendance_audit",
        action: "auto_checkout",
        attendanceSessionId: sessionId,
        traineeEmployeeId: clean(existing.traineeEmployeeId, 120),
        revisionBefore,
        revisionAfter: revision,
        scheduledEndMs: Number(existing.scheduledEndMs || 0),
        autoCheckoutDueAtMs: dueAtMs,
        autoCheckoutAtMs: taskNowMs,
        physicalCheckoutRecorded: false,
        reason: "NO_CHECKOUT_SCAN",
        ...(closedBreak.closed ? {
          breakId: closedBreak.closed.id,
          breakStartedAtMs: closedBreak.closed.startedAtMs,
          breakEndedAtMs: closedBreak.closed.endedAtMs,
          breakDurationMs: closedBreak.closed.durationMs,
          breakEndReason: closedBreak.closed.endReason,
        } : {}),
        changedByEmployeeId: "SYSTEM",
        changedByName: "DutySync",
        changedAtMs: taskNowMs,
        changedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: false });
      return { updated: true, record: { ...existing, ...update }, dueAtMs };
    });
    if (result?.rescheduleAtMs) {
      const queue = getFunctions().taskQueue("processTraineeAttendanceAutoCheckoutTask");
      await queue.enqueue(
        { sessionId, dueAtMs: result.rescheduleAtMs },
        { scheduleTime: new Date(result.rescheduleAtMs), dispatchDeadlineSeconds: 120 },
      );
      return { rescheduled: true };
    }
    if (result?.record?.autoCheckoutOccurred === true || result?.updated) {
      await notifyAutoCheckout(result.record, sessionId, Number(result.dueAtMs || result.record?.autoCheckoutDueAtMs || 0));
    }
    return result?.updated ? { ok: true, status: "AUTO_CHECKED_OUT" } : { skipped: result?.skipped || "no_change" };
  }

  return { onTask };
}

function createTraineeAttendanceHandler({ admin, db, HttpsError, resolveAuthenticatedEmployee, normalizeRole, canonicalEmployeeId, evaluateEmployeeAccess, todayIsoRiyadh, createNotificationOnce = null, scheduleAutoCheckoutTask = null, scheduleBreakTimeoutTask = null, verifyEducatorHubReadAccess = null, now = () => Date.now() }) {
  if (!admin || !db || typeof HttpsError !== "function" || typeof resolveAuthenticatedEmployee !== "function") {
    throw new Error("Orientee Attendance requires Firebase Admin, Firestore, authentication, and HttpsError dependencies.");
  }

  const attendanceRef = (sessionId) => db.collection("traineeAttendance").doc(sessionId);
  const auditRef = (id) => db.collection("traineeAttendanceAudits").doc(id);
  const signingKeyRef = () => db.collection("traineeAttendanceSecrets").doc("current");
  const qrApprovalRef = (id) => db.collection("traineeAttendanceQrApprovals").doc(id);

  async function writeCheckInAttemptAudit({ action, relationship, currentActor, clientRequestId, capturedCheckInAtMs, attemptedAtMs, failure = null }) {
    const id = attendanceAuditId(relationship.sessionId, action, clientRequestId, currentActor.uid);
    const failed = action === "check_in_attempt_failed";
    const failureDetails = failed ? classifyCheckInAttemptFailure(failure) : null;
    try {
      await auditRef(id).create({
        schemaVersion: ATTENDANCE_SCHEMA_VERSION,
        recordType: "trainee_attendance_attempt",
        action,
        outcome: failed ? "FAILED" : "RECEIVED",
        date: relationship.context.date,
        attendanceSessionId: relationship.sessionId,
        traineeEmployeeId: relationship.traineeEmployeeId,
        clientRequestId,
        capturedCheckInAtMs,
        attemptedAtMs,
        ...(failed ? {
          failureKind: failureDetails.failureKind,
          errorCode: failureDetails.errorCode,
          failedAtMs: now(),
        } : {}),
        changedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    } catch (error) {
      const code = clean(error?.code, 80).toLowerCase();
      if (Number(error?.code) === 6 || code === "already-exists" || code === "6") return;
      console.log("Orientee Attendance attempt telemetry write error:", action, normalizeCheckInAttemptErrorCode(error));
    }
  }

  async function notifyAttendance({
    eventKey,
    recipientEmployeeId,
    sessionId,
    status,
    title,
    body,
  }) {
    if (typeof createNotificationOnce !== "function" || !clean(recipientEmployeeId, 120)) return;
    try {
      await createNotificationOnce({
        db,
        admin,
        eventKey,
        recipientEmployeeId,
        type: "attendance",
        title,
        body,
        pushTitle: title,
        pushBody: body,
        entityType: "trainee_attendance",
        entityId: sessionId,
        targetRoute: "TraineeAttendance",
        data: {
          sessionId,
          relatedId: sessionId,
          status,
          category: "trainee_attendance",
          delivery: { inApp: true, push: true },
          shouldPush: true,
        },
      });
    } catch (error) {
      console.log("Orientee Attendance notification error:", eventKey, error);
    }
  }

  async function actor(context, payload) {
    const employee = await resolveAuthenticatedEmployee(context, payload);
    const data = employee.data || {};
    const dateKey = todayIsoRiyadh();
    if (evaluateEmployeeAccess && !evaluateEmployeeAccess(data, dateKey).allowed) throw new HttpsError("permission-denied", "This employee account is not currently active.");
    const employeeId = normalizedEmployeeId(data.employeeIdNormalized || data.employeeId || employee.id, canonicalEmployeeId);
    if (!employeeId) throw new HttpsError("failed-precondition", "Your employee identity could not be resolved.");
    const realActor = {
      uid: clean(employee.callerUid || context?.auth?.uid, 200),
      employeeId,
      name: clean(data.fullName || data.employeeName || data.name || employee.id, 250),
      email: cleanEmail(data.email || data.workEmail || data.staffProfile?.email),
      role: normalizeRole(data.role),
      effectivePersonType: normalizeRole(data.effectivePersonType),
      orienteeProfileRef: clean(data.orienteeProfileRef, 350),
      data,
    };

    const preview = payload?.viewAsPreview && typeof payload.viewAsPreview === "object" ? payload.viewAsPreview : null;
    if (!preview) return realActor;
    const action = clean(payload?.action, 80).toLowerCase();
    if (!ATTENDANCE_VIEW_AS_READ_ACTIONS.has(action)) throw new HttpsError("failed-precondition", "View As is read-only. Exit preview mode to perform this attendance action.");
    const tokenEmail = cleanEmail(context?.auth?.token?.email);
    if (realActor.role !== "owner" || !VIEW_AS_OWNER_EMAIL || tokenEmail !== VIEW_AS_OWNER_EMAIL) throw new HttpsError("permission-denied", "View As is restricted to the configured Owner account.");
    if (clean(preview.mode, 40).toLowerCase() !== "employee") throw new HttpsError("permission-denied", "Orientee Attendance preview requires a selected employee.");
    const employeeDocumentId = clean(preview.employeeDocumentId, 300);
    if (!employeeDocumentId) throw new HttpsError("invalid-argument", "Select an employee to preview.");
    const targetDocument = await db.collection("employees").doc(employeeDocumentId).get();
    if (!targetDocument.exists) throw new HttpsError("not-found", "Preview employee was not found.");
    const targetData = targetDocument.data() || {};
    if (evaluateEmployeeAccess && !evaluateEmployeeAccess(targetData, dateKey).allowed) throw new HttpsError("permission-denied", "This employee account is not currently active.");
    const targetEmployeeId = normalizedEmployeeId(targetData.employeeIdNormalized || targetData.employeeId || targetDocument.id, canonicalEmployeeId);
    if (!targetEmployeeId) throw new HttpsError("failed-precondition", "The preview employee identity could not be resolved.");
    return {
      uid: realActor.uid,
      employeeId: targetEmployeeId,
      name: clean(targetData.fullName || targetData.employeeName || targetData.name || targetDocument.id, 250),
      email: cleanEmail(targetData.email || targetData.workEmail || targetData.staffProfile?.email),
      role: normalizeRole(targetData.role),
      effectivePersonType: normalizeRole(targetData.effectivePersonType),
      orienteeProfileRef: clean(targetData.orienteeProfileRef, 350),
      data: targetData,
      viewAsPreview: true,
      realActorEmployeeId: realActor.employeeId,
    };
  }

  function attendanceVerificationRef() {
    return db.collection("systemSettings").doc(ATTENDANCE_VERIFICATION_SETTINGS_DOCUMENT);
  }

  function attendanceVerificationResponse(raw = {}, currentActor = null) {
    const policy = normalizeAttendanceVerificationPolicy(raw);
    const mode = legacyAttendanceVerificationMode(policy);
    return {
      contractVersion: ATTENDANCE_VERIFICATION_CONTRACT_VERSION,
      mode,
      checkInMode: policy.checkInMode,
      checkOutMode: policy.checkOutMode,
      qrRequired: mode === "QR",
      revision: Math.max(0, Number(raw.revision || 0)),
      updatedAtMs: Math.max(0, Number(raw.updatedAtMs || 0)),
      updatedByEmployeeId: normalizedEmployeeId(raw.updatedByEmployeeId, canonicalEmployeeId),
      updatedByName: clean(raw.updatedByName, 250),
      canManage: !!currentActor && ATTENDANCE_VERIFICATION_MANAGER_IDS.has(currentActor.employeeId),
    };
  }

  async function loadAttendanceVerificationSettings(currentActor = null) {
    const snapshot = await attendanceVerificationRef().get();
    return attendanceVerificationResponse(snapshot.exists ? snapshot.data() || {} : {}, currentActor);
  }

  function assertAttendanceVerificationManager(currentActor) {
    if (!ATTENDANCE_VERIFICATION_MANAGER_IDS.has(currentActor.employeeId)) {
      throw new HttpsError("permission-denied", "Attendance verification settings are restricted to authorized managers.");
    }
  }

  async function handleAttendanceVerificationModeSet(payload, currentActor) {
    assertAttendanceVerificationManager(currentActor);
    const requestedMode = clean(payload?.mode, 20).toUpperCase();
    const operation = clean(payload?.operation, 20).toLowerCase();
    if (!ATTENDANCE_VERIFICATION_MODES.has(requestedMode)) throw new HttpsError("invalid-argument", "Choose Direct, QR, or Random verification.");
    if (operation && operation !== "check_in" && operation !== "check_out") throw new HttpsError("invalid-argument", "Choose Check In or Check Out verification.");
    if (!operation && requestedMode === "RANDOM") throw new HttpsError("invalid-argument", "Random verification must be configured separately for Check In or Check Out.");
    const clientRequestId = clean(payload?.clientRequestId, 200);
    if (!clientRequestId) throw new HttpsError("invalid-argument", "Attendance verification request ID is required.");
    const settingsRef = attendanceVerificationRef();
    const auditId = `attendance_verification_${sha256(`${currentActor.employeeId}|${clientRequestId}`).slice(0, 40)}`;
    const settingsAuditRef = db.collection("traineeAttendancePolicyAudits").doc(auditId);
    const changedAtMs = now();
    const result = await db.runTransaction(async (transaction) => {
      const [settingsSnapshot, auditSnapshot] = await Promise.all([transaction.get(settingsRef), transaction.get(settingsAuditRef)]);
      const currentRaw = settingsSnapshot.exists ? settingsSnapshot.data() || {} : {};
      const current = attendanceVerificationResponse(currentRaw, currentActor);
      if (auditSnapshot.exists || clean(currentRaw.lastClientRequestId, 200) === clientRequestId) {
        return { idempotent: true, settings: current };
      }
      const nextCheckInMode = operation === "check_out" ? current.checkInMode : requestedMode;
      const nextCheckOutMode = operation === "check_in" ? current.checkOutMode : requestedMode;
      if (current.checkInMode === nextCheckInMode && current.checkOutMode === nextCheckOutMode) {
        return { idempotent: true, settings: current };
      }
      const revision = current.revision + 1;
      const update = {
        schemaVersion: 2,
        contractVersion: ATTENDANCE_VERIFICATION_CONTRACT_VERSION,
        mode: legacyAttendanceVerificationMode({ checkInMode: nextCheckInMode, checkOutMode: nextCheckOutMode }),
        checkInMode: nextCheckInMode,
        checkOutMode: nextCheckOutMode,
        revision,
        updatedAtMs: changedAtMs,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedByEmployeeId: currentActor.employeeId,
        updatedByName: currentActor.name,
        updatedByAuthUid: currentActor.uid,
        lastClientRequestId: clientRequestId,
      };
      transaction.set(settingsRef, update, { merge: true });
      transaction.create(settingsAuditRef, {
        schemaVersion: 2,
        recordType: "trainee_attendance_policy_audit",
        action: "attendance_verification_policy_changed",
        operation: operation || "both",
        previousCheckInMode: current.checkInMode,
        previousCheckOutMode: current.checkOutMode,
        checkInMode: nextCheckInMode,
        checkOutMode: nextCheckOutMode,
        revision,
        clientRequestId,
        changedByEmployeeId: currentActor.employeeId,
        changedByAuthUid: currentActor.uid,
        changedByName: currentActor.name,
        changedAtMs,
        changedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      return { idempotent: false, settings: attendanceVerificationResponse(update, currentActor) };
    });
    return { ok: true, idempotent: result.idempotent, settings: result.settings };
  }

  async function signingKey() {
    const ref = signingKeyRef();
    const secret = await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      const existing = snapshot.exists ? clean(snapshot.data()?.secret, 300) : "";
      if (existing) return existing;
      const generated = crypto.randomBytes(48).toString("base64url");
      transaction.create(ref, {
        schemaVersion: ATTENDANCE_SCHEMA_VERSION,
        secret: generated,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      return generated;
    });
    return Buffer.from(secret, "base64url");
  }

  // Attendance and education must use the same committed roster generation
  // as the schedule reader. This changes no role or Event access policy.
  async function educationRosterCoverageRefs(dateKey, transaction) {
    const pin = await readSchedulePin(db, transaction, ['roster']);
    const prefix = pin.mode === 'versioned' ? `scheduleDatasets/${pin.versions.roster}/` : '';
    return ['cc', 'gc', 'ambulatory', 'admin'].map(area => db.collection(prefix + 'rosterDailyCoverage').doc(`${dateKey}_${area}`));
  }

  async function loadAuthorityData(dateKey, transaction = null) {
    if (!transaction) return db.runTransaction(tx => loadAuthorityData(dateKey, tx), { readOnly: true });
    const read = reference => transaction ? transaction.get(reference) : reference.get();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) throw new HttpsError("invalid-argument", "A valid attendance date is required.");
    const coverageRefs = await educationRosterCoverageRefs(dateKey, transaction);
    const traineeEventQuery = db.collection("educatorHub").doc("traineeEvents").collection("events")
      .where("affectedDates", "array-contains", dateKey)
      .limit(TRAINEE_EVENT_DAY_LIMIT + 1);
    const [coverageSnapshots, assignmentSnapshot, lockSnapshot, eventCoverageSnapshot, traineeEventSnapshot] = await Promise.all([
      Promise.all(coverageRefs.map(read)),
      read(db.collection("orienteeManualAssignments").where("date", "==", dateKey).limit(MANUAL_ASSIGNMENT_LIMIT + 1)),
      read(db.collection("shiftEventOperationalLocks").where("date", "==", dateKey).limit(OPERATIONAL_LOCK_LIMIT + 1)),
      read(db.collection(TRAINEE_EVENT_COVERAGE_COLLECTION).where("date", "==", dateKey).limit(EVENT_TRAINER_COVERAGE_LIMIT + 1)),
      read(traineeEventQuery),
    ]);
    if (assignmentSnapshot.size > MANUAL_ASSIGNMENT_LIMIT) throw new HttpsError("resource-exhausted", "Preceptor assignment scope exceeded the reviewed safety bound.");
    if (lockSnapshot.size > OPERATIONAL_LOCK_LIMIT) throw new HttpsError("resource-exhausted", "Operational duty scope exceeded the reviewed safety bound.");
    if (eventCoverageSnapshot.size > EVENT_TRAINER_COVERAGE_LIMIT) throw new HttpsError("resource-exhausted", "Preceptor coverage scope exceeded the reviewed safety bound.");
    if (traineeEventSnapshot.size > TRAINEE_EVENT_DAY_LIMIT) throw new HttpsError("resource-exhausted", "Orientee Event scope exceeded the reviewed attendance safety bound.");
    const coverageDocs = coverageSnapshots.filter((item) => item.exists).map((item) => ({ id: item.id, ...(item.data() || {}) }));
    const manualAssignments = assignmentSnapshot.docs.map((item) => ({ id: item.id, ...(item.data() || {}) })).filter((item) => clean(item.status, 40).toLowerCase() !== "inactive");
    const locks = lockSnapshot.docs.map((item) => ({ id: item.id, ...(item.data() || {}) }));
    const traineeEvents = traineeEventSnapshot.docs
      .map((item) => normalizeTraineeEvent(item.id, item.data() || {}))
      .filter((item) => item.status === "active");
    const coverageStateById = new Map(eventCoverageSnapshot.docs.map((item) => [item.id, item.data() || {}]));
    const baseRelationships = resolveRelationships({ coverageDocs, manualAssignments, locks: [], dateKey, canonicalEmployeeId, traineeEvents });
    const trainerPool = effectiveTrainerPool(coverageDocs, locks, canonicalEmployeeId);
    const unresolvedWithLineage = baseRelationships.filter((relationship) => {
      const state = coverageStateById.get(coverageDocumentId(dateKey, relationship.orienteeKey));
      return !relationship.trainerEmployeeId && !relationship.manual && relationship.attendanceExpected !== false
        && !relationship.selfAttendanceAllowed && Array.isArray(state?.layers) && state.layers.length > 0;
    });
    // Only missing-base Events need extra provenance reads. All reads are point
    // reads, bounded and de-duplicated; no listener or collection scan.
    const sourceIds = new Set();
    for (const relationship of unresolvedWithLineage) {
      const state = coverageStateById.get(coverageDocumentId(dateKey, relationship.orienteeKey));
      if (state.layers.length > 8) continue;
      for (const layer of state.layers) {
        if (typeof layer?.sourceEventId === "string"
          && /^[A-Za-z0-9_-]{1,180}$/.test(layer.sourceEventId)) sourceIds.add(layer.sourceEventId);
      }
    }
    const sourceEventsById = new Map();
    if (sourceIds.size > 0 && sourceIds.size <= 12) {
      const ids = [...sourceIds];
      const sources = await Promise.all(ids.map((id) => read(db.collection("shiftEvents").doc(id))));
      sources.forEach((snap, index) => { if (snap.exists) sourceEventsById.set(ids[index], snap.data() || {}); });
    }
    const relationships = baseRelationships.map((relationship) => {
      const state = coverageStateById.get(coverageDocumentId(dateKey, relationship.orienteeKey)) || null;
      const resolved = sourceEventsById.size > 0 && !relationship.trainerEmployeeId
        ? resolveSourceVerifiedOrphanCoverage({ relationship, state, trainerPool, sourceEventsById, canonicalEmployeeId })
        : resolveEventCoverageRelationship({ relationship, state, trainerPool, canonicalEmployeeId });
      return {
        ...resolved,
        // Keep actual active Event provenance even when an Educator supersedes it.
        eventCoverageActive: !!state && (!Array.isArray(state.layers) || state.layers.length > 0),
        eventCoverageFingerprint: educatorEventCoverageFingerprint(state),
        eventCoverageLineageComplete: Array.isArray(state?.layers) && state.layers.length > 0 &&
          Array.isArray(resolved.eventCoverageChain) && resolved.eventCoverageChain.length === state.layers.length &&
          new Set(resolved.eventCoverageChain.map(layer => layer.sourceEventId)).size === state.layers.length,
      };
    });
    return { coverageDocs, manualAssignments, locks, traineeEvents, trainerPool, relationships };
  }

  async function loadEducation9DIds(dateKey, transaction = null) {
    if (!transaction) return db.runTransaction(tx => loadEducation9DIds(dateKey, tx), { readOnly: true });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) throw new HttpsError("invalid-argument", "A valid attendance date is required.");
    const coverageRefs = await educationRosterCoverageRefs(dateKey, transaction);
    const [coverageSnapshots, lockSnapshot] = await Promise.all([
      Promise.all(coverageRefs.map(ref => transaction.get(ref))),
      transaction.get(db.collection("shiftEventOperationalLocks").where("date", "==", dateKey).limit(OPERATIONAL_LOCK_LIMIT + 1)),
    ]);
    if (lockSnapshot.size > OPERATIONAL_LOCK_LIMIT) throw new HttpsError("resource-exhausted", "Operational duty scope exceeded the reviewed safety bound.");
    const coverageDocs = coverageSnapshots.filter((item) => item.exists).map((item) => ({ id: item.id, ...(item.data() || {}) }));
    const locks = lockSnapshot.docs.map((item) => ({ id: item.id, ...(item.data() || {}) }));
    const pool = effectiveTrainerPool(coverageDocs, locks, canonicalEmployeeId);
    return new Set(pool
      .filter((member) => isEducation9DCode(clean(member?.shiftCode, 80)))
      .map((member) => trainerId(member, canonicalEmployeeId))
      .filter(Boolean));
  }

  function assertResolved(relationship) {
    if (!relationship) throw new HttpsError("not-found", "No orientee duty was found for this attendance session.");
    if (relationship.status === "TRAINER_REASSIGNMENT_REQUIRED") throw new HttpsError("failed-precondition", "Preceptor reassignment is required before attendance can continue.");
    if (!relationship.trainerEmployeeId) throw new HttpsError("failed-precondition", "A current preceptor could not be resolved for this duty.");
    return relationship;
  }

  function assertTraineeRelationship(relationship) {
    if (!relationship) throw new HttpsError("not-found", "No orientee duty was found for this attendance session.");
    if (relationship.selfAttendanceAllowed === true) return relationship;
    return assertResolved(relationship);
  }

  function ownTraineeRelationship(authority, currentActor, sessionId = "") {
    const identities = [currentActor.employeeId, currentActor.email];
    const matches = authority.relationships.filter((item) => identityMatches(item.entry, identities, canonicalEmployeeId));
    if (!sessionId && matches.length > 1) throw new HttpsError("failed-precondition", "Multiple orientee duties match this time. Attendance cannot continue until the schedule is clarified.");
    const selected = sessionId ? matches.find((item) => item.sessionId === sessionId) : matches[0];
    return assertTraineeRelationship(selected);
  }

  function ownRelationship(authority, currentActor, sessionId = "") {
    const identities = [currentActor.employeeId, currentActor.email];
    const matches = authority.relationships.filter((item) => identityMatches(item.entry, identities, canonicalEmployeeId));
    if (!sessionId && matches.length > 1) throw new HttpsError("failed-precondition", "Multiple orientee duties match this time. Ask your preceptor to refresh the attendance session.");
    const selected = sessionId ? matches.find((item) => item.sessionId === sessionId) : matches[0];
    return assertResolved(selected);
  }

  function trainerRelationships(authority, currentActor) {
    return authority.relationships.filter((item) => item.trainerEmployeeId === currentActor.employeeId && item.status !== "TRAINER_REASSIGNMENT_REQUIRED");
  }

  async function attendanceMap(relationships) {
    const snapshots = await Promise.all((relationships || []).slice(0, TRAINER_HOME_LIMIT).map((item) => attendanceRef(item.sessionId).get()));
    return new Map(snapshots.filter((item) => item.exists).map((item) => [item.id, item.data() || {}]));
  }

  async function educationWeekendEligibility(employeeId, weekendDateKey, transaction = null) {
    const weekDateKeys = educationWeekendWorkweekDateKeys(weekendDateKey);
    if (!weekDateKeys.length) return { eligible: false, education9DDays: 0, weekDateKeys: [] };
    const dailySets = await Promise.all(weekDateKeys.map((dateKey) => loadEducation9DIds(dateKey, transaction)));
    const education9DDays = dailySets.reduce((count, ids) => count + (ids.has(employeeId) ? 1 : 0), 0);
    return { eligible: education9DDays >= EDUCATION_WEEKEND_MIN_9D_DAYS, education9DDays, weekDateKeys };
  }

  async function assertAttendanceControlAccess(currentActor, transaction = null) {
    if (currentActor.role === "owner") return { reason: "owner" };
    if (currentActor.employeeId === ATTENDANCE_CONTROL_EMPLOYEE_ID) return { reason: "employee_8994" };

    const todayDateKey = todayIsoRiyadh();
    const today9DIds = await loadEducation9DIds(todayDateKey, transaction);
    if (today9DIds.has(currentActor.employeeId)) return { reason: "education_9d" };

    const weekend = await educationWeekendEligibility(currentActor.employeeId, todayDateKey, transaction);
    if (weekend.eligible) {
      return { reason: "education_9d", weekendWeeklyEligibility: true, education9DDays: weekend.education9DDays, weekDateKeys: weekend.weekDateKeys };
    }

    throw new HttpsError("permission-denied", "Attendance Control is available to the Owner, eligible 9D Education staff, and employee 8994 only.");
  }

  async function reportAttendanceMap(dateKey) {
    const snapshot = await db.collection("traineeAttendance")
      .where("date", "==", dateKey)
      .limit(CONTROL_REPORT_LIMIT + 1)
      .get();
    if (snapshot.size > CONTROL_REPORT_LIMIT) throw new HttpsError("resource-exhausted", "Attendance report scope exceeded the reviewed safety bound.");
    return new Map(snapshot.docs.map((item) => [item.id, item.data() || {}]));
  }

  async function reportCheckInAttemptRecords(dateKey) {
    try {
      const snapshot = await db.collection("traineeAttendanceAudits")
        .where("date", "==", dateKey)
        .limit(CONTROL_ATTEMPT_LIMIT)
        .get();
      return {
        available: true,
        truncated: snapshot.size >= CONTROL_ATTEMPT_LIMIT,
        records: snapshot.docs
          .map((item) => ({ id: item.id, ...(item.data() || {}) }))
          .filter((item) => item.recordType === "trainee_attendance_attempt"),
      };
    } catch (error) {
      console.log("Orientee Attendance attempt report unavailable:", normalizeCheckInAttemptErrorCode(error));
      return { available: false, truncated: false, records: [] };
    }
  }

  function attendanceReportCoverageReads(transaction, lockQueries = []) {
    // Coverage is stable within one read-only transaction attempt. Never cache
    // principal reads or share snapshots across requests/retries. Only exact
    // reviewed lock queries may share this same read-only snapshot.
    const coverage = new Map();
    const lockSnapshots = new Map();
    return { getAll: (...references) => transaction.getAll(...references), get(reference) {
      const key = typeof reference.path === "string"
        && /(^|\/)rosterDailyCoverage\/[^/]+$/.test(reference.path) ? reference.path : null;
      if (!key) {
        const slot = typeof reference.where === "function" && typeof reference.isEqual === "function"
          ? lockQueries.findIndex(query => reference.isEqual(query)) : -1;
        if (slot < 0) return transaction.get(reference);
        if (!lockSnapshots.has(slot)) lockSnapshots.set(slot, transaction.get(reference));
        return lockSnapshots.get(slot);
      }
      if (!coverage.has(key)) coverage.set(key, transaction.get(reference));
      return coverage.get(key);
    } };
  }

  async function handleAttendanceReportDay(payload, currentActor) {
    const { control, dateKey, authority } = await db.runTransaction(async transaction => {
      const lockDates = [...new Set([todayIsoRiyadh(), clean(payload?.dateKey, 20) || todayIsoRiyadh()])];
      const lockQueries = lockDates.map(date => db.collection("shiftEventOperationalLocks")
        .where("date", "==", date).limit(OPERATIONAL_LOCK_LIMIT + 1));
      const reads = attendanceReportCoverageReads(transaction, lockQueries);
      const control = await assertAttendanceControlAccess(currentActor, reads);
      const dateKey = clean(payload?.dateKey, 20) || todayIsoRiyadh();
      const authority = await loadAuthorityData(dateKey, reads);
      return { control, dateKey, authority };
    }, { readOnly: true });
    if (authority.relationships.length > CONTROL_REPORT_LIMIT) throw new HttpsError("resource-exhausted", "Attendance report scope exceeded the reviewed safety bound.");
    const [records, attemptReport, verificationSettings] = await Promise.all([
      reportAttendanceMap(dateKey),
      reportCheckInAttemptRecords(dateKey),
      loadAttendanceVerificationSettings(currentActor),
    ]);
    const serverNowMs = now();
    const sessions = authority.relationships
      .map((relationship) => publicSession(relationship, records.get(relationship.sessionId), serverNowMs))
      .sort((left, right) => left.startTime.localeCompare(right.startTime) || left.traineeName.localeCompare(right.traineeName, "en"));
    const rows = mergeCheckInAttemptsIntoSessions(sessions, attemptReport.records);
    const summary = {
      expected: rows.length,
      scheduled: rows.length,
      present: rows.filter((row) => row.attendanceOutcome === "PRESENT").length,
      absent: rows.filter((row) => row.attendanceOutcome === "ABSENT").length,
      autoCheckout: rows.filter((row) => row.autoCheckoutOccurred).length,
      eventAdjusted: rows.filter((row) => row.eventAdjusted).length,
      checkedIn: rows.filter((row) => row.status === "CHECKED_IN").length,
      completed: rows.filter((row) => FINAL_STATUSES.has(row.status)).length,
      earlyLeave: rows.filter((row) => row.status === "EARLY_LEAVE_APPROVED").length,
      pending: rows.filter((row) => row.status === "NOT_CHECKED_IN").length,
      attempted: rows.filter((row) => row.checkInAttempt.attemptCount > 0).length,
      technicalFailures: rows.filter((row) => row.checkInAttempt.status === "TECHNICAL_FAILURE").length,
    };
    return {
      dateKey,
      serverNowMs,
      accessReason: control.reason,
      verificationSettings,
      attemptMonitorAvailable: attemptReport.available,
      attemptMonitorTruncated: attemptReport.truncated,
      summary,
      rows,
    };
  }

  async function handleAttendanceManualCorrection(payload, currentActor) {
    const control = await assertAttendanceControlAccess(currentActor);
    const dateKey = clean(payload?.dateKey, 20);
    const sessionId = clean(payload?.sessionId, 100);
    const note = clean(payload?.note, 500);
    const clientRequestId = clean(payload?.clientRequestId, 200);
    const expectedRevision = Math.max(0, Number(payload?.expectedRevision || 0));
    const checkInAtMs = Number(payload?.checkInAtMs || 0);
    const checkOutAtMs = Number(payload?.checkOutAtMs || 0);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !sessionId) throw new HttpsError("invalid-argument", "Attendance session identity is required.");
    if (!note) throw new HttpsError("invalid-argument", "Correction Note is required.");
    if (!Number.isFinite(checkInAtMs) || checkInAtMs <= 0) throw new HttpsError("invalid-argument", "A valid check-in time is required.");
    if (checkOutAtMs && (!Number.isFinite(checkOutAtMs) || checkOutAtMs < checkInAtMs)) throw new HttpsError("invalid-argument", "Check-out cannot be earlier than check-in.");
    if (!clientRequestId) throw new HttpsError("invalid-argument", "Attendance correction request ID is required.");

    const authority = await loadAuthorityData(dateKey);
    const relationship = authority.relationships.find((item) => item.sessionId === sessionId);
    if (!relationship) throw new HttpsError("not-found", "The authoritative orientee duty could not be found for this correction.");
    const recordRef = attendanceRef(sessionId);
    const auditId = attendanceAuditId(sessionId, "manual_correction", clientRequestId, currentActor.uid);
    const correctionAtMs = now();
    const result = await db.runTransaction(async (transaction) => {
      const linkedEventRef = db.collection("educatorHub").doc("traineeEvents").collection("events").doc(`attendance_${sessionId}`);
      const [recordSnapshot, auditSnapshot, linkedEventSnapshot] = await Promise.all([
        transaction.get(recordRef),
        transaction.get(auditRef(auditId)),
        transaction.get(linkedEventRef),
      ]);
      const existing = recordSnapshot.exists ? recordSnapshot.data() || {} : null;
      const times = scheduleTimes(relationship, existing);
      const paddingMs = MANUAL_CORRECTION_PADDING_HOURS * 60 * 60 * 1000;
      if (checkInAtMs < times.startMs - paddingMs || checkInAtMs > times.endMs + paddingMs
        || (checkOutAtMs && (checkOutAtMs < times.startMs - paddingMs || checkOutAtMs > times.endMs + paddingMs))) {
        throw new HttpsError("invalid-argument", "Corrected attendance time falls outside the reviewed duty correction window.");
      }
      if (auditSnapshot.exists || clean(existing?.lastClientRequestId, 200) === clientRequestId) {
        return { idempotent: true, record: existing };
      }
      const currentRevision = Math.max(0, Number(existing?.revision || 0));
      if (currentRevision !== expectedRevision) throw new HttpsError("aborted", "Attendance changed. Refresh before saving the correction.");
      if (!existing && correctionAtMs >= times.endMs + NORMAL_CHECKOUT_WINDOW_MINUTES * 60 * 1000 && !checkOutAtMs) {
        throw new HttpsError("invalid-argument", "Check-out time is required when correcting a completed attendance lifecycle.");
      }
      const existingStatus = clean(existing?.status, 50) || "NOT_CHECKED_IN";
      if (FINAL_STATUSES.has(existingStatus) && !checkOutAtMs) {
        throw new HttpsError("invalid-argument", "Check-out time is required for completed attendance.");
      }
      const preserveEarlyLeave = existingStatus === "EARLY_LEAVE_APPROVED";
      const status = preserveEarlyLeave ? "EARLY_LEAVE_APPROVED" : checkOutAtMs ? "CHECKED_OUT" : "CHECKED_IN";
      const revision = currentRevision + 1;
      const earlyLeaveMinutes = preserveEarlyLeave && checkOutAtMs ? Math.max(0, Math.ceil((times.endMs - checkOutAtMs) / 60000)) : 0;
      const beforeLateness = latenessState(existing, times.startMs);
      const correctedLateness = checkInLateness(times.startMs, checkInAtMs);
      const priorReviewStatus = beforeLateness.reviewStatus;
      const latenessReviewStatus = correctedLateness.isLate
        ? (beforeLateness.actualLateMinutes === correctedLateness.actualLateMinutes && (priorReviewStatus === "ACCEPTED" || priorReviewStatus === "REJECTED") ? priorReviewStatus : "PENDING")
        : "NOT_LATE";
      const countedLateMinutes = latenessReviewStatus === "REJECTED" ? correctedLateness.actualLateMinutes : 0;
      const before = {
        checkInAtMs: Number(existing?.checkInAtMs || 0),
        checkOutAtMs: Number(existing?.checkOutAtMs || 0),
        status: existingStatus,
        actualLateMinutes: beforeLateness.actualLateMinutes,
        countedLateMinutes: beforeLateness.countedLateMinutes,
        latenessReviewStatus: beforeLateness.reviewStatus,
        autoCheckoutOccurred: existing?.autoCheckoutOccurred === true || existingStatus === "AUTO_CHECKED_OUT",
        autoCheckoutAtMs: Number(existing?.autoCheckoutAtMs || 0),
      };
      const after = {
        checkInAtMs,
        checkOutAtMs,
        status,
        actualLateMinutes: correctedLateness.actualLateMinutes,
        countedLateMinutes,
        latenessReviewStatus,
        autoCheckoutOccurred: existing?.autoCheckoutOccurred === true || existingStatus === "AUTO_CHECKED_OUT",
        autoCheckoutAtMs: Number(existing?.autoCheckoutAtMs || 0),
      };
      const correctedBreakClosure = checkOutAtMs ? closeActiveBreakFields(existing || {}, checkOutAtMs, "manual_correction", times.endMs) : { update: {}, closed: null };
      const update = {
        ...correctedBreakClosure.update,
        schemaVersion: ATTENDANCE_SCHEMA_VERSION,
        sessionId: relationship.sessionId,
        date: relationship.context.date,
        traineeEmployeeId: relationship.traineeEmployeeId,
        traineeName: traineeDisplayName(relationship.entry),
        orienteeKey: relationship.orienteeKey,
        shift: normalizeShift(existing?.shift || relationship.context.targetShift),
        shiftCode: clean(existing?.shiftCode || relationship.entry?.orienteeCode || relationship.entry?.shiftCode, 80),
        baseShiftCode: clean(existing?.baseShiftCode || relationship.baseEntry?.orienteeCode || relationship.baseEntry?.shiftCode || relationship.entry?.orienteeCode || relationship.entry?.shiftCode, 80),
        targetArea: normalizeArea(existing?.targetArea || relationship.context.targetArea),
        eventContext: existing?.eventContext && typeof existing.eventContext === "object" ? existing.eventContext : publicTraineeEvent(relationship.primaryTraineeEvent),
        eventContexts: Array.isArray(existing?.eventContexts) ? existing.eventContexts : (relationship.traineeEvents || []).map(publicTraineeEvent),
        scheduledStart: times.scheduledStart,
        scheduledEnd: times.scheduledEnd,
        scheduledStartMs: times.startMs,
        scheduledEndMs: times.endMs,
        status,
        revision,
        checkInAtMs,
        checkInAt: admin.firestore.Timestamp.fromMillis(checkInAtMs),
        checkInMethod: clean(existing?.checkInMethod, 80) || "manual_correction",
        actualLateMinutes: correctedLateness.actualLateMinutes,
        countedLateMinutes,
        latenessReviewStatus,
        lateJustification: clean(existing?.lateJustification, 500),
        latenessReviewedAtMs: (latenessReviewStatus === "ACCEPTED" || latenessReviewStatus === "REJECTED") ? Number(existing?.latenessReviewedAtMs || 0) : 0,
        latenessReviewedByEmployeeId: (latenessReviewStatus === "ACCEPTED" || latenessReviewStatus === "REJECTED") ? clean(existing?.latenessReviewedByEmployeeId, 120) : "",
        latenessReviewedByName: (latenessReviewStatus === "ACCEPTED" || latenessReviewStatus === "REJECTED") ? clean(existing?.latenessReviewedByName, 250) : "",
        checkOutAtMs: checkOutAtMs || 0,
        checkoutMethod: checkOutAtMs ? "manual_correction" : "",
        autoCheckoutOccurred: existing?.autoCheckoutOccurred === true || existingStatus === "AUTO_CHECKED_OUT",
        autoCheckoutDueAtMs: Number(existing?.autoCheckoutDueAtMs || (status === "CHECKED_IN" ? times.endMs + NORMAL_CHECKOUT_WINDOW_MINUTES * 60 * 1000 : 0)),
        autoCheckoutAtMs: Number(existing?.autoCheckoutAtMs || 0),
        autoCheckoutReason: clean(existing?.autoCheckoutReason, 80),
        lastAction: "manual_correction",
        lastClientRequestId: clientRequestId,
        lastManualCorrectionAtMs: correctionAtMs,
        lastManualCorrectionByEmployeeId: currentActor.employeeId,
        lastManualCorrectionByName: currentActor.name,
        lastManualCorrectionNote: note,
        updatedAtMs: correctionAtMs,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        createdAtMs: Number(existing?.createdAtMs || correctionAtMs),
        createdAt: existing?.createdAt || admin.firestore.FieldValue.serverTimestamp(),
      };
      if (checkOutAtMs) update.checkOutAt = admin.firestore.Timestamp.fromMillis(checkOutAtMs);
      const rawRequestStatus = clean(existing?.earlyLeaveRequestStatus, 60).toUpperCase();
      const closesActiveRequest = !preserveEarlyLeave
        && status === "CHECKED_OUT"
        && (rawRequestStatus === "PENDING" || rawRequestStatus === "APPROVED_WAITING_SCAN");
      if (closesActiveRequest) {
        update.earlyLeaveRequestStatus = "CANCELLED";
        update.earlyLeaveRequestRevision = Math.max(0, Number(existing?.earlyLeaveRequestRevision || 0)) + 1;
        update.earlyLeaveCancelledAtMs = correctionAtMs;
        update.earlyLeaveCancelledAt = admin.firestore.FieldValue.serverTimestamp();
      }
      if (preserveEarlyLeave) {
        update.earlyLeaveMinutes = earlyLeaveMinutes;
        update.earlyLeaveReason = clean(existing?.earlyLeaveReason, 500);
        update.approvedByEmployeeId = clean(existing?.approvedByEmployeeId, 120);
        update.approvedByAuthUid = clean(existing?.approvedByAuthUid, 200);
        update.approvedByName = clean(existing?.approvedByName, 250);
        update.approvedAtMs = Number(existing?.approvedAtMs || 0);
      }
      transaction.set(recordRef, update, { merge: true });
      transaction.create(auditRef(auditId), {
        schemaVersion: ATTENDANCE_SCHEMA_VERSION,
        recordType: "trainee_attendance_audit",
        action: "manual_correction",
        attendanceSessionId: sessionId,
        revisionBefore: currentRevision,
        revisionAfter: revision,
        before,
        after,
        ...(closesActiveRequest ? {
          earlyLeaveRequestStatusBefore: rawRequestStatus,
          earlyLeaveRequestStatusAfter: "CANCELLED",
          earlyLeaveRequestRevisionBefore: Math.max(0, Number(existing?.earlyLeaveRequestRevision || 0)),
          earlyLeaveRequestRevisionAfter: Math.max(0, Number(update.earlyLeaveRequestRevision || 0)),
        } : {}),
        ...(correctedBreakClosure.closed ? {
          breakId: correctedBreakClosure.closed.id,
          breakStartedAtMs: correctedBreakClosure.closed.startedAtMs,
          breakEndedAtMs: correctedBreakClosure.closed.endedAtMs,
          breakDurationMs: correctedBreakClosure.closed.durationMs,
          breakEndReason: correctedBreakClosure.closed.endReason,
        } : {}),
        note,
        clientRequestId,
        changedByEmployeeId: currentActor.employeeId,
        changedByAuthUid: currentActor.uid,
        changedByName: currentActor.name,
        changedAtMs: correctionAtMs,
        changedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      if (preserveEarlyLeave && linkedEventSnapshot.exists) {
        transaction.set(linkedEventRef, {
          earlyLeaveMinutes,
          hours: Math.round((earlyLeaveMinutes / 60) * 100) / 100,
          attendanceCorrectionRevision: revision,
          updatedAtMs: correctionAtMs,
          updatedByUid: currentActor.uid,
          updatedByEmployeeId: currentActor.employeeId,
          updatedByName: currentActor.name,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
      }
      return { idempotent: false, record: update };
    });
    return { ok: true, idempotent: result.idempotent, accessReason: control.reason, session: publicSession(relationship, result.record, correctionAtMs) };
  }

  // Home presentation uses the exact attendance authority. No attendance records,
  // verification keys, QR payloads, or cross-employee lists are exposed.
  async function handleHomeCoverage(payload, currentActor) {
    const dateKey = clean(payload?.dateKey, 20) || todayIsoRiyadh();
    const today = todayIsoRiyadh();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)
      || ![addIsoDays(today, -1), today, addIsoDays(today, 1)].includes(dateKey)) {
      throw new HttpsError("invalid-argument", "Home coverage must use the current duty date.");
    }
    const authority = await loadAuthorityData(dateKey);
    const identities = [currentActor.employeeId, currentActor.email];
    const own = authority.relationships.filter((item) => identityMatches(item.entry, identities, canonicalEmployeeId));
    if (own.length > 1) {
      throw new HttpsError("failed-precondition", "Multiple orientee duties require review.");
    }
    const ownRelationship = own[0] || null;
    const trainee = ownRelationship ? {
      traineeEmployeeId: ownRelationship.traineeEmployeeId,
      shift: normalizeShift(ownRelationship.context?.targetShift),
      area: normalizeArea(ownRelationship.context?.targetArea),
      status: clean(ownRelationship.status, 80),
      eventCoverageApplied: ownRelationship.eventCoverageApplied === true,
      eventCoverageRevision: Math.max(0, Number(ownRelationship.eventCoverageRevision) || 0),
      trainer: ownRelationship.trainerEmployeeId ? {
        employeeId: ownRelationship.trainerEmployeeId,
        name: trainerDisplayName(ownRelationship.trainer),
        code: clean(ownRelationship.trainer?.shiftCode, 40),
      } : null,
    } : null;
    const myTrainees = authority.relationships
      .filter((item) => item.trainerEmployeeId === currentActor.employeeId
        && item.status !== "TRAINER_REASSIGNMENT_REQUIRED"
        && item.attendanceExpected !== false)
      .slice(0, TRAINER_HOME_LIMIT)
      .map((item) => ({
        employeeId: item.traineeEmployeeId,
        name: traineeDisplayName(item.entry),
        code: clean(item.entry?.orienteeCode || item.entry?.shiftCode, 40),
        shift: normalizeShift(item.context?.targetShift),
        eventCoverageApplied: item.eventCoverageApplied === true,
      }));
    return { contractVersion: 1, dateKey, trainee, trainees: myTrainees };
  }

  // A bounded, identity-verified projection for the Educator Hub and authorized
  // operational Dashboard. Uses the SAME resolved coverage layers as Home/attendance.
  async function handleEducationEffectiveMatches(payload, currentActor, context) {
    const dateKey = clean(payload?.dateKey, 20);
    const today = todayIsoRiyadh();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)
      || !Number.isFinite(Date.parse(`${dateKey}T12:00:00Z`))
      || new Date(`${dateKey}T12:00:00Z`).toISOString().slice(0, 10) !== dateKey
      || Math.abs(Date.parse(`${dateKey}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) > 90 * 86400000) {
      throw new HttpsError("invalid-argument", "Select a valid duty date within the supported schedule window.");
    }
    const managementRole = MANAGEMENT_ASSIGNMENT_ROLES.has(currentActor.role);
    if (!managementRole) {
      if (![today, addIsoDays(today, 1), addIsoDays(today, 2)].includes(dateKey)
        || typeof verifyEducatorHubReadAccess !== "function") {
        throw new HttpsError("permission-denied", "Current Education coverage access is required.");
      }
      const access = await verifyEducatorHubReadAccess(context);
      if (access?.allowed !== true || access?.readOnly === true) {
        throw new HttpsError("permission-denied", "Current Education coverage access is required.");
      }
    }
    const authority = await loadAuthorityData(dateKey);
    if (authority.relationships.length > 250) {
      throw new HttpsError("resource-exhausted", "Attendance matching scope exceeded the reviewed safety bound.");
    }
    return {
      contractVersion: 1,
      dateKey,
      // Already-loaded authoritative duty; no extra Firestore read or callable.
      // The same pure shift filter is used when saving an assignment.
      eligibleTrainers: managementRole ? publicEligibleTrainers(authority.trainerPool, canonicalEmployeeId) : [],
      items: authority.relationships.map((relationship) => ({
        traineeEmployeeId: relationship.traineeEmployeeId,
        orienteeKey: relationship.orienteeKey,
        baseOrienteeCode: clean(relationship.baseEntry?.orienteeCode || relationship.baseEntry?.shiftCode, 40).toUpperCase(),
        effectiveOrienteeCode: clean(relationship.entry?.orienteeCode || relationship.entry?.shiftCode, 40).toUpperCase(),
        targetArea: normalizeArea(relationship.context?.targetArea),
        targetShift: normalizeShift(relationship.context?.targetShift),
        status: clean(relationship.status, 80),
        attendanceExpected: relationship.attendanceExpected !== false,
        selfAttendanceAllowed: relationship.selfAttendanceAllowed === true,
        eventCoverageApplied: relationship.eventCoverageApplied === true,
        eventCoverageActive: relationship.eventCoverageActive === true,
        educatorCanOverrideEvent: managementRole,
        ...(managementRole ? { eventCoverageFingerprint: relationship.eventCoverageFingerprint } : {}),
        educatorPriorityApplied: educatorSupersededCoverageEventIds(relationship.manual) !== null
          && relationship.status === "manual" && relationship.eventCoverageApplied !== true,
        eventCoverageRevision: Math.max(0, Number(relationship.eventCoverageRevision) || 0),
        trainer: relationship.trainerEmployeeId && relationship.status !== "TRAINER_REASSIGNMENT_REQUIRED"
          ? {
            employeeId: relationship.trainerEmployeeId,
            name: trainerDisplayName(relationship.trainer),
            code: clean(relationship.trainer?.shiftCode, 40),
          } : null,
      })),
    };
  }

  async function handleTrainerHome(payload, currentActor) {
    const explicitDate = clean(payload?.dateKey, 20);
    const today = todayIsoRiyadh();
    const dateKeys = explicitDate ? [explicitDate] : [today, addIsoDays(today, -1)];
    const serverNowMs = now();
    const authorities = await Promise.all(dateKeys.map((dateKey) => loadAuthorityData(dateKey)));
    const groups = authorities.map((authority, index) => ({
      dateKey: dateKeys[index],
      relationships: trainerRelationships(authority, currentActor),
    })).filter((group) => group.relationships.length);
    const selected = explicitDate ? groups[0] : groups.sort((left, right) => {
      const rightScore = Math.max(...right.relationships.map((item) => relationshipWindowScore(item, serverNowMs)));
      const leftScore = Math.max(...left.relationships.map((item) => relationshipWindowScore(item, serverNowMs)));
      return rightScore - leftScore || right.dateKey.localeCompare(left.dateKey);
    })[0];
    const dateKey = selected?.dateKey || explicitDate || today;
    const relationships = (selected?.relationships || []).slice(0, TRAINER_HOME_LIMIT);
    const [records, verificationSettings] = await Promise.all([
      attendanceMap(relationships),
      loadAttendanceVerificationSettings(currentActor),
    ]);
    const verificationSecret = attendanceVerificationUsesRandom(verificationSettings) ? await signingKey() : null;
    return {
      dateKey,
      serverNowMs,
      verificationSettings,
      sessions: relationships.map((item) => publicSessionWithVerification(item, records.get(item.sessionId), serverNowMs, verificationSettings, verificationSecret)),
    };
  }

  async function handleTraineeHome(payload, currentActor) {
    if (currentActor.role !== "orientee" && currentActor.effectivePersonType !== "orientee") throw new HttpsError("permission-denied", "My Attendance is available to orientees only.");
    const explicitDate = clean(payload?.dateKey, 20);
    const today = todayIsoRiyadh();
    const dateKeys = explicitDate ? [explicitDate] : [today, addIsoDays(today, -1)];
    const serverNowMs = now();
    const authorities = await Promise.all(dateKeys.map((dateKey) => loadAuthorityData(dateKey)));
    const identities = [currentActor.employeeId, currentActor.email];
    const candidates = authorities.map((authority, index) => {
      const matches = authority.relationships.filter((item) => identityMatches(item.entry, identities, canonicalEmployeeId));
      if (matches.length > 1) throw new HttpsError("failed-precondition", "Multiple orientee duties match this time. Attendance cannot continue until the schedule is clarified.");
      return matches[0] ? { dateKey: dateKeys[index], relationship: matches[0], authority } : null;
    }).filter(Boolean);
    const selected = explicitDate ? candidates[0] : candidates.sort((left, right) => {
      return relationshipWindowScore(right.relationship, serverNowMs) - relationshipWindowScore(left.relationship, serverNowMs)
        || right.dateKey.localeCompare(left.dateKey);
    })[0];
    if (!selected) throw new HttpsError("not-found", "No orientee duty was found for My Attendance.");
    const dateKey = selected.dateKey;
    const requestContract = payload?.preceptorChangeContract === 1 && !currentActor.viewAsPreview;
    const relationship = requestContract ? selected.relationship : assertTraineeRelationship(selected.relationship);
    const change = requestContract ? await preceptorChangeProjection(relationship, selected.authority, currentActor, serverNowMs) : null;
    const [snapshot, verificationSettings] = await Promise.all([
      attendanceRef(relationship.sessionId).get(),
      loadAttendanceVerificationSettings(currentActor),
    ]);
    const verificationSecret = attendanceVerificationUsesRandom(verificationSettings) ? await signingKey() : null;
    return {
      dateKey,
      serverNowMs,
      verificationSettings,
      ...(requestContract ? { preceptorChange: change } : {}),
      session: publicSessionWithVerification(relationship, snapshot.exists ? snapshot.data() : null, serverNowMs, verificationSettings, verificationSecret),
    };
  }

  async function handleSelfAttendance(payload, currentActor) {
    if (currentActor.role !== "orientee" && currentActor.effectivePersonType !== "orientee") {
      throw new HttpsError("permission-denied", "Self attendance is available to orientees only.");
    }
    const action = clean(payload?.attendanceAction, 40).toLowerCase();
    if (action !== "check_in" && action !== "check_out") throw new HttpsError("invalid-argument", "Choose Check In or Check Out.");
    const dateKey = clean(payload?.dateKey, 20) || todayIsoRiyadh();
    const sessionId = clean(payload?.sessionId, 100);
    const clientRequestId = clean(payload?.clientRequestId, 200);
    const lateJustification = clean(payload?.lateJustification, 500);
    if (!sessionId) throw new HttpsError("invalid-argument", "Attendance session identity is required.");
    if (!clientRequestId) throw new HttpsError("invalid-argument", "Attendance request ID is required.");

    const authority = await loadAuthorityData(dateKey);
    const relationship = ownTraineeRelationship(authority, currentActor, sessionId);
    const verificationSettings = await loadAttendanceVerificationSettings(currentActor);
    const verificationSecret = attendanceVerificationUsesRandom(verificationSettings) ? await signingKey() : null;
    const preflightVerificationMethod = resolveAttendanceVerificationMethod(relationship, action, verificationSettings, verificationSecret);
    if (preflightVerificationMethod !== "DIRECT") {
      throw new HttpsError("failed-precondition", `QR verification is required for this ${action === "check_in" ? "check-in" : "check-out"}.`, { code: "attendance_qr_required" });
    }

    const serverNowMs = now();
    const dailyProgressGate = action === "check_out" ? await dailyClinicalCheckoutGate(currentActor, relationship) : null;
    const provisionalTimes = scheduleTimes(relationship);
    const capturedCheckInAtMs = action === "check_in" ? serverNowMs : 0;
    const capturedLateness = action === "check_in"
      ? checkInLateness(provisionalTimes.startMs, capturedCheckInAtMs)
      : { isLate: false, actualLateMinutes: 0 };
    if (action === "check_in" && capturedLateness.isLate && !lateJustification) {
      throw new HttpsError("invalid-argument", "Justification is required for a late check-in.", { code: "attendance_late_justification_required" });
    }

    const checkInAttempt = action === "check_in" ? {
      action: "check_in_attempt_received",
      relationship,
      currentActor,
      clientRequestId,
      capturedCheckInAtMs,
      attemptedAtMs: serverNowMs,
    } : null;
    if (checkInAttempt) await writeCheckInAttemptAudit(checkInAttempt);

    try {
      if (action === "check_in" && typeof scheduleAutoCheckoutTask === "function") {
        const dueAtMs = provisionalTimes.endMs + NORMAL_CHECKOUT_WINDOW_MINUTES * 60 * 1000;
        if (!Number.isFinite(dueAtMs) || dueAtMs <= serverNowMs) throw new HttpsError("internal", "Auto checkout could not be scheduled safely.");
        try {
          await scheduleAutoCheckoutTask({ sessionId: relationship.sessionId, dueAtMs });
        } catch (error) {
          console.log("Orientee Attendance Auto Checkout scheduling error:", relationship.sessionId, error);
          throw new HttpsError("unavailable", "Check-in could not be completed because automatic shift closure was unavailable. Please try again.");
        }
      }

      const recordRef = attendanceRef(relationship.sessionId);
      const auditId = attendanceAuditId(relationship.sessionId, `self_${action}`, clientRequestId, currentActor.uid);
      const result = await db.runTransaction(async (transaction) => {
        const verificationRef = attendanceVerificationRef();
        const [recordSnapshot, auditSnapshot, verificationSnapshot, dailyProgressSnapshot] = await Promise.all([
          transaction.get(recordRef),
          transaction.get(auditRef(auditId)),
          transaction.get(verificationRef),
          dailyProgressGate ? transaction.get(dailyProgressGate.ref) : null,
        ]);
        const existing = recordSnapshot.exists ? recordSnapshot.data() || {} : null;
        const transactionVerificationSettings = attendanceVerificationResponse(verificationSnapshot.exists ? verificationSnapshot.data() || {} : {}, currentActor);
        if (attendanceVerificationUsesRandom(transactionVerificationSettings) && !verificationSecret) {
          throw new HttpsError("aborted", "Attendance verification changed. Refresh and try again.", { code: "attendance_verification_changed" });
        }
        const transactionVerificationMethod = resolveAttendanceVerificationMethod(relationship, action, transactionVerificationSettings, verificationSecret);
        if (transactionVerificationMethod !== "DIRECT") {
          throw new HttpsError("failed-precondition", `QR verification is required for this ${action === "check_in" ? "check-in" : "check-out"}.`, { code: "attendance_qr_required" });
        }
        const times = scheduleTimes(relationship, existing);
        if (auditSnapshot.exists || clean(existing?.lastClientRequestId, 200) === clientRequestId) {
          return { idempotent: true, status: clean(existing?.status, 50) || "NOT_CHECKED_IN", record: existing };
        }
        const lifecycleAtMs = action === "check_in" ? capturedCheckInAtMs : serverNowMs;
        const lifecycle = attendanceStateAllows(action, existing, relationship, lifecycleAtMs, HttpsError);
        if (lifecycle === "idempotent") return { idempotent: true, status: clean(existing?.status, 50), record: existing };
        if (action === "check_out") assertDailyClinicalCheckoutReady(dailyProgressSnapshot, dailyProgressGate);
        const revision = Math.max(0, Number(existing?.revision || 0)) + 1;
        const base = {
          schemaVersion: ATTENDANCE_SCHEMA_VERSION,
          sessionId: relationship.sessionId,
          date: relationship.context.date,
          traineeEmployeeId: relationship.traineeEmployeeId,
          traineeName: traineeDisplayName(relationship.entry),
          orienteeKey: relationship.orienteeKey,
          shift: normalizeShift(existing?.shift || relationship.context.targetShift),
          shiftCode: clean(existing?.shiftCode || relationship.entry?.orienteeCode || relationship.entry?.shiftCode, 80),
          baseShiftCode: clean(existing?.baseShiftCode || relationship.baseEntry?.orienteeCode || relationship.baseEntry?.shiftCode || relationship.entry?.orienteeCode || relationship.entry?.shiftCode, 80),
          targetArea: normalizeArea(existing?.targetArea || relationship.context.targetArea),
          eventContext: existing?.eventContext && typeof existing.eventContext === "object" ? existing.eventContext : publicTraineeEvent(relationship.primaryTraineeEvent),
          eventContexts: Array.isArray(existing?.eventContexts) ? existing.eventContexts : (relationship.traineeEvents || []).map(publicTraineeEvent),
          scheduledStart: times.scheduledStart,
          scheduledEnd: times.scheduledEnd,
          scheduledStartMs: times.startMs,
          scheduledEndMs: times.endMs,
          revision,
          lastAction: action,
          lastClientRequestId: clientRequestId,
          updatedAtMs: serverNowMs,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        };
        const closedBreak = action === "check_out" ? closeActiveBreakFields(existing || {}, serverNowMs, "check_out", times.endMs) : { update: {}, closed: null };
        const update = action === "check_in" ? {
          ...base,
          status: "CHECKED_IN",
          checkInAtMs: capturedCheckInAtMs,
          checkInAt: admin.firestore.Timestamp.fromMillis(capturedCheckInAtMs),
          attendanceVerificationMode: "DIRECT",
          checkInVerificationPolicy: verificationModeForAction(transactionVerificationSettings, "check_in"),
          checkInVerificationMethod: "DIRECT",
          checkInMethod: isIndependentSelfAttendanceRelationship(relationship) ? "self_attendance" : "direct_attendance",
          autoCheckoutOccurred: false,
          autoCheckoutDueAtMs: times.endMs + NORMAL_CHECKOUT_WINDOW_MINUTES * 60 * 1000,
          autoCheckoutAtMs: 0,
          autoCheckoutReason: "",
          actualLateMinutes: capturedLateness.actualLateMinutes,
          countedLateMinutes: 0,
          latenessReviewStatus: capturedLateness.isLate ? "PENDING" : "NOT_LATE",
          lateJustification: capturedLateness.isLate ? lateJustification : "",
          latenessReviewedAtMs: 0,
          latenessReviewedByEmployeeId: "",
          latenessReviewedByName: "",
          checkInTrainerEmployeeId: "",
          checkInTrainerName: "",
          checkInTrainerAuthUid: "",
          createdAtMs: existing?.createdAtMs || serverNowMs,
          createdAt: existing?.createdAt || admin.firestore.FieldValue.serverTimestamp(),
        } : {
          ...base,
          ...closedBreak.update,
          status: "CHECKED_OUT",
          checkOutAtMs: serverNowMs,
          checkOutAt: admin.firestore.FieldValue.serverTimestamp(),
          checkOutVerificationPolicy: verificationModeForAction(transactionVerificationSettings, "check_out"),
          checkOutVerificationMethod: "DIRECT",
          checkoutMethod: isIndependentSelfAttendanceRelationship(relationship) ? "self_attendance" : "direct_attendance",
          checkoutTrainerEmployeeId: "",
          checkoutTrainerName: "",
          checkoutTrainerAuthUid: "",
        };
        transaction.set(recordRef, update, { merge: true });
        transaction.create(auditRef(auditId), {
          schemaVersion: ATTENDANCE_SCHEMA_VERSION,
          recordType: "trainee_attendance_audit",
          attendanceSessionId: relationship.sessionId,
          action,
          revision,
          clientRequestId,
          traineeEmployeeId: relationship.traineeEmployeeId,
          traineeAuthUid: currentActor.uid,
          effectiveTrainerEmployeeId: "",
          effectiveTrainerAuthUid: "",
          effectiveTrainerName: "",
          authorityMode: isIndependentSelfAttendanceRelationship(relationship) ? "self_attendance" : "direct_attendance",
          attendanceVerificationMode: "DIRECT",
          attendanceVerificationPolicy: verificationModeForAction(transactionVerificationSettings, action),
          attendanceVerificationMethod: "DIRECT",
          authorityRevision: 0,
          ...(action === "check_in" ? {
            capturedCheckInAtMs,
            actualLateMinutes: capturedLateness.actualLateMinutes,
            latenessReviewStatus: capturedLateness.isLate ? "PENDING" : "NOT_LATE",
            lateJustification: capturedLateness.isLate ? lateJustification : "",
          } : {}),
          ...(closedBreak.closed ? {
            breakId: closedBreak.closed.id,
            breakStartedAtMs: closedBreak.closed.startedAtMs,
            breakEndedAtMs: closedBreak.closed.endedAtMs,
            breakDurationMs: closedBreak.closed.durationMs,
            breakEndReason: closedBreak.closed.endReason,
          } : {}),
          changedAtMs: serverNowMs,
          changedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        return { idempotent: false, status: update.status, record: { ...(existing || {}), ...update }, verificationSettings: transactionVerificationSettings };
      });
      const resultSettings = result.verificationSettings || verificationSettings;
      return {
        ok: true,
        idempotent: result.idempotent,
        status: result.status,
        session: publicSessionWithVerification(relationship, result.record, serverNowMs, resultSettings, verificationSecret),
      };
    } catch (error) {
      if (checkInAttempt) {
        await writeCheckInAttemptAudit({
          ...checkInAttempt,
          action: "check_in_attempt_failed",
          failure: error,
        });
      }
      throw error;
    }
  }

  async function handleBreakAttendance(payload, currentActor) {
    if (currentActor.role !== "orientee" && currentActor.effectivePersonType !== "orientee") {
      throw new HttpsError("permission-denied", "Break controls are available to orientees only.");
    }
    const breakAction = clean(payload?.breakAction, 40).toLowerCase();
    if (breakAction !== "start" && breakAction !== "end") throw new HttpsError("invalid-argument", "Choose Start Break or End Break.");
    const dateKey = clean(payload?.dateKey, 20) || todayIsoRiyadh();
    const sessionId = clean(payload?.sessionId, 100);
    const clientRequestId = clean(payload?.clientRequestId, 200);
    if (!sessionId) throw new HttpsError("invalid-argument", "Attendance session identity is required.");
    if (!clientRequestId) throw new HttpsError("invalid-argument", "Break request ID is required.");

    const authority = await loadAuthorityData(dateKey);
    const relationship = ownTraineeRelationship(authority, currentActor, sessionId);
    const serverNowMs = now();
    const recordRef = attendanceRef(relationship.sessionId);
    const preSnapshot = await recordRef.get();
    const preExisting = preSnapshot.exists ? preSnapshot.data() || {} : null;
    const preTimes = scheduleTimes(relationship, preExisting);
    const preBreakState = breakState(preExisting, preTimes.endMs, serverNowMs);
    const preStatus = clean(preExisting?.status, 50) || "NOT_CHECKED_IN";
    if (clean(preExisting?.lastBreakClientRequestId, 200) === clientRequestId) {
      return { ok: true, idempotent: true, serverNowMs, session: publicSession(relationship, preExisting, serverNowMs) };
    }

    let scheduledBreakId = "";
    let scheduledBreakDueAtMs = 0;
    if (breakAction === "start") {
      if (preStatus !== "CHECKED_IN") throw new HttpsError("failed-precondition", "Check in before starting a break.");
      if (serverNowMs >= preTimes.endMs) throw new HttpsError("failed-precondition", "Break time is available only during the active shift.");
      if (preBreakState.onBreak) throw new HttpsError("failed-precondition", "Your break is already running.");
      if (preBreakState.remainingMs <= 0) throw new HttpsError("failed-precondition", "Your break balance is complete for this shift.");
      scheduledBreakId = sha256(`${relationship.sessionId}|break|${clientRequestId}|${currentActor.uid}`).slice(0, 40);
      scheduledBreakDueAtMs = Math.min(serverNowMs + preBreakState.remainingMs, preTimes.endMs);
      if (!Number.isFinite(scheduledBreakDueAtMs) || scheduledBreakDueAtMs <= serverNowMs) throw new HttpsError("failed-precondition", "Break time is not available right now.");
      if (typeof scheduleBreakTimeoutTask !== "function") throw new HttpsError("unavailable", "Break could not start right now. Please try again.");
      try {
        await scheduleBreakTimeoutTask({ sessionId: relationship.sessionId, dueAtMs: scheduledBreakDueAtMs, activeBreakId: scheduledBreakId });
      } catch (error) {
        console.log("Orientee Attendance break timeout scheduling error:", relationship.sessionId, error);
        throw new HttpsError("unavailable", "Break could not start right now. Please try again.");
      }
    }

    const auditId = attendanceAuditId(relationship.sessionId, `break_${breakAction}`, clientRequestId, currentActor.uid);
    const result = await db.runTransaction(async (transaction) => {
      const [recordSnapshot, auditSnapshot] = await Promise.all([transaction.get(recordRef), transaction.get(auditRef(auditId))]);
      const existingRaw = recordSnapshot.exists ? recordSnapshot.data() || {} : null;
      if (auditSnapshot.exists || clean(existingRaw?.lastBreakClientRequestId, 200) === clientRequestId) return { idempotent: true, record: existingRaw };
      const times = scheduleTimes(relationship, existingRaw);
      const existing = existingRaw || {};
      const status = clean(existing.status, 50) || "NOT_CHECKED_IN";
      if (status !== "CHECKED_IN") throw new HttpsError("failed-precondition", breakAction === "start" ? "Check in before starting a break." : "Break can be ended only while attendance is active.");
      const currentBreakState = breakState(existing, times.endMs, serverNowMs);
      const revisionBefore = Math.max(0, Number(existing.revision || 0));
      const revision = revisionBefore + 1;
      let update;
      let auditDetails;
      if (breakAction === "start") {
        if (serverNowMs >= times.endMs) throw new HttpsError("failed-precondition", "Break time is available only during the active shift.");
        if (currentBreakState.onBreak || clean(existing.activeBreakId, 120)) throw new HttpsError("failed-precondition", "Your break is already running.");
        const completedUsed = completedBreakUsedMs(existing);
        const remainingMs = Math.max(0, BREAK_ALLOWANCE_MS - completedUsed);
        if (remainingMs <= 0) throw new HttpsError("failed-precondition", "Your break balance is complete for this shift.");
        const dueAtMs = Math.min(serverNowMs + remainingMs, times.endMs, scheduledBreakDueAtMs || Number.POSITIVE_INFINITY);
        if (!Number.isFinite(dueAtMs) || dueAtMs <= serverNowMs) throw new HttpsError("failed-precondition", "Break time is not available right now.");
        const breaks = normalizeBreakEntries(existing);
        breaks.push({ id: scheduledBreakId, startedAtMs: serverNowMs, endedAtMs: 0, durationMs: 0, endReason: "", autoEnded: false });
        update = { breaks, breakUsedMs: completedUsed, activeBreakId: scheduledBreakId, activeBreakStartedAtMs: serverNowMs, activeBreakAutoEndAtMs: dueAtMs, revision, lastAction: "break_start", lastBreakClientRequestId: clientRequestId, updatedAtMs: serverNowMs, updatedAt: admin.firestore.FieldValue.serverTimestamp() };
        auditDetails = { action: "break_start", breakId: scheduledBreakId, breakStartedAtMs: serverNowMs, breakAutoEndAtMs: dueAtMs, breakUsedMs: completedUsed, breakRemainingMs: remainingMs };
      } else {
        if (!currentBreakState.onBreak && !clean(existing.activeBreakId, 120)) return { idempotent: true, record: existing };
        const closedBreak = closeActiveBreakFields(existing, serverNowMs, "trainee", times.endMs);
        if (!closedBreak.closed) return { idempotent: true, record: existing };
        update = { ...closedBreak.update, revision, lastAction: "break_end", lastBreakClientRequestId: clientRequestId, updatedAtMs: serverNowMs, updatedAt: admin.firestore.FieldValue.serverTimestamp() };
        auditDetails = { action: "break_end", breakId: closedBreak.closed.id, breakStartedAtMs: closedBreak.closed.startedAtMs, breakEndedAtMs: closedBreak.closed.endedAtMs, breakDurationMs: closedBreak.closed.durationMs, breakEndReason: closedBreak.closed.endReason, breakUsedMs: Number(update.breakUsedMs || 0), breakRemainingMs: Math.max(0, BREAK_ALLOWANCE_MS - Number(update.breakUsedMs || 0)) };
      }
      transaction.set(recordRef, update, { merge: true });
      transaction.create(auditRef(auditId), {
        schemaVersion: ATTENDANCE_SCHEMA_VERSION,
        recordType: "trainee_attendance_audit",
        attendanceSessionId: relationship.sessionId,
        traineeEmployeeId: relationship.traineeEmployeeId,
        traineeAuthUid: currentActor.uid,
        authorityMode: "trainee_break",
        revisionBefore,
        revisionAfter: revision,
        clientRequestId,
        ...auditDetails,
        changedAtMs: serverNowMs,
        changedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      return { idempotent: false, record: { ...existing, ...update } };
    });
    return { ok: true, idempotent: result.idempotent, serverNowMs, session: publicSession(relationship, result.record, serverNowMs) };
  }

  async function handleEarlyLeaveRequest(payload, currentActor) {
    if (currentActor.role !== "orientee" && currentActor.effectivePersonType !== "orientee") {
      throw new HttpsError("permission-denied", "Early Leave requests are available to orientees only.");
    }
    const dateKey = clean(payload?.dateKey, 20) || todayIsoRiyadh();
    const sessionId = clean(payload?.sessionId, 100);
    const reason = clean(payload?.reason, 500);
    const clientRequestId = clean(payload?.clientRequestId, 200);
    if (!sessionId) throw new HttpsError("invalid-argument", "Attendance session identity is required.");
    if (!reason) throw new HttpsError("invalid-argument", "Reason is required.");
    if (!clientRequestId) throw new HttpsError("invalid-argument", "Early Leave request ID is required.");

    const authority = await loadAuthorityData(dateKey);
    const relationship = ownRelationship(authority, currentActor, sessionId);
    const serverNowMs = now();
    const recordRef = attendanceRef(sessionId);
    const auditId = attendanceAuditId(sessionId, "early_leave_request", clientRequestId, currentActor.uid);
    const result = await db.runTransaction(async (transaction) => {
      const [recordSnapshot, auditSnapshot] = await Promise.all([
        transaction.get(recordRef),
        transaction.get(auditRef(auditId)),
      ]);
      const existing = recordSnapshot.exists ? recordSnapshot.data() || {} : null;
      if (auditSnapshot.exists || clean(existing?.lastEarlyLeaveClientRequestId, 200) === clientRequestId) {
        return { idempotent: true, record: existing };
      }
      const lifecycle = attendanceStateAllows("early_leave", existing, relationship, serverNowMs, HttpsError);
      if (lifecycle === "idempotent") throw new HttpsError("failed-precondition", "Attendance is already complete.");
      const currentStatus = effectiveEarlyLeaveRequestStatus(relationship, existing, serverNowMs);
      if (currentStatus === "PENDING" || currentStatus === "APPROVED_WAITING_SCAN") {
        throw new HttpsError("already-exists", "An Early Leave request is already active.");
      }

      const requestRevision = Math.max(0, Number(existing?.earlyLeaveRequestRevision || 0)) + 1;
      const revision = Math.max(0, Number(existing?.revision || 0)) + 1;
      const update = {
        earlyLeaveRequestStatus: "PENDING",
        earlyLeaveRequestRevision: requestRevision,
        earlyLeaveRequestReason: reason,
        earlyLeaveRequestedAtMs: serverNowMs,
        earlyLeaveRequestedAt: admin.firestore.FieldValue.serverTimestamp(),
        earlyLeaveRequestedByEmployeeId: currentActor.employeeId,
        earlyLeaveDecisionAtMs: 0,
        earlyLeaveDecisionByEmployeeId: "",
        earlyLeaveDecisionByAuthUid: "",
        earlyLeaveDecisionByName: "",
        earlyLeaveApprovedAtMs: 0,
        earlyLeaveApprovedAt: null,
        earlyLeaveCompletedAtMs: 0,
        earlyLeaveCancelledAtMs: 0,
        lastEarlyLeaveClientRequestId: clientRequestId,
        revision,
        updatedAtMs: serverNowMs,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };
      transaction.set(recordRef, update, { merge: true });
      transaction.create(auditRef(auditId), {
        schemaVersion: ATTENDANCE_SCHEMA_VERSION,
        recordType: "trainee_attendance_audit",
        action: "early_leave_request",
        attendanceSessionId: sessionId,
        requestRevision,
        reason,
        clientRequestId,
        traineeEmployeeId: relationship.traineeEmployeeId,
        traineeAuthUid: currentActor.uid,
        effectiveTrainerEmployeeId: relationship.trainerEmployeeId,
        changedByEmployeeId: currentActor.employeeId,
        changedByAuthUid: currentActor.uid,
        changedByName: currentActor.name,
        changedAtMs: serverNowMs,
        changedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      return { idempotent: false, record: { ...(existing || {}), ...update } };
    });

    const request = publicEarlyLeaveRequest(relationship, result.record, serverNowMs);
    await notifyAttendance({
      eventKey: `attendance:early_leave:request:${sessionId}:${request?.revision || 0}`,
      recipientEmployeeId: relationship.trainerEmployeeId,
      sessionId,
      status: request?.status || "PENDING",
      title: "Early Leave Request",
      body: `${traineeDisplayName(relationship.entry)} requested Early Leave.`,
    });
    return {
      ok: true,
      idempotent: result.idempotent,
      session: publicSession(relationship, result.record, serverNowMs),
    };
  }

  async function handleEarlyLeaveCancel(payload, currentActor) {
    if (currentActor.role !== "orientee" && currentActor.effectivePersonType !== "orientee") {
      throw new HttpsError("permission-denied", "Early Leave requests are available to orientees only.");
    }
    const dateKey = clean(payload?.dateKey, 20) || todayIsoRiyadh();
    const sessionId = clean(payload?.sessionId, 100);
    const clientRequestId = clean(payload?.clientRequestId, 200);
    const expectedRequestRevision = Math.max(0, Number(payload?.expectedRequestRevision || 0));
    if (!sessionId || !clientRequestId || !expectedRequestRevision) {
      throw new HttpsError("invalid-argument", "Current Early Leave request details are required.");
    }

    const authority = await loadAuthorityData(dateKey);
    const relationship = ownRelationship(authority, currentActor, sessionId);
    const serverNowMs = now();
    const recordRef = attendanceRef(sessionId);
    const auditId = attendanceAuditId(sessionId, "early_leave_cancel", clientRequestId, currentActor.uid);
    const result = await db.runTransaction(async (transaction) => {
      const [recordSnapshot, auditSnapshot] = await Promise.all([
        transaction.get(recordRef),
        transaction.get(auditRef(auditId)),
      ]);
      const existing = recordSnapshot.exists ? recordSnapshot.data() || {} : null;
      if (auditSnapshot.exists || clean(existing?.lastEarlyLeaveClientRequestId, 200) === clientRequestId) {
        return { idempotent: true, record: existing };
      }
      if (clean(existing?.status, 50) !== "CHECKED_IN") {
        throw new HttpsError("failed-precondition", "Attendance is no longer active.");
      }
      const currentRequestRevision = Math.max(0, Number(existing?.earlyLeaveRequestRevision || 0));
      if (currentRequestRevision !== expectedRequestRevision) {
        throw new HttpsError("aborted", "Early Leave request changed. Refresh and try again.");
      }
      const currentStatus = effectiveEarlyLeaveRequestStatus(relationship, existing, serverNowMs);
      if (currentStatus !== "PENDING") {
        throw new HttpsError("failed-precondition", "Only a pending Early Leave request can be cancelled.");
      }
      const requestRevision = currentRequestRevision + 1;
      const revision = Math.max(0, Number(existing?.revision || 0)) + 1;
      const update = {
        earlyLeaveRequestStatus: "CANCELLED",
        earlyLeaveRequestRevision: requestRevision,
        earlyLeaveCancelledAtMs: serverNowMs,
        earlyLeaveCancelledAt: admin.firestore.FieldValue.serverTimestamp(),
        earlyLeaveDecisionAtMs: 0,
        earlyLeaveDecisionByEmployeeId: "",
        earlyLeaveDecisionByAuthUid: "",
        earlyLeaveDecisionByName: "",
        earlyLeaveApprovedAtMs: 0,
        earlyLeaveApprovedAt: null,
        lastEarlyLeaveClientRequestId: clientRequestId,
        revision,
        updatedAtMs: serverNowMs,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };
      transaction.set(recordRef, update, { merge: true });
      transaction.create(auditRef(auditId), {
        schemaVersion: ATTENDANCE_SCHEMA_VERSION,
        recordType: "trainee_attendance_audit",
        action: "early_leave_cancel",
        attendanceSessionId: sessionId,
        requestRevision,
        clientRequestId,
        traineeEmployeeId: relationship.traineeEmployeeId,
        effectiveTrainerEmployeeId: relationship.trainerEmployeeId,
        changedByEmployeeId: currentActor.employeeId,
        changedByAuthUid: currentActor.uid,
        changedByName: currentActor.name,
        changedAtMs: serverNowMs,
        changedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      return { idempotent: false, record: { ...(existing || {}), ...update } };
    });

    const request = publicEarlyLeaveRequest(relationship, result.record, serverNowMs);
    await notifyAttendance({
      eventKey: `attendance:early_leave:cancel:${sessionId}:${request?.revision || 0}`,
      recipientEmployeeId: relationship.trainerEmployeeId,
      sessionId,
      status: request?.status || "CANCELLED",
      title: "Early Leave Request Cancelled",
      body: `${traineeDisplayName(relationship.entry)} cancelled the Early Leave request.`,
    });
    return {
      ok: true,
      idempotent: result.idempotent,
      session: publicSession(relationship, result.record, serverNowMs),
    };
  }

  async function handleEarlyLeaveDecision(payload, currentActor) {
    const dateKey = clean(payload?.dateKey, 20) || todayIsoRiyadh();
    const sessionId = clean(payload?.sessionId, 100);
    const decision = clean(payload?.decision, 30).toLowerCase();
    const clientRequestId = clean(payload?.clientRequestId, 200);
    const expectedRequestRevision = Math.max(0, Number(payload?.expectedRequestRevision || 0));
    if (!sessionId || !["approve", "reject"].includes(decision)) {
      throw new HttpsError("invalid-argument", "Choose Approve or Reject for this Early Leave request.");
    }
    if (!clientRequestId || !expectedRequestRevision) {
      throw new HttpsError("invalid-argument", "Current Early Leave request details are required.");
    }

    const authority = await loadAuthorityData(dateKey);
    const assigned = trainerRelationships(authority, currentActor);
    const relationship = assertResolved(assigned.find((item) => item.sessionId === sessionId));
    const serverNowMs = now();
    const recordRef = attendanceRef(sessionId);
    const assignmentRef = db.collection("orienteeManualAssignments").doc(relationship.assignmentDocumentId);
    const eventCoverageRef = db.collection(TRAINEE_EVENT_COVERAGE_COLLECTION).doc(relationship.eventCoverageDocumentId || coverageDocumentId(dateKey, relationship.orienteeKey));
    const auditId = attendanceAuditId(sessionId, `early_leave_${decision}`, clientRequestId, currentActor.uid);
    const result = await db.runTransaction(async (transaction) => {
      const [recordSnapshot, assignmentSnapshot, eventCoverageSnapshot, auditSnapshot] = await Promise.all([
        transaction.get(recordRef),
        transaction.get(assignmentRef),
        transaction.get(eventCoverageRef),
        transaction.get(auditRef(auditId)),
      ]);
      assertAuthoritySnapshot(relationship, assignmentSnapshot, eventCoverageSnapshot);
      const existing = recordSnapshot.exists ? recordSnapshot.data() || {} : null;
      if (auditSnapshot.exists || clean(existing?.lastEarlyLeaveClientRequestId, 200) === clientRequestId) {
        return { idempotent: true, record: existing };
      }
      const lifecycle = attendanceStateAllows("early_leave", existing, relationship, serverNowMs, HttpsError);
      if (lifecycle === "idempotent") throw new HttpsError("failed-precondition", "Attendance is already complete.");
      const currentRequestRevision = Math.max(0, Number(existing?.earlyLeaveRequestRevision || 0));
      if (currentRequestRevision !== expectedRequestRevision) {
        throw new HttpsError("aborted", "Early Leave request changed. Refresh and try again.");
      }
      if (effectiveEarlyLeaveRequestStatus(relationship, existing, serverNowMs) !== "PENDING"
        || !clean(existing?.earlyLeaveRequestReason, 500)) {
        throw new HttpsError("failed-precondition", "This Early Leave request is no longer pending.");
      }

      const requestRevision = currentRequestRevision + 1;
      const revision = Math.max(0, Number(existing?.revision || 0)) + 1;
      const approved = decision === "approve";
      const update = {
        earlyLeaveRequestStatus: approved ? "APPROVED_WAITING_SCAN" : "REJECTED",
        earlyLeaveRequestRevision: requestRevision,
        earlyLeaveDecisionAtMs: serverNowMs,
        earlyLeaveDecisionAt: admin.firestore.FieldValue.serverTimestamp(),
        earlyLeaveDecisionByEmployeeId: currentActor.employeeId,
        earlyLeaveDecisionByAuthUid: currentActor.uid,
        earlyLeaveDecisionByName: currentActor.name,
        earlyLeaveApprovedAtMs: approved ? serverNowMs : 0,
        earlyLeaveApprovedAt: approved ? admin.firestore.FieldValue.serverTimestamp() : null,
        earlyLeaveCancelledAtMs: 0,
        lastEarlyLeaveClientRequestId: clientRequestId,
        revision,
        updatedAtMs: serverNowMs,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };
      transaction.set(recordRef, update, { merge: true });
      transaction.create(auditRef(auditId), {
        schemaVersion: ATTENDANCE_SCHEMA_VERSION,
        recordType: "trainee_attendance_audit",
        action: approved ? "early_leave_approved" : "early_leave_rejected",
        attendanceSessionId: sessionId,
        requestRevision,
        reason: clean(existing?.earlyLeaveRequestReason, 500),
        clientRequestId,
        traineeEmployeeId: relationship.traineeEmployeeId,
        effectiveTrainerEmployeeId: relationship.trainerEmployeeId,
        effectiveTrainerAuthUid: currentActor.uid,
        changedByEmployeeId: currentActor.employeeId,
        changedByAuthUid: currentActor.uid,
        changedByName: currentActor.name,
        changedAtMs: serverNowMs,
        changedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      return { idempotent: false, record: { ...(existing || {}), ...update } };
    });

    const request = publicEarlyLeaveRequest(relationship, result.record, serverNowMs);
    await notifyAttendance({
      eventKey: `attendance:early_leave:${decision}:${sessionId}:${request?.revision || 0}`,
      recipientEmployeeId: relationship.traineeEmployeeId,
      sessionId,
      status: request?.status || (decision === "approve" ? "APPROVED_WAITING_SCAN" : "REJECTED"),
      title: decision === "approve" ? "Early Leave Approved" : "Early Leave Request",
      body: decision === "approve"
        ? "Your preceptor approved Early Leave. Scan the preceptor QR to complete."
        : "Your Early Leave request was declined.",
    });
    return {
      ok: true,
      idempotent: result.idempotent,
      session: publicSession(relationship, result.record, serverNowMs),
    };
  }

  async function handleIssueBundle(payload, currentActor) {
    const action = clean(payload?.purpose, 40).toLowerCase();
    if (!ACTIONS.has(action)) throw new HttpsError("invalid-argument", "Choose a valid attendance action.");
    const dateKey = clean(payload?.dateKey, 20) || todayIsoRiyadh();
    const authority = await loadAuthorityData(dateKey);
    const assigned = trainerRelationships(authority, currentActor);
    if (!assigned.length) throw new HttpsError("permission-denied", "You do not currently control an orientee attendance session.");
    const serverNowMs = now();
    let scoped = assigned;
    let earlyLeaveRequest = null;
    let eligible = [];
    if (action === "early_leave") {
      const sessionId = clean(payload?.sessionId, 100);
      const relationship = assertResolved(assigned.find((item) => item.sessionId === sessionId));
      const snapshot = await attendanceRef(sessionId).get();
      const attendance = snapshot.exists ? snapshot.data() || {} : null;
      attendanceStateAllows(action, attendance, relationship, serverNowMs, HttpsError);
      earlyLeaveRequest = publicEarlyLeaveRequest(relationship, attendance, serverNowMs);
      if (!earlyLeaveRequest
        || earlyLeaveRequest.status !== "APPROVED_WAITING_SCAN"
        || clean(attendance?.earlyLeaveDecisionByEmployeeId, 120) !== currentActor.employeeId
        || !earlyLeaveRequest.reason) {
        throw new HttpsError("failed-precondition", "Approve the orientee Early Leave request before showing the QR.");
      }
      scoped = [relationship];
      eligible = [relationship];
    } else {
      const [records, verificationSettings] = await Promise.all([
        attendanceMap(assigned),
        loadAttendanceVerificationSettings(currentActor),
      ]);
      const verificationSecret = attendanceVerificationUsesRandom(verificationSettings) ? await signingKey() : null;
      eligible = assigned.filter((item) => {
        const attendance = records.get(item.sessionId);
        if (!qrAttendanceAllowed(action, attendance, verificationSettings, item, verificationSecret)) return false;
        try { return attendanceStateAllows(action, attendance, item, serverNowMs, HttpsError) !== "idempotent"; } catch { return false; }
      });
      if (!eligible.length) {
        if (action === "check_in") throw new HttpsError("failed-precondition", "No orientee currently requires check-in QR verification.");
        throw new HttpsError("failed-precondition", "No orientee currently requires check-out QR verification.");
      }
    }
    const actionClosesAtMs = action === "check_in"
      ? Math.max(...eligible.map((item) => scheduleTimes(item).endMs))
      : action === "check_out"
        ? Math.max(...eligible.map((item) => scheduleTimes(item).endMs + NORMAL_CHECKOUT_WINDOW_MINUTES * 60 * 1000))
        : scheduleTimes(scoped[0]).endMs;
    const secret = await signingKey();
    const approvalReference = action === "early_leave"
      ? Buffer.from(sha256(`early_leave_approval|${scoped[0].sessionId}|${currentActor.employeeId}|${earlyLeaveRequest.revision}`).slice(0, 16), "hex")
      : null;
    if (approvalReference) {
      const approvalId = approvalReference.toString("hex");
      await qrApprovalRef(approvalId).set({
        schemaVersion: ATTENDANCE_SCHEMA_VERSION,
        recordType: "trainee_attendance_early_leave_qr_approval",
        action,
        date: dateKey,
        sessionId: scoped[0].sessionId,
        trainerEmployeeId: currentActor.employeeId,
        trainerAuthUid: currentActor.uid,
        requestRevision: earlyLeaveRequest.revision,
        reason: earlyLeaveRequest.reason,
        createdAtMs: serverNowMs,
        expiresAtMs: Math.min(actionClosesAtMs, serverNowMs + QR_BUNDLE_SIZE * QR_TOKEN_MS + CONFIRMATION_TOKEN_MS),
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: false });
    }
    const tokens = Array.from({ length: QR_BUNDLE_SIZE }, (_, index) => {
      const validFromMs = serverNowMs + index * QR_TOKEN_MS;
      const expiresAtMs = validFromMs + QR_TOKEN_MS;
      if (expiresAtMs > actionClosesAtMs) return null;
      const token = signCompactQr(secret, {
        action,
        dateKey,
        issuerEmployeeId: currentActor.employeeId,
        issuerAuthUid: currentActor.uid,
        relationships: scoped,
        sessionId: action === "early_leave" ? scoped[0].sessionId : "",
        validFromMs,
        expiresAtMs,
        reference: approvalReference || crypto.randomBytes(8),
      }, HttpsError);
      return { token, validFromMs, expiresAtMs };
    }).filter(Boolean);
    if (!tokens.length) throw new HttpsError("failed-precondition", "This attendance QR window has closed.");
    return { namespace: QR_NAMESPACE, purpose: action, serverNowMs, actionClosesAtMs, bundleExpiresAtMs: tokens[tokens.length - 1].expiresAtMs, tokens };
  }

  async function validateQrForTrainee(payload, currentActor) {
    if (currentActor.role !== "orientee" && currentActor.effectivePersonType !== "orientee") throw new HttpsError("permission-denied", "Attendance scanning is available to orientees only.");
    const secret = await signingKey();
    const serverNowMs = now();
    const qr = verifyCompactQr(secret, payload?.qrToken, serverNowMs, HttpsError);
    const action = clean(qr.action, 40);
    if (!ACTIONS.has(action)) throw new HttpsError("permission-denied", "This attendance code has the wrong purpose.");
    const authority = await loadAuthorityData(clean(qr.dateKey, 20));
    const ownMatches = authority.relationships.filter((item) => identityMatches(item.entry, [currentActor.employeeId, currentActor.email], canonicalEmployeeId));
    const matchingTrainer = ownMatches.filter((item) => secureEqual(qrTag(secret, item.trainerEmployeeId).toString("base64url"), qr.issuerTag));
    if (matchingTrainer.length !== 1) throw new HttpsError("permission-denied", "This code was issued by a preceptor who is no longer assigned to you.");
    const relationship = assertResolved(matchingTrainer[0]);
    const currentScope = action === "early_leave" ? [relationship] : trainerRelationships(authority, { employeeId: relationship.trainerEmployeeId });
    if (!secureEqual(scopeTag(currentScope).toString("base64url"), qr.scopeTag)) throw new HttpsError("permission-denied", "This attendance code is no longer current.");
    if (action === "early_leave" && !secureEqual(sessionTag(relationship.sessionId).toString("base64url"), qr.sessionTag)) throw new HttpsError("permission-denied", "This Early Leave approval belongs to another orientee.");
    const trainerAuthUid = await resolveTrainerAuthUid(relationship.trainerEmployeeId);
    if (!trainerAuthUid || !secureEqual(qrTag(secret, trainerAuthUid).toString("base64url"), qr.issuerUidTag)) throw new HttpsError("permission-denied", "Preceptor authorization changed. Scan a new code from your current preceptor.");
    let approval = null;
    if (action === "early_leave") {
      const approvalSnapshot = await qrApprovalRef(qr.jti).get();
      approval = approvalSnapshot.exists ? approvalSnapshot.data() || {} : null;
      if (!approval
        || clean(approval.action, 40) !== "early_leave"
        || clean(approval.sessionId, 100) !== relationship.sessionId
        || normalizedEmployeeId(approval.trainerEmployeeId, canonicalEmployeeId) !== relationship.trainerEmployeeId
        || clean(approval.trainerAuthUid, 200) !== trainerAuthUid
        || !clean(approval.reason, 500)
        || Number(approval.expiresAtMs || 0) < serverNowMs) {
        throw new HttpsError("permission-denied", "This Early Leave approval is no longer valid.");
      }
    }
    const attendanceSnapshot = await attendanceRef(relationship.sessionId).get();
    const attendance = attendanceSnapshot.exists ? attendanceSnapshot.data() || {} : null;
    const verificationSettings = action === "early_leave" ? null : await loadAttendanceVerificationSettings(currentActor);
    if (!qrAttendanceAllowed(action, attendance, verificationSettings, relationship, secret)) {
      if (action === "check_in") throw new HttpsError("permission-denied", "Direct attendance is currently active for this check-in.");
      if (action === "check_out") throw new HttpsError("permission-denied", "Direct attendance is currently active for this check-out.");
    }
    attendanceStateAllows(action, attendance, relationship, serverNowMs, HttpsError);
    if (action === "early_leave") {
      const request = publicEarlyLeaveRequest(relationship, attendance, serverNowMs);
      if (!request
        || request.status !== "APPROVED_WAITING_SCAN"
        || Number(approval?.requestRevision || 0) !== request.revision
        || clean(attendance?.earlyLeaveDecisionByEmployeeId, 120) !== relationship.trainerEmployeeId
        || clean(attendance?.earlyLeaveRequestReason, 500) !== clean(approval?.reason, 500)) {
        throw new HttpsError("permission-denied", "This Early Leave approval is no longer current.");
      }
    }
    return { secret, serverNowMs, qr, action, relationship, attendance, trainerAuthUid, approval };
  }

  async function handlePreview(payload, currentActor) {
    const validated = await validateQrForTrainee(payload, currentActor);
    const expectedPurpose = clean(payload?.expectedPurpose, 40).toLowerCase();
    if (expectedPurpose && expectedPurpose !== validated.action) throw new HttpsError("failed-precondition", "This code is for a different attendance action.");
    const capturedCheckInAtMs = validated.action === "check_in" ? validated.serverNowMs : 0;
    const checkInLate = validated.action === "check_in"
      ? checkInLateness(scheduleTimes(validated.relationship, validated.attendance).startMs, capturedCheckInAtMs)
      : { isLate: false, actualLateMinutes: 0 };
    const confirmationTtlMs = checkInLate.isLate ? LATE_CHECK_IN_CONFIRMATION_MS : CONFIRMATION_TOKEN_MS;
    const confirmationExpiresAtMs = validated.serverNowMs + confirmationTtlMs;
    const confirmation = {
      v: QR_NAMESPACE,
      typ: "confirm",
      a: validated.action,
      d: validated.relationship.context.date,
      sid: validated.relationship.sessionId,
      ih: tokenIdentity(validated.secret, validated.relationship.trainerEmployeeId),
      iuh: tokenIdentity(validated.secret, validated.trainerAuthUid),
      qj: validated.qr.jti,
      uh: tokenIdentity(validated.secret, currentActor.uid),
      rid: validated.action === "early_leave" ? validated.qr.jti : "",
      rr: validated.action === "early_leave" ? Number(validated.approval?.requestRevision || 0) : 0,
      ci: capturedCheckInAtMs,
      nbf: validated.serverNowMs,
      exp: confirmationExpiresAtMs,
    };
    return {
      confirmationToken: signPayload(validated.secret, confirmation),
      preview: attendancePreview(validated.action, validated.relationship, validated.attendance, validated.serverNowMs, capturedCheckInAtMs, confirmationExpiresAtMs),
    };
  }

  function assertAuthoritySnapshot(current, snapshot, eventCoverageSnapshot) {
    const assignment = snapshot.exists ? snapshot.data() || {} : null;
    const baseTrainerEmployeeId = normalizedEmployeeId(current.baseTrainerEmployeeId || current.trainerEmployeeId, canonicalEmployeeId);
    if (current.manual) {
      const id = normalizedEmployeeId(assignment?.trainerEmployeeIdNormalized || assignment?.trainerEmployeeId, canonicalEmployeeId);
      if (!assignment || clean(assignment.status, 40).toLowerCase() === "inactive" || id !== baseTrainerEmployeeId || Number(assignment.revision || 1) !== current.authorityRevision) {
        throw new HttpsError("aborted", "Preceptor assignment changed. Scan a new code from your current preceptor.");
      }
    } else if (assignment && clean(assignment.status, 40).toLowerCase() !== "inactive") {
      throw new HttpsError("aborted", "Preceptor assignment changed. Scan a new code from your current preceptor.");
    }
    const latestCoverageRevision = eventCoverageSnapshot?.exists ? Math.max(0, Number(eventCoverageSnapshot.data()?.revision) || 0) : 0;
    if (latestCoverageRevision !== Math.max(0, Number(current.eventCoverageRevision) || 0)) {
      throw new HttpsError("aborted", "Preceptor coverage changed. Scan a new code from your current preceptor.");
    }
  }

  function attendanceAuditId(sessionId, action, clientRequestId, uid) {
    return sha256(`${sessionId}|${action}|${clientRequestId}|${uid}`);
  }

  async function resolveDirectoryIdentity(currentActor) {
    const refPath = currentActor.orienteeProfileRef;
    if (/^orienteeDirectory\/[A-Za-z0-9_-]+$/.test(refPath)) return refPath.split("/")[1];
    const direct = await db.collection("orienteeDirectory").doc(currentActor.employeeId).get();
    if (direct.exists) return direct.id;
    const query = await db.collection("orienteeDirectory").where("orienteeId", "==", currentActor.employeeId).limit(1).get();
    return query.empty ? currentActor.employeeId : query.docs[0].id;
  }

  function dailyClinicalProgressRequirement(relationship) {
    const shiftCode = normalizeScheduleCode(relationship?.entry?.orienteeCode || relationship?.entry?.shiftCode);
    const area = normalizeDailyClinicalArea(relationship?.context?.targetArea || relationship?.context?.coverageArea || relationship?.targetArea);
    const track = area === "ambulatory" ? resolveDailyClinicalAmbulatoryTrack(shiftCode) : null;
    const template = getDailyClinicalTemplate(area, track?.id || "");
    if (!template || (area === "ambulatory" && !track)) return null;
    return { area, trackId: track?.id || "", trackLabel: track?.label || "", shiftCode };
  }

  async function dailyClinicalCheckoutGate(currentActor, relationship) {
    const requirement = dailyClinicalProgressRequirement(relationship);
    if (!requirement) return null;
    const directoryId = await resolveDirectoryIdentity(currentActor);
    const dateKey = clean(relationship?.context?.date, 20);
    const recordId = dailyClinicalProgressRecordId(directoryId, dateKey);
    const ref = db.collection("educatorHub").doc("dailyClinicalProgress")
      .collection("trainees").doc(dailyClinicalTraineeKey(directoryId))
      .collection("items").doc(recordId);
    return { ...requirement, directoryId, dateKey, recordId, ref };
  }

  function assertDailyClinicalCheckoutReady(snapshot, gate) {
    if (!gate) return;
    const status = snapshot?.exists ? clean(snapshot.data()?.status, 40).toLowerCase() : "";
    if (isDailyClinicalSubmittedStatus(status)) return;
    throw new HttpsError("failed-precondition", "Complete and submit your Daily Statistics and Evaluation before checking out.", {
      code: "daily_clinical_progress_required",
      dateKey: gate.dateKey,
      recordId: gate.recordId,
      status: status || "not_started",
      area: gate.area,
      trackId: gate.trackId,
    });
  }

  async function resolveTrainerAuthUid(employeeId) {
    const normalized = normalizedEmployeeId(employeeId, canonicalEmployeeId);
    if (!normalized) return "";
    const byNormalized = await db.collection("employees").where("employeeIdNormalized", "==", normalized).limit(1).get();
    if (!byNormalized.empty) return clean(byNormalized.docs[0].data()?.authUid, 200);
    const byEmployeeId = await db.collection("employees").where("employeeId", "==", normalized).limit(1).get();
    return byEmployeeId.empty ? "" : clean(byEmployeeId.docs[0].data()?.authUid, 200);
  }

  async function handleConfirm(payload, currentActor) {
    if (currentActor.role !== "orientee" && currentActor.effectivePersonType !== "orientee") throw new HttpsError("permission-denied", "Attendance confirmation is available to orientees only.");
    const clientRequestId = clean(payload?.clientRequestId, 200);
    const lateJustification = clean(payload?.lateJustification, 500);
    if (!clientRequestId) throw new HttpsError("invalid-argument", "Attendance confirmation request ID is required.");
    const secret = await signingKey();
    const serverNowMs = now();
    const confirmation = verifySignedPayload(secret, payload?.confirmationToken, serverNowMs, "confirm", HttpsError);
    if (!secureEqual(tokenIdentity(secret, currentActor.uid), confirmation.uh)) throw new HttpsError("permission-denied", "This attendance confirmation belongs to another account.");
    const action = clean(confirmation.a, 40);
    if (!ACTIONS.has(action)) throw new HttpsError("permission-denied", "This attendance confirmation has the wrong purpose.");
    const authority = await loadAuthorityData(clean(confirmation.d, 20));
    const relationship = ownRelationship(authority, currentActor, clean(confirmation.sid, 100));
    if (!secureEqual(tokenIdentity(secret, relationship.trainerEmployeeId), confirmation.ih)) throw new HttpsError("permission-denied", "Preceptor assignment changed. Scan a new code from your current preceptor.");
    const effectiveTrainerAuthUid = await resolveTrainerAuthUid(relationship.trainerEmployeeId);
    if (!effectiveTrainerAuthUid || !secureEqual(tokenIdentity(secret, effectiveTrainerAuthUid), confirmation.iuh)) throw new HttpsError("permission-denied", "Preceptor authorization changed. Scan a new code from your current preceptor.");
    const dailyProgressGate = action === "check_out" ? await dailyClinicalCheckoutGate(currentActor, relationship) : null;
    const provisionalTimes = scheduleTimes(relationship);
    const capturedCheckInAtMs = action === "check_in" ? Number(confirmation.ci || 0) : 0;
    if (action === "check_in" && (!Number.isFinite(capturedCheckInAtMs) || capturedCheckInAtMs <= 0 || capturedCheckInAtMs !== Number(confirmation.nbf || 0))) {
      throw new HttpsError("permission-denied", "This check-in capture is no longer valid. Scan the preceptor QR again.");
    }
    const capturedLateness = action === "check_in" ? checkInLateness(provisionalTimes.startMs, capturedCheckInAtMs) : { isLate: false, actualLateMinutes: 0 };
    let earlyLeaveReason = "";
    let earlyLeaveApprovalRequestRevision = 0;
    if (action === "early_leave") {
      const approvalId = clean(confirmation.rid, 40);
      const approvalSnapshot = approvalId ? await qrApprovalRef(approvalId).get() : null;
      const approval = approvalSnapshot?.exists ? approvalSnapshot.data() || {} : null;
      if (!approval
        || clean(approval.action, 40) !== "early_leave"
        || clean(approval.sessionId, 100) !== relationship.sessionId
        || normalizedEmployeeId(approval.trainerEmployeeId, canonicalEmployeeId) !== relationship.trainerEmployeeId
        || clean(approval.trainerAuthUid, 200) !== effectiveTrainerAuthUid
        || Number(approval.expiresAtMs || 0) < serverNowMs
        || Number(approval.requestRevision || 0) !== Number(confirmation.rr || 0)) {
        throw new HttpsError("permission-denied", "This Early Leave approval is no longer valid.");
      }
      earlyLeaveReason = clean(approval.reason, 500);
      earlyLeaveApprovalRequestRevision = Number(approval.requestRevision || 0);
      if (!earlyLeaveReason || !earlyLeaveApprovalRequestRevision) {
        throw new HttpsError("failed-precondition", "This Early Leave approval is incomplete.");
      }
    }
    if (action === "check_in" && capturedLateness.isLate && !lateJustification) {
      throw new HttpsError("invalid-argument", "Justification is required for a late check-in.", { code: "attendance_late_justification_required" });
    }
    const checkInAttempt = action === "check_in" ? {
      action: "check_in_attempt_received",
      relationship,
      currentActor,
      clientRequestId,
      capturedCheckInAtMs,
      attemptedAtMs: serverNowMs,
    } : null;
    if (checkInAttempt) await writeCheckInAttemptAudit(checkInAttempt);
    try {
      if (action === "check_in" && typeof scheduleAutoCheckoutTask === "function") {
      const dueAtMs = provisionalTimes.endMs + NORMAL_CHECKOUT_WINDOW_MINUTES * 60 * 1000;
      if (!Number.isFinite(dueAtMs) || dueAtMs <= serverNowMs) throw new HttpsError("internal", "Auto checkout could not be scheduled safely.");
      try {
        await scheduleAutoCheckoutTask({ sessionId: relationship.sessionId, dueAtMs });
      } catch (error) {
        console.log("Orientee Attendance Auto Checkout scheduling error:", relationship.sessionId, error);
        throw new HttpsError("unavailable", "Check-in could not be completed because automatic shift closure was unavailable. Please try again.");
      }
      }
      const directoryId = action === "early_leave" ? await resolveDirectoryIdentity(currentActor) : "";
      const recordRef = attendanceRef(relationship.sessionId);
      const assignmentRef = db.collection("orienteeManualAssignments").doc(relationship.assignmentDocumentId);
      const eventCoverageRef = db.collection(TRAINEE_EVENT_COVERAGE_COLLECTION).doc(relationship.eventCoverageDocumentId || coverageDocumentId(relationship.context.date, relationship.orienteeKey));
      const auditId = attendanceAuditId(relationship.sessionId, action, clientRequestId, currentActor.uid);
      const result = await db.runTransaction(async (transaction) => {
      const verificationRef = action === "early_leave" ? null : attendanceVerificationRef();
      const reads = [
        transaction.get(recordRef),
        transaction.get(assignmentRef),
        transaction.get(eventCoverageRef),
        transaction.get(auditRef(auditId)),
      ];
      if (verificationRef) reads.push(transaction.get(verificationRef));
      if (dailyProgressGate) reads.push(transaction.get(dailyProgressGate.ref));
      const results = await Promise.all(reads);
      const [recordSnapshot, assignmentSnapshot, eventCoverageSnapshot, auditSnapshot] = results;
      const verificationSnapshot = verificationRef ? results[4] : null;
      const dailyProgressSnapshot = dailyProgressGate ? results[verificationRef ? 5 : 4] : null;
      assertAuthoritySnapshot(relationship, assignmentSnapshot, eventCoverageSnapshot);
      const existing = recordSnapshot.exists ? recordSnapshot.data() || {} : null;
      const transactionVerificationSettings = action === "early_leave"
        ? null
        : attendanceVerificationResponse(verificationSnapshot?.exists ? verificationSnapshot.data() || {} : {}, currentActor);
      if (!qrAttendanceAllowed(action, existing, transactionVerificationSettings, relationship, secret)) {
        if (action === "check_in") throw new HttpsError("permission-denied", "Direct attendance is currently active for this check-in.");
        if (action === "check_out") throw new HttpsError("permission-denied", "Direct attendance is currently active for this check-out.");
      }
      const times = scheduleTimes(relationship, existing);
      if (auditSnapshot.exists || clean(existing?.lastClientRequestId, 200) === clientRequestId) {
        return { idempotent: true, status: clean(existing?.status, 50) || "NOT_CHECKED_IN", record: existing };
      }
      const lifecycleAtMs = action === "check_in" ? capturedCheckInAtMs : serverNowMs;
      const lifecycle = attendanceStateAllows(action, existing, relationship, lifecycleAtMs, HttpsError);
      if (lifecycle === "idempotent") return { idempotent: true, status: clean(existing?.status, 50), record: existing };
      if (action === "check_out") assertDailyClinicalCheckoutReady(dailyProgressSnapshot, dailyProgressGate);
      if (action === "early_leave") {
        const request = publicEarlyLeaveRequest(relationship, existing, serverNowMs);
        if (!request
          || request.status !== "APPROVED_WAITING_SCAN"
          || request.revision !== earlyLeaveApprovalRequestRevision
          || clean(existing?.earlyLeaveDecisionByEmployeeId, 120) !== relationship.trainerEmployeeId
          || clean(existing?.earlyLeaveRequestReason, 500) !== earlyLeaveReason) {
          throw new HttpsError("aborted", "Early Leave approval changed. Scan the latest preceptor QR.");
        }
      }
      const revision = Math.max(0, Number(existing?.revision || 0)) + 1;
      const base = {
        schemaVersion: ATTENDANCE_SCHEMA_VERSION,
        sessionId: relationship.sessionId,
        date: relationship.context.date,
        traineeEmployeeId: relationship.traineeEmployeeId,
        traineeName: traineeDisplayName(relationship.entry),
        orienteeKey: relationship.orienteeKey,
        shift: normalizeShift(existing?.shift || relationship.context.targetShift),
        shiftCode: clean(existing?.shiftCode || relationship.entry?.orienteeCode || relationship.entry?.shiftCode, 80),
        baseShiftCode: clean(existing?.baseShiftCode || relationship.baseEntry?.orienteeCode || relationship.baseEntry?.shiftCode || relationship.entry?.orienteeCode || relationship.entry?.shiftCode, 80),
        targetArea: normalizeArea(existing?.targetArea || relationship.context.targetArea),
        eventContext: existing?.eventContext && typeof existing.eventContext === "object" ? existing.eventContext : publicTraineeEvent(relationship.primaryTraineeEvent),
        eventContexts: Array.isArray(existing?.eventContexts) ? existing.eventContexts : (relationship.traineeEvents || []).map(publicTraineeEvent),
        scheduledStart: times.scheduledStart,
        scheduledEnd: times.scheduledEnd,
        scheduledStartMs: times.startMs,
        scheduledEndMs: times.endMs,
        revision,
        lastAction: action,
        lastClientRequestId: clientRequestId,
        updatedAtMs: serverNowMs,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };
      const closingBreak = action === "check_out" || action === "early_leave"
        ? closeActiveBreakFields(existing || {}, serverNowMs, action === "early_leave" ? "early_leave" : "check_out", times.endMs)
        : { update: {}, closed: null };
      let update;
      if (action === "check_in") {
        update = {
          ...base,
          status: "CHECKED_IN",
          checkInAtMs: capturedCheckInAtMs,
          checkInAt: admin.firestore.Timestamp.fromMillis(capturedCheckInAtMs),
          attendanceVerificationMode: "QR",
          checkInVerificationPolicy: verificationModeForAction(transactionVerificationSettings, "check_in"),
          checkInVerificationMethod: "QR",
          checkInMethod: "trainer_qr",
          autoCheckoutOccurred: false,
          autoCheckoutDueAtMs: times.endMs + NORMAL_CHECKOUT_WINDOW_MINUTES * 60 * 1000,
          autoCheckoutAtMs: 0,
          autoCheckoutReason: "",
          actualLateMinutes: capturedLateness.actualLateMinutes,
          countedLateMinutes: 0,
          latenessReviewStatus: capturedLateness.isLate ? "PENDING" : "NOT_LATE",
          lateJustification: capturedLateness.isLate ? lateJustification : "",
          latenessReviewedAtMs: 0,
          latenessReviewedByEmployeeId: "",
          latenessReviewedByName: "",
          checkInTrainerEmployeeId: relationship.trainerEmployeeId,
          checkInTrainerName: trainerDisplayName(relationship.trainer),
          checkInTrainerAuthUid: effectiveTrainerAuthUid,
          createdAtMs: existing?.createdAtMs || serverNowMs,
          createdAt: existing?.createdAt || admin.firestore.FieldValue.serverTimestamp(),
        };
      } else if (action === "check_out") {
        update = {
          ...base,
          ...closingBreak.update,
          status: "CHECKED_OUT",
          checkOutAtMs: serverNowMs,
          checkOutAt: admin.firestore.FieldValue.serverTimestamp(),
          checkOutVerificationPolicy: verificationModeForAction(transactionVerificationSettings, "check_out"),
          checkOutVerificationMethod: "QR",
          checkoutMethod: "trainer_qr_normal",
          checkoutTrainerEmployeeId: relationship.trainerEmployeeId,
          checkoutTrainerName: trainerDisplayName(relationship.trainer),
          checkoutTrainerAuthUid: effectiveTrainerAuthUid,
        };
      } else {
        const earlyLeaveMinutes = Math.max(0, Math.ceil((times.endMs - serverNowMs) / 60000));
        const approvedAtMs = Number(existing?.earlyLeaveApprovedAtMs || 0);
        const completedRequestRevision = Math.max(0, Number(existing?.earlyLeaveRequestRevision || 0)) + 1;
        update = {
          ...base,
          ...closingBreak.update,
          status: "EARLY_LEAVE_APPROVED",
          checkOutAtMs: serverNowMs,
          checkOutAt: admin.firestore.FieldValue.serverTimestamp(),
          checkoutMethod: "trainer_qr_early_leave",
          approvedByEmployeeId: relationship.trainerEmployeeId,
          approvedByAuthUid: clean(existing?.earlyLeaveDecisionByAuthUid, 200) || effectiveTrainerAuthUid,
          approvedByName: clean(existing?.earlyLeaveDecisionByName, 250) || trainerDisplayName(relationship.trainer),
          approvedAtMs: approvedAtMs || serverNowMs,
          approvedAt: existing?.earlyLeaveApprovedAt || admin.firestore.Timestamp.fromMillis(approvedAtMs || serverNowMs),
          earlyLeaveMinutes,
          earlyLeaveReason,
          earlyLeaveRequestStatus: "COMPLETED",
          earlyLeaveRequestRevision: completedRequestRevision,
          earlyLeaveCompletedAtMs: serverNowMs,
          earlyLeaveCompletedAt: admin.firestore.FieldValue.serverTimestamp(),
          qrAuditReference: clean(confirmation.qj, 100),
        };
        const eventId = `attendance_${relationship.sessionId}`;
        transaction.set(db.collection("educatorHub").doc("traineeEvents").collection("events").doc(eventId), {
          schemaVersion: 1,
          source: "trainee_attendance",
          immutableProjection: true,
          attendanceSessionId: relationship.sessionId,
          directoryId,
          stableKey: sha256(directoryId).slice(0, 40),
          orienteeId: relationship.traineeEmployeeId,
          traineeName: traineeDisplayName(relationship.entry),
          traineeEmail: currentActor.email,
          eventType: "early_leave",
          eventTypeLabel: "Early Leave",
          impactKind: "timing",
          status: "active",
          startDate: relationship.context.date,
          endDate: relationship.context.date,
          durationDays: 1,
          affectedDates: [relationship.context.date],
          originalShiftCode: clean(relationship.entry?.orienteeCode || relationship.entry?.shiftCode, 80),
          newShiftCode: "",
          shift: normalizeShift(relationship.context.targetShift),
          area: normalizeArea(relationship.context.targetArea),
          code: "",
          hours: Math.round((earlyLeaveMinutes / 60) * 100) / 100,
          earlyLeaveMinutes,
          reason: earlyLeaveReason,
          notes: "Approved through Orientee Attendance.",
          revision: 1,
          createdAtMs: serverNowMs,
          createdByUid: effectiveTrainerAuthUid,
          createdByEmployeeId: relationship.trainerEmployeeId,
          createdByName: trainerDisplayName(relationship.trainer),
          updatedAtMs: serverNowMs,
          updatedByUid: effectiveTrainerAuthUid,
          updatedByEmployeeId: relationship.trainerEmployeeId,
          updatedByName: trainerDisplayName(relationship.trainer),
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: false });
      }
      transaction.set(recordRef, update, { merge: true });
      transaction.create(auditRef(auditId), {
        schemaVersion: ATTENDANCE_SCHEMA_VERSION,
        recordType: "trainee_attendance_audit",
        attendanceSessionId: relationship.sessionId,
        action,
        revision,
        clientRequestId,
        qrAuditReference: clean(confirmation.qj, 100),
        traineeEmployeeId: relationship.traineeEmployeeId,
        traineeAuthUid: currentActor.uid,
        effectiveTrainerEmployeeId: relationship.trainerEmployeeId,
        effectiveTrainerAuthUid,
        effectiveTrainerName: trainerDisplayName(relationship.trainer),
        authorityMode: relationship.manual ? "manual" : "automatic",
        attendanceVerificationMode: action === "early_leave" ? attendanceSessionVerificationMode(existing) : "QR",
        attendanceVerificationPolicy: action === "early_leave" ? "EARLY_LEAVE" : verificationModeForAction(transactionVerificationSettings, action),
        attendanceVerificationMethod: "QR",
        authorityRevision: relationship.authorityRevision,
        ...(action === "check_in" ? {
          capturedCheckInAtMs,
          actualLateMinutes: capturedLateness.actualLateMinutes,
          latenessReviewStatus: capturedLateness.isLate ? "PENDING" : "NOT_LATE",
          lateJustification: capturedLateness.isLate ? lateJustification : "",
        } : {}),
        ...(action === "early_leave" ? {
          earlyLeaveRequestRevisionBefore: earlyLeaveApprovalRequestRevision,
          earlyLeaveRequestRevisionAfter: Math.max(0, Number(update.earlyLeaveRequestRevision || 0)),
        } : {}),
        ...(closingBreak.closed ? {
          breakId: closingBreak.closed.id,
          breakStartedAtMs: closingBreak.closed.startedAtMs,
          breakEndedAtMs: closingBreak.closed.endedAtMs,
          breakDurationMs: closingBreak.closed.durationMs,
          breakEndReason: closingBreak.closed.endReason,
        } : {}),
        changedAtMs: serverNowMs,
        changedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      return { idempotent: false, status: update.status, record: { ...(existing || {}), ...update }, verificationSettings: transactionVerificationSettings };
      });
      if (action === "early_leave" && !result.idempotent) {
        await notifyAttendance({
          eventKey: `attendance:early_leave:completed:${relationship.sessionId}:${Number(result.record?.earlyLeaveRequestRevision || 0)}`,
          recipientEmployeeId: relationship.trainerEmployeeId,
          sessionId: relationship.sessionId,
          status: "COMPLETED",
          title: "Early Leave Completed",
          body: `${traineeDisplayName(relationship.entry)} completed Early Leave.`,
        });
      }
      const resultSettings = action === "early_leave" ? await loadAttendanceVerificationSettings(currentActor) : (result.verificationSettings || await loadAttendanceVerificationSettings(currentActor));
      const resultSecret = attendanceVerificationUsesRandom(resultSettings) ? secret : null;
      return {
        ok: true,
        idempotent: result.idempotent,
        status: result.status,
        session: publicSessionWithVerification(relationship, result.record, serverNowMs, resultSettings, resultSecret),
      };
    } catch (error) {
      if (checkInAttempt) {
        await writeCheckInAttemptAudit({
          ...checkInAttempt,
          action: "check_in_attempt_failed",
          failure: error,
        });
      }
      throw error;
    }
  }

  async function handleLatenessDecision(payload, currentActor) {
    const control = await assertAttendanceControlAccess(currentActor);
    const sessionId = clean(payload?.sessionId, 100);
    const dateKey = clean(payload?.dateKey, 20);
    const decision = clean(payload?.decision, 30).toLowerCase();
    const expectedRevision = Math.max(0, Number(payload?.expectedRevision || 0));
    const clientRequestId = clean(payload?.clientRequestId, 200);
    if (!sessionId || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) throw new HttpsError("invalid-argument", "Attendance session identity is required.");
    if (!['accept', 'reject'].includes(decision)) throw new HttpsError("invalid-argument", "Choose Accept Lateness or Reject Lateness.");
    if (!clientRequestId) throw new HttpsError("invalid-argument", "Lateness review request ID is required.");

    const recordRef = attendanceRef(sessionId);
    const auditId = attendanceAuditId(sessionId, `lateness_${decision}`, clientRequestId, currentActor.uid);
    const reviewedAtMs = now();
    const result = await db.runTransaction(async (transaction) => {
      const recordSnapshot = await transaction.get(recordRef);
      if (!recordSnapshot.exists) throw new HttpsError("not-found", "Attendance record was not found.");
      const existing = recordSnapshot.data() || {};
      if (clean(existing.date, 20) !== dateKey) throw new HttpsError("aborted", "Attendance changed. Refresh before reviewing lateness.");
      if (clean(existing.lastLatenessDecisionClientRequestId, 200) === clientRequestId) {
        return { idempotent: true, record: existing };
      }
      const currentRevision = Math.max(0, Number(existing.revision || 0));
      if (currentRevision !== expectedRevision) throw new HttpsError("aborted", "Attendance changed. Refresh before reviewing lateness.");
      const scheduledStartMs = Number(existing.scheduledStartMs || 0);
      const currentLateness = latenessState(existing, scheduledStartMs);
      if (currentLateness.actualLateMinutes <= 0) throw new HttpsError("failed-precondition", "This attendance record is not late.");
      const nextStatus = decision === "accept" ? "ACCEPTED" : "REJECTED";
      if (currentLateness.reviewStatus === nextStatus) return { idempotent: true, record: existing };
      const revision = currentRevision + 1;
      const countedLateMinutes = nextStatus === "REJECTED" ? currentLateness.actualLateMinutes : 0;
      const update = {
        revision,
        actualLateMinutes: currentLateness.actualLateMinutes,
        countedLateMinutes,
        latenessReviewStatus: nextStatus,
        latenessReviewedAtMs: reviewedAtMs,
        latenessReviewedAt: admin.firestore.FieldValue.serverTimestamp(),
        latenessReviewedByEmployeeId: currentActor.employeeId,
        latenessReviewedByName: currentActor.name,
        lastLatenessDecisionClientRequestId: clientRequestId,
        updatedAtMs: reviewedAtMs,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };
      transaction.set(recordRef, update, { merge: true });
      transaction.create(auditRef(auditId), {
        schemaVersion: ATTENDANCE_SCHEMA_VERSION,
        recordType: "trainee_attendance_audit",
        action: decision === "accept" ? "lateness_accepted" : "lateness_rejected",
        attendanceSessionId: sessionId,
        revisionBefore: currentRevision,
        revisionAfter: revision,
        actualLateMinutes: currentLateness.actualLateMinutes,
        countedLateMinutesBefore: currentLateness.countedLateMinutes,
        countedLateMinutesAfter: countedLateMinutes,
        latenessReviewStatusBefore: currentLateness.reviewStatus,
        latenessReviewStatusAfter: nextStatus,
        lateJustification: currentLateness.justification,
        clientRequestId,
        changedByEmployeeId: currentActor.employeeId,
        changedByAuthUid: currentActor.uid,
        changedByName: currentActor.name,
        changedAtMs: reviewedAtMs,
        changedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      return { idempotent: false, record: { ...existing, ...update } };
    });
    const record = result.record || {};
    const lateness = latenessState(record, Number(record.scheduledStartMs || 0));
    return {
      ok: true,
      idempotent: result.idempotent,
      accessReason: control.reason,
      sessionId,
      revision: Math.max(0, Number(record.revision || 0)),
      actualLateMinutes: lateness.actualLateMinutes,
      countedLateMinutes: lateness.countedLateMinutes,
      latenessReviewStatus: lateness.reviewStatus,
      lateJustification: lateness.justification,
      latenessReviewedAtMs: Number(record.latenessReviewedAtMs || 0),
      latenessReviewedByEmployeeId: clean(record.latenessReviewedByEmployeeId, 120),
      latenessReviewedByName: clean(record.latenessReviewedByName, 250),
    };
  }

  async function searchAttendanceControlOrientees(term) {
    const token = clean(term, 160).toLowerCase().replace(/\s+/g, " ").trim().split(" ")[0];
    const found = new Map();
    const add = (document) => {
      if (!document?.id) return;
      const data = document.data() || {};
      if (data.orienteeActive === false) return;
      found.set(document.id, document);
    };

    const exact = await db.collection("orienteeDirectory").doc(clean(term, 160)).get();
    if (exact.exists) add(exact);

    if (!found.size) {
      const snapshot = await db.collection("orienteeDirectory")
        .where("searchTokens", "array-contains", token)
        .limit(CONTROL_SEARCH_LIMIT)
        .get();
      snapshot.docs.forEach(add);
    }

    if (!found.size) {
      const compact = clean(term, 160).replace(/\s+/g, "");
      if (/^(?:A)?\d+$/i.test(compact)) {
        const normalized = normalizedEmployeeId(compact, canonicalEmployeeId);
        if (normalized) {
          const employeeSnapshot = await db.collection("employees")
            .where("employeeIdNormalized", "==", normalized)
            .limit(2)
            .get();
          if (employeeSnapshot.size === 1) {
            const employee = employeeSnapshot.docs[0].data() || {};
            const email = cleanEmail(employee.kfmcEmail || employee.email || employee.workEmail || employee.staffProfile?.email);
            if (email) {
              const aliasSnapshot = await db.collection("orienteeDirectory")
                .where("kfmcEmail", "==", email)
                .limit(2)
                .get();
              const activeAliasDocs = aliasSnapshot.docs.filter((document) => {
                const data = document.data() || {};
                return data.orienteeActive !== false && cleanEmail(data.kfmcEmail || data.orienteeProfile?.kfmcEmail || data.orienteeProfile?.email) === email;
              });
              if (activeAliasDocs.length === 1) add(activeAliasDocs[0]);
            }
          }
        }
      }
    }

    return Array.from(found.values());
  }

  async function handleAttendanceControlSearch(payload, currentActor) {
    const control = await assertAttendanceControlAccess(currentActor);
    const term = clean(payload?.query, 160);
    if (term.length < 2) throw new HttpsError("invalid-argument", "Enter at least 2 search characters.");

    const documents = await searchAttendanceControlOrientees(term);
    const results = documents.map((document) => {
      const data = document.data() || {};
      const profile = data.orienteeProfile || {};
      return {
        employeeId: normalizedEmployeeId(data.orienteeId || profile.orienteeId || document.id, canonicalEmployeeId),
        employeeName: clean(data.displayName || profile.displayName || profile.emailDisplayName || document.id, 250),
        department: clean(data.department || profile.department || data.workingArea || data.area || data.unit, 160),
        level: clean(data.level || profile.level, 120),
      };
    }).filter((item) => item.employeeId)
      .sort((left, right) => left.employeeName.localeCompare(right.employeeName, "en"))
      .slice(0, CONTROL_SEARCH_LIMIT);
    return { ok: true, accessReason: control.reason, results };
  }

  function rosterPeriodForDate(dateKey) {
    const value = new Date(`${clean(dateKey, 20)}T12:00:00Z`);
    if (Number.isNaN(value.getTime())) return null;
    const periodLengthDays = 42;
    const dayMs = 86400000;
    const anchor = new Date(Date.UTC(2026, 0, 11, 12, 0, 0));
    const index = Math.floor((value.getTime() - anchor.getTime()) / (periodLengthDays * dayMs));
    const periodStart = new Date(anchor.getTime() + index * periodLengthDays * dayMs);
    const year = periodStart.getUTCFullYear();
    const jan1 = new Date(Date.UTC(year, 0, 1, 12, 0, 0));
    const jan1Index = Math.floor((jan1.getTime() - anchor.getTime()) / (periodLengthDays * dayMs));
    const jan1PeriodStart = new Date(anchor.getTime() + jan1Index * periodLengthDays * dayMs);
    const firstIndexOfYear = jan1PeriodStart.getUTCFullYear() === year ? jan1Index : jan1Index + 1;
    return { year, period: index - firstIndexOfYear + 1 };
  }

  function datesInAttendanceRange(fromDate, toDate) {
    const dates = [];
    for (let cursor = fromDate; cursor && cursor <= toDate; cursor = addIsoDays(cursor, 1)) dates.push(cursor);
    return dates;
  }

  function rosterTypePriority(value) {
    const type = clean(value, 40).toLowerCase();
    if (type === "admin") return 1;
    if (type === "cc") return 2;
    if (type === "gc") return 3;
    if (type === "ambulatory") return 4;
    return 9;
  }

  async function loadTraineeRosterRows(employeeId, dates) {
    const periods = Array.from(new Map(dates.map((dateKey) => {
      const period = rosterPeriodForDate(dateKey);
      return period ? [`${period.year}|${period.period}`, period] : null;
    }).filter(Boolean)).values());
    const rosterTypes = ["admin", "cc", "gc", "ambulatory"];
    const refs = periods.flatMap((period) => rosterTypes.map((rosterType) => db.collection("employeeRosters").doc(`${rosterType}_${employeeId}_${period.year}_p${period.period}`)));
    const snapshots = refs.length ? await db.getAll(...refs) : [];
    const documents = snapshots.filter((item) => item.exists).map((item) => item.data() || {});
    const result = new Map();
    for (const dateKey of dates) {
      const candidates = documents.flatMap((document) => {
        const shift = document?.shifts?.[dateKey];
        if (!shift) return [];
        const code = normalizeScheduleCode(shift.code || shift.codeKey);
        if (!isOrienteeCode(code)) return [];
        const sourceRosterType = clean(shift.sourceRosterType || document.rosterType, 40).toLowerCase();
        const sourceShift = normalizeShift(shift.sourceShift || shift.targetShift || shift.trainerShift);
        const classified = classifyScheduleCode(code, {
          rosterType: sourceRosterType,
          sourceRosterType,
          sourceSheetName: clean(shift.sourceSheetName, 200),
          sourceShift,
        });
        const effectiveShift = classified.shift === "night" ? "night" : classified.shift === "day" ? "day" : sourceShift;
        if (!effectiveShift) return [];
        return [{
          code,
          employeeName: clean(document.employeeName, 250),
          sourceRosterType,
          rosterType: clean(shift.rosterType || sourceRosterType, 40).toLowerCase(),
          shift: effectiveShift,
          startTime: clean(shift.startTime, 5),
          endTime: clean(shift.endTime, 5),
          sourceSheetName: clean(shift.sourceSheetName, 200),
        }];
      }).sort((left, right) => rosterTypePriority(left.sourceRosterType) - rosterTypePriority(right.sourceRosterType));
      if (candidates[0]) result.set(dateKey, candidates[0]);
    }
    return result;
  }

  async function loadTraineeEventsForReport(employeeId) {
    const snapshot = await db.collection("educatorHub").doc("traineeEvents").collection("events")
      .where("orienteeId", "==", employeeId)
      .limit(TRAINEE_EVENT_REPORT_LIMIT + 1)
      .get();
    if (snapshot.size > TRAINEE_EVENT_REPORT_LIMIT) throw new HttpsError("resource-exhausted", "Orientee Event history exceeded the reviewed attendance report limit.");
    return snapshot.docs
      .map((item) => normalizeTraineeEvent(item.id, item.data() || {}))
      .filter((item) => item.status === "active");
  }

  function eventAppliesOnDate(event, dateKey) {
    if (event?.status !== "active") return false;
    if (Array.isArray(event.affectedDates) && event.affectedDates.includes(dateKey)) return true;
    return !!event.startDate && !!event.endDate && event.startDate <= dateKey && event.endDate >= dateKey;
  }

  function historicalRelationshipFromRoster({ dateKey, employeeId, employeeName, roster, traineeEvents }) {
    const baseEntry = {
      employeeId,
      employeeIdNormalized: employeeId,
      employeeName: employeeName || roster.employeeName || employeeId,
      orienteeCode: roster.code,
      shiftCode: roster.code,
      sourceRosterType: roster.sourceRosterType,
      rosterType: roster.sourceRosterType,
      sourceShift: roster.shift,
      startTime: roster.startTime,
      endTime: roster.endTime,
    };
    const baseContext = resolveTargetContext(baseEntry, dateKey, roster.shift || "day", roster.sourceRosterType);
    const matchingEvents = orderedTraineeEvents((traineeEvents || []).filter((event) => eventAppliesOnDate(event, dateKey)));
    const primaryTraineeEvent = matchingEvents[0] || null;
    const codeChangeEvent = matchingEvents.find((event) => event.impactKind === "code_change" && event.newShiftCode) || null;
    const unavailableEvent = matchingEvents.find((event) => event.impactKind === "unavailable") || null;
    const effectiveShift = codeChangeEvent?.newShift === "day" || codeChangeEvent?.newShift === "night"
      ? codeChangeEvent.newShift
      : baseContext.targetShift || roster.shift || "day";
    const entry = codeChangeEvent ? {
      ...baseEntry,
      orienteeCode: codeChangeEvent.newShiftCode,
      shiftCode: codeChangeEvent.newShiftCode,
      sourceShift: effectiveShift,
      shift: effectiveShift,
      startTime: "",
      endTime: "",
      targetArea: "",
      targetShift: "",
      targetDurationHours: 0,
    } : baseEntry;
    const context = resolveTargetContext(entry, dateKey, effectiveShift, baseContext.sourceArea || roster.sourceRosterType);
    return {
      entry,
      baseEntry,
      context,
      baseContext,
      orienteeKey: orienteeKey(baseEntry, baseContext),
      trainer: null,
      trainerEmployeeId: "",
      traineeEmployeeId: employeeId,
      status: "history",
      sessionId: sessionIdentity(baseEntry, baseContext, canonicalEmployeeId),
      authorityRevision: 0,
      traineeEvents: matchingEvents,
      primaryTraineeEvent,
      codeChangeEvent,
      unavailableEvent,
      attendanceExpected: !unavailableEvent,
      eventAttendanceOutcome: unavailableEvent?.eventType === "absence" ? "ABSENT" : unavailableEvent ? "EVENT_ADJUSTED" : "",
    };
  }

  function publicHistoryRow(id, record) {
    const scheduledStartMs = Number(record?.scheduledStartMs || 0);
    const lateness = latenessState(record, scheduledStartMs);
    const status = clean(record?.status, 50) || "NOT_CHECKED_IN";
    const eventContext = record?.eventContext && typeof record.eventContext === "object" ? record.eventContext : null;
    return {
      sessionId: clean(record?.sessionId || id, 100),
      date: clean(record?.date, 20),
      traineeEmployeeId: clean(record?.traineeEmployeeId, 120),
      traineeName: clean(record?.traineeName, 250),
      area: normalizeArea(record?.targetArea || record?.area),
      shift: normalizeShift(record?.shift),
      shiftCode: clean(record?.shiftCode, 80),
      baseShiftCode: clean(record?.baseShiftCode || record?.shiftCode, 80),
      scheduledStartMs,
      scheduledEndMs: Number(record?.scheduledEndMs || 0),
      checkInAtMs: Number(record?.checkInAtMs || 0),
      checkOutAtMs: Number(record?.checkOutAtMs || 0),
      status,
      attendanceOutcome: Number(record?.checkInAtMs || 0) > 0 ? "PRESENT" : status === "ABSENT" ? "ABSENT" : status === "EVENT_ADJUSTED" ? "EVENT_ADJUSTED" : "PENDING",
      autoCheckoutOccurred: record?.autoCheckoutOccurred === true || status === "AUTO_CHECKED_OUT",
      autoCheckoutAtMs: Number(record?.autoCheckoutAtMs || 0),
      autoCheckoutDueAtMs: Number(record?.autoCheckoutDueAtMs || 0),
      autoCheckoutReason: clean(record?.autoCheckoutReason, 80),
      breakAllowanceMs: BREAK_ALLOWANCE_MS,
      breakUsedMs: Math.min(BREAK_ALLOWANCE_MS, Number(record?.breakUsedMs || 0)),
      breaks: normalizeBreakEntries(record),
      actualLateMinutes: lateness.actualLateMinutes,
      countedLateMinutes: lateness.countedLateMinutes,
      latenessReviewStatus: lateness.reviewStatus,
      lateJustification: lateness.justification,
      earlyLeaveMinutes: Number(record?.earlyLeaveMinutes || 0),
      earlyLeaveNote: clean(record?.earlyLeaveReason, 500),
      eventContext,
      eventAdjusted: !!eventContext && ["unavailable", "code_change"].includes(clean(eventContext.impactKind, 40)),
      notes: clean(record?.lastManualCorrectionNote, 500),
    };
  }

  function publicHistoryRowFromSession(session) {
    return {
      sessionId: session.sessionId,
      date: session.date,
      traineeEmployeeId: session.traineeEmployeeId,
      traineeName: session.traineeName,
      area: session.area,
      shift: session.shift,
      shiftCode: session.shiftCode,
      baseShiftCode: session.baseShiftCode,
      scheduledStartMs: session.scheduledStartMs,
      scheduledEndMs: session.scheduledEndMs,
      checkInAtMs: session.checkInAtMs,
      checkOutAtMs: session.checkOutAtMs,
      status: session.status,
      attendanceOutcome: session.attendanceOutcome,
      autoCheckoutOccurred: session.autoCheckoutOccurred,
      autoCheckoutAtMs: session.autoCheckoutAtMs,
      autoCheckoutDueAtMs: session.autoCheckoutDueAtMs,
      autoCheckoutReason: session.autoCheckoutReason,
      breakAllowanceMs: session.breakAllowanceMs,
      breakUsedMs: session.breakUsedMs,
      breaks: session.breaks,
      actualLateMinutes: session.actualLateMinutes,
      countedLateMinutes: session.countedLateMinutes,
      latenessReviewStatus: session.latenessReviewStatus,
      lateJustification: session.lateJustification,
      earlyLeaveMinutes: session.earlyLeaveMinutes,
      earlyLeaveNote: session.earlyLeaveNote,
      eventContext: session.eventContext,
      eventAdjusted: session.eventAdjusted,
      notes: session.lastManualCorrectionNote,
    };
  }

  async function handleAttendanceTraineeReport(payload, currentActor) {
    const control = await assertAttendanceControlAccess(currentActor);
    const employeeId = normalizedEmployeeId(payload?.employeeId, canonicalEmployeeId);
    const fromDate = clean(payload?.fromDate, 20);
    const toDate = clean(payload?.toDate, 20);
    const spanDays = attendanceDateSpanDays(fromDate, toDate);
    if (!employeeId) throw new HttpsError("invalid-argument", "Select an orientee.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate) || !/^\d{4}-\d{2}-\d{2}$/.test(toDate) || !spanDays) {
      throw new HttpsError("invalid-argument", "Choose a valid report date range.");
    }
    if (spanDays > TRAINEE_HISTORY_MAX_DAYS) throw new HttpsError("invalid-argument", `Choose a report range of ${TRAINEE_HISTORY_MAX_DAYS} days or less.`);
    const dates = datesInAttendanceRange(fromDate, toDate);
    const [snapshot, rosterRows, traineeEvents, employeeSnapshot] = await Promise.all([
      db.collection("traineeAttendance")
        .where("traineeEmployeeId", "==", employeeId)
        .where("date", ">=", fromDate)
        .where("date", "<=", toDate)
        .orderBy("date", "asc")
        .limit(TRAINEE_HISTORY_LIMIT + 1)
        .get(),
      loadTraineeRosterRows(employeeId, dates),
      loadTraineeEventsForReport(employeeId),
      db.collection("employees").where("employeeIdNormalized", "==", employeeId).limit(2).get(),
    ]);
    if (snapshot.size > TRAINEE_HISTORY_LIMIT) throw new HttpsError("resource-exhausted", "Attendance history exceeded the reviewed report limit.");
    if (employeeSnapshot.size > 1) throw new HttpsError("failed-precondition", "Orientee identity is not unique.");
    const employeeData = employeeSnapshot.empty ? {} : employeeSnapshot.docs[0].data() || {};
    const employeeName = clean(employeeData.fullName || employeeData.employeeName || employeeData.name, 250);
    const records = new Map(snapshot.docs.map((document) => [document.id, document.data() || {}]));
    const used = new Set();
    const serverNowMs = now();
    const rows = [];
    for (const dateKey of dates) {
      const roster = rosterRows.get(dateKey);
      if (!roster) continue;
      const matchingEvents = traineeEvents.filter((event) => eventAppliesOnDate(event, dateKey));
      const relationship = historicalRelationshipFromRoster({ dateKey, employeeId, employeeName, roster, traineeEvents: matchingEvents });
      const record = records.get(relationship.sessionId) || null;
      if (record) used.add(relationship.sessionId);
      rows.push(publicHistoryRowFromSession(publicSession(relationship, record, serverNowMs)));
    }
    for (const document of snapshot.docs) {
      if (used.has(document.id)) continue;
      rows.push(publicHistoryRow(document.id, document.data() || {}));
    }
    rows.sort((left, right) => left.date.localeCompare(right.date) || Number(left.scheduledStartMs || 0) - Number(right.scheduledStartMs || 0));
    const lateRows = rows.filter((row) => row.actualLateMinutes > 0);
    const earlyRows = rows.filter((row) => row.status === "EARLY_LEAVE_APPROVED");
    const summary = {
      scheduledShifts: rows.length,
      present: rows.filter((row) => row.attendanceOutcome === "PRESENT").length,
      absent: rows.filter((row) => row.attendanceOutcome === "ABSENT").length,
      autoCheckouts: rows.filter((row) => row.autoCheckoutOccurred).length,
      eventAdjustedShifts: rows.filter((row) => row.eventAdjusted).length,
      attendedShifts: rows.filter((row) => row.checkInAtMs > 0).length,
      lateOccurrences: lateRows.length,
      actualLateMinutes: lateRows.reduce((sum, row) => sum + row.actualLateMinutes, 0),
      acceptedLateness: lateRows.filter((row) => row.latenessReviewStatus === "ACCEPTED").length,
      rejectedLateness: lateRows.filter((row) => row.latenessReviewStatus === "REJECTED").length,
      pendingLateness: lateRows.filter((row) => row.latenessReviewStatus === "PENDING").length,
      countedLateMinutes: lateRows.reduce((sum, row) => sum + row.countedLateMinutes, 0),
      earlyLeaveOccurrences: earlyRows.length,
      earlyLeaveMinutes: earlyRows.reduce((sum, row) => sum + row.earlyLeaveMinutes, 0),
    };
    return { ok: true, accessReason: control.reason, employeeId, fromDate, toDate, spanDays, summary, rows };
  }

  const preceptorChangeRequests = () => db.collection('educatorHub').doc('preceptorChanges').collection('requests');
  function routeForChange(relationship, authority, atMs) {
    return resolveChangeRoute({ relationship, authority, nowMs: atMs, canonicalEmployeeId, rosterPool: collectTrainerPool(authority.coverageDocs, relationship.context.date) });
  }
  function changeRelationship(authority, traineeEmployeeId, sessionId) {
    const rows = authority.relationships.filter(row => row.traineeEmployeeId === traineeEmployeeId && row.sessionId === sessionId);
    return rows.length === 1 ? rows[0] : null;
  }
  async function changePrincipal(employeeId, tx) {
    try { return await resolveNotificationRecipientAuthority({ db, tx, recipientEmployeeId: employeeId, now: now() }); }
    catch (_) { throw new HttpsError('failed-precondition', 'The employee account could not be verified. Contact Education.'); }
  }
  async function assertChangeActor(currentActor, tx) {
    const principal = await changePrincipal(currentActor.employeeId, tx);
    if (currentActor.viewAsPreview || !currentActor.uid || principal.recipientAuthUid !== currentActor.uid) throw new HttpsError('permission-denied', 'Sign in with your linked employee account.');
    return principal;
  }
  async function assertChangeSupervisor(route, tx, atMs) {
    const args = { db, employeeId: route.supervisorEmployeeId, employeeName: route.supervisorName, now: new Date(atMs) };
    const access = tx ? await resolveActingSupervisorInTransaction({ ...args, transaction: tx }) : await resolveActingSupervisorEffectiveAccess(args);
    if (!access || access.phase !== 'active' || access.area !== route.area || access.assignment?.dateKey !== route.date || access.assignment?.shift !== route.shift.toUpperCase()) {
      throw new HttpsError('failed-precondition', 'A Supervisor On Duty could not be verified for the Preceptor roster. Contact Education.');
    }
  }
  function changePublic(row) {
    return { id: row.requestId, date: row.date, area: row.area, shift: row.shift, traineeName: row.traineeName || '',
      preceptorName: row.preceptorName, preceptorEmployeeId: row.preceptorEmployeeId, supervisorName: row.supervisorName,
      reason: row.reason || '', status: row.status || 'available', decisionReason: row.decisionReason || '', replacementName: row.replacementName || '' };
  }
  async function preceptorChangeProjection(relationship, authority, currentActor, atMs) {
    const route = routeForChange(relationship, authority, atMs);
    if (!route || route.traineeEmployeeId !== currentActor.employeeId) return null;
    const existing = await preceptorChangeRequests().doc(route.requestId).get();
    return existing.exists ? changePublic(existing.data()) : changePublic(route);
  }
  // Persist the request and its in-app/push notification atomically. No
  // assignment, Event or roster mutation is permitted in this trainee action.
  async function handlePreceptorChangeCreate(payload, currentActor) {
    if (currentActor.role !== 'orientee' && currentActor.effectivePersonType !== 'orientee') throw new HttpsError('permission-denied', 'Only orientees can submit a Preceptor change request.');
    const reason = String(payload?.reason ?? '').trim();
    const date = clean(payload?.dateKey, 20), sessionId = clean(payload?.sessionId, 120);
    if (!reason || reason.length > 500 || !/^[a-f0-9]{64}$/.test(sessionId)) throw new HttpsError('invalid-argument', 'Add a reason for the Preceptor change.');
    return db.runTransaction(async tx => {
      await assertChangeActor(currentActor, tx);
      const atMs = now();
      const authority = await loadAuthorityData(date, tx);
      const relationship = changeRelationship(authority, currentActor.employeeId, sessionId);
      const route = relationship && routeForChange(relationship, authority, atMs);
      if (!route) throw new HttpsError('failed-precondition', 'The current Preceptor and Supervisor duty could not be verified. Contact Education.');
      const ref = preceptorChangeRequests().doc(route.requestId);
      const prior = await tx.get(ref);
      if (prior.exists) return { ok: true, request: changePublic(prior.data()), idempotent: true };
      await assertChangeSupervisor(route, tx, atMs);
      const binding = await changePrincipal(route.supervisorEmployeeId, tx);
      const eventKey = `preceptor-change:${route.requestId}:requested`;
      const notificationRef = db.collection('notifications').doc(notificationDocumentId(eventKey));
      const oldNotification = await tx.get(notificationRef);
      if (oldNotification.exists) throw new HttpsError('aborted', 'Request status could not be verified. Refresh and try again.');
      const row = { ...route, schemaVersion: 1, status: 'pending', reason, traineeName: traineeDisplayName(relationship.entry), createdAtMs: atMs, createdByUid: currentActor.uid };
      tx.create(ref, row);
      tx.create(notificationRef, buildNotificationDocument({ admin, notificationId: notificationRef.id, eventKey, recipientEmployeeId: route.supervisorEmployeeId,
        type: 'attendance', entityType: 'preceptor_change_request', entityId: route.requestId, targetRoute: 'PreceptorChangeRequest',
        title: 'Preceptor change requested', body: `${row.traineeName} requests a Preceptor change for your ${route.area.toUpperCase()} ${route.shift} duty.`,
        data: { ...binding, relatedId: route.requestId, requestId: route.requestId, status: 'pending', shouldPush: true, delivery: { inApp: true, push: true } } }));
      return { ok: true, request: changePublic(row), idempotent: false };
    });
  }
  async function readChangeRequest(payload, currentActor, tx = null) {
    const requestId = clean(payload?.requestId, 100);
    if (!/^pcr_[a-f0-9]{40}$/.test(requestId)) throw new HttpsError('invalid-argument', 'Select a Preceptor change request.');
    await assertChangeActor(currentActor, tx);
    const ref = preceptorChangeRequests().doc(requestId);
    const snap = tx ? await tx.get(ref) : await ref.get();
    if (!snap.exists) throw new HttpsError('not-found', 'This request is no longer available.');
    const row = snap.data() || {};
    if (row.requestId !== requestId || ![row.traineeEmployeeId,row.supervisorEmployeeId].includes(currentActor.employeeId)) throw new HttpsError('permission-denied', 'This request is not assigned to your account.');
    return { ref, row };
  }
  async function verifyPendingChange(payload, currentActor, tx = null) {
    const { ref, row } = await readChangeRequest(payload, currentActor, tx);
    if (row.supervisorEmployeeId !== currentActor.employeeId) throw new HttpsError('permission-denied', 'Only the assigned Supervisor On Duty can respond.');
    if (row.status !== 'pending') return { ref, row, closed: true };
    const atMs = now();
    const authority = await loadAuthorityData(row.date, tx);
    const relationship = changeRelationship(authority, row.traineeEmployeeId, row.sessionId);
    const route = relationship && routeForChange(relationship, authority, atMs);
    if (!route || route.requestId !== row.requestId) return { ref, row, closed: true, stale: true };
    await assertChangeSupervisor(route, tx, atMs);
    return { ref, row, route, relationship, authority, atMs, closed: false };
  }
  async function handlePreceptorChangeDetails(payload, currentActor) {
    const { row } = await readChangeRequest(payload, currentActor);
    if (row.status !== 'pending') return { request: changePublic(row), canDecide: false, candidates: [] };
    if (row.supervisorEmployeeId !== currentActor.employeeId) {
      const authority = await loadAuthorityData(row.date);
      const relationship = changeRelationship(authority, row.traineeEmployeeId, row.sessionId);
      const route = relationship && routeForChange(relationship, authority, now());
      return { request: changePublic({ ...row, status: route?.requestId === row.requestId ? 'pending' : 'changed' }), canDecide: false, candidates: [] };
    }
    const verified = await verifyPendingChange(payload, currentActor);
    if (verified.closed) return { request: changePublic({ ...row, status: verified.stale ? 'changed' : row.status }), canDecide: false, candidates: [] };
    const r = verified.relationship;
    const candidates = r.eventCoverageActive ? [] : publicEligibleTrainers(verified.authority.trainerPool, canonicalEmployeeId)
      .filter(item => item.shift === r.context.targetShift && item.employeeId !== row.traineeEmployeeId && item.employeeId !== row.preceptorEmployeeId);
    return { request: changePublic(row), canDecide: true, requiresEventAction: !!r.eventCoverageActive, candidates,
      eventId: r.eventCoverageChain?.length === 1 ? r.eventCoverageChain[0].sourceEventId : '' };
  }
  async function changeDecisionNotification(tx, row, decision, replacementName = '') {
    const binding = await changePrincipal(row.traineeEmployeeId, tx);
    const eventKey = `preceptor-change:${row.requestId}:${decision}`;
    const ref = db.collection('notifications').doc(notificationDocumentId(eventKey));
    const prior = await tx.get(ref);
    if (prior.exists) throw new HttpsError('aborted', 'Request status changed. Refresh before continuing.');
    const title = decision === 'approved' ? 'Preceptor change approved' : 'Preceptor change declined';
    const body = decision === 'approved' ? `Your new Preceptor is ${replacementName}.` : 'Your Supervisor responded to the Preceptor change request.';
    return { ref, document: buildNotificationDocument({ admin, notificationId: ref.id, eventKey, recipientEmployeeId: row.traineeEmployeeId,
      type: 'attendance', title, body, entityType: 'preceptor_change_request', entityId: row.requestId, targetRoute: 'PreceptorChangeRequest',
      data: { ...binding, relatedId: row.requestId, requestId: row.requestId, status: decision, shouldPush: true, delivery: { inApp: true, push: true } } }) };
  }
  async function handlePreceptorChangeDecision(payload, currentActor) {
    const decision = clean(payload?.decision, 20);
    if (!['approve','decline'].includes(decision)) throw new HttpsError('invalid-argument', 'Choose a response.');
    if (decision === 'decline') {
      const reason = String(payload?.reason ?? '').trim();
      if (!reason || reason.length > 500) throw new HttpsError('invalid-argument', 'Add a reason for declining.');
      return db.runTransaction(async tx => {
        const verified = await verifyPendingChange(payload, currentActor, tx);
        if (verified.closed) {
          if (verified.row.status === 'declined') return { ok: true, idempotent: true };
          throw new HttpsError('failed-precondition', 'This request is no longer active. Refresh before responding.');
        }
        const notification = await changeDecisionNotification(tx, verified.row, 'declined');
        tx.update(verified.ref, { status: 'declined', decisionReason: reason, decidedByEmployeeId: currentActor.employeeId, decidedByUid: currentActor.uid, decidedAtMs: now() });
        tx.create(notification.ref, notification.document);
        return { ok: true, idempotent: false };
      });
    }
    const verified = await verifyPendingChange(payload, currentActor);
    if (verified.closed) {
      if (verified.row.status === 'approved') return { ok: true, idempotent: true };
      throw new HttpsError('failed-precondition', 'This request is no longer active. Refresh before responding.');
    }
    const r = verified.relationship;
    if (r.eventCoverageActive) throw new HttpsError('failed-precondition', 'Active Event coverage must be changed through Events.');
    const trainer = normalizedEmployeeId(payload?.trainerEmployeeId, canonicalEmployeeId);
    if (!trainer || trainer === verified.row.preceptorEmployeeId) throw new HttpsError('invalid-argument', 'Select a different eligible Preceptor.');
    return handleAssignmentSave({ assignment: { date: verified.row.date, orienteeKey: r.orienteeKey, orienteeEmployeeId: r.traineeEmployeeId,
      targetArea: r.context.targetArea, targetShift: r.context.targetShift, trainerEmployeeId: trainer },
      expectedRevision: r.authorityRevision, clientRequestId: `change_${verified.row.requestId}` }, currentActor, verified.row.requestId);
  }

  async function handleAssignmentSave(payload, currentActor, authorizedChangeId = "") {
    const managementRole = MANAGEMENT_ASSIGNMENT_ROLES.has(currentActor.role);
    if (!authorizedChangeId && !managementRole && (currentActor.role !== "employee" || payload?.dashboardAction !== true)) {
      throw new HttpsError("permission-denied", "Preceptor assignment requires verified Dashboard authority.");
    }
    const input = payload?.assignment && typeof payload.assignment === "object" ? payload.assignment : {};
    const dateKey = clean(input.date, 20);
    const authority = await loadAuthorityData(dateKey);
    const requestedOrienteeKey = clean(input.orienteeKey, 500);
    const requestedOrienteeId = normalizedEmployeeId(input.orienteeEmployeeIdNormalized || input.orienteeEmployeeId, canonicalEmployeeId);
    const exactRows = authority.relationships.filter((item) => item.orienteeKey === requestedOrienteeKey);
    const matchingRows = requestedOrienteeKey && exactRows.length ? exactRows
      : authority.relationships.filter((item) => requestedOrienteeId && item.traineeEmployeeId === requestedOrienteeId);
    const entry = matchingRows.length === 1 ? matchingRows[0] : null;
    if (!entry || !entry.traineeEmployeeId || (requestedOrienteeId && entry.traineeEmployeeId !== requestedOrienteeId)) {
      throw new HttpsError("not-found", "The selected orientee was not uniquely verified in the authoritative duty roster.");
    }
    // Old clients retain the existing Event lock. The explicit new intent is
    // accepted only from the same existing management roles; no role expansion.
    const educatorPriority = payload?.educatorPriority === true;
    if (authorizedChangeId && educatorPriority) throw new HttpsError("permission-denied", "Event priority cannot be overridden by a Preceptor change request.");
    if (educatorPriority && !managementRole) throw new HttpsError("permission-denied", "Verified Education management authority is required.");
    const expectedCoverageRevision = payload?.expectedEventCoverageRevision;
    const expectedCoverageFingerprint = payload?.expectedEventCoverageFingerprint;
    if (educatorPriority && (!Number.isSafeInteger(expectedCoverageRevision) || expectedCoverageRevision < 0
      || expectedCoverageRevision !== Math.max(0, Number(entry.eventCoverageRevision) || 0)
      || typeof expectedCoverageFingerprint !== "string" || !/^[a-f0-9]{64}$/.test(expectedCoverageFingerprint)
      || expectedCoverageFingerprint !== entry.eventCoverageFingerprint)) {
      throw new HttpsError("aborted", "Event coverage changed. Refresh verified matches before changing the preceptor.", { reasonCode: "EVENT_COVERAGE_CHANGED" });
    }
    if (!managementRole && !authorizedChangeId) {
      const access = await resolveActingSupervisorEffectiveAccess({
        db, employeeId: currentActor.employeeId, employeeName: currentActor.name, now: new Date(now()),
      });
      if (!slotAllowed(access, {
        targetDate: dateKey,
        targetShift: normalizeShift(entry.context.targetShift).toUpperCase(),
        targetArea: normalizeArea(entry.context.targetArea),
      })) throw new HttpsError("permission-denied", "This preceptor assignment is outside the current Acting Supervisor shift.");
    }
    if (entry.selfAttendanceAllowed === true) throw new HttpsError("failed-precondition", "This independent orientee duty does not use a preceptor assignment.");
    if (entry.attendanceExpected === false) throw new HttpsError("failed-precondition", "This orientee is unavailable for this duty.");
    if (normalizeArea(input.targetArea) !== normalizeArea(entry.context.targetArea)
      || normalizeShift(input.targetShift) !== normalizeShift(entry.context.targetShift)) {
      throw new HttpsError("aborted", "The orientee duty area or shift changed. Refresh before assigning a preceptor.");
    }
    const requestedTrainerId = normalizedEmployeeId(input.trainerEmployeeIdNormalized || input.trainerEmployeeId, canonicalEmployeeId);
    if (!requestedTrainerId || requestedTrainerId === entry.traineeEmployeeId) {
      throw new HttpsError("failed-precondition", "A distinct verified preceptor identity is required.");
    }
    const selectedTrainer = eligibleTrainersForShift(authority.trainerPool, entry.context.targetShift, canonicalEmployeeId)
      .find((item) => trainerId(item, canonicalEmployeeId) === requestedTrainerId);
    if (!selectedTrainer) {
      const reasonCode = trainerEligibilityReason(authority, requestedTrainerId, entry.context.targetShift, canonicalEmployeeId);
      throw new HttpsError("failed-precondition", "The selected preceptor is not eligible for this verified duty.", { reasonCode });
    }
    const documentId = entry.assignmentDocumentId;
    if (educatorPriority && !/^[A-Za-z0-9_-]{1,180}$/.test(documentId)) {
      throw new HttpsError("failed-precondition", "Preceptor assignment identity could not be verified.");
    }
    const ref = db.collection("orienteeManualAssignments").doc(documentId);
    // Event and manual saves read the same coverage and assignment documents.
    // An Educator may explicitly supersede the currently verified Event layers,
    // but cannot silently supersede a new layer created after the picker read.
    const eventCoverageRef = db.collection(TRAINEE_EVENT_COVERAGE_COLLECTION)
      .doc(coverageDocumentId(dateKey, entry.orienteeKey));
    const clientRequestId = clean(payload?.clientRequestId, 200);
    if (!clientRequestId) throw new HttpsError("invalid-argument", "Preceptor assignment request ID is required.");
    const nowMs = now();
    const result = await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      const existing = snapshot.exists ? snapshot.data() || {} : null;
      let approvedChange = null;
      let changeNotification = null;
      if (authorizedChangeId) {
        approvedChange = await verifyPendingChange({ requestId: authorizedChangeId }, currentActor, transaction);
        if (approvedChange.closed) {
          if (approvedChange.row.status === 'approved' && existing?.lastClientRequestId === clientRequestId) return { idempotent: true, assignment: { id: ref.id, ...existing } };
          throw new HttpsError('failed-precondition', 'This request is no longer active.');
        }
        const verified = approvedChange.relationship;
        if (verified.assignmentDocumentId !== documentId || verified.traineeEmployeeId !== entry.traineeEmployeeId ||
            verified.eventCoverageActive || requestedTrainerId === approvedChange.row.preceptorEmployeeId) throw new HttpsError('aborted', 'The Preceptor assignment changed. Refresh before responding.');
        changeNotification = await changeDecisionNotification(transaction, approvedChange.row, 'approved', trainerDisplayName(selectedTrainer));
      }
      if (existing && clean(existing.lastClientRequestId, 200) === clientRequestId) return { idempotent: true, assignment: { id: ref.id, ...existing } };
      const coverageSnapshot = await transaction.get(eventCoverageRef);
      const coverageData = coverageSnapshot.exists ? coverageSnapshot.data() || {} : null;
      const coverageRevision = Math.max(0, Number(coverageData?.revision) || 0);
      const hasEventCoverage = !!coverageData && (!Array.isArray(coverageData.layers) || coverageData.layers.length > 0);
      let supersededCoverageEventIds = [];
      if (hasEventCoverage) {
        if (!educatorPriority) {
          throw new HttpsError("failed-precondition", "This trainee has active Event coverage. Change or cancel that Event before manually changing the preceptor.", { reasonCode: "EVENT_COVERAGE_ACTIVE" });
        }
        const rawIds = Array.isArray(coverageData.layers) ? coverageData.layers.map((layer) => layer?.sourceEventId) : null;
        if (!rawIds || rawIds.length > MAX_EVENT_COVERAGE_CHAIN || rawIds.some((id) => typeof id !== "string" || !/^[A-Za-z0-9_-]{1,180}$/.test(id))
          || new Set(rawIds).size !== rawIds.length || coverageData.date !== dateKey
          || coverageData.orienteeKey !== entry.orienteeKey
          || normalizedEmployeeId(coverageData.traineeEmployeeId, canonicalEmployeeId) !== entry.traineeEmployeeId) {
          throw new HttpsError("failed-precondition", "Event coverage could not be verified. Refresh before changing the preceptor.", { reasonCode: "EVENT_COVERAGE_CHANGED" });
        }
        supersededCoverageEventIds = [...rawIds].sort();
      }
      if (educatorPriority && (coverageRevision !== expectedCoverageRevision
        || coverageRevision !== Math.max(0, Number(entry.eventCoverageRevision) || 0)
        || educatorEventCoverageFingerprint(coverageData) !== expectedCoverageFingerprint)) {
        throw new HttpsError("aborted", "Event coverage changed. Refresh verified matches before changing the preceptor.", { reasonCode: "EVENT_COVERAGE_CHANGED" });
      }
      // Re-read the same duty/lock authority inside the Firestore transaction:
      // a roster import or new operational Event between picker and Save must
      // not authorize a now-ineligible trainer.
      const freshCoverageRefs = await educationRosterCoverageRefs(dateKey, transaction);
      const [freshDutySnaps, freshLockSnap, freshTraineeEventSnap] = await Promise.all([
        Promise.all(freshCoverageRefs.map(ref => transaction.get(ref))),
        transaction.get(db.collection("shiftEventOperationalLocks")
          .where("date", "==", dateKey).limit(OPERATIONAL_LOCK_LIMIT + 1)),
        transaction.get(db.collection("educatorHub").doc("traineeEvents").collection("events")
          .where("affectedDates", "array-contains", dateKey).limit(TRAINEE_EVENT_DAY_LIMIT + 1)),
      ]);
      if (freshTraineeEventSnap.size > TRAINEE_EVENT_DAY_LIMIT) {
        throw new HttpsError("resource-exhausted", "Orientee Event scope exceeded the reviewed safety bound.");
      }
      const freshEntries = resolveRelationships({
        coverageDocs: freshDutySnaps.filter((snap) => snap.exists).map((snap) => snap.data() || {}),
        manualAssignments: existing ? [{ id: ref.id, ...existing }] : [], locks: [], dateKey, canonicalEmployeeId,
        traineeEvents: freshTraineeEventSnap.docs.map((snap) => normalizeTraineeEvent(snap.id, snap.data() || {}))
          .filter((event) => event.status === "active"),
      }).filter((item) => item.orienteeKey === entry.orienteeKey && item.traineeEmployeeId === entry.traineeEmployeeId);
      const freshEntry = freshEntries.length === 1 ? freshEntries[0] : null;
      if (!freshEntry || freshEntry.selfAttendanceAllowed || freshEntry.attendanceExpected === false
        || normalizeArea(freshEntry.context.targetArea) !== normalizeArea(entry.context.targetArea)
        || normalizeShift(freshEntry.context.targetShift) !== normalizeShift(entry.context.targetShift)) {
        throw new HttpsError("aborted", "Orientee duty changed. Refresh verified matches before assigning.", { reasonCode: "DUTY_CHANGED" });
      }
      if (freshLockSnap.size > OPERATIONAL_LOCK_LIMIT) {
        throw new HttpsError("resource-exhausted", "Operational duty scope exceeded the reviewed safety bound.");
      }
      const freshPool = effectiveTrainerPool(
        freshDutySnaps.filter((snap) => snap.exists).map((snap) => snap.data() || {}),
        freshLockSnap.docs.map((snap) => snap.data() || {}), canonicalEmployeeId,
      );
      const freshTrainer = eligibleTrainersForShift(freshPool, entry.context.targetShift, canonicalEmployeeId)
        .find((member) => trainerId(member, canonicalEmployeeId) === requestedTrainerId);
      if (!freshTrainer || clean(freshTrainer.shiftCode, 80).toUpperCase() !== clean(selectedTrainer.shiftCode, 80).toUpperCase()
        || normalizeArea(freshTrainer?.rosterType || freshTrainer?.category || freshTrainer?.area)
          !== normalizeArea(selectedTrainer?.rosterType || selectedTrainer?.category || selectedTrainer?.area)) {
        throw new HttpsError("aborted", "Preceptor duty changed. Refresh verified matches before assigning.", { reasonCode: "DUTY_CHANGED" });
      }
      const hasExpectedRevision = Object.prototype.hasOwnProperty.call(payload || {}, 'expectedRevision');
      const expectedRevision = Number(hasExpectedRevision ? payload.expectedRevision : (input?.revision || 0));
      if (hasExpectedRevision && (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0)) {
        throw new HttpsError("invalid-argument", "Preceptor assignment revision is invalid. Refresh before saving.");
      }
      const currentRevision = existing ? Number(existing.revision || 1) : 0;
      if (!Number.isSafeInteger(currentRevision) || currentRevision < 0 || (existing && currentRevision < 1)
        || currentRevision >= Number.MAX_SAFE_INTEGER) {
        throw new HttpsError("failed-precondition", "Stored preceptor assignment revision could not be verified.");
      }
      if (hasExpectedRevision && currentRevision !== expectedRevision) {
        throw new HttpsError("aborted", "Preceptor assignment changed. Refresh before saving again.");
      }
      if (!hasExpectedRevision && existing && expectedRevision && currentRevision !== expectedRevision) {
        throw new HttpsError("aborted", "Preceptor assignment changed. Refresh before saving again.");
      }
      const revision = currentRevision + 1;
      const record = {
        schemaVersion: 2,
        date: dateKey,
        status: "active",
        orienteeKey: entry.orienteeKey,
        orienteeName: traineeDisplayName(entry.entry),
        orienteeCode: clean(entry.entry?.orienteeCode || entry.entry?.shiftCode, 80),
        orienteeEmployeeId: entry.traineeEmployeeId,
        orienteeEmployeeIdNormalized: entry.traineeEmployeeId,
        sourceArea: normalizeArea(entry.context.sourceArea),
        targetArea: normalizeArea(entry.context.targetArea),
        targetShift: normalizeShift(entry.context.targetShift),
        trainerEmployeeId: requestedTrainerId,
        trainerEmployeeIdNormalized: requestedTrainerId,
        trainerName: trainerDisplayName(selectedTrainer),
        trainerShiftCode: clean(selectedTrainer?.shiftCode, 80),
        trainerArea: normalizeArea(selectedTrainer?.rosterType || selectedTrainer?.category || selectedTrainer?.area),
        revision,
        ...(supersededCoverageEventIds.length ? {
          educatorPriorityVersion: 1,
          supersededCoverageEventIds,
          educatorPreviousTrainerEmployeeId: entry.trainerEmployeeId || "",
        } : {}),
        ...(approvedChange ? { preceptorChangeRequestId: approvedChange.row.requestId } : {}),
        lastClientRequestId: clientRequestId,
        assignedBy: currentActor.employeeId,
        assignedByName: currentActor.name,
        assignedAtMs: nowMs,
        assignedAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };
      transaction.set(ref, record, { merge: false });
      if (approvedChange) {
        transaction.update(approvedChange.ref, { status: 'approved', assignmentDocumentId: documentId, assignmentRevision: revision, replacementEmployeeId: requestedTrainerId,
          replacementName: trainerDisplayName(selectedTrainer), decidedByEmployeeId: currentActor.employeeId, decidedByUid: currentActor.uid, decidedAtMs: nowMs });
        transaction.create(changeNotification.ref, changeNotification.document);
      }
      if (supersededCoverageEventIds.length) {
        // Notification lookup uses one point read only when an override exists.
        // No Event layer, status, or operational revision is altered.
        transaction.set(eventCoverageRef, { educatorPriorityAssignmentId: documentId }, { merge: true });
      }
      transaction.create(db.collection("orienteeManualAssignmentAudits").doc(`${documentId}_${String(revision).padStart(4, "0")}`), {
        schemaVersion: 1,
        assignmentId: documentId,
        revision,
        date: dateKey,
        orienteeEmployeeId: entry.traineeEmployeeId,
        previousTrainerEmployeeId: normalizedEmployeeId(educatorPriority ? entry.trainerEmployeeId
          : existing?.trainerEmployeeIdNormalized || existing?.trainerEmployeeId, canonicalEmployeeId),
        ...(supersededCoverageEventIds.length ? { educatorPriorityVersion: 1, supersededCoverageEventIds, eventCoverageRevision: coverageRevision } : {}),
        trainerEmployeeId: requestedTrainerId,
        changedByEmployeeId: currentActor.employeeId,
        changedByAuthUid: currentActor.uid,
        changedByName: currentActor.name,
        changedAtMs: nowMs,
        changedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      const previousTrainerEmployeeId = normalizedEmployeeId(
        existing?.trainerEmployeeIdNormalized || existing?.trainerEmployeeId || entry.trainerEmployeeId,
        canonicalEmployeeId,
      );
      transaction.set(db.collection("systemSignals").doc("scheduleChanges"), {
        type: "orientee_trainer_assignment",
        swapId: `trainer_assignment_${documentId}_${revision}`,
        affectedDates: [dateKey],
        affectedEmployeeIds: [...new Set([
          entry.traineeEmployeeId, entry.trainerEmployeeId,
          previousTrainerEmployeeId, requestedTrainerId,
        ].filter(Boolean))],
        orienteeReviewCount: 1,
        updatedAtIso: new Date(nowMs).toISOString(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      return { idempotent: false, assignment: { id: ref.id, ...record } };
    });
    return { ok: true, ...result };
  }

  const traineeAttendanceHandler = async function traineeAttendanceHandler(payload = {}, context = {}) {
    const currentActor = await actor(context, payload);
    const action = clean(payload?.action, 80).toLowerCase();
    if (['preceptor_change_create','preceptor_change_details','preceptor_change_decide'].includes(action)) {
      if (!context?.auth?.uid || context.auth.uid !== currentActor.uid || currentActor.viewAsPreview) throw new HttpsError('permission-denied', 'Sign in with your linked employee account.');
      if (action === 'preceptor_change_create') return handlePreceptorChangeCreate(payload, currentActor);
      if (action === 'preceptor_change_details') return handlePreceptorChangeDetails(payload, currentActor);
      return handlePreceptorChangeDecision(payload, currentActor);
    }
    if (action === "education_effective_matches") return handleEducationEffectiveMatches(payload, currentActor, context);
    if (action === "home_coverage") return handleHomeCoverage(payload, currentActor);
    if (action === "trainer_home") return handleTrainerHome(payload, currentActor);
    if (action === "trainee_home") return handleTraineeHome(payload, currentActor);
    if (action === "self_attendance") return handleSelfAttendance(payload, currentActor);
    if (action === "break_attendance") return handleBreakAttendance(payload, currentActor);
    if (action === "early_leave_request") return handleEarlyLeaveRequest(payload, currentActor);
    if (action === "early_leave_cancel") return handleEarlyLeaveCancel(payload, currentActor);
    if (action === "early_leave_decide") return handleEarlyLeaveDecision(payload, currentActor);
    if (action === "issue_qr_bundle") return handleIssueBundle(payload, currentActor);
    if (action === "preview") return handlePreview(payload, currentActor);
    if (action === "confirm") return handleConfirm(payload, currentActor);
    if (action === "attendance_report_day") return handleAttendanceReportDay(payload, currentActor);
    if (action === "attendance_manual_correction") return handleAttendanceManualCorrection(payload, currentActor);
    if (action === "attendance_lateness_decide") return handleLatenessDecision(payload, currentActor);
    if (action === "attendance_control_search") return handleAttendanceControlSearch(payload, currentActor);
    if (action === "attendance_trainee_report") return handleAttendanceTraineeReport(payload, currentActor);
    if (action === "attendance_verification_mode_set") return handleAttendanceVerificationModeSet(payload, currentActor);
    if (action === "save_manual_assignment") return handleAssignmentSave(payload, currentActor);
    throw new HttpsError("invalid-argument", "Unsupported Orientee Attendance action.");
  };
  // Internal server integration only. Never exposed as a client action.
  traineeAttendanceHandler.loadEffectivePreceptorAuthority = loadAuthorityData;
  traineeAttendanceHandler.assertEffectivePreceptorAuthority = async (transaction, relationship) => {
    const dateKey = relationship.context.date;
    const [assignment, coverage] = await Promise.all([
      transaction.get(db.collection("orienteeManualAssignments").doc(relationship.assignmentDocumentId)),
      transaction.get(db.collection(TRAINEE_EVENT_COVERAGE_COLLECTION).doc(relationship.eventCoverageDocumentId || coverageDocumentId(dateKey, relationship.orienteeKey))),
    ]);
    assertAuthoritySnapshot(relationship, assignment, coverage);
    // Recheck the effective relationship, not only the manual assignment
    // revision. Roster imports and operational locks can change the trainer
    // without changing that document.
    const fresh = await loadAuthorityData(dateKey, transaction);
    const matching = fresh.relationships.filter(row => row.sessionId === relationship.sessionId && row.traineeEmployeeId === relationship.traineeEmployeeId);
    const current = matching.length === 1 ? matching[0] : null;
    if (!current || current.attendanceExpected === false || !current.trainerEmployeeId ||
        current.trainerEmployeeId !== relationship.trainerEmployeeId || current.authorityRevision !== relationship.authorityRevision ||
        current.eventCoverageFingerprint !== relationship.eventCoverageFingerprint || current.context.targetArea !== relationship.context.targetArea ||
        current.context.targetShift !== relationship.context.targetShift || current.assignmentDocumentId !== relationship.assignmentDocumentId) {
      throw new HttpsError('aborted', 'Your Preceptor assignment changed. Refresh before submitting.');
    }
  };
  return traineeAttendanceHandler;
}

function createTraineeAttendanceCallable({ handler, normalizeCallableInvocation }) {
  if (typeof handler !== "function" || typeof normalizeCallableInvocation !== "function") throw new Error("Orientee Attendance callable requires its handler and invocation normalizer.");
  return async function traineeAttendanceCallable(requestOrData, responseOrContext) {
    const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
    return handler(payload, context);
  };
}

module.exports = {
  ATTENDANCE_SCHEMA_VERSION,
  ATTENDANCE_VERIFICATION_CONTRACT_VERSION,
  ATTENDANCE_VERIFICATION_DEFAULT_MODE,
  ATTENDANCE_VERIFICATION_MANAGER_IDS,
  ATTENDANCE_VERIFICATION_RANDOM_PERCENTAGE,
  ATTENDANCE_VERIFICATION_SETTINGS_DOCUMENT,
  BREAK_ALLOWANCE_MINUTES,
  BREAK_ALLOWANCE_MS,
  CHECK_IN_QR_EARLY_MINUTES,
  CONTROL_ATTEMPT_LIMIT,
  CONFIRMATION_TOKEN_MS,
  LATE_CHECK_IN_CONFIRMATION_MS,
  LATE_CHECK_IN_THRESHOLD_MS,
  NORMAL_CHECKOUT_WINDOW_MINUTES,
  QR_BUNDLE_SIZE,
  QR_NAMESPACE,
  QR_TOKEN_MS,
  QR_TOKEN_OVERLAP_MS,
  assignmentDocumentId,
  attendanceDateSpanDays,
  attendanceSessionVerificationMode,
  attendanceStateAllows,
  breakState,
  closeActiveBreakFields,
  checkInLateness,
  classifyCheckInAttemptFailure,
  createTraineeAttendanceAutoCheckoutFunctions,
  createTraineeAttendanceCallable,
  createTraineeAttendanceHandler,
  dateFromDays,
  directAttendanceAllowed,
  legacyAttendanceVerificationMode,
  normalizeAttendanceVerificationPolicy,
  qrAttendanceAllowed,
  randomAttendanceVerificationMethod,
  resolveAttendanceVerificationMethod,
  verificationModeForAction,
  effectiveEarlyLeaveRequestStatus,
  isIndependentSelfAttendanceRelationship,
  normalizeAttendanceVerificationMode,
  effectiveTrainerPool,
  mergeCheckInAttemptsIntoSessions,
  normalizeCheckInAttemptErrorCode,
  resolveRelationships,
  relationshipWindowScore,
  scheduleTimes,
  signCompactQr,
  scopeDigest,
  signPayload,
  verifyCompactQr,
  verifySignedPayload,
};
