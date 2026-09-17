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
const { isEducation9DCode } = require("./shared/domain/scheduleCodes");
const viewAsConfig = require("./shared/viewAsConfig.json");

const QR_NAMESPACE = "DSTA1";
const ATTENDANCE_SCHEMA_VERSION = 1;
const QR_TOKEN_MS = 15 * 1000;
const QR_TOKEN_OVERLAP_MS = 0;
const QR_BUNDLE_SIZE = 6;
const CONFIRMATION_TOKEN_MS = 90 * 1000;
const CHECK_IN_QR_EARLY_MINUTES = 30;
// Normal checkout opens at the scheduled shift end and remains available for this bounded grace period.
const NORMAL_CHECKOUT_WINDOW_MINUTES = 30;
const TRAINER_HOME_LIMIT = 80;
const CONTROL_REPORT_LIMIT = 220;
const MANUAL_CORRECTION_PADDING_HOURS = 12;
const ATTENDANCE_CONTROL_EMPLOYEE_ID = "8994";
const MANUAL_ASSIGNMENT_LIMIT = 200;
const OPERATIONAL_LOCK_LIMIT = 320;
const MANAGEMENT_ASSIGNMENT_ROLES = new Set(["owner", "operation", "line_manager", "supervisor"]);
const ACTIONS = new Set(["check_in", "check_out", "early_leave"]);
const ATTENDANCE_VIEW_AS_READ_ACTIONS = new Set(["trainer_home", "trainee_home"]);
const FINAL_STATUSES = new Set(["CHECKED_OUT", "EARLY_LEAVE_APPROVED"]);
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

function lockShift(value) {
  const shift = normalizeShift(value);
  return shift === "day" || shift === "night" ? shift : "";
}

function effectiveTrainerPool(coverageDocs, locks, canonicalEmployeeId) {
  const pool = collectTrainerPool(coverageDocs);
  const byIdentity = new Map(pool.map((member) => [trainerId(member, canonicalEmployeeId), { ...member }]).filter(([id]) => id));
  for (const lock of locks || []) {
    if (clean(lock?.kind, 40).toLowerCase() !== "employee") continue;
    const id = normalizedEmployeeId(lock?.employeeIdNormalized || lock?.employeeId, canonicalEmployeeId);
    const current = byIdentity.get(id);
    if (!id || !current) continue; // Operational locks never synthesize trainer authority.
    const shift = lockShift(lock?.shift);
    if (shift && !trainerMatchesShift(current, shift)) continue;
    if (lock?.conflicted === true || clean(lock?.removeEventId, 180) || !clean(lock?.reservedCode, 80)) {
      byIdentity.delete(id);
      continue;
    }
    const area = normalizeArea(lock?.reservedGroup || current?.rosterType || current?.category || current?.area);
    byIdentity.set(id, {
      ...current,
      shift: shift || normalizeShift(current?.shift),
      sourceShift: shift || normalizeShift(current?.sourceShift),
      shiftCode: clean(lock.reservedCode, 80).toUpperCase(),
      rosterType: area,
      category: area,
      area,
    });
  }
  return Array.from(byIdentity.values());
}

function relationshipStatus(manual, manualTrainer, automaticTrainer) {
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

function resolveRelationships({ coverageDocs, manualAssignments, locks, dateKey, canonicalEmployeeId }) {
  const entries = collectEducationOrientees(coverageDocs, dateKey);
  const pool = effectiveTrainerPool(coverageDocs, locks, canonicalEmployeeId);
  return entries.map((entry) => {
    const selectedShift = normalizeShift(entry?.targetShift || entry?.trainerShift || entry?.sourceShift) || "day";
    const context = resolveTargetContext(entry, dateKey, selectedShift, entry?.sourceRosterType || entry?.rosterType || entry?.targetArea);
    const manual = findManualAssignment(entry, context, manualAssignments);
    const manualTrainer = findTrainerForManualAssignment(manual, pool, context.targetShift);
    const automaticTrainer = manual ? null : findUniqueTrainerMatch(pool, entry, context.targetArea, context.targetShift);
    const trainer = manualTrainer || automaticTrainer;
    const key = orienteeKey(entry, context);
    return {
      entry,
      context,
      orienteeKey: key,
      assignmentDocumentId: clean(manual?.id, 180) || assignmentDocumentId(dateKey, key),
      manual: manual || null,
      trainer: trainer || null,
      trainerEmployeeId: trainerId(trainer, canonicalEmployeeId),
      traineeEmployeeId: traineeId(entry, canonicalEmployeeId),
      status: relationshipStatus(manual, manualTrainer, automaticTrainer),
      sessionId: sessionIdentity(entry, context, canonicalEmployeeId),
      authorityRevision: manual ? Math.max(1, Number(manual.revision || 1)) : 0,
    };
  });
}

function scheduleTimes(relationship) {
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
  const times = scheduleTimes(relationship);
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

function publicSession(relationship, attendance = null, nowMs = Date.now()) {
  const times = scheduleTimes(relationship);
  const status = clean(attendance?.status, 50) || "NOT_CHECKED_IN";
  return {
    sessionId: relationship.sessionId,
    date: relationship.context.date,
    traineeEmployeeId: relationship.traineeEmployeeId,
    traineeName: traineeDisplayName(relationship.entry),
    area: normalizeArea(relationship.context.targetArea),
    shift: normalizeShift(relationship.context.targetShift),
    shiftCode: clean(relationship.entry?.orienteeCode || relationship.entry?.shiftCode, 80),
    scheduledStart: times.scheduledStart,
    scheduledEnd: times.scheduledEnd,
    scheduledStartMs: times.startMs,
    scheduledEndMs: times.endMs,
    checkInQrOpensAtMs: times.startMs - CHECK_IN_QR_EARLY_MINUTES * 60 * 1000,
    checkInQrClosesAtMs: times.endMs,
    normalCheckoutOpensAtMs: times.endMs,
    normalCheckoutClosesAtMs: times.endMs + NORMAL_CHECKOUT_WINDOW_MINUTES * 60 * 1000,
    startTime: times.startTime,
    endTime: times.endTime,
    trainerEmployeeId: relationship.trainerEmployeeId,
    trainerName: trainerDisplayName(relationship.trainer),
    authorityStatus: relationship.status,
    status,
    revision: Number(attendance?.revision || 0),
    checkInAtMs: Number(attendance?.checkInAtMs || 0),
    checkOutAtMs: Number(attendance?.checkOutAtMs || 0),
    checkInMethod: clean(attendance?.checkInMethod, 80),
    checkoutMethod: clean(attendance?.checkoutMethod, 80),
    earlyLeaveMinutes: Number(attendance?.earlyLeaveMinutes || 0),
    earlyLeaveNote: clean(attendance?.earlyLeaveReason, 500),
    earlyLeaveRequest: publicEarlyLeaveRequest(relationship, attendance, nowMs),
    lastManualCorrectionAtMs: Number(attendance?.lastManualCorrectionAtMs || 0),
    lastManualCorrectionByEmployeeId: clean(attendance?.lastManualCorrectionByEmployeeId, 120),
    lastManualCorrectionByName: clean(attendance?.lastManualCorrectionByName, 250),
    lastManualCorrectionNote: clean(attendance?.lastManualCorrectionNote, 500),
  };
}

function scopeDigest(relationships) {
  return sha256((relationships || []).map((item) => item.sessionId).sort().join("|"));
}

function tokenIdentity(secret, value) {
  return crypto.createHmac("sha256", secret).update(clean(value, 300), "utf8").digest("base64url");
}

function attendanceStateAllows(action, attendance, relationship, nowMs, HttpsError) {
  const status = clean(attendance?.status, 50) || "NOT_CHECKED_IN";
  const times = scheduleTimes(relationship);
  const checkInOpensAtMs = times.startMs - CHECK_IN_QR_EARLY_MINUTES * 60 * 1000;
  const checkoutClosesAtMs = times.endMs + NORMAL_CHECKOUT_WINDOW_MINUTES * 60 * 1000;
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
    if (nowMs < times.endMs) throw new HttpsError("failed-precondition", "Normal check-out opens when the shift ends. Leaving early requires trainer approval.");
    if (nowMs > checkoutClosesAtMs) throw new HttpsError("failed-precondition", "The normal check-out window has closed. Contact Education for an attendance correction.");
    return;
  }
  if (action === "early_leave") {
    if (status === "EARLY_LEAVE_APPROVED" || status === "CHECKED_OUT") return "idempotent";
    if (status !== "CHECKED_IN") throw new HttpsError("failed-precondition", "Check in before completing Early Leave.");
    if (nowMs < times.startMs) throw new HttpsError("failed-precondition", "Early Leave is available only after the shift starts.");
    if (nowMs >= times.endMs) throw new HttpsError("failed-precondition", "The shift has ended. Use normal check-out while its window is open.");
    return;
  }
  throw new HttpsError("invalid-argument", "Unsupported attendance action.");
}

function attendancePreview(action, relationship, attendance, nowMs) {
  const session = publicSession(relationship, attendance, nowMs);
  const times = scheduleTimes(relationship);
  return {
    ...session,
    action,
    serverNow: new Date(nowMs).toISOString(),
    serverNowMs: nowMs,
    earlyLeaveMinutes: action === "early_leave" ? Math.max(0, Math.ceil((times.endMs - nowMs) / 60000)) : 0,
  };
}

function createTraineeAttendanceHandler({ admin, db, HttpsError, resolveAuthenticatedEmployee, normalizeRole, canonicalEmployeeId, evaluateEmployeeAccess, todayIsoRiyadh, createNotificationOnce = null, now = () => Date.now() }) {
  if (!admin || !db || typeof HttpsError !== "function" || typeof resolveAuthenticatedEmployee !== "function") {
    throw new Error("Trainee Attendance requires Firebase Admin, Firestore, authentication, and HttpsError dependencies.");
  }

  const attendanceRef = (sessionId) => db.collection("traineeAttendance").doc(sessionId);
  const auditRef = (id) => db.collection("traineeAttendanceAudits").doc(id);
  const signingKeyRef = () => db.collection("traineeAttendanceSecrets").doc("current");
  const qrApprovalRef = (id) => db.collection("traineeAttendanceQrApprovals").doc(id);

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
      console.log("Trainee Attendance notification error:", eventKey, error);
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
    if (clean(preview.mode, 40).toLowerCase() !== "employee") throw new HttpsError("permission-denied", "Trainee Attendance preview requires a selected employee.");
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

  async function loadAuthorityData(dateKey) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) throw new HttpsError("invalid-argument", "A valid attendance date is required.");
    const coverageRefs = ["cc", "gc", "ambulatory", "admin"].map((area) => db.collection("rosterDailyCoverage").doc(`${dateKey}_${area}`));
    const [coverageSnapshots, assignmentSnapshot, lockSnapshot] = await Promise.all([
      Promise.all(coverageRefs.map((ref) => ref.get())),
      db.collection("orienteeManualAssignments").where("date", "==", dateKey).limit(MANUAL_ASSIGNMENT_LIMIT + 1).get(),
      db.collection("shiftEventOperationalLocks").where("date", "==", dateKey).limit(OPERATIONAL_LOCK_LIMIT + 1).get(),
    ]);
    if (assignmentSnapshot.size > MANUAL_ASSIGNMENT_LIMIT) throw new HttpsError("resource-exhausted", "Trainer assignment scope exceeded the reviewed safety bound.");
    if (lockSnapshot.size > OPERATIONAL_LOCK_LIMIT) throw new HttpsError("resource-exhausted", "Operational duty scope exceeded the reviewed safety bound.");
    const coverageDocs = coverageSnapshots.filter((item) => item.exists).map((item) => ({ id: item.id, ...(item.data() || {}) }));
    const manualAssignments = assignmentSnapshot.docs.map((item) => ({ id: item.id, ...(item.data() || {}) })).filter((item) => clean(item.status, 40).toLowerCase() !== "inactive");
    const locks = lockSnapshot.docs.map((item) => ({ id: item.id, ...(item.data() || {}) }));
    return { coverageDocs, manualAssignments, locks, relationships: resolveRelationships({ coverageDocs, manualAssignments, locks, dateKey, canonicalEmployeeId }) };
  }

  function assertResolved(relationship) {
    if (!relationship) throw new HttpsError("not-found", "No trainee duty was found for this attendance session.");
    if (relationship.status === "TRAINER_REASSIGNMENT_REQUIRED") throw new HttpsError("failed-precondition", "Trainer reassignment is required before attendance can continue.");
    if (!relationship.trainerEmployeeId) throw new HttpsError("failed-precondition", "A current trainer could not be resolved for this duty.");
    return relationship;
  }

  function ownRelationship(authority, currentActor, sessionId = "") {
    const identities = [currentActor.employeeId, currentActor.email];
    const matches = authority.relationships.filter((item) => identityMatches(item.entry, identities, canonicalEmployeeId));
    if (!sessionId && matches.length > 1) throw new HttpsError("failed-precondition", "Multiple trainee duties match this time. Ask your trainer to refresh the attendance session.");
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

  async function assertAttendanceControlAccess(currentActor) {
    if (currentActor.role === "owner") return { reason: "owner" };
    if (currentActor.employeeId === ATTENDANCE_CONTROL_EMPLOYEE_ID) return { reason: "employee_8994" };
    const todayAuthority = await loadAuthorityData(todayIsoRiyadh());
    const pool = effectiveTrainerPool(todayAuthority.coverageDocs, todayAuthority.locks, canonicalEmployeeId);
    const onEducation9D = pool.some((member) => trainerId(member, canonicalEmployeeId) === currentActor.employeeId
      && isEducation9DCode(clean(member?.shiftCode, 80)));
    if (!onEducation9D) throw new HttpsError("permission-denied", "Attendance Control is available to the Owner, current 9D Education staff, and employee 8994 only.");
    return { reason: "education_9d" };
  }

  async function reportAttendanceMap(relationships) {
    if ((relationships || []).length > CONTROL_REPORT_LIMIT) throw new HttpsError("resource-exhausted", "Attendance report scope exceeded the reviewed safety bound.");
    const snapshots = await Promise.all((relationships || []).map((item) => attendanceRef(item.sessionId).get()));
    return new Map(snapshots.filter((item) => item.exists).map((item) => [item.id, item.data() || {}]));
  }

  async function handleAttendanceReportDay(payload, currentActor) {
    const control = await assertAttendanceControlAccess(currentActor);
    const dateKey = clean(payload?.dateKey, 20) || todayIsoRiyadh();
    const authority = await loadAuthorityData(dateKey);
    if (authority.relationships.length > CONTROL_REPORT_LIMIT) throw new HttpsError("resource-exhausted", "Attendance report scope exceeded the reviewed safety bound.");
    const records = await reportAttendanceMap(authority.relationships);
    const serverNowMs = now();
    const rows = authority.relationships
      .map((relationship) => publicSession(relationship, records.get(relationship.sessionId), serverNowMs))
      .sort((left, right) => left.startTime.localeCompare(right.startTime) || left.traineeName.localeCompare(right.traineeName, "en"));
    const summary = {
      expected: rows.length,
      checkedIn: rows.filter((row) => row.status === "CHECKED_IN").length,
      completed: rows.filter((row) => row.status === "CHECKED_OUT" || row.status === "EARLY_LEAVE_APPROVED").length,
      earlyLeave: rows.filter((row) => row.status === "EARLY_LEAVE_APPROVED").length,
      pending: rows.filter((row) => row.status === "NOT_CHECKED_IN").length,
    };
    return { dateKey, serverNowMs, accessReason: control.reason, summary, rows };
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
    if (!relationship) throw new HttpsError("not-found", "The authoritative trainee duty could not be found for this correction.");
    const times = scheduleTimes(relationship);
    const paddingMs = MANUAL_CORRECTION_PADDING_HOURS * 60 * 60 * 1000;
    if (checkInAtMs < times.startMs - paddingMs || checkInAtMs > times.endMs + paddingMs
      || (checkOutAtMs && (checkOutAtMs < times.startMs - paddingMs || checkOutAtMs > times.endMs + paddingMs))) {
      throw new HttpsError("invalid-argument", "Corrected attendance time falls outside the reviewed duty correction window.");
    }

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
      if (auditSnapshot.exists || clean(existing?.lastClientRequestId, 200) === clientRequestId) {
        return { idempotent: true, record: existing };
      }
      const currentRevision = Math.max(0, Number(existing?.revision || 0));
      if (currentRevision !== expectedRevision) throw new HttpsError("aborted", "Attendance changed. Refresh before saving the correction.");
      const existingStatus = clean(existing?.status, 50) || "NOT_CHECKED_IN";
      if ((existingStatus === "CHECKED_OUT" || existingStatus === "EARLY_LEAVE_APPROVED") && !checkOutAtMs) {
        throw new HttpsError("invalid-argument", "Check-out time is required for completed attendance.");
      }
      const preserveEarlyLeave = existingStatus === "EARLY_LEAVE_APPROVED";
      const status = preserveEarlyLeave ? "EARLY_LEAVE_APPROVED" : checkOutAtMs ? "CHECKED_OUT" : "CHECKED_IN";
      const revision = currentRevision + 1;
      const earlyLeaveMinutes = preserveEarlyLeave && checkOutAtMs ? Math.max(0, Math.ceil((times.endMs - checkOutAtMs) / 60000)) : 0;
      const before = {
        checkInAtMs: Number(existing?.checkInAtMs || 0),
        checkOutAtMs: Number(existing?.checkOutAtMs || 0),
        status: existingStatus,
      };
      const after = { checkInAtMs, checkOutAtMs, status };
      const update = {
        schemaVersion: ATTENDANCE_SCHEMA_VERSION,
        sessionId: relationship.sessionId,
        date: relationship.context.date,
        traineeEmployeeId: relationship.traineeEmployeeId,
        traineeName: traineeDisplayName(relationship.entry),
        orienteeKey: relationship.orienteeKey,
        shift: normalizeShift(relationship.context.targetShift),
        shiftCode: clean(relationship.entry?.orienteeCode || relationship.entry?.shiftCode, 80),
        targetArea: normalizeArea(relationship.context.targetArea),
        scheduledStart: times.scheduledStart,
        scheduledEnd: times.scheduledEnd,
        scheduledStartMs: times.startMs,
        scheduledEndMs: times.endMs,
        status,
        revision,
        checkInAtMs,
        checkInAt: admin.firestore.Timestamp.fromMillis(checkInAtMs),
        checkInMethod: clean(existing?.checkInMethod, 80) || "manual_correction",
        checkOutAtMs: checkOutAtMs || 0,
        checkoutMethod: checkOutAtMs ? (clean(existing?.checkoutMethod, 80) || "manual_correction") : "",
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
    const records = await attendanceMap(relationships);
    return { dateKey, serverNowMs, sessions: relationships.map((item) => publicSession(item, records.get(item.sessionId), serverNowMs)) };
  }

  async function handleTraineeHome(payload, currentActor) {
    if (currentActor.role !== "orientee" && currentActor.effectivePersonType !== "orientee") throw new HttpsError("permission-denied", "My Attendance is available to trainees only.");
    const explicitDate = clean(payload?.dateKey, 20);
    const today = todayIsoRiyadh();
    const dateKeys = explicitDate ? [explicitDate] : [today, addIsoDays(today, -1)];
    const serverNowMs = now();
    const authorities = await Promise.all(dateKeys.map((dateKey) => loadAuthorityData(dateKey)));
    const identities = [currentActor.employeeId, currentActor.email];
    const candidates = authorities.map((authority, index) => {
      const matches = authority.relationships.filter((item) => identityMatches(item.entry, identities, canonicalEmployeeId));
      if (matches.length > 1) throw new HttpsError("failed-precondition", "Multiple trainee duties match this time. Attendance cannot continue until the schedule is clarified.");
      return matches[0] ? { dateKey: dateKeys[index], relationship: matches[0] } : null;
    }).filter(Boolean);
    const selected = explicitDate ? candidates[0] : candidates.sort((left, right) => {
      return relationshipWindowScore(right.relationship, serverNowMs) - relationshipWindowScore(left.relationship, serverNowMs)
        || right.dateKey.localeCompare(left.dateKey);
    })[0];
    if (!selected) throw new HttpsError("not-found", "No trainee duty was found for My Attendance.");
    const dateKey = selected.dateKey;
    const relationship = assertResolved(selected.relationship);
    const snapshot = await attendanceRef(relationship.sessionId).get();
    return { dateKey, serverNowMs, session: publicSession(relationship, snapshot.exists ? snapshot.data() : null, serverNowMs) };
  }

  async function handleEarlyLeaveRequest(payload, currentActor) {
    if (currentActor.role !== "orientee" && currentActor.effectivePersonType !== "orientee") {
      throw new HttpsError("permission-denied", "Early Leave requests are available to trainees only.");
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
      throw new HttpsError("permission-denied", "Early Leave requests are available to trainees only.");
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
    const auditId = attendanceAuditId(sessionId, `early_leave_${decision}`, clientRequestId, currentActor.uid);
    const result = await db.runTransaction(async (transaction) => {
      const [recordSnapshot, assignmentSnapshot, auditSnapshot] = await Promise.all([
        transaction.get(recordRef),
        transaction.get(assignmentRef),
        transaction.get(auditRef(auditId)),
      ]);
      assertAuthoritySnapshot(relationship, assignmentSnapshot);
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
        ? "Your trainer approved Early Leave. Scan the trainer QR to complete."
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
    if (!assigned.length) throw new HttpsError("permission-denied", "You do not currently control a trainee attendance session.");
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
        throw new HttpsError("failed-precondition", "Approve the trainee Early Leave request before showing the QR.");
      }
      scoped = [relationship];
      eligible = [relationship];
    } else {
      const records = await attendanceMap(assigned);
      eligible = assigned.filter((item) => {
        try { return attendanceStateAllows(action, records.get(item.sessionId), item, serverNowMs, HttpsError) !== "idempotent"; } catch { return false; }
      });
      if (!eligible.length) {
        if (action === "check_in") throw new HttpsError("failed-precondition", "Check-in QR is outside the allowed duty window.");
        throw new HttpsError("failed-precondition", "Normal check-out opens when the shift ends and remains available for 30 minutes.");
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
    if (currentActor.role !== "orientee" && currentActor.effectivePersonType !== "orientee") throw new HttpsError("permission-denied", "Attendance scanning is available to trainees only.");
    const secret = await signingKey();
    const serverNowMs = now();
    const qr = verifyCompactQr(secret, payload?.qrToken, serverNowMs, HttpsError);
    const action = clean(qr.action, 40);
    if (!ACTIONS.has(action)) throw new HttpsError("permission-denied", "This attendance code has the wrong purpose.");
    const authority = await loadAuthorityData(clean(qr.dateKey, 20));
    const ownMatches = authority.relationships.filter((item) => identityMatches(item.entry, [currentActor.employeeId, currentActor.email], canonicalEmployeeId));
    const matchingTrainer = ownMatches.filter((item) => secureEqual(qrTag(secret, item.trainerEmployeeId).toString("base64url"), qr.issuerTag));
    if (matchingTrainer.length !== 1) throw new HttpsError("permission-denied", "This code was issued by a trainer who is no longer assigned to you.");
    const relationship = assertResolved(matchingTrainer[0]);
    const currentScope = action === "early_leave" ? [relationship] : trainerRelationships(authority, { employeeId: relationship.trainerEmployeeId });
    if (!secureEqual(scopeTag(currentScope).toString("base64url"), qr.scopeTag)) throw new HttpsError("permission-denied", "This attendance code is no longer current.");
    if (action === "early_leave" && !secureEqual(sessionTag(relationship.sessionId).toString("base64url"), qr.sessionTag)) throw new HttpsError("permission-denied", "This Early Leave approval belongs to another trainee.");
    const trainerAuthUid = await resolveTrainerAuthUid(relationship.trainerEmployeeId);
    if (!trainerAuthUid || !secureEqual(qrTag(secret, trainerAuthUid).toString("base64url"), qr.issuerUidTag)) throw new HttpsError("permission-denied", "Trainer authorization changed. Scan a new code from your current trainer.");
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
      nbf: validated.serverNowMs,
      exp: validated.serverNowMs + CONFIRMATION_TOKEN_MS,
    };
    return {
      confirmationToken: signPayload(validated.secret, confirmation),
      preview: attendancePreview(validated.action, validated.relationship, validated.attendance, validated.serverNowMs),
    };
  }

  function assertAuthoritySnapshot(current, snapshot) {
    const assignment = snapshot.exists ? snapshot.data() || {} : null;
    if (current.manual) {
      const id = normalizedEmployeeId(assignment?.trainerEmployeeIdNormalized || assignment?.trainerEmployeeId, canonicalEmployeeId);
      if (!assignment || clean(assignment.status, 40).toLowerCase() === "inactive" || id !== current.trainerEmployeeId || Number(assignment.revision || 1) !== current.authorityRevision) {
        throw new HttpsError("aborted", "Trainer assignment changed. Scan a new code from your current trainer.");
      }
    } else if (assignment && clean(assignment.status, 40).toLowerCase() !== "inactive") {
      throw new HttpsError("aborted", "Trainer assignment changed. Scan a new code from your current trainer.");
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

  async function resolveTrainerAuthUid(employeeId) {
    const normalized = normalizedEmployeeId(employeeId, canonicalEmployeeId);
    if (!normalized) return "";
    const byNormalized = await db.collection("employees").where("employeeIdNormalized", "==", normalized).limit(1).get();
    if (!byNormalized.empty) return clean(byNormalized.docs[0].data()?.authUid, 200);
    const byEmployeeId = await db.collection("employees").where("employeeId", "==", normalized).limit(1).get();
    return byEmployeeId.empty ? "" : clean(byEmployeeId.docs[0].data()?.authUid, 200);
  }

  async function handleConfirm(payload, currentActor) {
    if (currentActor.role !== "orientee" && currentActor.effectivePersonType !== "orientee") throw new HttpsError("permission-denied", "Attendance confirmation is available to trainees only.");
    const clientRequestId = clean(payload?.clientRequestId, 200);
    if (!clientRequestId) throw new HttpsError("invalid-argument", "Attendance confirmation request ID is required.");
    const secret = await signingKey();
    const serverNowMs = now();
    const confirmation = verifySignedPayload(secret, payload?.confirmationToken, serverNowMs, "confirm", HttpsError);
    if (!secureEqual(tokenIdentity(secret, currentActor.uid), confirmation.uh)) throw new HttpsError("permission-denied", "This attendance confirmation belongs to another account.");
    const action = clean(confirmation.a, 40);
    if (!ACTIONS.has(action)) throw new HttpsError("permission-denied", "This attendance confirmation has the wrong purpose.");
    const authority = await loadAuthorityData(clean(confirmation.d, 20));
    const relationship = ownRelationship(authority, currentActor, clean(confirmation.sid, 100));
    if (!secureEqual(tokenIdentity(secret, relationship.trainerEmployeeId), confirmation.ih)) throw new HttpsError("permission-denied", "Trainer assignment changed. Scan a new code from your current trainer.");
    const effectiveTrainerAuthUid = await resolveTrainerAuthUid(relationship.trainerEmployeeId);
    if (!effectiveTrainerAuthUid || !secureEqual(tokenIdentity(secret, effectiveTrainerAuthUid), confirmation.iuh)) throw new HttpsError("permission-denied", "Trainer authorization changed. Scan a new code from your current trainer.");
    const times = scheduleTimes(relationship);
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
    const directoryId = action === "early_leave" ? await resolveDirectoryIdentity(currentActor) : "";
    const recordRef = attendanceRef(relationship.sessionId);
    const assignmentRef = db.collection("orienteeManualAssignments").doc(relationship.assignmentDocumentId);
    const auditId = attendanceAuditId(relationship.sessionId, action, clientRequestId, currentActor.uid);
    const result = await db.runTransaction(async (transaction) => {
      const [recordSnapshot, assignmentSnapshot, auditSnapshot] = await Promise.all([
        transaction.get(recordRef),
        transaction.get(assignmentRef),
        transaction.get(auditRef(auditId)),
      ]);
      assertAuthoritySnapshot(relationship, assignmentSnapshot);
      const existing = recordSnapshot.exists ? recordSnapshot.data() || {} : null;
      if (auditSnapshot.exists || clean(existing?.lastClientRequestId, 200) === clientRequestId) {
        return { idempotent: true, status: clean(existing?.status, 50) || "NOT_CHECKED_IN", record: existing };
      }
      const lifecycle = attendanceStateAllows(action, existing, relationship, serverNowMs, HttpsError);
      if (lifecycle === "idempotent") return { idempotent: true, status: clean(existing?.status, 50), record: existing };
      if (action === "early_leave") {
        const request = publicEarlyLeaveRequest(relationship, existing, serverNowMs);
        if (!request
          || request.status !== "APPROVED_WAITING_SCAN"
          || request.revision !== earlyLeaveApprovalRequestRevision
          || clean(existing?.earlyLeaveDecisionByEmployeeId, 120) !== relationship.trainerEmployeeId
          || clean(existing?.earlyLeaveRequestReason, 500) !== earlyLeaveReason) {
          throw new HttpsError("aborted", "Early Leave approval changed. Scan the latest trainer QR.");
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
        shift: normalizeShift(relationship.context.targetShift),
        shiftCode: clean(relationship.entry?.orienteeCode || relationship.entry?.shiftCode, 80),
        targetArea: normalizeArea(relationship.context.targetArea),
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
      let update;
      if (action === "check_in") {
        update = {
          ...base,
          status: "CHECKED_IN",
          checkInAtMs: serverNowMs,
          checkInAt: admin.firestore.FieldValue.serverTimestamp(),
          checkInMethod: "trainer_qr",
          checkInTrainerEmployeeId: relationship.trainerEmployeeId,
          checkInTrainerName: trainerDisplayName(relationship.trainer),
          checkInTrainerAuthUid: effectiveTrainerAuthUid,
          createdAtMs: existing?.createdAtMs || serverNowMs,
          createdAt: existing?.createdAt || admin.firestore.FieldValue.serverTimestamp(),
        };
      } else if (action === "check_out") {
        update = {
          ...base,
          status: "CHECKED_OUT",
          checkOutAtMs: serverNowMs,
          checkOutAt: admin.firestore.FieldValue.serverTimestamp(),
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
          notes: "Approved through Trainee Attendance.",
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
        authorityRevision: relationship.authorityRevision,
        ...(action === "early_leave" ? {
          earlyLeaveRequestRevisionBefore: earlyLeaveApprovalRequestRevision,
          earlyLeaveRequestRevisionAfter: Math.max(0, Number(update.earlyLeaveRequestRevision || 0)),
        } : {}),
        changedAtMs: serverNowMs,
        changedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      return { idempotent: false, status: update.status, record: { ...(existing || {}), ...update } };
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
    return { ok: true, idempotent: result.idempotent, status: result.status, session: publicSession(relationship, result.record, serverNowMs) };
  }

  async function handleAssignmentSave(payload, currentActor) {
    if (!MANAGEMENT_ASSIGNMENT_ROLES.has(currentActor.role)) throw new HttpsError("permission-denied", "Trainer assignment requires an operational management role.");
    const input = payload?.assignment && typeof payload.assignment === "object" ? payload.assignment : {};
    const dateKey = clean(input.date, 20);
    const authority = await loadAuthorityData(dateKey);
    const entry = authority.relationships.find((item) => item.orienteeKey === clean(input.orienteeKey, 500)
      || (traineeId(item.entry, canonicalEmployeeId) && traineeId(item.entry, canonicalEmployeeId) === normalizedEmployeeId(input.orienteeEmployeeIdNormalized || input.orienteeEmployeeId, canonicalEmployeeId)));
    if (!entry) throw new HttpsError("not-found", "The selected trainee was not found in the authoritative duty roster.");
    if (normalizeArea(input.targetArea) !== normalizeArea(entry.context.targetArea)
      || normalizeShift(input.targetShift) !== normalizeShift(entry.context.targetShift)) {
      throw new HttpsError("aborted", "The trainee duty area or shift changed. Refresh before assigning a trainer.");
    }
    const requestedTrainerId = normalizedEmployeeId(input.trainerEmployeeIdNormalized || input.trainerEmployeeId, canonicalEmployeeId);
    const pool = effectiveTrainerPool(authority.coverageDocs, authority.locks, canonicalEmployeeId);
    const selectedTrainer = pool.find((item) => trainerId(item, canonicalEmployeeId) === requestedTrainerId
      && trainerMatchesShift(item, entry.context.targetShift));
    if (!selectedTrainer) throw new HttpsError("failed-precondition", "The selected trainer is not currently available in this trainee duty context.");
    const documentId = entry.assignmentDocumentId;
    const ref = db.collection("orienteeManualAssignments").doc(documentId);
    const clientRequestId = clean(payload?.clientRequestId, 200);
    if (!clientRequestId) throw new HttpsError("invalid-argument", "Trainer assignment request ID is required.");
    const nowMs = now();
    const result = await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      const existing = snapshot.exists ? snapshot.data() || {} : null;
      if (existing && clean(existing.lastClientRequestId, 200) === clientRequestId) return { idempotent: true, assignment: { id: ref.id, ...existing } };
      const expectedRevision = Math.max(0, Number(payload?.expectedRevision || input?.revision || 0));
      if (existing && expectedRevision && Number(existing.revision || 1) !== expectedRevision) throw new HttpsError("aborted", "Trainer assignment changed. Refresh before saving again.");
      const revision = Math.max(0, Number(existing?.revision || 0)) + 1;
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
        lastClientRequestId: clientRequestId,
        assignedBy: currentActor.employeeId,
        assignedByName: currentActor.name,
        assignedAtMs: nowMs,
        assignedAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };
      transaction.set(ref, record, { merge: false });
      transaction.create(db.collection("orienteeManualAssignmentAudits").doc(`${documentId}_${String(revision).padStart(4, "0")}`), {
        schemaVersion: 1,
        assignmentId: documentId,
        revision,
        date: dateKey,
        orienteeEmployeeId: entry.traineeEmployeeId,
        previousTrainerEmployeeId: normalizedEmployeeId(existing?.trainerEmployeeIdNormalized || existing?.trainerEmployeeId, canonicalEmployeeId),
        trainerEmployeeId: requestedTrainerId,
        changedByEmployeeId: currentActor.employeeId,
        changedByAuthUid: currentActor.uid,
        changedByName: currentActor.name,
        changedAtMs: nowMs,
        changedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      transaction.set(db.collection("systemSignals").doc("scheduleChanges"), {
        type: "orientee_trainer_assignment",
        swapId: `trainer_assignment_${documentId}_${revision}`,
        affectedDates: [dateKey],
        affectedEmployeeIds: [entry.traineeEmployeeId, requestedTrainerId].filter(Boolean),
        orienteeReviewCount: 1,
        updatedAtIso: new Date(nowMs).toISOString(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      return { idempotent: false, assignment: { id: ref.id, ...record } };
    });
    return { ok: true, ...result };
  }

  return async function traineeAttendanceHandler(payload = {}, context = {}) {
    const currentActor = await actor(context, payload);
    const action = clean(payload?.action, 80).toLowerCase();
    if (action === "trainer_home") return handleTrainerHome(payload, currentActor);
    if (action === "trainee_home") return handleTraineeHome(payload, currentActor);
    if (action === "early_leave_request") return handleEarlyLeaveRequest(payload, currentActor);
    if (action === "early_leave_cancel") return handleEarlyLeaveCancel(payload, currentActor);
    if (action === "early_leave_decide") return handleEarlyLeaveDecision(payload, currentActor);
    if (action === "issue_qr_bundle") return handleIssueBundle(payload, currentActor);
    if (action === "preview") return handlePreview(payload, currentActor);
    if (action === "confirm") return handleConfirm(payload, currentActor);
    if (action === "attendance_report_day") return handleAttendanceReportDay(payload, currentActor);
    if (action === "attendance_manual_correction") return handleAttendanceManualCorrection(payload, currentActor);
    if (action === "save_manual_assignment") return handleAssignmentSave(payload, currentActor);
    throw new HttpsError("invalid-argument", "Unsupported Trainee Attendance action.");
  };
}

function createTraineeAttendanceCallable({ handler, normalizeCallableInvocation }) {
  if (typeof handler !== "function" || typeof normalizeCallableInvocation !== "function") throw new Error("Trainee Attendance callable requires its handler and invocation normalizer.");
  return async function traineeAttendanceCallable(requestOrData, responseOrContext) {
    const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
    return handler(payload, context);
  };
}

module.exports = {
  ATTENDANCE_SCHEMA_VERSION,
  CHECK_IN_QR_EARLY_MINUTES,
  CONFIRMATION_TOKEN_MS,
  NORMAL_CHECKOUT_WINDOW_MINUTES,
  QR_BUNDLE_SIZE,
  QR_NAMESPACE,
  QR_TOKEN_MS,
  QR_TOKEN_OVERLAP_MS,
  assignmentDocumentId,
  attendanceStateAllows,
  createTraineeAttendanceCallable,
  createTraineeAttendanceHandler,
  dateFromDays,
  effectiveEarlyLeaveRequestStatus,
  effectiveTrainerPool,
  resolveRelationships,
  relationshipWindowScore,
  scheduleTimes,
  signCompactQr,
  scopeDigest,
  signPayload,
  verifyCompactQr,
  verifySignedPayload,
};
