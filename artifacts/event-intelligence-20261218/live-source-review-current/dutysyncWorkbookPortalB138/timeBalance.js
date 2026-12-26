"use strict";

const crypto = require("crypto");
const viewAsConfig = require("./shared/viewAsConfig.json");
const {
  classifyScheduleCode,
  normalizeScheduleCode,
} = require("./shared/domain/scheduleCodes");
const {
  ACTIVE_EVENT_STATUSES,
  eventAffectedDates,
  eventKind,
  periodLabelForDate,
} = require("./shiftEventMutation");
const { buildCanonicalNotificationFields } = require("./notificationContract");
const legacyTimeBalanceSeed = require("./timeBalanceLegacySeed.json");

const COLLECTIONS = Object.freeze({
  employees: "employees",
  accounts: "timeBalanceAccounts",
  ledger: "timeBalanceLedger",
  policy: "timeBalancePolicy",
  policyRevisions: "timeBalancePolicyRevisions",
  opportunities: "coverageOpportunities",
  claims: "coverageClaims",
  timeBack: "timeBackRequests",
  rosters: "employeeRosters",
  events: "shiftEvents",
  bookings: "bookings",
  coverage: "rosterDailyCoverage",
  onCall: "onCallDaily",
  notifications: "notifications",
  educationActivities: "educationalActivities",
  educationSessions: "educationalActivitySessions",
  educationBookings: "educationalActivityBookings",
  educationSettings: "educationTimeBalanceSettings",
  educationSessionSnapshots: "educationTimeBalanceSessionSnapshots",
  migrations: "timeBalanceMigrations",
  capacityLocks: "timeBalanceCapacityLocks",
});

const POLICY_DOC_ID = "current";
const SCHEMA_VERSION = 1;
const FIXED_RULES = Object.freeze({
  maximumCalendarDayWorkMinutes: 12 * 60,
  minimumCoverageBlockMinutes: 6 * 60,
  minimumCustomCoverageMinutes: 60,
  minimumTimeBackBlockMinutes: 6 * 60,
  allowedCoverageBlockMinutes: Object.freeze([6 * 60, 12 * 60]),
  allowedCoverageDurationModes: Object.freeze(["6h", "12h", "other"]),
  allowedCoverageTypes: Object.freeze(["shift", "cctt", "admin"]),
  allowedTimeBackBlockMinutes: Object.freeze([6 * 60, 12 * 60]),
  intervalStepMinutes: 60,
  maximumTimeBackLookaheadDays: 60,
  orienteeEligible: false,
});
const DEFAULT_POLICY = Object.freeze({
  schemaVersion: SCHEMA_VERSION,
  enabled: true,
  coverageMultiplier: 1.5,
  timeBackRequestThresholdMinutes: 12 * 60,
  educationMarginMinutes: 0,
  minimumOnDutyStaff: null,
  lineManagerManualAdjustmentsEnabled: true,
  policyRevision: 1,
});
const APPROVED_BOOKING_STATUSES = new Set(["approved", "confirmed", "accepted", "completed"]);
const BLOCKED_BOOKING_STATUSES = new Set(["pending", "rejected", "cancelled", "canceled", "withdrawn", "draft", "deleted", "confirmationsent"]);
const LEAVE_BOOKING_KEYS = new Set([
  "eidalfitr", "eidfitr", "eidaladha", "eidadha", "annualleave", "annual", "annualvacation", "vacation",
  "nationalday", "national", "saudifoundationday", "saudifoundingday", "foundationday", "foundingday",
  "professionalleave", "marriageleave", "paternityleave", "maternityleave", "maternityextendedleave",
  "studyexaminationleave", "studyleave", "examleave", "examinationleave", "educationalday",
  "businessleave", "business", "hajjleave", "hajj", "unpaidleave", "unpaid", "deputationleave", "deputation",
  "ef", "ea", "v", "nd", "fd", "pl", "ml", "ptl", "mtl", "mtel", "exl", "stl", "bl", "hl", "ul", "dl",
]);
const COVERAGE_OPEN_STATUSES = new Set(["open", "filling"]);
const COVERAGE_APPROVED_STATUSES = new Set(["approved", "confirmed", "completed"]);
const TIME_BACK_CAPACITY_STATUSES = new Set(["approved", "scheduled"]);
const COVERAGE_COMPLETABLE_STATUSES = new Set(["confirmed"]);
const TIME_BACK_COMPLETABLE_STATUSES = new Set(["scheduled"]);
const TIME_BACK_RESERVATION_STATUSES = new Set(["pending", "approved", "scheduled"]);
const MANUAL_REASON_KEYS = new Set([
  "schedule_correction",
  "meeting_education",
  "administrative_credit",
  "administrative_deduction",
  "historical_balance_correction",
  "other",
]);
const ROSTER_COVERAGE_TYPES = ["admin", "cc", "gc", "ambulatory"];
const RIYADH_OFFSET = "+03:00";


function clean(value, max = 1000) {
  return String(value == null ? "" : value).trim().slice(0, max);
}

function cleanRole(value, normalizeRole) {
  return normalizeRole ? normalizeRole(value) : clean(value, 80).toLowerCase().replace(/[\s-]+/g, "_");
}

function numberOrNull(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function clampInteger(value, min, max) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return min;
  return Math.min(Math.max(Math.round(parsed), min), max);
}

function isIsoDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(clean(value, 10));
}

function isHourTime(value) {
  return /^(?:[01]\d|2[0-3]):00$/.test(clean(value, 5));
}

function addDaysIso(iso, days) {
  if (!isIsoDate(iso)) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + Number(days || 0), 9, 0, 0)).toISOString().slice(0, 10);
}

function enumerateDates(startIso, endIso) {
  if (!isIsoDate(startIso)) return [];
  const end = isIsoDate(endIso) ? endIso : startIso;
  const rows = [];
  for (let cursor = startIso; cursor <= end; cursor = addDaysIso(cursor, 1)) rows.push(cursor);
  return rows;
}

function dateTimeMs(dateIso, timeKey) {
  if (!isIsoDate(dateIso) || !/^\d{2}:\d{2}$/.test(clean(timeKey, 5))) return 0;
  const ms = Date.parse(`${dateIso}T${timeKey}:00${RIYADH_OFFSET}`);
  return Number.isFinite(ms) ? ms : 0;
}

function intervalFromDateTimes(dateIso, startTime, endTime) {
  const startMs = dateTimeMs(dateIso, startTime);
  if (!startMs) return null;
  let endDate = dateIso;
  if (endTime <= startTime) endDate = addDaysIso(dateIso, 1);
  const endMs = dateTimeMs(endDate, endTime);
  if (!endMs || endMs <= startMs) return null;
  return { startMs, endMs, date: dateIso, endDate, startTime, endTime };
}

function intervalFromDateRange(dateIso, startTime, endDateIso, endTime) {
  const startMs = dateTimeMs(dateIso, startTime);
  const endMs = dateTimeMs(endDateIso, endTime);
  if (!startMs || !endMs || endMs <= startMs) return null;
  return { startMs, endMs, date: dateIso, endDate: endDateIso, startTime, endTime };
}

function coverageDurationMode(raw = {}, interval = null) {
  const requested = clean(raw.durationMode, 20).toLowerCase();
  if (FIXED_RULES.allowedCoverageDurationModes.includes(requested)) return requested;
  const minutes = interval ? minutesBetween(interval.startMs, interval.endMs) : Math.round(Number(raw.durationMinutes || 0));
  if (minutes === 6 * 60) return "6h";
  if (minutes === 12 * 60) return "12h";
  return "other";
}

function coverageTypeKey(raw = {}) {
  const requested = clean(raw.coverageType, 20).toLowerCase();
  return FIXED_RULES.allowedCoverageTypes.includes(requested) ? requested : "shift";
}

function coverageTypeLabel(value) {
  const key = clean(value, 20).toLowerCase();
  if (key === "cctt") return "CCTT";
  if (key === "admin") return "Admin";
  return "Shift";
}

function standardCoverageInterval(dateIso, startTime, durationMode) {
  const minutes = durationMode === "12h" ? 12 * 60 : durationMode === "6h" ? 6 * 60 : 0;
  if (!minutes || !isIsoDate(dateIso) || !isHourTime(startTime)) return null;
  const startMs = dateTimeMs(dateIso, startTime);
  if (!startMs) return null;
  const endMs = startMs + minutes * 60000;
  const startMinutes = Number(startTime.slice(0, 2)) * 60;
  const total = startMinutes + minutes;
  const endDate = addDaysIso(dateIso, Math.floor(total / (24 * 60)));
  const endMinuteOfDay = total % (24 * 60);
  const endTime = `${String(Math.floor(endMinuteOfDay / 60)).padStart(2, "0")}:00`;
  return { startMs, endMs, date: dateIso, endDate, startTime, endTime };
}

function coverageIntervalFromFields(raw = {}) {
  const date = clean(raw.date, 10);
  const startTime = clean(raw.startTime, 5);
  const mode = coverageDurationMode(raw);
  if (mode === "6h" || mode === "12h") return standardCoverageInterval(date, startTime, mode);
  const endDate = clean(raw.endDate, 10);
  const endTime = clean(raw.endTime, 5);
  if (!isIsoDate(date) || !isHourTime(startTime) || !isIsoDate(endDate) || !isHourTime(endTime)) return null;
  return intervalFromDateRange(date, startTime, endDate, endTime);
}

function coverageIntervalFitsCalendarDayCap(interval) {
  return !!interval && splitIntervalByCalendarDay(interval).every((part) => part.minutes <= FIXED_RULES.maximumCalendarDayWorkMinutes);
}

function isoFromMs(ms) {
  return new Date(ms).toISOString();
}

function minutesBetween(startMs, endMs) {
  return Math.max(0, Math.round((Number(endMs) - Number(startMs)) / 60000));
}

function overlapMinutes(aStart, aEnd, bStart, bEnd) {
  return minutesBetween(Math.max(aStart, bStart), Math.min(aEnd, bEnd));
}

function intervalsOverlap(aStart, aEnd, bStart, bEnd) {
  return Math.max(aStart, bStart) < Math.min(aEnd, bEnd);
}

function mergeIntervals(intervals) {
  const sorted = (intervals || [])
    .filter((item) => Number(item?.startMs) < Number(item?.endMs))
    .map((item) => ({ ...item, startMs: Number(item.startMs), endMs: Number(item.endMs) }))
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
  const merged = [];
  sorted.forEach((item) => {
    const last = merged[merged.length - 1];
    if (!last || item.startMs > last.endMs) {
      merged.push({ ...item });
      return;
    }
    last.endMs = Math.max(last.endMs, item.endMs);
  });
  return merged;
}

function subtractInterval(source, removal) {
  if (!intervalsOverlap(source.startMs, source.endMs, removal.startMs, removal.endMs)) return [source];
  const result = [];
  if (removal.startMs > source.startMs) result.push({ ...source, endMs: Math.min(removal.startMs, source.endMs) });
  if (removal.endMs < source.endMs) result.push({ ...source, startMs: Math.max(removal.endMs, source.startMs) });
  return result.filter((item) => item.endMs > item.startMs);
}

function subtractIntervals(sources, removals) {
  let result = [...(sources || [])];
  (removals || []).forEach((removal) => {
    result = result.flatMap((source) => subtractInterval(source, removal));
  });
  return mergeIntervals(result);
}

function calendarDateForMs(ms) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Riyadh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(ms));
  const lookup = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${lookup.year}-${lookup.month}-${lookup.day}`;
}

function splitIntervalByCalendarDay(interval) {
  const result = [];
  let cursor = Number(interval.startMs);
  const end = Number(interval.endMs);
  while (cursor < end) {
    const date = calendarDateForMs(cursor);
    const nextDay = addDaysIso(date, 1);
    const boundary = dateTimeMs(nextDay, "00:00");
    const partEnd = Math.min(end, boundary || end);
    result.push({ date, startMs: cursor, endMs: partEnd, minutes: minutesBetween(cursor, partEnd) });
    if (partEnd <= cursor) break;
    cursor = partEnd;
  }
  return result;
}

function totalWorkMinutesByCalendarDay(intervals) {
  const totals = new Map();
  mergeIntervals(intervals).forEach((interval) => {
    splitIntervalByCalendarDay(interval).forEach((part) => {
      totals.set(part.date, (totals.get(part.date) || 0) + part.minutes);
    });
  });
  return totals;
}

function stableId(...parts) {
  return crypto.createHash("sha256").update(parts.map((part) => clean(part, 1000)).join("|")).digest("hex").slice(0, 40);
}

function employeeScheduleLockId(employeeDocumentId, date) {
  return `employee__${stableId(employeeDocumentId, date)}`;
}

function intervalCalendarDates(startMs, endMs) {
  return Array.from(new Set(splitIntervalByCalendarDay({ startMs, endMs }).map((part) => part.date))).filter(isIsoDate);
}

function employeeScheduleLockRefs(db, employeeDocumentId, startMs, endMs) {
  return intervalCalendarDates(startMs, endMs).map((date) => ({
    date,
    ref: db.collection(COLLECTIONS.capacityLocks).doc(employeeScheduleLockId(employeeDocumentId, date)),
  }));
}

function timeBackCapacityLockId(date, shift) {
  return `time_back__${clean(date, 10)}__${clean(shift, 20).toLowerCase() || "unknown"}`;
}

function bumpLock(transaction, ref, snap, admin, actor, reason) {
  const raw = snap && snap.exists ? snap.data() || {} : {};
  transaction.set(ref, {
    revision: Math.max(Number(raw.revision || 0), 0) + 1,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedByEmployeeId: actor?.employeeId || "system",
    reason: clean(reason, 80),
  }, { merge: true });
}

function readMillis(value) {
  if (!value) return 0;
  if (typeof value.toMillis === "function") return Number(value.toMillis()) || 0;
  if (typeof value.seconds === "number") return Number(value.seconds) * 1000;
  if (value instanceof Date) return value.getTime();
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

function timestampIso(value) {
  const ms = readMillis(value);
  return ms ? new Date(ms).toISOString() : null;
}

function employeeIdentity(employeeDoc, canonicalEmployeeId, normalizeRole) {
  const raw = employeeDoc?.data || {};
  const rawId = clean(raw.employeeIdExact || raw.employeeId || employeeDoc?.id, 80);
  let normalized = clean(raw.employeeIdNormalized, 80);
  try {
    normalized = canonicalEmployeeId ? canonicalEmployeeId(rawId || normalized) : (normalized || rawId);
  } catch {
    normalized = normalized || rawId;
  }
  return {
    employeeDocumentId: clean(employeeDoc?.id, 200),
    employeeId: rawId,
    employeeIdNormalized: normalized,
    employeeName: clean(raw.fullName || raw.employeeName || raw.name || "Employee", 160),
    authUid: clean(raw.authUid, 200),
    role: cleanRole(raw.role, normalizeRole),
    email: clean(raw.email, 320).toLowerCase(),
    data: raw,
  };
}

function serializePolicy(raw = {}) {
  const minimumOnDutyRaw = numberOrNull(raw.minimumOnDutyStaff);
  return {
    schemaVersion: SCHEMA_VERSION,
    enabled: raw.enabled !== false,
    coverageMultiplier: Math.max(Number(raw.coverageMultiplier || DEFAULT_POLICY.coverageMultiplier), 0),
    timeBackRequestThresholdMinutes: clampInteger(raw.timeBackRequestThresholdMinutes ?? DEFAULT_POLICY.timeBackRequestThresholdMinutes, 0, 7 * 24 * 60),
    educationMarginMinutes: clampInteger(raw.educationMarginMinutes ?? DEFAULT_POLICY.educationMarginMinutes, 0, 24 * 60),
    minimumOnDutyStaff: minimumOnDutyRaw === null ? null : clampInteger(minimumOnDutyRaw, 0, 10000),
    lineManagerManualAdjustmentsEnabled: raw.lineManagerManualAdjustmentsEnabled !== false,
    policyRevision: Math.max(clampInteger(raw.policyRevision || DEFAULT_POLICY.policyRevision, 1, 1000000000), 1),
    effectiveAt: timestampIso(raw.effectiveAt),
    updatedAt: timestampIso(raw.updatedAt),
    updatedByEmployeeId: clean(raw.updatedByEmployeeId, 80),
    updatedByName: clean(raw.updatedByName, 160),
    fixedRules: { ...FIXED_RULES },
  };
}

async function loadPolicy(db) {
  const snap = await db.collection(COLLECTIONS.policy).doc(POLICY_DOC_ID).get();
  return serializePolicy(snap.exists ? snap.data() || {} : DEFAULT_POLICY);
}

function accountResponse(identity, raw = {}) {
  const postedMinutes = Math.round(Number(raw.postedMinutes || 0));
  const reservedMinutes = Math.max(Math.round(Number(raw.reservedTimeBackMinutes || 0)), 0);
  return {
    employeeDocumentId: identity.employeeDocumentId,
    employeeId: identity.employeeId,
    employeeIdNormalized: identity.employeeIdNormalized,
    employeeName: identity.employeeName,
    postedMinutes,
    reservedMinutes,
    availableMinutes: postedMinutes - reservedMinutes,
    updatedAt: timestampIso(raw.updatedAt),
  };
}

async function loadAccount(db, identity) {
  const ref = db.collection(COLLECTIONS.accounts).doc(identity.employeeDocumentId);
  const snap = await ref.get();
  return accountResponse(identity, snap.exists ? snap.data() || {} : {});
}

function ledgerResponse(id, raw = {}) {
  return {
    id,
    source: clean(raw.source, 80),
    sourceId: clean(raw.sourceId, 200),
    sourceRevision: Number(raw.sourceRevision || 0),
    minutes: Math.round(Number(raw.minutes || 0)),
    reason: clean(raw.reason, 160),
    note: clean(raw.note, 600),
    effectiveAt: timestampIso(raw.effectiveAt),
    createdAt: timestampIso(raw.createdAt),
    createdByName: clean(raw.createdByName, 160),
    reversalOf: clean(raw.reversalOf, 200),
    metadata: raw.metadata && typeof raw.metadata === "object" ? raw.metadata : {},
  };
}

async function loadRecentLedger(db, identity, limitCount = 40) {
  const snap = await db.collection(COLLECTIONS.ledger)
    .where("employeeDocumentId", "==", identity.employeeDocumentId)
    .limit(Math.min(Math.max(Number(limitCount || 40), 1), 100))
    .get();
  return snap.docs
    .map((doc) => ledgerResponse(doc.id, doc.data() || {}))
    .sort((a, b) => (Date.parse(b.createdAt || "") || 0) - (Date.parse(a.createdAt || "") || 0));
}

function normalizeNameTokens(value) {
  return clean(value, 300).normalize("NFKC").toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, " ").trim().split(/\s+/).filter(Boolean);
}

function nameTokensMatch(left, right) {
  const a = normalizeNameTokens(left);
  const b = normalizeNameTokens(right);
  if (!a.length || !b.length) return false;
  const joinedA = a.join(" ");
  const joinedB = b.join(" ");
  if (joinedA === joinedB) return true;
  if (a.every((token) => b.includes(token)) || b.every((token) => a.includes(token))) return true;
  const overlap = a.filter((token) => b.includes(token)).length;
  return overlap >= Math.min(2, a.length, b.length);
}

function onCallMatchesIdentity(onCallName, identity) {
  const candidates = Array.from(new Set([
    identity?.employeeName,
    identity?.data?.fullName,
    identity?.data?.employeeName,
    identity?.data?.fullNameKey,
  ].map((value) => clean(value, 300)).filter(Boolean)));
  return candidates.some((candidate) => nameTokensMatch(onCallName, candidate));
}

async function isOnCallForDate(db, identity, date) {
  if (!isIsoDate(date)) return false;
  const snap = await db.collection(COLLECTIONS.onCall).doc(date).get();
  if (!snap.exists) return false;
  return onCallMatchesIdentity(snap.data()?.onCallName, identity);
}

async function managementCapabilityForDate(db, identity, date, normalizeRole) {
  const role = cleanRole(identity.role, normalizeRole);
  if (role === "owner" || role === "operation") return { allowed: true, source: role };
  if (await isOnCallForDate(db, identity, date)) return { allowed: true, source: "on_call" };
  return { allowed: false, source: "" };
}

async function managementCapabilitiesForDates(db, identity, dates, normalizeRole) {
  const role = cleanRole(identity.role, normalizeRole);
  const uniqueDates = Array.from(new Set((dates || []).filter(isIsoDate)));
  const result = new Map();
  if (role === "owner" || role === "operation") {
    uniqueDates.forEach((date) => result.set(date, { allowed: true, source: role }));
    return result;
  }
  const snaps = await Promise.all(uniqueDates.map((date) => db.collection(COLLECTIONS.onCall).doc(date).get()));
  uniqueDates.forEach((date, index) => {
    const snap = snaps[index];
    result.set(date, snap?.exists && onCallMatchesIdentity(snap.data()?.onCallName, identity)
      ? { allowed: true, source: "on_call" }
      : { allowed: false, source: "" });
  });
  return result;
}

async function assertManagementForDate(functions, db, identity, date, normalizeRole) {
  const capability = await managementCapabilityForDate(db, identity, date, normalizeRole);
  if (!capability.allowed) {
    throw new functions.https.HttpsError("permission-denied", "Owner, Operation, or the assigned On-Call can perform this action for this date.");
  }
  return capability;
}

async function assertManagementForInterval(functions, db, identity, startMs, endMs, normalizeRole) {
  const dates = intervalCalendarDates(startMs, endMs);
  if (!dates.length) {
    throw new functions.https.HttpsError("invalid-argument", "Select a valid work period.");
  }
  const capabilities = [];
  for (const date of dates) {
    capabilities.push(await assertManagementForDate(functions, db, identity, date, normalizeRole));
  }
  return { dates, capabilities };
}

async function resolvePreviewIdentity({ functions, db, actorEmployee, payload, canonicalEmployeeId, normalizeRole, evaluateEmployeeAccess, todayIsoRiyadh }) {
  const realIdentity = employeeIdentity(actorEmployee, canonicalEmployeeId, normalizeRole);
  const preview = payload?.viewAsPreview && typeof payload.viewAsPreview === "object" ? payload.viewAsPreview : null;
  if (!preview) return { identity: realIdentity, isPreview: false };
  const ownerEmail = clean(viewAsConfig?.ownerEmail, 320).toLowerCase();
  if (!ownerEmail || realIdentity.email !== ownerEmail || realIdentity.role !== "owner") {
    throw new functions.https.HttpsError("permission-denied", "View As is restricted to the configured Owner account.");
  }
  if (clean(preview.mode, 30) === "role") {
    const role = cleanRole(preview.role, normalizeRole);
    return { identity: { ...realIdentity, role }, isPreview: true };
  }
  if (clean(preview.mode, 30) !== "employee") {
    throw new functions.https.HttpsError("invalid-argument", "Select a valid View As target.");
  }
  const documentId = clean(preview.employeeDocumentId, 200);
  if (!documentId) throw new functions.https.HttpsError("invalid-argument", "Select an employee to preview.");
  const snap = await db.collection(COLLECTIONS.employees).doc(documentId).get();
  if (!snap.exists) throw new functions.https.HttpsError("not-found", "Employee profile unavailable.");
  const data = snap.data() || {};
  const access = evaluateEmployeeAccess ? evaluateEmployeeAccess(data, todayIsoRiyadh()) : { allowed: true };
  if (!access.allowed) throw new functions.https.HttpsError("failed-precondition", "Employee account is not active.");
  return { identity: employeeIdentity({ id: snap.id, data }, canonicalEmployeeId, normalizeRole), isPreview: true };
}

function activeEmployee(identity, evaluateEmployeeAccess, todayIsoRiyadh) {
  if (!evaluateEmployeeAccess) return true;
  return evaluateEmployeeAccess(identity.data || {}, todayIsoRiyadh()).allowed === true;
}

function rosterPriority(value) {
  const text = clean(value, 40).toLowerCase();
  if (text === "admin") return 1;
  if (text === "cc") return 2;
  if (text === "gc") return 3;
  if (text === "ambulatory") return 4;
  return 9;
}

function rosterDocSortTime(data = {}) {
  return Math.max(readMillis(data.importedAt), readMillis(data.uploadedAt), readMillis(data.updatedAt), readMillis(data.createdAt));
}

function shiftClassification(shift = {}, rosterType = "") {
  return classifyScheduleCode(shift.code, {
    rosterType: shift.rosterType || rosterType,
    sourceRosterType: shift.sourceRosterType || rosterType,
    sourceSheetName: shift.sourceSheetName,
    sourceShift: shift.sourceShift || shift.targetShift || shift.trainerShift,
  });
}

function shiftTimes(shift = {}, rosterType = "") {
  const classified = shiftClassification(shift, rosterType);
  if (!classified.isWorking || classified.isOrientee || classified.isOutOfService || !classified.shift) return null;
  if (classified.timingPolicy === "fixed") return { classified, startTime:"07:00", endTime:classified.durationHours === 9 ? "16:00" : "19:00" };
  const startTime = clean(shift.startTime, 5) || (classified.shift === "night" ? "19:00" : classified.durationHours === 6 ? "10:00" : "07:00");
  const endTime = clean(shift.endTime, 5) || (classified.shift === "night" ? "07:00" : classified.durationHours === 6 ? "16:00" : classified.durationHours === 9 ? "16:00" : "19:00");
  return { classified, startTime, endTime };
}

function chooseRosterShiftForDate(rosterDocs, date) {
  const candidates = (rosterDocs || []).flatMap((entry) => {
    const shift = entry?.shifts && typeof entry.shifts === "object" ? entry.shifts[date] : null;
    if (!shift) return [];
    return [{
      shift,
      rosterType: shift.rosterType || entry.rosterType,
      sortTime: rosterDocSortTime(entry),
      period: Number(entry.period || 0),
      year: Number(entry.year || 0),
    }];
  }).sort((a, b) => b.sortTime - a.sortTime || b.year - a.year || b.period - a.period || rosterPriority(a.rosterType) - rosterPriority(b.rosterType));
  const working = candidates.find((candidate) => shiftClassification(candidate.shift, candidate.rosterType).isWorking);
  return working || candidates[0] || null;
}

function normalizeBookingKey(value) {
  return clean(value, 160).toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "");
}

function bookingApproved(value) {
  const key = normalizeBookingKey(value);
  if (!key || BLOCKED_BOOKING_STATUSES.has(key)) return false;
  return APPROVED_BOOKING_STATUSES.has(key) || key.includes("approved") || key.includes("confirmed");
}

function bookingSegments(raw = {}) {
  const values = Array.isArray(raw.segments) ? raw.segments : Array.isArray(raw.vacationDetails) ? raw.vacationDetails : [];
  return values.map((segment) => ({
    leaveKey: normalizeBookingKey(segment?.vacationType || segment?.type || raw.vacationType || raw.requestType),
    from: clean(segment?.from || segment?.startDate || raw.startDate || raw.from, 10).slice(0, 10),
    to: clean(segment?.to || segment?.endDate || raw.endDate || raw.to || segment?.from || segment?.startDate, 10).slice(0, 10),
    shift: clean(segment?.shift || segment?.shiftType || raw.shift, 20).toLowerCase(),
  })).filter((segment) => LEAVE_BOOKING_KEYS.has(segment.leaveKey) && isIsoDate(segment.from) && isIsoDate(segment.to));
}

function bookingLeaveOnDate(bookings, date, shift = "") {
  return (bookings || []).some((booking) => bookingApproved(booking.status) && bookingSegments(booking).some((segment) => (
    date >= segment.from && date <= segment.to && (!segment.shift || !shift || segment.shift === shift)
  )));
}

function activeEvent(event) {
  const status = clean(event?.status, 80).toLowerCase();
  return ACTIVE_EVENT_STATUSES.has(status) && clean(event?.scheduleImpactStatus || "active", 40).toLowerCase() !== "superseded";
}

function eventShift(event) {
  const value = clean(event?.shift, 20).toLowerCase();
  if (value === "day" || value === "d") return "day";
  if (value === "night" || value === "n") return "night";
  return "";
}

function eventAppliesToDate(event, date) {
  return eventAffectedDates(event).includes(date);
}

function eventWorkInterval(event, date) {
  const shift = eventShift(event);
  if (!shift) return null;
  const hours = Math.max(Number(event.hours || 0), 0) || 12;
  const startTime = clean(event.startTime, 5) || (shift === "night" ? "19:00" : "07:00");
  const startMs = dateTimeMs(date, startTime);
  if (!startMs) return null;
  return {
    startMs,
    endMs: startMs + Math.round(hours * 60) * 60000,
    date,
    shift,
    source: "event",
  };
}

async function loadEmployeeScheduleData(db, identity) {
  const rosterQueries = [];
  if (identity.employeeIdNormalized) rosterQueries.push(db.collection(COLLECTIONS.rosters).where("employeeIdNormalized", "==", identity.employeeIdNormalized).limit(80).get());
  if (identity.employeeId && identity.employeeId !== identity.employeeIdNormalized) rosterQueries.push(db.collection(COLLECTIONS.rosters).where("employeeId", "==", identity.employeeId).limit(80).get());
  const eventQueries = [];
  if (identity.employeeIdNormalized) eventQueries.push(db.collection(COLLECTIONS.events).where("employeeIdNormalized", "==", identity.employeeIdNormalized).limit(160).get());
  if (identity.employeeId && identity.employeeId !== identity.employeeIdNormalized) eventQueries.push(db.collection(COLLECTIONS.events).where("employeeId", "==", identity.employeeId).limit(160).get());
  const bookingQueries = [];
  if (identity.employeeId) bookingQueries.push(db.collection(COLLECTIONS.bookings).where("employeeId", "==", identity.employeeId).limit(160).get());
  const claimQuery = db.collection(COLLECTIONS.claims).where("employeeDocumentId", "==", identity.employeeDocumentId).limit(160).get();
  const timeBackQuery = db.collection(COLLECTIONS.timeBack).where("employeeDocumentId", "==", identity.employeeDocumentId).limit(160).get();
  const [rosterSnaps, eventSnaps, bookingSnaps, claimSnap, timeBackSnap] = await Promise.all([
    Promise.all(rosterQueries),
    Promise.all(eventQueries),
    Promise.all(bookingQueries),
    claimQuery,
    timeBackQuery,
  ]);
  const rosterById = new Map();
  rosterSnaps.flatMap((snap) => snap.docs).forEach((doc) => rosterById.set(doc.id, { id: doc.id, ...(doc.data() || {}) }));
  const eventById = new Map();
  eventSnaps.flatMap((snap) => snap.docs).forEach((doc) => eventById.set(doc.id, { id: doc.id, ...(doc.data() || {}) }));
  const bookingById = new Map();
  bookingSnaps.flatMap((snap) => snap.docs).forEach((doc) => bookingById.set(doc.id, { id: doc.id, ...(doc.data() || {}) }));
  return {
    rosters: Array.from(rosterById.values()),
    events: Array.from(eventById.values()).filter(activeEvent),
    bookings: Array.from(bookingById.values()).filter((booking) => bookingApproved(booking.status)),
    coverageClaims: claimSnap.docs.map((doc) => ({ id: doc.id, ...(doc.data() || {}) })),
    timeBackRequests: timeBackSnap.docs.map((doc) => ({ id: doc.id, ...(doc.data() || {}) })),
  };
}


function chunkValues(values, size = 30) {
  const unique = Array.from(new Set((values || []).filter(Boolean)));
  const chunks = [];
  for (let offset = 0; offset < unique.length; offset += size) chunks.push(unique.slice(offset, offset + size));
  return chunks;
}

async function queryInChunks(db, collectionName, field, values) {
  const docs = new Map();
  for (const chunk of chunkValues(values, 30)) {
    if (!chunk.length) continue;
    const snap = await db.collection(collectionName).where(field, "in", chunk).get();
    snap.docs.forEach((doc) => docs.set(doc.id, { id: doc.id, ...(doc.data() || {}) }));
  }
  return Array.from(docs.values());
}

async function loadScheduleDataForIdentities(db, identities) {
  const list = (identities || []).filter((identity) => identity?.employeeDocumentId);
  if (!list.length) return new Map();
  const normalizedIds = list.map((identity) => identity.employeeIdNormalized).filter(Boolean);
  const rawIds = list.map((identity) => identity.employeeId).filter(Boolean);
  const documentIds = list.map((identity) => identity.employeeDocumentId).filter(Boolean);
  const [rostersNormalized, rostersRaw, eventsNormalized, eventsRaw, bookingsRaw, claims, timeBack] = await Promise.all([
    queryInChunks(db, COLLECTIONS.rosters, "employeeIdNormalized", normalizedIds),
    queryInChunks(db, COLLECTIONS.rosters, "employeeId", rawIds),
    queryInChunks(db, COLLECTIONS.events, "employeeIdNormalized", normalizedIds),
    queryInChunks(db, COLLECTIONS.events, "employeeId", rawIds),
    queryInChunks(db, COLLECTIONS.bookings, "employeeId", rawIds),
    queryInChunks(db, COLLECTIONS.claims, "employeeDocumentId", documentIds),
    queryInChunks(db, COLLECTIONS.timeBack, "employeeDocumentId", documentIds),
  ]);
  const rows = new Map(list.map((identity) => [identity.employeeDocumentId, {
    rosters: new Map(), events: new Map(), bookings: new Map(), coverageClaims: [], timeBackRequests: [],
  }]));
  const byNormalized = new Map();
  const byRaw = new Map();
  list.forEach((identity) => {
    if (identity.employeeIdNormalized) byNormalized.set(clean(identity.employeeIdNormalized, 80), identity.employeeDocumentId);
    if (identity.employeeId) byRaw.set(clean(identity.employeeId, 80), identity.employeeDocumentId);
  });
  const addIdentityDoc = (collection, row, key) => {
    const documentId = byNormalized.get(clean(row.employeeIdNormalized, 80)) || byRaw.get(clean(row.employeeId, 80));
    const target = rows.get(documentId);
    if (target) target[collection].set(key, row);
  };
  [...rostersNormalized, ...rostersRaw].forEach((row) => addIdentityDoc("rosters", row, row.id));
  [...eventsNormalized, ...eventsRaw].forEach((row) => addIdentityDoc("events", row, row.id));
  bookingsRaw.forEach((row) => addIdentityDoc("bookings", row, row.id));
  claims.forEach((row) => {
    const target = rows.get(clean(row.employeeDocumentId, 200));
    if (target) target.coverageClaims.push(row);
  });
  timeBack.forEach((row) => {
    const target = rows.get(clean(row.employeeDocumentId, 200));
    if (target) target.timeBackRequests.push(row);
  });
  const result = new Map();
  rows.forEach((value, key) => result.set(key, {
    rosters: Array.from(value.rosters.values()),
    events: Array.from(value.events.values()).filter(activeEvent),
    bookings: Array.from(value.bookings.values()).filter((booking) => bookingApproved(booking.status)),
    coverageClaims: value.coverageClaims,
    timeBackRequests: value.timeBackRequests,
  }));
  return result;
}

function effectiveWorkIntervalsForDate(schedule, date, options = {}) {
  const chosen = chooseRosterShiftForDate(schedule.rosters, date);
  const intervals = [];
  let baseShift = "";
  if (chosen) {
    const times = shiftTimes(chosen.shift, chosen.rosterType);
    if (times) {
      baseShift = times.classified.shift || "";
      const interval = intervalFromDateTimes(date, times.startTime, times.endTime);
      if (interval) intervals.push({ ...interval, shift: baseShift, source: "roster", code: normalizeScheduleCode(chosen.shift.code) });
    }
  }
  const matchingEvents = schedule.events.filter((event) => eventAppliesToDate(event, date));
  const hasRemove = matchingEvents.some((event) => eventKind(event.eventType) === "remove" && (!eventShift(event) || !baseShift || eventShift(event) === baseShift));
  let working = hasRemove || bookingLeaveOnDate(schedule.bookings, date, baseShift) ? [] : intervals;
  matchingEvents.filter((event) => eventKind(event.eventType) === "add").forEach((event) => {
    const interval = eventWorkInterval(event, date);
    if (interval) working.push(interval);
  });
  schedule.timeBackRequests.filter((request) => TIME_BACK_CAPACITY_STATUSES.has(clean(request.status, 40).toLowerCase())).forEach((request) => {
    const removalStart = readMillis(request.startAt);
    const removalEnd = readMillis(request.endAt);
    if (!removalStart || !removalEnd) return;
    working = subtractIntervals(working, [{ startMs: removalStart, endMs: removalEnd }]);
  });
  schedule.coverageClaims.filter((claim) => {
    const status = clean(claim.status, 40).toLowerCase();
    return COVERAGE_APPROVED_STATUSES.has(status) || (options.includePendingCoverage && status === "pending");
  }).forEach((claim) => {
    const startMs = readMillis(claim.startAt);
    const endMs = readMillis(claim.endAt);
    if (startMs && endMs) working.push({ startMs, endMs, source: "coverage", shift: "" });
  });
  return mergeIntervals(working);
}

function effectiveWorkIntervalsForRange(schedule, startDate, endDate, options = {}) {
  return mergeIntervals(enumerateDates(startDate, endDate).flatMap((date) => effectiveWorkIntervalsForDate(schedule, date, options)));
}

function opportunityInterval(raw = {}) {
  const explicitEndDate = clean(raw.endDate, 10);
  if (explicitEndDate) return coverageIntervalFromFields(raw);
  const date = clean(raw.date, 10);
  const startTime = clean(raw.startTime, 5);
  const endTime = clean(raw.endTime, 5);
  return intervalFromDateTimes(date, startTime, endTime);
}

function opportunityResponse(id, raw = {}, eligibleWindows = []) {
  const interval = opportunityInterval(raw);
  const durationMode = coverageDurationMode(raw, interval);
  return {
    id,
    date: clean(raw.date, 10),
    endDate: clean(raw.endDate, 10) || (interval ? interval.endDate || calendarDateForMs(interval.endMs) : clean(raw.date, 10)),
    startTime: clean(raw.startTime, 5),
    endTime: clean(raw.endTime, 5),
    durationMode,
    coverageType: coverageTypeKey(raw),
    durationMinutes: interval ? minutesBetween(interval.startMs, interval.endMs) : Math.round(Number(raw.durationMinutes || 0)),
    employeesNeeded: Math.max(Math.round(Number(raw.employeesNeeded || 0)), 0),
    allowOvertime: raw.allowOvertime === true,
    allowTimeBalance: raw.allowTimeBalance === true,
    status: clean(raw.status, 40),
    requestDeadlineAt: timestampIso(raw.requestDeadlineAt),
    publishedAt: timestampIso(raw.publishedAt),
    createdAt: timestampIso(raw.createdAt),
    updatedAt: timestampIso(raw.updatedAt),
    createdByName: clean(raw.createdByName, 160),
    eligibleWindows,
    eligibilityGuidance: raw.eligibilityGuidance && typeof raw.eligibilityGuidance === "object" ? raw.eligibilityGuidance : null,
  };
}

function claimResponse(id, raw = {}) {
  return {
    id,
    opportunityId: clean(raw.opportunityId, 200),
    employeeDocumentId: clean(raw.employeeDocumentId, 200),
    employeeId: clean(raw.employeeId, 80),
    employeeIdNormalized: clean(raw.employeeIdNormalized, 80),
    employeeName: clean(raw.employeeName, 160),
    startAt: timestampIso(raw.startAt),
    endAt: timestampIso(raw.endAt),
    minutes: Math.round(Number(raw.minutes || 0)),
    settlement: clean(raw.settlement, 40),
    coverageType: coverageTypeKey(raw),
    expectedBalanceMinutes: Math.round(Number(raw.expectedBalanceMinutes || 0)),
    actualWorkedMinutes: numberOrNull(raw.actualWorkedMinutes),
    seatIndex: Number.isInteger(raw.seatIndex) ? Number(raw.seatIndex) : null,
    status: clean(raw.status, 40),
    scheduleStatus: clean(raw.scheduleStatus, 60),
    linkedEventId: clean(raw.linkedEventId, 200),
    linkedEventRevision: numberOrNull(raw.linkedEventRevision),
    scheduleConfirmationSource: clean(raw.scheduleConfirmationSource, 80),
    scheduledByEmployeeId: clean(raw.scheduledByEmployeeId, 80),
    scheduledByName: clean(raw.scheduledByName, 160),
    createdAt: timestampIso(raw.createdAt),
    decidedAt: timestampIso(raw.decidedAt),
    scheduledAt: timestampIso(raw.scheduledAt),
    completedAt: timestampIso(raw.completedAt),
    decisionReason: clean(raw.decisionReason, 300),
    requestDailyWorkBeforeMinutes: numberOrNull(raw.requestDailyWorkBeforeMinutes),
    requestDailyWorkAfterMinutes: numberOrNull(raw.requestDailyWorkAfterMinutes),
    requestNextShiftStartAt: timestampIso(raw.requestNextShiftStartAt),
    approvalDailyWorkBeforeMinutes: numberOrNull(raw.approvalDailyWorkBeforeMinutes),
    approvalDailyWorkAfterMinutes: numberOrNull(raw.approvalDailyWorkAfterMinutes),
    approvalNextShiftStartAt: timestampIso(raw.approvalNextShiftStartAt),
  };
}

function timeBackResponse(id, raw = {}) {
  return {
    id,
    employeeDocumentId: clean(raw.employeeDocumentId, 200),
    employeeId: clean(raw.employeeId, 80),
    employeeIdNormalized: clean(raw.employeeIdNormalized, 80),
    employeeName: clean(raw.employeeName, 160),
    date: clean(raw.date, 10),
    shift: clean(raw.shift, 20),
    startAt: timestampIso(raw.startAt),
    endAt: timestampIso(raw.endAt),
    minutes: Math.round(Number(raw.minutes || 0)),
    status: clean(raw.status, 40),
    scheduleStatus: clean(raw.scheduleStatus, 60),
    requestedAt: timestampIso(raw.requestedAt),
    decidedAt: timestampIso(raw.decidedAt),
    scheduledAt: timestampIso(raw.scheduledAt),
    completedAt: timestampIso(raw.completedAt),
    cancelledAt: timestampIso(raw.cancelledAt),
    decisionReason: clean(raw.decisionReason, 300),
  };
}

function seatApprovedIntervals(claims, opportunityId, seatIndex) {
  return (claims || []).filter((claim) => (
    clean(claim.opportunityId, 200) === opportunityId
    && COVERAGE_APPROVED_STATUSES.has(clean(claim.status, 40).toLowerCase())
    && Number(claim.seatIndex) === seatIndex
  )).map((claim) => ({ startMs: readMillis(claim.startAt), endMs: readMillis(claim.endAt) })).filter((interval) => interval.startMs && interval.endMs);
}

function uncoveredSeatGaps(opportunity, claims, seatIndex) {
  const interval = opportunityInterval(opportunity);
  if (!interval) return [];
  return subtractIntervals([{ startMs: interval.startMs, endMs: interval.endMs }], seatApprovedIntervals(claims, clean(opportunity.id, 200), seatIndex));
}

function isAllowedCoverageDurationMinutes(minutes) {
  return FIXED_RULES.allowedCoverageBlockMinutes.includes(Math.round(Number(minutes || 0)));
}



function gapIsClaimable(gap) {
  return minutesBetween(gap.startMs, gap.endMs) >= FIXED_RULES.minimumCoverageBlockMinutes;
}

function validResidualGaps(gaps) {
  return gaps.every((gap) => {
    const minutes = minutesBetween(gap.startMs, gap.endMs);
    return minutes === 0 || isAllowedCoverageDurationMinutes(minutes);
  });
}

function alignedToOpportunityHour(opportunityStartMs, valueMs) {
  return (valueMs - opportunityStartMs) % (FIXED_RULES.intervalStepMinutes * 60000) === 0;
}

function candidateWindowsForSeat(opportunity, claims, seatIndex, employeeWorkIntervals) {
  const root = opportunityInterval(opportunity);
  if (!root) return [];
  const existingGaps = uncoveredSeatGaps(opportunity, claims, seatIndex);
  const windows = [];
  if (coverageDurationMode(opportunity, root) === "other") {
    const fullyOpen = existingGaps.some((gap) => gap.startMs === root.startMs && gap.endMs === root.endMs);
    if (!fullyOpen) return [];
    if (employeeWorkIntervals.some((busy) => intervalsOverlap(root.startMs, root.endMs, busy.startMs, busy.endMs))) return [];
    return [{ startMs: root.startMs, endMs: root.endMs, seatIndex, minutes: minutesBetween(root.startMs, root.endMs) }];
  }
  existingGaps.forEach((gap) => {
    if (!gapIsClaimable(gap)) return;
    const firstStart = gap.startMs;
    const lastStart = gap.endMs - FIXED_RULES.minimumCoverageBlockMinutes * 60000;
    for (let startMs = firstStart; startMs <= lastStart; startMs += FIXED_RULES.intervalStepMinutes * 60000) {
      if (!alignedToOpportunityHour(root.startMs, startMs)) continue;
      for (const durationMinutes of FIXED_RULES.allowedCoverageBlockMinutes) {
        const endMs = startMs + durationMinutes * 60000;
        if (endMs > gap.endMs || !alignedToOpportunityHour(root.startMs, endMs)) continue;
        if (employeeWorkIntervals.some((busy) => intervalsOverlap(startMs, endMs, busy.startMs, busy.endMs))) continue;
        const after = subtractIntervals(existingGaps, [{ startMs, endMs }]);
        if (!validResidualGaps(after)) continue;
        windows.push({ startMs, endMs, seatIndex, minutes: durationMinutes });
      }
    }
  });
  return windows;
}

function dailyWorkCapAllows(existingWork, candidate) {
  const totals = totalWorkMinutesByCalendarDay([...existingWork, candidate]);
  return Array.from(totals.values()).every((minutes) => minutes <= FIXED_RULES.maximumCalendarDayWorkMinutes);
}

function endsBeforeNextScheduledShift(existingWork, candidate) {
  const next = (existingWork || [])
    .filter((work) => Number(work?.startMs) >= Number(candidate?.startMs))
    .sort((a, b) => Number(a.startMs) - Number(b.startMs))[0];
  return !next || Number(candidate.endMs) <= Number(next.startMs);
}

function coverageRequestContextSnapshot(schedule, startMs, endMs) {
  const candidate = { startMs, endMs };
  const dates = splitIntervalByCalendarDay(candidate).map((part) => part.date);
  if (!dates.length) return { beforeMinutes: 0, afterMinutes: 0, nextShiftStartAt: null };
  const existingWork = effectiveWorkIntervalsForRange(schedule, addDaysIso(dates[0], -1), addDaysIso(dates[dates.length - 1], 1), { includePendingCoverage: true });
  const beforeByDate = totalWorkMinutesByCalendarDay(existingWork);
  const afterByDate = totalWorkMinutesByCalendarDay([...existingWork, candidate]);
  const relevantDates = Array.from(new Set(dates));
  const beforeMinutes = relevantDates.reduce((max, date) => Math.max(max, Number(beforeByDate.get(date) || 0)), 0);
  const afterMinutes = relevantDates.reduce((max, date) => Math.max(max, Number(afterByDate.get(date) || 0)), 0);
  const nextShift = existingWork.filter((work) => Number(work.startMs) >= startMs).sort((a, b) => a.startMs - b.startMs)[0];
  return { beforeMinutes, afterMinutes, nextShiftStartAt: nextShift ? isoFromMs(nextShift.startMs) : null };
}

// With no actual clock time, variable duty/marker must not be treated as free time.
// Include neighboring dates because a variable shift may cross midnight.
function hasUnslottedOwnerDuty(schedule, startDate, endDate) {
  const first=addDaysIso(startDate,-1),last=addDaysIso(endDate,1);
  return (schedule.rosters||[]).some(roster=>Object.entries(roster.shifts||{}).some(([date,shift])=>{
    if(date<first||date>last)return false;
    const c=shiftClassification(shift,roster.rosterType);
    return c.timingPolicy==="variable"||c.timingPolicy==="marker";
  }));
}
function coverageEligibilityAnalysis({ opportunity, claims, identity, schedule }) {
  if (identity.role === "orientee") return { windows: [], guidance: { reason: "Orientees are not eligible for Open Coverage." } };
  const root = opportunityInterval(opportunity);
  if (!root || !COVERAGE_OPEN_STATUSES.has(clean(opportunity.status, 40).toLowerCase())) return { windows: [], guidance: { reason: "Coverage is not open." } };
  const dates = Array.from(new Set(splitIntervalByCalendarDay(root).map((part) => part.date)));
  if (dates.some((date) => bookingLeaveOnDate(schedule.bookings, date))) return { windows: [], guidance: { reason: "Approved leave overlaps this coverage." } };
  const firstDate = dates[0];
  const lastDate = dates[dates.length - 1];
  if (hasUnslottedOwnerDuty(schedule,firstDate,lastDate)) return {windows:[],guidance:{reason:"Roster duty timing is not confirmed."}};
  const existingWork = effectiveWorkIntervalsForRange(schedule, addDaysIso(firstDate, -1), addDaysIso(lastDate, 1), { includePendingCoverage: true });
  const byKey = new Map();
  const mode = coverageDurationMode(opportunity, root);
  const trackedDurations = mode === "other"
    ? [minutesBetween(root.startMs, root.endMs)]
    : FIXED_RULES.allowedCoverageBlockMinutes;
  const rawByDuration = new Map(trackedDurations.map((minutes) => [minutes, []]));
  for (let seatIndex = 0; seatIndex < Math.max(Number(opportunity.employeesNeeded || 0), 0); seatIndex += 1) {
    candidateWindowsForSeat(opportunity, claims, seatIndex, existingWork).forEach((window) => {
      rawByDuration.get(window.minutes)?.push(window);
      const candidate = { startMs: window.startMs, endMs: window.endMs };
      if (!dailyWorkCapAllows(existingWork, candidate)) return;
      if (!endsBeforeNextScheduledShift(existingWork, candidate)) return;
      const key = `${window.startMs}|${window.endMs}`;
      if (!byKey.has(key)) byKey.set(key, { ...window, seatIndexes: [seatIndex] });
      else byKey.get(key).seatIndexes.push(seatIndex);
    });
  }
  const windows = Array.from(byKey.values())
    .sort((a, b) => a.startMs - b.startMs || b.minutes - a.minutes)
    .slice(0, 30)
    .map((window) => ({
      startAt: isoFromMs(window.startMs),
      endAt: isoFromMs(window.endMs),
      minutes: window.minutes,
      seatIndexes: window.seatIndexes,
    }));
  const availableDurations = Array.from(new Set(windows.map((window) => window.minutes))).sort((a, b) => a - b);
  const unavailableByMinutes = {};
  if (mode === "other" && !windows.length) {
    const minutes = trackedDurations[0];
    const seatOpen = Array.from({ length: Math.max(Number(opportunity.employeesNeeded || 0), 0) }, (_, seatIndex) => seatIndex)
      .some((seatIndex) => uncoveredSeatGaps(opportunity, claims, seatIndex).some((gap) => gap.startMs === root.startMs && gap.endMs === root.endMs));
    const candidate = { startMs: root.startMs, endMs: root.endMs };
    if (!seatOpen) unavailableByMinutes[String(minutes)] = "This coverage period is already filled.";
    else if (existingWork.some((busy) => intervalsOverlap(root.startMs, root.endMs, busy.startMs, busy.endMs))) unavailableByMinutes[String(minutes)] = "Conflicts with your schedule.";
    else if (!dailyWorkCapAllows(existingWork, candidate)) unavailableByMinutes[String(minutes)] = "Would exceed your daily work limit.";
    else if (!endsBeforeNextScheduledShift(existingWork, candidate)) unavailableByMinutes[String(minutes)] = "Ends after your next shift starts.";
    else unavailableByMinutes[String(minutes)] = "Not available with your schedule.";
    return { windows, guidance: { availableDurations, unavailableByMinutes } };
  }
  for (const minutes of trackedDurations) {
    if (availableDurations.includes(minutes)) continue;
    const raw = rawByDuration.get(minutes) || [];
    if (!raw.length) {
      unavailableByMinutes[String(minutes)] = `No ${minutes / 60}h slot remaining.`;
      continue;
    }
    const dailySafe = raw.filter((window) => dailyWorkCapAllows(existingWork, { startMs: window.startMs, endMs: window.endMs }));
    if (!dailySafe.length) {
      unavailableByMinutes[String(minutes)] = `Would exceed your daily work limit.`;
      continue;
    }
    const nextShiftSafe = dailySafe.filter((window) => endsBeforeNextScheduledShift(existingWork, { startMs: window.startMs, endMs: window.endMs }));
    if (!nextShiftSafe.length) {
      const nextShift = existingWork.filter((work) => work.startMs >= root.startMs).sort((a, b) => a.startMs - b.startMs)[0];
      unavailableByMinutes[String(minutes)] = nextShift
        ? `Ends after your next shift starts.`
        : `Conflicts with your next shift.`;
      continue;
    }
    unavailableByMinutes[String(minutes)] = `Conflicts with your schedule.`;
  }
  return { windows, guidance: { availableDurations, unavailableByMinutes } };
}

async function coverageEligibilityForEmployee({ opportunity, claims, identity, schedule }) {
  return coverageEligibilityAnalysis({ opportunity, claims, identity, schedule }).windows;
}



async function createNotification({ db, admin, identity, title, body, entityId, subtype, data = {} }) {
  if (!identity?.employeeId) return;
  const canonical = buildCanonicalNotificationFields({
    type: "time_balance",
    recipientEmployeeId: identity.employeeId,
    recipientAuthUid: identity.authUid,
    recipientEmployeeDocumentId: identity.employeeDocumentId,
    recipientEmployeeIdExact: identity.employeeId,
    entityType: "time_balance",
    entityId,
    targetRoute: "TimeBalance",
    data: { ...data, shouldPush: true },
  });
  const ref = db.collection(COLLECTIONS.notifications).doc(stableId("time_balance", subtype, entityId, identity.employeeDocumentId));
  try {
    await ref.create({
      ...canonical,
      title,
      message: body,
      body,
      read: false,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      data: {
        ...data,
        timeBalanceSubtype: subtype,
        entityId,
      },
    });
  } catch (error) {
    const message = clean(error?.code || error?.message, 120).toLowerCase();
    if (!message.includes("already-exists") && !message.includes("already exists")) throw error;
  }
}

async function postMovement({ db, admin, identity, movementId, minutes, source, sourceId, sourceRevision = 1, reason, note = "", effectiveAt = null, createdBy = null, metadata = {}, policySnapshot = null, reversalOf = "", protectReserved = false }) {
  const normalizedMinutes = Math.round(Number(minutes || 0));
  if (!normalizedMinutes) return { posted: false, movementId, account: await loadAccount(db, identity) };
  const ledgerRef = db.collection(COLLECTIONS.ledger).doc(movementId);
  const accountRef = db.collection(COLLECTIONS.accounts).doc(identity.employeeDocumentId);
  const result = await db.runTransaction(async (transaction) => {
    const existing = await transaction.get(ledgerRef);
    const accountSnap = await transaction.get(accountRef);
    const rawAccount = accountSnap.exists ? accountSnap.data() || {} : {};
    if (existing.exists) return { posted: false, account: accountResponse(identity, rawAccount) };
    const nextPosted = Math.round(Number(rawAccount.postedMinutes || 0)) + normalizedMinutes;
    const reservedMinutes = Math.max(Math.round(Number(rawAccount.reservedTimeBackMinutes || 0)), 0);
    if (protectReserved && normalizedMinutes < 0 && nextPosted < reservedMinutes) {
      throw new Error("reserved_time_back_conflict");
    }
    const now = admin.firestore.FieldValue.serverTimestamp();
    transaction.create(ledgerRef, {
      schemaVersion: SCHEMA_VERSION,
      employeeDocumentId: identity.employeeDocumentId,
      employeeId: identity.employeeId,
      employeeIdNormalized: identity.employeeIdNormalized,
      employeeName: identity.employeeName,
      minutes: normalizedMinutes,
      source,
      sourceId,
      sourceRevision: Math.max(Number(sourceRevision || 1), 1),
      reason: clean(reason, 160),
      note: clean(note, 600),
      reversalOf: clean(reversalOf, 200),
      effectiveAt: effectiveAt || now,
      createdAt: now,
      createdByEmployeeId: createdBy?.employeeId || "system",
      createdByEmployeeDocumentId: createdBy?.employeeDocumentId || "",
      createdByName: createdBy?.employeeName || "DutySync",
      metadata: metadata && typeof metadata === "object" ? metadata : {},
      policySnapshot: policySnapshot && typeof policySnapshot === "object" ? policySnapshot : null,
    });
    transaction.set(accountRef, {
      schemaVersion: SCHEMA_VERSION,
      employeeDocumentId: identity.employeeDocumentId,
      employeeId: identity.employeeId,
      employeeIdNormalized: identity.employeeIdNormalized,
      employeeName: identity.employeeName,
      postedMinutes: nextPosted,
      reservedTimeBackMinutes: Math.max(Math.round(Number(rawAccount.reservedTimeBackMinutes || 0)), 0),
      updatedAt: now,
    }, { merge: true });
    return {
      posted: true,
      account: accountResponse(identity, {
        ...rawAccount,
        postedMinutes: nextPosted,
      }),
    };
  });
  return { ...result, movementId };
}

async function reverseMovement({ db, admin, identity, originalMovementId, sourceId, sourceRevision, reason, createdBy, metadata = {} }) {
  const originalRef = db.collection(COLLECTIONS.ledger).doc(originalMovementId);
  const snap = await originalRef.get();
  if (!snap.exists) return { reversed: false };
  const original = snap.data() || {};
  if (clean(original.employeeDocumentId, 200) !== identity.employeeDocumentId) throw new Error("movement_employee_mismatch");
  const reversalId = stableId("reversal", originalMovementId, sourceRevision);
  const result = await postMovement({
    db,
    admin,
    identity,
    movementId: reversalId,
    minutes: -Math.round(Number(original.minutes || 0)),
    source: "reversal",
    sourceId,
    sourceRevision,
    reason,
    createdBy,
    metadata,
    reversalOf: originalMovementId,
  });
  return { reversed: result.posted, reversalId };
}

async function employeeByDocumentId(db, documentId, canonicalEmployeeId, normalizeRole) {
  const snap = await db.collection(COLLECTIONS.employees).doc(clean(documentId, 200)).get();
  if (!snap.exists) return null;
  return employeeIdentity({ id: snap.id, data: snap.data() || {} }, canonicalEmployeeId, normalizeRole);
}

async function resolveEmployeeTarget(db, value, canonicalEmployeeId, normalizeRole) {
  const documentId = clean(value?.employeeDocumentId || value?.documentId, 200);
  if (documentId) return employeeByDocumentId(db, documentId, canonicalEmployeeId, normalizeRole);
  const rawId = clean(value?.employeeId || value?.employeeIdNormalized, 80);
  if (!rawId) return null;
  let canonical = rawId;
  try { canonical = canonicalEmployeeId(rawId); } catch { /* keep raw */ }
  let snap = await db.collection(COLLECTIONS.employees).where("employeeIdNormalized", "==", canonical).limit(2).get();
  if (snap.empty) snap = await db.collection(COLLECTIONS.employees).where("employeeId", "==", rawId).limit(2).get();
  if (snap.empty || snap.size > 1) return null;
  return employeeIdentity({ id: snap.docs[0].id, data: snap.docs[0].data() || {} }, canonicalEmployeeId, normalizeRole);
}

async function managerScopeIds(db, managerIdentity) {
  const managerId = managerIdentity.employeeId;
  if (!managerId) return new Set();
  const fields = ["lineManagerId", "lineManagerEmployeeId", "lineManager"];
  const directDocs = new Map();
  for (const field of fields) {
    const snap = await db.collection(COLLECTIONS.employees).where(field, "==", managerId).limit(200).get();
    snap.docs.forEach((doc) => directDocs.set(doc.id, doc.data() || {}));
  }
  const directIds = Array.from(directDocs.entries()).filter(([, data]) => data.isActive === true).map(([id, data]) => clean(data.employeeId || id, 80)).filter(Boolean);
  const allowed = new Set([managerId, ...directIds]);
  const chunks = [];
  for (let index = 0; index < directIds.length; index += 30) chunks.push(directIds.slice(index, index + 30));
  for (const chunk of chunks) {
    for (const field of fields) {
      const snap = await db.collection(COLLECTIONS.employees).where(field, "in", chunk).limit(300).get();
      snap.docs.forEach((doc) => {
        const data = doc.data() || {};
        if (data.isActive !== true) return;
        allowed.add(clean(data.employeeId || doc.id, 80));
      });
    }
  }
  return allowed;
}

async function assertManualAdjustmentAccess(functions, db, actor, target, policy, normalizeRole) {
  const role = cleanRole(actor.role, normalizeRole);
  if (role === "owner" || role === "operation") return;
  if (role !== "line_manager" || !policy.lineManagerManualAdjustmentsEnabled) {
    throw new functions.https.HttpsError("permission-denied", "You cannot adjust employee Time Balance.");
  }
  const scope = await managerScopeIds(db, actor);
  if (!scope.has(target.employeeId)) throw new functions.https.HttpsError("permission-denied", "Employee is outside your management scope.");
}

function balanceMinutesLabel(minutes) {
  const value = Math.abs(Math.round(Number(minutes || 0))) / 60;
  const text = Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)));
  return `${text}h`;
}

function opportunityStatusFromClaims(opportunity, claims) {
  if (!opportunityInterval(opportunity)) return clean(opportunity.status, 40) || "draft";
  (opportunityInterval(opportunity));
  const needed = Math.max(Number(opportunity.employeesNeeded || 0), 0);
  let fullyCoveredSeats = 0;
  for (let seat = 0; seat < needed; seat += 1) {
    const gaps = uncoveredSeatGaps(opportunity, claims, seat);
    if (!gaps.length || gaps.every((gap) => minutesBetween(gap.startMs, gap.endMs) === 0)) fullyCoveredSeats += 1;
  }
  if (needed > 0 && fullyCoveredSeats >= needed) return "filled";
  return claims.some((claim) => COVERAGE_APPROVED_STATUSES.has(clean(claim.status, 40).toLowerCase())) ? "filling" : "open";
}

async function loadOpenOpportunityDocs(db) {
  const snap = await db.collection(COLLECTIONS.opportunities).where("status", "in", ["open", "filling"]).limit(100).get();
  return snap.docs.map((doc) => ({ id: doc.id, ...(doc.data() || {}) }));
}

async function loadClaimsForOpportunity(db, opportunityId) {
  const snap = await db.collection(COLLECTIONS.claims).where("opportunityId", "==", opportunityId).limit(300).get();
  return snap.docs.map((doc) => ({ id: doc.id, ...(doc.data() || {}) }));
}

async function loadCoverageClaimsGrouped(db) {
  const snap = await db.collection(COLLECTIONS.claims)
    .where("status", "in", ["pending", "approved", "confirmed", "completed"])
    .limit(1000)
    .get();
  const grouped = new Map();
  snap.docs.forEach((doc) => {
    const row = { id: doc.id, ...(doc.data() || {}) };
    const key = clean(row.opportunityId, 200);
    if (!key) return;
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(row);
  });
  return grouped;
}

async function loadEmployeeCoverageOpportunities(db, identity, policy, scheduleInput = null) {
  if (identity.role === "orientee" || !policy.enabled) return [];
  const schedulePromise = scheduleInput && typeof scheduleInput.then === "function"
    ? scheduleInput
    : scheduleInput
      ? Promise.resolve(scheduleInput)
      : loadEmployeeScheduleData(db, identity);
  const opportunities = await loadOpenOpportunityDocs(db);
  if (!opportunities.length) return [];
  const [schedule, claimsByOpportunity] = await Promise.all([
    schedulePromise,
    loadCoverageClaimsGrouped(db),
  ]);
  const now = Date.now();
  const result = [];
  for (const opportunity of opportunities) {
    const root = opportunityInterval(opportunity);
    if (!root || root.endMs <= now) continue;
    const deadlineMs = readMillis(opportunity.requestDeadlineAt);
    if (deadlineMs && deadlineMs <= now) continue;
    const claims = claimsByOpportunity.get(opportunity.id) || [];
    const status = opportunityStatusFromClaims(opportunity, claims);
    if (status === "filled") continue;
    const analysis = coverageEligibilityAnalysis({ opportunity: { ...opportunity, status }, claims, identity, schedule });
    if (!analysis.windows.length) continue;
    result.push(opportunityResponse(opportunity.id, { ...opportunity, status, eligibilityGuidance: analysis.guidance }, analysis.windows.map((window) => ({
      ...window,
      expectedBalanceMinutes: Math.round(window.minutes * policy.coverageMultiplier),
    }))));
  }
  return result.sort((a, b) => Date.parse(`${a.date}T${a.startTime}:00${RIYADH_OFFSET}`) - Date.parse(`${b.date}T${b.startTime}:00${RIYADH_OFFSET}`));
}

function coverageStaffMemberId(member) {
  return clean(member?.employeeIdNormalized || member?.employeeId, 80).replace(/^0+(?=\d)/, "");
}

async function loadBaseStaffSets(db, dates) {
  const map = new Map();
  for (const date of Array.from(new Set(dates.filter(isIsoDate)))) {
    const day = new Set();
    const night = new Set();
    for (const rosterType of ROSTER_COVERAGE_TYPES) {
      const snap = await db.collection(COLLECTIONS.coverage).doc(`${date}_${rosterType}`).get();
      if (!snap.exists) continue;
      const data = snap.data() || {};
      (Array.isArray(data.onDutyStaffDay) ? data.onDutyStaffDay : []).forEach((member) => {
        const id = coverageStaffMemberId(member); if (id) day.add(id);
      });
      (Array.isArray(data.onDutyStaffNight) ? data.onDutyStaffNight : []).forEach((member) => {
        const id = coverageStaffMemberId(member); if (id) night.add(id);
      });
      (Array.isArray(data.coverageStaff) ? data.coverageStaff : []).forEach((member) => {
        const id = coverageStaffMemberId(member);
        const classified = classifyScheduleCode(member.shiftCode || member.code, { rosterType: member.rosterType || member.sourceRosterType || rosterType });
        if (!id || !classified.isWorking) return;
        if (classified.shift === "night") night.add(id);
        if (classified.shift === "day") day.add(id);
      });
    }
    map.set(date, { day, night });
  }
  return map;
}

async function loadGlobalOperationalAdjustments(db, dates) {
  const sortedDates = Array.from(new Set((dates || []).filter(isIsoDate))).sort();
  if (!sortedDates.length) return { events: [], bookings: [], claims: [], timeBack: [] };

  const eventById = new Map();
  const collectEvents = (snap) => {
    snap.docs.forEach((doc) => {
      const event = { id: doc.id, ...(doc.data() || {}) };
      if (activeEvent(event) && eventAffectedDates(event).some((date) => sortedDates.includes(date))) eventById.set(doc.id, event);
    });
  };
  for (let offset = 0; offset < sortedDates.length; offset += 30) {
    const chunk = sortedDates.slice(offset, offset + 30);
    collectEvents(await db.collection(COLLECTIONS.events).where("affectedDates", "array-contains-any", chunk).get());
  }
  const rangeStart = sortedDates[0];
  const rangeEnd = sortedDates[sortedDates.length - 1];
  collectEvents(await db.collection(COLLECTIONS.events).where("startDate", ">=", rangeStart).where("startDate", "<=", rangeEnd).get());

  const bookingById = new Map();
  const periodLabels = Array.from(new Set(sortedDates.map(periodLabelForDate).filter(Boolean)));
  for (const label of periodLabels) {
    const snap = await db.collection(COLLECTIONS.bookings).where("periodLabels", "array-contains", label).get();
    snap.docs.forEach((doc) => bookingById.set(doc.id, { id: doc.id, ...(doc.data() || {}) }));
  }
  const bookings = Array.from(bookingById.values()).filter((booking) => (
    bookingApproved(booking.status)
    && bookingSegments(booking).some((segment) => sortedDates.some((date) => date >= segment.from && date <= segment.to))
  ));

  const claimById = new Map();
  const timeBackById = new Map();
  for (let offset = 0; offset < sortedDates.length; offset += 30) {
    const chunk = sortedDates.slice(offset, offset + 30);
    const [claimSnap, tbSnap] = await Promise.all([
      db.collection(COLLECTIONS.claims).where("opportunityDate", "in", chunk).get(),
      db.collection(COLLECTIONS.timeBack).where("date", "in", chunk).get(),
    ]);
    claimSnap.docs.forEach((doc) => {
      const row = { id: doc.id, ...(doc.data() || {}) };
      if (["approved", "confirmed", "completed"].includes(clean(row.status, 40).toLowerCase())) claimById.set(doc.id, row);
    });
    tbSnap.docs.forEach((doc) => {
      const row = { id: doc.id, ...(doc.data() || {}) };
      if (["approved", "scheduled"].includes(clean(row.status, 40).toLowerCase())) timeBackById.set(doc.id, row);
    });
  }
  return {
    events: Array.from(eventById.values()),
    bookings,
    claims: Array.from(claimById.values()),
    timeBack: Array.from(timeBackById.values()),
  };
}

function normalizedId(value) {
  return clean(value, 80).replace(/^0+(?=\d)/, "").toUpperCase();
}

function staffSetAfterAdjustments(baseSet, date, shift, global) {
  const set = new Set(Array.from(baseSet || []).map(normalizedId));
  global.events.filter((event) => eventAppliesToDate(event, date) && (!eventShift(event) || eventShift(event) === shift)).forEach((event) => {
    const id = normalizedId(event.employeeIdNormalized || event.employeeId);
    if (!id) return;
    if (eventKind(event.eventType) === "remove") set.delete(id);
    if (eventKind(event.eventType) === "add") set.add(id);
  });
  global.bookings.forEach((booking) => {
    const id = normalizedId(booking.employeeIdNormalized || booking.employeeId);
    if (!id) return;
    if (bookingLeaveOnDate([booking], date, shift)) set.delete(id);
  });
  return set;
}

function intervalHourSegments(startMs, endMs) {
  const step = 60 * 60000;
  const rows = [];
  for (let cursor = startMs; cursor < endMs; cursor += step) rows.push({ startMs: cursor, endMs: Math.min(cursor + step, endMs) });
  return rows;
}

function staffCountForInterval({ baseSet, date, shift, interval, global }) {
  const adjusted = staffSetAfterAdjustments(baseSet, date, shift, global);
  const counts = intervalHourSegments(interval.startMs, interval.endMs).map((segment) => {
    const present = new Set(adjusted);
    global.claims.forEach((claim) => {
      const startMs = readMillis(claim.startAt); const endMs = readMillis(claim.endAt);
      if (!startMs || !endMs || !intervalsOverlap(segment.startMs, segment.endMs, startMs, endMs)) return;
      present.add(normalizedId(claim.employeeIdNormalized || claim.employeeId));
    });
    global.timeBack.forEach((request) => {
      const startMs = readMillis(request.startAt); const endMs = readMillis(request.endAt);
      if (!startMs || !endMs || !intervalsOverlap(segment.startMs, segment.endMs, startMs, endMs)) return;
      present.delete(normalizedId(request.employeeIdNormalized || request.employeeId));
    });
    return present.size;
  });
  return counts.length ? Math.min(...counts) : adjusted.size;
}

function rosterShiftCandidates(schedule, today) {
  const dateSet = new Set();
  const horizonDate = addDaysIso(today, FIXED_RULES.maximumTimeBackLookaheadDays - 1);
  const now = Date.now();
  schedule.rosters.forEach((roster) => Object.keys(roster.shifts || {}).forEach((date) => {
    if (isIsoDate(date) && date >= today && date <= horizonDate) dateSet.add(date);
  }));
  return Array.from(dateSet).sort().flatMap((date) => {
    if (hasUnslottedOwnerDuty(schedule,date,date)) return [];
    const selected = chooseRosterShiftForDate(schedule.rosters, date);
    if (!selected) return [];
    const times = shiftTimes(selected.shift, selected.rosterType);
    if (!times) return [];
    const interval = intervalFromDateTimes(date, times.startTime, times.endTime);
    if (!interval || interval.startMs <= now) return [];
    const effective = effectiveWorkIntervalsForDate(schedule, date).filter((work) => overlapMinutes(work.startMs, work.endMs, interval.startMs, interval.endMs) > 0);
    if (!effective.length) return [];
    return [{
      date,
      shift: times.classified.shift,
      startMs: interval.startMs,
      endMs: interval.endMs,
      startTime: times.startTime,
      endTime: times.endTime,
      durationMinutes: minutesBetween(interval.startMs, interval.endMs),
    }];
  });
}

function candidateTimeBackWindowsForShift(shiftCandidate, safeSegments, availableMinutes) {
  const step = FIXED_RULES.intervalStepMinutes;
  const result = [];
  let runStart = null;
  const flush = (runEnd) => {
    if (runStart == null || runEnd <= runStart) return;
    for (let startMs = runStart; startMs < runEnd; startMs += step * 60000) {
      for (const minutes of FIXED_RULES.allowedTimeBackBlockMinutes) {
        const endMs = startMs + minutes * 60000;
        if (endMs > runEnd || minutes > availableMinutes) continue;
        result.push({ startMs, endMs, minutes });
      }
    }
  };
  safeSegments.forEach((segment, index) => {
    if (segment.safe && runStart == null) runStart = segment.startMs;
    const next = safeSegments[index + 1];
    if (runStart != null && (!segment.safe || !next || !next.safe || segment.endMs !== next.startMs)) {
      const runEnd = segment.safe ? segment.endMs : segment.startMs;
      flush(runEnd);
      runStart = null;
    }
  });
  return result.sort((a, b) => b.minutes - a.minutes || a.startMs - b.startMs).slice(0, 6);
}

async function loadTimeBackOptionsForIdentity({ db, identity, policy, availableOverrideMinutes = null, excludeTimeBackRequestId = "", accountInput = null }) {
  const account = accountInput || (availableOverrideMinutes == null ? await loadAccount(db, identity) : null);
  const availableMinutes = availableOverrideMinutes == null ? Number(account?.availableMinutes || 0) : Number(availableOverrideMinutes);
  if (!policy.enabled || identity.role === "orientee" || availableMinutes < policy.timeBackRequestThresholdMinutes || availableMinutes < FIXED_RULES.minimumTimeBackBlockMinutes) return [];
  if (policy.minimumOnDutyStaff == null) return [];
  const schedule = await loadEmployeeScheduleData(db, identity);
  const reservedTimeBackIntervals = schedule.timeBackRequests
    .filter((request) => clean(request.id, 200) !== clean(excludeTimeBackRequestId, 200) && TIME_BACK_RESERVATION_STATUSES.has(clean(request.status, 40).toLowerCase()))
    .map((request) => ({ startMs: readMillis(request.startAt), endMs: readMillis(request.endAt) }))
    .filter((interval) => interval.startMs && interval.endMs && interval.endMs > interval.startMs);
  const today = calendarDateForMs(Date.now());
  const shifts = rosterShiftCandidates(schedule, today);
  const dates = Array.from(new Set(shifts.map((shift) => shift.date)));
  const [baseByDate, global] = await Promise.all([loadBaseStaffSets(db, dates), loadGlobalOperationalAdjustments(db, dates)]);
  const options = [];
  for (const candidate of shifts) {
    const base = baseByDate.get(candidate.date)?.[candidate.shift] || new Set();
    if (!base.has(normalizedId(identity.employeeIdNormalized || identity.employeeId))) continue;
    const safeSegments = intervalHourSegments(candidate.startMs, candidate.endMs).map((segment) => {
      const onDutyCount = staffCountForInterval({ baseSet: base, date: candidate.date, shift: candidate.shift, interval: segment, global });
      return { ...segment, onDutyCount, safe: onDutyCount - 1 >= policy.minimumOnDutyStaff };
    });
    candidateTimeBackWindowsForShift(candidate, safeSegments, availableMinutes).forEach((window) => {
      if (reservedTimeBackIntervals.some((reserved) => intervalsOverlap(window.startMs, window.endMs, reserved.startMs, reserved.endMs))) return;
      const relevant = safeSegments.filter((segment) => intervalsOverlap(segment.startMs, segment.endMs, window.startMs, window.endMs));
      const onDutyStaff = relevant.length ? Math.min(...relevant.map((segment) => segment.onDutyCount)) : 0;
      options.push({
        date: candidate.date,
        shift: candidate.shift,
        startAt: isoFromMs(window.startMs),
        endAt: isoFromMs(window.endMs),
        minutes: window.minutes,
        onDutyStaff,
        minimumOnDutyStaff: policy.minimumOnDutyStaff,
      });
    });
  }
  const seen = new Set();
  return options.filter((option) => {
    const key = `${option.startAt}|${option.endAt}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt) || b.minutes - a.minutes).slice(0, 60);
}

function matchesTimeBackOption(options, startAt, endAt) {
  const startMs = Date.parse(clean(startAt, 60));
  const endMs = Date.parse(clean(endAt, 60));
  return options.find((option) => Date.parse(option.startAt) === startMs && Date.parse(option.endAt) === endMs) || null;
}

function educationSettingsResponse(activityId, raw = {}) {
  return {
    activityId: clean(activityId, 200),
    enabled: raw.enabled === true,
    maxCreditMinutes: clampInteger(raw.maxCreditMinutes || 0, 0, 24 * 60),
    revision: Math.max(clampInteger(raw.revision || 1, 1, 1000000000), 1),
    lockedAt: timestampIso(raw.lockedAt),
    updatedAt: timestampIso(raw.updatedAt),
    updatedByName: clean(raw.updatedByName, 160),
  };
}

function educationActivityManagedBy(actor, activity) {
  if (["owner", "operation"].includes(actor.role)) return true;
  if (actor.role !== "line_manager") return false;
  const createdByAuthUid = clean(activity.createdByAuthUid || activity.createdByUid, 200);
  if (createdByAuthUid) return createdByAuthUid === actor.authUid;
  const createdByDocumentId = clean(activity.createdByEmployeeDocumentId, 200);
  if (createdByDocumentId) return createdByDocumentId === actor.employeeDocumentId;
  const createdByExact = clean(activity.createdByEmployeeIdExact || activity.createdByEmployeeIdRaw, 80);
  if (createdByExact) return normalizedId(createdByExact) === normalizedId(actor.employeeId);
  return false;
}

async function loadEducationSettings(db, activityId) {
  const id = clean(activityId, 200);
  if (!id) return educationSettingsResponse("", {});
  const snap = await db.collection(COLLECTIONS.educationSettings).doc(id).get();
  return educationSettingsResponse(id, snap.exists ? snap.data() || {} : {});
}

async function educationSettingsLockState(db, activityId) {
  const query = db.collection(COLLECTIONS.educationSessions).where("activityId", "==", clean(activityId, 200)).limit(1000);
  const snap = await query.get();
  const started = snap.docs.some((doc) => {
    const row = doc.data() || {};
    return !!row.actualStartedAt || ["attendance_open", "in_progress", "ending", "completed"].includes(clean(row.status, 40));
  });
  return { started, sessionCount: snap.size };
}

async function loadEducationSessionCreditConfig({ db, sessionId, activityId, policyOverride = null }) {
  const snapshotRef = db.collection(COLLECTIONS.educationSessionSnapshots).doc(clean(sessionId, 200));
  const snapshot = await snapshotRef.get();
  if (snapshot.exists) {
    const raw = snapshot.data() || {};
    return {
      enabled: raw.enabled === true,
      maxCreditMinutes: clampInteger(raw.maxCreditMinutes || 0, 0, 24 * 60),
      educationMarginMinutes: clampInteger(raw.educationMarginMinutes || 0, 0, 24 * 60),
      settingsRevision: Math.max(clampInteger(raw.settingsRevision || 1, 1, 1000000000), 1),
      policyRevision: Math.max(clampInteger(raw.policyRevision || 1, 1, 1000000000), 1),
    };
  }
  const [settings, policy] = await Promise.all([
    loadEducationSettings(db, activityId),
    policyOverride ? Promise.resolve(policyOverride) : loadPolicy(db),
  ]);
  return {
    enabled: settings.enabled,
    maxCreditMinutes: settings.maxCreditMinutes,
    educationMarginMinutes: policy.educationMarginMinutes,
    settingsRevision: settings.revision,
    policyRevision: policy.policyRevision,
  };
}

async function ensureEducationSessionCreditSnapshot({ db, admin, sessionId, activityId, policyOverride = null }) {
  const id = clean(sessionId, 200);
  const aid = clean(activityId, 200);
  if (!id || !aid) return null;
  const ref = db.collection(COLLECTIONS.educationSessionSnapshots).doc(id);
  const existing = await ref.get();
  if (existing.exists) return existing.data() || {};
  const [settings, policy] = await Promise.all([
    loadEducationSettings(db, aid),
    policyOverride ? Promise.resolve(policyOverride) : loadPolicy(db),
  ]);
  if (!settings.enabled || settings.maxCreditMinutes <= 0) return null;
  const now = admin.firestore.FieldValue.serverTimestamp();
  try {
    await ref.create({
      schemaVersion: SCHEMA_VERSION,
      activityId: aid,
      sessionId: id,
      enabled: true,
      maxCreditMinutes: settings.maxCreditMinutes,
      settingsRevision: settings.revision,
      educationMarginMinutes: policy.educationMarginMinutes,
      policyRevision: policy.policyRevision,
      createdAt: now,
    });
  } catch (error) {
    const duplicate = clean(error?.code, 80).toLowerCase();
    if (!duplicate.includes("already") && !duplicate.includes("6")) throw error;
  }
  const fresh = await ref.get();
  return fresh.exists ? fresh.data() || {} : null;
}

function educationCreditMovementId(bookingId, attendanceRevision) {
  return stableId("education_credit", bookingId, attendanceRevision);
}

function bookingAttendanceFactor(status) {
  const value = clean(status, 40).toLowerCase();
  if (value === "attended" || value === "present") return 1;
  if (value === "attended_half") return 0.5;
  return 0;
}

function outsideDutyMinutes(actualStartMs, actualEndMs, workIntervals) {
  const total = minutesBetween(actualStartMs, actualEndMs);
  const overlap = mergeIntervals(workIntervals).reduce((sum, interval) => sum + overlapMinutes(actualStartMs, actualEndMs, interval.startMs, interval.endMs), 0);
  return Math.max(total - overlap, 0);
}


function takeMinutesFromIntervals(intervals, maximumMinutes) {
  let remaining = Math.max(Math.round(Number(maximumMinutes || 0)), 0);
  const taken = [];
  for (const interval of mergeIntervals(intervals)) {
    if (remaining <= 0) break;
    const available = minutesBetween(interval.startMs, interval.endMs);
    if (!available) continue;
    const use = Math.min(available, remaining);
    taken.push({ startMs: interval.startMs, endMs: interval.startMs + use * 60000 });
    remaining -= use;
  }
  return taken;
}

async function activeEducationCreditIntervals(db, identity, excludedSourceId = "") {
  const snap = await db.collection(COLLECTIONS.ledger)
    .where("employeeDocumentId", "==", identity.employeeDocumentId)
    .limit(500)
    .get();
  const rows = snap.docs.map((doc) => ({ id: doc.id, ...(doc.data() || {}) }));
  const reversed = new Set(rows.map((row) => clean(row.reversalOf, 200)).filter(Boolean));
  return rows
    .filter((row) => row.source === "education" && !reversed.has(row.id) && clean(row.sourceId, 200) !== clean(excludedSourceId, 200))
    .flatMap((row) => Array.isArray(row.metadata?.creditedIntervals) ? row.metadata.creditedIntervals : [])
    .map((interval) => ({ startMs: Date.parse(clean(interval?.startAt, 80)), endMs: Date.parse(clean(interval?.endAt, 80)) }))
    .filter((interval) => Number.isFinite(interval.startMs) && Number.isFinite(interval.endMs) && interval.endMs > interval.startMs);
}

async function reconcileEducationBookingCredit({ db, admin, bookingId, attendanceRevision = 1, canonicalEmployeeId, normalizeRole, policyOverride = null, creditConfigOverride = null }) {
  const bookingSnap = await db.collection(COLLECTIONS.educationBookings).doc(bookingId).get();
  if (!bookingSnap.exists) return { changed: false, reason: "booking_missing" };
  const booking = bookingSnap.data() || {};
  const [sessionSnap, activitySnap] = await Promise.all([
    db.collection(COLLECTIONS.educationSessions).doc(clean(booking.sessionId, 200)).get(),
    db.collection(COLLECTIONS.educationActivities).doc(clean(booking.activityId, 200)).get(),
  ]);
  if (!sessionSnap.exists || !activitySnap.exists) return { changed: false, reason: "source_missing" };
  const session = sessionSnap.data() || {};
  const activity = activitySnap.data() || {};
  if (session.status !== "completed" || !session.actualStartedAt || !session.actualEndedAt) return { changed: false, reason: "session_not_final" };
  const creditConfig = creditConfigOverride || await loadEducationSessionCreditConfig({
    db,
    sessionId: booking.sessionId,
    activityId: booking.activityId,
    policyOverride,
  });
  if (!creditConfig.enabled || creditConfig.maxCreditMinutes <= 0) return { changed: false, reason: "credit_disabled" };
  const target = await resolveEmployeeTarget(db, {
    employeeDocumentId: booking.employeeDocumentId,
    employeeId: booking.employeeIdExact || booking.employeeId,
  }, canonicalEmployeeId, normalizeRole);
  if (!target || target.role === "orientee") return { changed: false, reason: "employee_ineligible" };
  const factor = bookingAttendanceFactor(booking.attendanceStatus);
  (stableId("education_credit_base", bookingId));
  const employeeLedgerSnap = await db.collection(COLLECTIONS.ledger)
    .where("employeeDocumentId", "==", target.employeeDocumentId)
    .limit(500)
    .get();
  const employeeLedger = employeeLedgerSnap.docs.map((doc) => ({ id: doc.id, ...(doc.data() || {}) }));
  const reversedMovementIds = new Set(employeeLedger.map((row) => clean(row.reversalOf, 200)).filter(Boolean));
  const existingPosted = employeeLedger
    .filter((row) => row.source === "education" && clean(row.sourceId, 200) === bookingId && !reversedMovementIds.has(row.id));
  const latestExisting = existingPosted.sort((a, b) => Number(b.sourceRevision || 0) - Number(a.sourceRevision || 0))[0] || null;
  const revision = Math.max(Number(attendanceRevision || booking.attendanceRevision || 1), 1);
  const currentMovementId = educationCreditMovementId(bookingId, revision);
  if (factor <= 0) {
    if (!latestExisting) return { changed: false, reason: "no_credit" };
    const reversal = await reverseMovement({
      db, admin, identity: target, originalMovementId: latestExisting.id,
      sourceId: bookingId, sourceRevision: revision,
      reason: "Education attendance correction",
      metadata: { activityId: booking.activityId, sessionId: booking.sessionId, bookingId },
    });
    if (reversal.reversed) {
      await createNotification({ db, admin, identity: target, title: "Time Balance updated", body: `Education credit corrected. Current balance changed by ${balanceMinutesLabel(-Number(latestExisting.minutes || 0))}.`, entityId: reversal.reversalId, subtype: "education_correction" });
    }
    return { changed: reversal.reversed, reason: "reversed" };
  }
  if (latestExisting && Number(latestExisting.sourceRevision || 0) === revision) return { changed: false, reason: "already_posted" };
  const actualStartMs = readMillis(session.actualStartedAt);
  const actualEndMs = readMillis(session.actualEndedAt);
  if (!actualStartMs || !actualEndMs || actualEndMs <= actualStartMs) return { changed: false, reason: "invalid_session_time" };
  const schedule = await loadEmployeeScheduleData(db, target);
  const startDate = calendarDateForMs(actualStartMs);
  const endDate = calendarDateForMs(Math.max(actualStartMs, actualEndMs - 1));
  if (hasUnslottedOwnerDuty(schedule,startDate,endDate)) return {changed:false,reason:"roster_duty_timing_unverified"};
  if (latestExisting) {
    await reverseMovement({
      db, admin, identity: target, originalMovementId: latestExisting.id,
      sourceId: bookingId, sourceRevision: revision,
      reason: "Education attendance revision",
      metadata: { activityId: booking.activityId, sessionId: booking.sessionId, bookingId },
    });
  }
  const work = effectiveWorkIntervalsForRange(schedule, addDaysIso(startDate, -1), addDaysIso(endDate, 1));
  const outsideSegments = subtractIntervals([{ startMs: actualStartMs, endMs: actualEndMs }], work);
  const outside = outsideSegments.reduce((sum, interval) => sum + minutesBetween(interval.startMs, interval.endMs), 0);
  if (outside <= 0) return { changed: false, reason: "inside_duty" };
  const maxCreditMinutes = creditConfig.maxCreditMinutes;
  const previouslyCredited = await activeEducationCreditIntervals(db, target, bookingId);
  const uniqueOutsideSegments = subtractIntervals(outsideSegments, previouslyCredited);
  const creditedIntervals = takeMinutesFromIntervals(uniqueOutsideSegments, maxCreditMinutes);
  const baseEligible = creditedIntervals.reduce((sum, interval) => sum + minutesBetween(interval.startMs, interval.endMs), 0);
  if (baseEligible <= 0) return { changed: false, reason: previouslyCredited.length ? "overlap_already_credited" : "cap_zero" };
  const entitlement = Math.round((baseEligible + creditConfig.educationMarginMinutes) * factor);
  if (entitlement <= 0) return { changed: false, reason: "zero_entitlement" };
  const result = await postMovement({
    db,
    admin,
    identity: target,
    movementId: currentMovementId,
    minutes: entitlement,
    source: "education",
    sourceId: bookingId,
    sourceRevision: revision,
    reason: clean(activity.title || session.activityTitle || "Education Activity", 160),
    createdBy: null,
    metadata: {
      activityId: booking.activityId,
      sessionId: booking.sessionId,
      bookingId,
      attendanceStatus: clean(booking.attendanceStatus, 40),
      actualSessionMinutes: minutesBetween(actualStartMs, actualEndMs),
      actualStartAt: isoFromMs(actualStartMs),
      actualEndAt: isoFromMs(actualEndMs),
      outsideDutyMinutes: outside,
      cappedOutsideDutyMinutes: baseEligible,
      creditedIntervals: creditedIntervals.map((interval) => ({ startAt: isoFromMs(interval.startMs), endAt: isoFromMs(interval.endMs) })),
      educationMarginMinutes: creditConfig.educationMarginMinutes,
      attendanceFactor: factor,
    },
    policySnapshot: {
      policyRevision: creditConfig.policyRevision,
      educationMarginMinutes: creditConfig.educationMarginMinutes,
      educationSettingsRevision: creditConfig.settingsRevision,
      maximumCreditMinutes: maxCreditMinutes,
    },
  });
  if (result.posted) {
    await createNotification({
      db, admin, identity: target,
      title: "Time Balance updated",
      body: `+${balanceMinutesLabel(entitlement)} from ${clean(activity.title || "Education Activity", 100)}.`,
      entityId: currentMovementId,
      subtype: "education_credit",
      data: { activityId: booking.activityId, sessionId: booking.sessionId, bookingId },
    });
  }
  return { changed: result.posted, reason: result.posted ? "posted" : "already_posted", movementId: currentMovementId };
}

function legacySeedSummary() {
  const rows = Array.isArray(legacyTimeBalanceSeed?.rows) ? legacyTimeBalanceSeed.rows : [];
  return {
    sourceFileName: clean(legacyTimeBalanceSeed?.sourceFileName, 200),
    sourceFileSha256: clean(legacyTimeBalanceSeed?.sourceFileSha256, 100),
    sourceSheet: clean(legacyTimeBalanceSeed?.sourceSheet, 200),
    rowCount: rows.length,
    totalMinutes: rows.reduce((sum, row) => sum + Math.round(Number(row?.balanceMinutes || 0)), 0),
  };
}

async function buildLegacyMigrationPlan(db, canonicalEmployeeId, normalizeRole) {
  const employeeSnap = await db.collection(COLLECTIONS.employees).get();
  const identities = employeeSnap.docs.map((doc) => employeeIdentity({ id: doc.id, data: doc.data() || {} }, canonicalEmployeeId, normalizeRole));
  const byCanonical = new Map();
  identities.forEach((identity) => {
    const key = normalizedId(identity.employeeIdNormalized || identity.employeeId);
    if (!key) return;
    const list = byCanonical.get(key) || [];
    list.push(identity);
    byCanonical.set(key, list);
  });
  const rows = Array.isArray(legacyTimeBalanceSeed?.rows) ? legacyTimeBalanceSeed.rows : [];
  const matched = [];
  const unmatched = [];
  const ambiguous = [];
  const nameWarnings = [];
  rows.forEach((row) => {
    let canonical = "";
    try {
      canonical = canonicalEmployeeId ? canonicalEmployeeId(row.kfmcIdRaw || row.kfmcIdCanonical || "") : normalizedId(row.kfmcIdCanonical || row.kfmcIdRaw);
    } catch {
      canonical = normalizedId(row.kfmcIdCanonical || row.kfmcIdRaw);
    }
    const candidates = byCanonical.get(normalizedId(canonical)) || [];
    const base = {
      sourceRow: Number(row.sourceRow || 0),
      kfmcIdRaw: clean(row.kfmcIdRaw, 80),
      kfmcIdCanonical: clean(canonical, 80),
      staffName: clean(row.staffName, 160),
      period: clean(row.period, 40),
      year: Number(row.year || 0) || null,
      balanceMinutes: Math.round(Number(row.balanceMinutes || 0)),
      reason: clean(row.reason || "Legacy Balance", 160),
    };
    if (!candidates.length) {
      unmatched.push(base);
      return;
    }
    if (candidates.length > 1) {
      ambiguous.push({ ...base, candidates: candidates.map((identity) => ({ employeeDocumentId: identity.employeeDocumentId, employeeId: identity.employeeId, employeeName: identity.employeeName })) });
      return;
    }
    const identity = candidates[0];
    const sourceName = normalizeNameTokens(base.staffName).join(" ");
    const targetName = normalizeNameTokens(identity.employeeName).join(" ");
    if (sourceName && targetName && sourceName !== targetName) {
      nameWarnings.push({ sourceRow: base.sourceRow, kfmcIdCanonical: base.kfmcIdCanonical, sourceName: base.staffName, matchedName: identity.employeeName });
    }
    matched.push({ ...base, identity });
  });
  const employeeTotals = new Map();
  matched.forEach((row) => {
    const key = row.identity.employeeDocumentId;
    const current = employeeTotals.get(key) || { employeeDocumentId: key, employeeId: row.identity.employeeId, employeeName: row.identity.employeeName, rowCount: 0, totalMinutes: 0 };
    current.rowCount += 1;
    current.totalMinutes += row.balanceMinutes;
    employeeTotals.set(key, current);
  });
  return {
    ...legacySeedSummary(),
    matched,
    unmatched,
    ambiguous,
    nameWarnings,
    employeeTotals: Array.from(employeeTotals.values()).sort((a, b) => a.employeeName.localeCompare(b.employeeName)),
    importable: unmatched.length === 0 && ambiguous.length === 0,
  };
}

function createTimeBalanceFunctions({
  functions,
  functionsV1,
  admin,
  db,
  resolveAuthenticatedEmployee,
  normalizeRole,
  canonicalEmployeeId,
  evaluateEmployeeAccess,
  todayIsoRiyadh,
}) {
  const HttpsError = functions.https.HttpsError;

  async function actorFor(context, payload = {}, { allowViewAs = false } = {}) {
    const employee = await resolveAuthenticatedEmployee(context, payload);
    const identity = employeeIdentity(employee, canonicalEmployeeId, normalizeRole);
    if (!activeEmployee(identity, evaluateEmployeeAccess, todayIsoRiyadh)) throw new HttpsError("permission-denied", "Employee account is not active.");
    if (payload?.viewAsPreview) {
      if (!allowViewAs) throw new HttpsError("failed-precondition", "View As is read-only.");
      return resolvePreviewIdentity({ functions, db, actorEmployee: employee, payload, canonicalEmployeeId, normalizeRole, evaluateEmployeeAccess, todayIsoRiyadh });
    }
    return { identity, isPreview: false };
  }

  async function loadMyTimeBalance(payload, context) {
    const { identity, isPreview } = await actorFor(context, payload, { allowViewAs: true });
    const policyPromise = loadPolicy(db);
    const policy = identity.role === "orientee" ? await policyPromise : null;
    if (identity.role === "orientee") {
      return {
        eligible: false,
        excludedReason: "orientee",
        account: accountResponse(identity, {}),
        policy,
        ledger: [],
        opportunities: [],
        myCoverageClaims: [],
        timeBackRequests: [],
        management: { canManage: false, source: "" },
        isPreview,
      };
    }
    const schedulePromise = loadEmployeeScheduleData(db, identity);
    const opportunityPromise = policyPromise.then((resolvedPolicy) =>
      loadEmployeeCoverageOpportunities(db, identity, resolvedPolicy, schedulePromise)
    );
    const today = todayIsoRiyadh();
    const [resolvedPolicy, account, ledger, schedule, opportunities, management] = await Promise.all([
      policyPromise,
      loadAccount(db, identity),
      loadRecentLedger(db, identity, 40),
      schedulePromise,
      opportunityPromise,
      managementCapabilityForDate(db, identity, today, normalizeRole),
    ]);
    return {
      eligible: true,
      account,
      policy: resolvedPolicy,
      ledger,
      opportunities,
      myCoverageClaims: schedule.coverageClaims.map((row) => claimResponse(row.id, row)).sort((a, b) => (Date.parse(b.createdAt || "") || 0) - (Date.parse(a.createdAt || "") || 0)),
      timeBackRequests: schedule.timeBackRequests.map((row) => timeBackResponse(row.id, row)).sort((a, b) => (Date.parse(b.requestedAt || "") || 0) - (Date.parse(a.requestedAt || "") || 0)),
      management,
      isPreview,
    };
  }

  async function loadTimeBalanceHomeSummary(payload, context) {
    const { identity, isPreview } = await actorFor(context, payload, { allowViewAs: true });
    const policyPromise = loadPolicy(db);
    (identity.role === "orientee" ? await policyPromise : null);
    if (identity.role === "orientee") {
      return {
        eligible: false,
        excludedReason: "orientee",
        account: accountResponse(identity, {}),
        opportunityCount: 0,
        nextOpportunity: null,
        pendingTimeBackCount: 0,
        approvedTimeBackCount: 0,
        canRequestTimeBack: false,
        isPreview,
      };
    }
    const schedulePromise = loadEmployeeScheduleData(db, identity);
    const opportunityPromise = policyPromise.then((resolvedPolicy) =>
      loadEmployeeCoverageOpportunities(db, identity, resolvedPolicy, schedulePromise)
    );
    const previewManagementPromise = isPreview
      ? managementCapabilityForDate(db, identity, todayIsoRiyadh(), normalizeRole)
      : Promise.resolve(null);
    const [resolvedPolicy, account, schedule, opportunities, previewManagement] = await Promise.all([
      policyPromise,
      loadAccount(db, identity),
      schedulePromise,
      opportunityPromise,
      previewManagementPromise,
    ]);
    const requests = schedule.timeBackRequests;
    return {
      eligible: true,
      account,
      opportunityCount: opportunities.length,
      nextOpportunity: opportunities[0] || null,
      pendingTimeBackCount: requests.filter((row) => clean(row.status, 40) === "pending").length,
      approvedTimeBackCount: requests.filter((row) => TIME_BACK_CAPACITY_STATUSES.has(clean(row.status, 40))).length,
      canRequestTimeBack: account.availableMinutes >= resolvedPolicy.timeBackRequestThresholdMinutes
        && account.availableMinutes >= FIXED_RULES.minimumTimeBackBlockMinutes,
      policy: {
        timeBackRequestThresholdMinutes: resolvedPolicy.timeBackRequestThresholdMinutes,
        coverageMultiplier: resolvedPolicy.coverageMultiplier,
      },
      ...(previewManagement ? { management: previewManagement } : {}),
      isPreview,
    };
  }

  async function loadTimeBackOptions(payload, context) {
    const { identity } = await actorFor(context, payload, { allowViewAs: true });
    if (identity.role === "orientee") return { options: [], excludedReason: "orientee" };
    const [policy, account] = await Promise.all([loadPolicy(db), loadAccount(db, identity)]);
    const options = await loadTimeBackOptionsForIdentity({ db, identity, policy, accountInput: account });
    let unavailableReason = "";
    if (!policy.enabled) unavailableReason = "Time Balance is currently disabled by policy.";
    else if (account.availableMinutes < policy.timeBackRequestThresholdMinutes) unavailableReason = `Available after your usable balance reaches ${balanceMinutesLabel(policy.timeBackRequestThresholdMinutes)}.`;
    else if (policy.minimumOnDutyStaff == null) unavailableReason = "Time Back is not available right now.";
    else if (!options.length) unavailableReason = `No safe 6h or 12h Time Back block is available in the next ${FIXED_RULES.maximumTimeBackLookaheadDays} days.`;
    return { account, policy, options, guidance: { lookaheadDays: FIXED_RULES.maximumTimeBackLookaheadDays, unavailableReason } };
  }

  async function requestCoverageClaim(payload, context) {
    const { identity } = await actorFor(context, payload);
    if (identity.role === "orientee") throw new HttpsError("permission-denied", "Orientees are not eligible for Open Coverage.");
    const opportunityId = clean(payload.opportunityId, 200);
    const startAt = clean(payload.startAt, 80);
    const endAt = clean(payload.endAt, 80);
    const settlement = clean(payload.settlement, 40).toLowerCase();
    if (!opportunityId || !["overtime", "time_balance"].includes(settlement)) throw new HttpsError("invalid-argument", "Select a valid coverage option.");
    const opportunityRef = db.collection(COLLECTIONS.opportunities).doc(opportunityId);
    const initialOpportunitySnap = await opportunityRef.get();
    if (!initialOpportunitySnap.exists) throw new HttpsError("not-found", "Coverage opportunity is no longer available.");
    const claimRef = db.collection(COLLECTIONS.claims).doc();
    const startMs = Date.parse(startAt);
    const endMs = Date.parse(endAt);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) throw new HttpsError("invalid-argument", "Select a valid coverage period.");
    const lockRefs = employeeScheduleLockRefs(db, identity.employeeDocumentId, startMs, endMs);
    let selected = null;
    let appliedPolicy = null;

    await db.runTransaction(async (transaction) => {
      const lockSnaps = await Promise.all(lockRefs.map((item) => transaction.get(item.ref)));
      const latestOpportunitySnap = await transaction.get(opportunityRef);
      if (!latestOpportunitySnap.exists) throw new HttpsError("not-found", "Coverage opportunity is no longer available.");
      const opportunity = { id: latestOpportunitySnap.id, ...(latestOpportunitySnap.data() || {}) };
      if (!COVERAGE_OPEN_STATUSES.has(clean(opportunity.status, 40).toLowerCase())) throw new HttpsError("failed-precondition", "Coverage is no longer open.");
      if ((settlement === "overtime" && opportunity.allowOvertime !== true) || (settlement === "time_balance" && opportunity.allowTimeBalance !== true)) {
        throw new HttpsError("failed-precondition", "That settlement option is not available for this coverage.");
      }
      const deadlineMs = readMillis(opportunity.requestDeadlineAt);
      if (deadlineMs && deadlineMs <= Date.now()) throw new HttpsError("failed-precondition", "The request deadline has passed.");
      const [policy, claims, schedule] = await Promise.all([
        loadPolicy(db),
        loadClaimsForOpportunity(db, opportunityId),
        loadEmployeeScheduleData(db, identity),
      ]);
      const windows = await coverageEligibilityForEmployee({ db, opportunity, claims, identity, schedule });
      const valid = windows.find((window) => Date.parse(window.startAt) === startMs && Date.parse(window.endAt) === endMs);
      if (!valid) throw new HttpsError("failed-precondition", "Your schedule has changed and this coverage period is no longer available.");
      if (claims.some((claim) => clean(claim.employeeDocumentId, 200) === identity.employeeDocumentId && !["declined", "cancelled", "canceled"].includes(clean(claim.status, 40).toLowerCase()))) {
        throw new HttpsError("already-exists", "You already have a request for this coverage opportunity.");
      }
      const requestContext = coverageRequestContextSnapshot(schedule, startMs, endMs);
      const now = admin.firestore.FieldValue.serverTimestamp();
      transaction.create(claimRef, {
        schemaVersion: SCHEMA_VERSION,
        opportunityId,
        opportunityDate: opportunity.date,
        employeeDocumentId: identity.employeeDocumentId,
        employeeId: identity.employeeId,
        employeeIdNormalized: identity.employeeIdNormalized,
        employeeName: identity.employeeName,
        startAt: admin.firestore.Timestamp.fromMillis(startMs),
        endAt: admin.firestore.Timestamp.fromMillis(endMs),
        minutes: valid.minutes,
        settlement,
        coverageType: coverageTypeKey(opportunity),
        expectedBalanceMinutes: settlement === "time_balance" ? Math.round(valid.minutes * policy.coverageMultiplier) : 0,
        coverageMultiplierSnapshot: policy.coverageMultiplier,
        policyRevisionSnapshot: policy.policyRevision,
        requestDailyWorkBeforeMinutes: requestContext.beforeMinutes,
        requestDailyWorkAfterMinutes: requestContext.afterMinutes,
        requestNextShiftStartAt: requestContext.nextShiftStartAt ? admin.firestore.Timestamp.fromDate(new Date(requestContext.nextShiftStartAt)) : null,
        status: "pending",
        createdAt: now,
        updatedAt: now,
      });
      lockRefs.forEach((item, index) => bumpLock(transaction, item.ref, lockSnaps[index], admin, identity, "coverage_request"));
      selected = valid;
      appliedPolicy = policy;
    });

    return { claim: claimResponse(claimRef.id, {
      opportunityId,
      employeeDocumentId: identity.employeeDocumentId,
      employeeId: identity.employeeId,
      employeeIdNormalized: identity.employeeIdNormalized,
      employeeName: identity.employeeName,
      startAt: new Date(startMs),
      endAt: new Date(endMs),
      minutes: selected.minutes,
      settlement,
      expectedBalanceMinutes: settlement === "time_balance" ? Math.round(selected.minutes * appliedPolicy.coverageMultiplier) : 0,
      status: "pending",
    }) };
  }

  async function requestTimeBack(payload, context) {
    const { identity } = await actorFor(context, payload);
    if (identity.role === "orientee") throw new HttpsError("permission-denied", "Orientees are not eligible for Time Balance.");
    const policy = await loadPolicy(db);
    const initialOptions = await loadTimeBackOptionsForIdentity({ db, identity, policy });
    const initialSelected = matchesTimeBackOption(initialOptions, payload.startAt, payload.endAt);
    if (!initialSelected) throw new HttpsError("failed-precondition", "This Time Back period is no longer available for your schedule.");
    const requestRef = db.collection(COLLECTIONS.timeBack).doc();
    const accountRef = db.collection(COLLECTIONS.accounts).doc(identity.employeeDocumentId);
    const selectedStartMs = Date.parse(initialSelected.startAt);
    const selectedEndMs = Date.parse(initialSelected.endAt);
    const lockRefs = employeeScheduleLockRefs(db, identity.employeeDocumentId, selectedStartMs, selectedEndMs);
    let selected = initialSelected;

    await db.runTransaction(async (transaction) => {
      const accountSnap = await transaction.get(accountRef);
      const lockSnaps = await Promise.all(lockRefs.map((item) => transaction.get(item.ref)));
      const raw = accountSnap.exists ? accountSnap.data() || {} : {};
      const posted = Math.round(Number(raw.postedMinutes || 0));
      const reserved = Math.max(Math.round(Number(raw.reservedTimeBackMinutes || 0)), 0);
      const available = posted - reserved;
      const latestOptions = await loadTimeBackOptionsForIdentity({ db, identity, policy, availableOverrideMinutes: available });
      const latestSelected = matchesTimeBackOption(latestOptions, payload.startAt, payload.endAt);
      if (!latestSelected) throw new HttpsError("failed-precondition", "This Time Back period is no longer available for your schedule.");
      if (available < latestSelected.minutes) throw new HttpsError("failed-precondition", "Your available Time Balance has changed.");
      selected = latestSelected;
      const now = admin.firestore.FieldValue.serverTimestamp();
      transaction.create(requestRef, {
        schemaVersion: SCHEMA_VERSION,
        employeeDocumentId: identity.employeeDocumentId,
        employeeId: identity.employeeId,
        employeeIdNormalized: identity.employeeIdNormalized,
        employeeName: identity.employeeName,
        date: selected.date,
        shift: selected.shift,
        startAt: admin.firestore.Timestamp.fromDate(new Date(selected.startAt)),
        endAt: admin.firestore.Timestamp.fromDate(new Date(selected.endAt)),
        minutes: selected.minutes,
        requestedOnDutyStaff: selected.onDutyStaff,
        requestedMinimumOnDutyStaff: selected.minimumOnDutyStaff,
        status: "pending",
        requestedAt: now,
        updatedAt: now,
      });
      transaction.set(accountRef, {
        schemaVersion: SCHEMA_VERSION,
        employeeDocumentId: identity.employeeDocumentId,
        employeeId: identity.employeeId,
        employeeIdNormalized: identity.employeeIdNormalized,
        employeeName: identity.employeeName,
        postedMinutes: posted,
        reservedTimeBackMinutes: reserved + selected.minutes,
        updatedAt: now,
      }, { merge: true });
      lockRefs.forEach((item, index) => bumpLock(transaction, item.ref, lockSnaps[index], admin, identity, "time_back_request"));
    });

    await createNotification({ db, admin, identity, title: "Time Back request submitted", body: `${balanceMinutesLabel(selected.minutes)} is reserved while your request is reviewed.`, entityId: requestRef.id, subtype: "time_back_submitted", data: { timeBackRequestId: requestRef.id } });
    return { request: timeBackResponse(requestRef.id, { ...identity, ...selected, status: "pending", requestedAt: new Date() }), account: await loadAccount(db, identity) };
  }

  async function saveTimeBalancePolicy(payload, context) {
    const { identity } = await actorFor(context, payload);
    if (identity.role !== "owner") throw new HttpsError("permission-denied", "Only Owner can change Time Balance policy.");
    const current = await loadPolicy(db);
    const coverageMultiplier = Number(payload.coverageMultiplier);
    const thresholdMinutes = Number(payload.timeBackRequestThresholdMinutes);
    const educationMarginMinutes = Number(payload.educationMarginMinutes);
    const minimumOnDutyStaff = payload.minimumOnDutyStaff === null || payload.minimumOnDutyStaff === "" ? null : Number(payload.minimumOnDutyStaff);
    if (!Number.isFinite(coverageMultiplier) || coverageMultiplier <= 0 || coverageMultiplier > 5) throw new HttpsError("invalid-argument", "Coverage multiplier must be greater than zero.");
    if (!Number.isInteger(thresholdMinutes) || thresholdMinutes < FIXED_RULES.minimumTimeBackBlockMinutes) throw new HttpsError("invalid-argument", "Time Back threshold is invalid.");
    if (!Number.isInteger(educationMarginMinutes) || educationMarginMinutes < 0 || educationMarginMinutes > 24 * 60) throw new HttpsError("invalid-argument", "Education margin is invalid.");
    if (minimumOnDutyStaff !== null && (!Number.isInteger(minimumOnDutyStaff) || minimumOnDutyStaff < 0 || minimumOnDutyStaff > 10000)) throw new HttpsError("invalid-argument", "Minimum on-duty staff is invalid.");
    const nextRevision = current.policyRevision + 1;
    const now = admin.firestore.FieldValue.serverTimestamp();
    const payloadData = {
      schemaVersion: SCHEMA_VERSION,
      enabled: payload.enabled !== false,
      coverageMultiplier,
      timeBackRequestThresholdMinutes: thresholdMinutes,
      educationMarginMinutes,
      minimumOnDutyStaff,
      lineManagerManualAdjustmentsEnabled: payload.lineManagerManualAdjustmentsEnabled !== false,
      policyRevision: nextRevision,
      effectiveAt: now,
      updatedAt: now,
      updatedByEmployeeId: identity.employeeId,
      updatedByEmployeeDocumentId: identity.employeeDocumentId,
      updatedByName: identity.employeeName,
    };
    const batch = db.batch();
    batch.set(db.collection(COLLECTIONS.policy).doc(POLICY_DOC_ID), payloadData, { merge: false });
    batch.set(db.collection(COLLECTIONS.policyRevisions).doc(String(nextRevision).padStart(8, "0")), payloadData, { merge: false });
    await batch.commit();
    return { policy: serializePolicy({ ...payloadData, effectiveAt: new Date(), updatedAt: new Date() }) };
  }

  async function searchTimeBalanceEmployees(payload, context) {
    const { identity: actor } = await actorFor(context, payload);
    if (!["owner", "operation", "line_manager"].includes(actor.role)) throw new HttpsError("permission-denied", "Management access is required.");
    const term = clean(payload.term, 120).toLowerCase();
    const snap = await db.collection(COLLECTIONS.employees).where("isActive", "==", true).limit(500).get();
    let allowedIds = null;
    if (actor.role === "line_manager") allowedIds = await managerScopeIds(db, actor);
    const rows = [];
    for (const doc of snap.docs) {
      const target = employeeIdentity({ id: doc.id, data: doc.data() || {} }, canonicalEmployeeId, normalizeRole);
      if (target.role === "orientee") continue;
      if (allowedIds && !allowedIds.has(target.employeeId)) continue;
      const haystack = `${target.employeeName} ${target.employeeId} ${target.employeeIdNormalized}`.toLowerCase();
      if (term && !haystack.includes(term)) continue;
      const account = await loadAccount(db, target);
      rows.push({ ...account, role: target.role });
      if (rows.length >= 40) break;
    }
    return { employees: rows };
  }

  async function adjustTimeBalance(payload, context) {
    const { identity: actor } = await actorFor(context, payload);
    const policy = await loadPolicy(db);
    const target = await resolveEmployeeTarget(db, payload, canonicalEmployeeId, normalizeRole);
    if (!target || target.role === "orientee") throw new HttpsError("not-found", "Employee is not eligible for Time Balance.");
    await assertManualAdjustmentAccess(functions, db, actor, target, policy, normalizeRole);
    const direction = clean(payload.direction, 20).toLowerCase();
    const hours = Number(payload.hours);
    const reasonKey = clean(payload.reasonKey, 80).toLowerCase();
    const note = clean(payload.note, 600);
    if (!["add", "deduct"].includes(direction) || !Number.isFinite(hours) || hours <= 0 || hours > 240) throw new HttpsError("invalid-argument", "Enter valid adjustment hours.");
    if (!MANUAL_REASON_KEYS.has(reasonKey)) throw new HttpsError("invalid-argument", "Select a valid adjustment reason.");
    if (reasonKey === "other" && !note) throw new HttpsError("invalid-argument", "Add a note for Other.");
    const minutes = Math.round(hours * 60) * (direction === "deduct" ? -1 : 1);
    const movementId = db.collection(COLLECTIONS.ledger).doc().id;
    const reasonLabels = {
      schedule_correction: "Schedule Correction",
      meeting_education: "Meeting / Education",
      administrative_credit: "Administrative Credit",
      administrative_deduction: "Administrative Deduction",
      historical_balance_correction: "Historical Balance Correction",
      other: "Other",
    };
    const effectiveAtMs = payload.effectiveDate && isIsoDate(payload.effectiveDate) ? dateTimeMs(payload.effectiveDate, "12:00") : Date.now();
    let result;
    try {
      result = await postMovement({
        db, admin, identity: target, movementId, minutes,
        source: "manual_adjustment",
        sourceId: movementId,
        sourceRevision: 1,
        reason: reasonLabels[reasonKey],
        note,
        effectiveAt: admin.firestore.Timestamp.fromMillis(effectiveAtMs),
        createdBy: actor,
        metadata: { reasonKey },
        policySnapshot: { policyRevision: policy.policyRevision },
        protectReserved: direction === "deduct",
      });
    } catch (error) {
      if (clean(error?.message, 120) === "reserved_time_back_conflict") {
        throw new HttpsError("failed-precondition", "This deduction would use hours already reserved for a Time Back request. Cancel or complete the reserved request first.");
      }
      throw error;
    }
    if (result.posted) await createNotification({ db, admin, identity: target, title: "Time Balance updated", body: `${minutes > 0 ? "+" : "−"}${balanceMinutesLabel(minutes)} · ${reasonLabels[reasonKey]}`, entityId: movementId, subtype: "manual_adjustment" });
    return { movement: ledgerResponse(movementId, { minutes, source: "manual_adjustment", sourceId: movementId, reason: reasonLabels[reasonKey], note, effectiveAt: new Date(effectiveAtMs), createdAt: new Date(), createdByName: actor.employeeName }), account: await loadAccount(db, target) };
  }

  async function createCoverageOpportunity(payload, context) {
    const { identity: actor } = await actorFor(context, payload);
    const date = clean(payload.date, 10);
    const startTime = clean(payload.startTime, 5);
    const durationMode = clean(payload.durationMode, 20).toLowerCase();
    const coverageType = clean(payload.coverageType, 20).toLowerCase();
    const requested = {
      date,
      startTime,
      endDate: clean(payload.endDate, 10),
      endTime: clean(payload.endTime, 5),
      durationMode,
      coverageType,
    };
    if (!FIXED_RULES.allowedCoverageDurationModes.includes(durationMode)) throw new HttpsError("invalid-argument", "Select 6 hours, 12 hours, or Others.");
    if (!FIXED_RULES.allowedCoverageTypes.includes(coverageType)) throw new HttpsError("invalid-argument", "Select Shift, CCTT, or Admin coverage.");
    const interval = coverageIntervalFromFields(requested);
    if (!interval) throw new HttpsError("invalid-argument", "Select a valid whole-hour coverage period.");
    const durationMinutes = minutesBetween(interval.startMs, interval.endMs);
    if (durationMode === "other" && durationMinutes < FIXED_RULES.minimumCustomCoverageMinutes) throw new HttpsError("invalid-argument", "Others coverage must be at least 1 hour.");
    if (!coverageIntervalFitsCalendarDayCap(interval)) throw new HttpsError("invalid-argument", "Coverage cannot exceed 12 working hours in any calendar day.");
    await assertManagementForInterval(functions, db, actor, interval.startMs, interval.endMs, normalizeRole);
    const employeesNeeded = Number(payload.employeesNeeded);
    if (!Number.isInteger(employeesNeeded) || employeesNeeded < 1 || employeesNeeded > 100) throw new HttpsError("invalid-argument", "Employees needed must be a positive whole number.");
    const allowOvertime = payload.allowOvertime === true;
    const allowTimeBalance = payload.allowTimeBalance === true;
    if (!allowOvertime && !allowTimeBalance) throw new HttpsError("invalid-argument", "Enable at least one settlement option.");
    const ref = db.collection(COLLECTIONS.opportunities).doc();
    const now = admin.firestore.FieldValue.serverTimestamp();
    const coverageFields = {
      date: interval.date,
      endDate: interval.endDate,
      startTime: interval.startTime,
      endTime: interval.endTime,
      durationMode,
      coverageType,
      durationMinutes,
    };
    await ref.create({
      schemaVersion: SCHEMA_VERSION,
      ...coverageFields,
      employeesNeeded,
      allowOvertime,
      allowTimeBalance,
      status: payload.publish === true ? "open" : "draft",
      createdAt: now,
      updatedAt: now,
      ...(payload.publish === true ? { publishedAt: now } : {}),
      createdByEmployeeId: actor.employeeId,
      createdByEmployeeDocumentId: actor.employeeDocumentId,
      createdByName: actor.employeeName,
    });
    if (payload.publish === true) await notifyEligibleCoverageEmployees(ref.id);
    return { opportunity: opportunityResponse(ref.id, { ...coverageFields, employeesNeeded, allowOvertime, allowTimeBalance, status: payload.publish === true ? "open" : "draft", createdByName: actor.employeeName }) };
  }

  async function updateCoverageOpportunity(payload, context) {
    const { identity: actor } = await actorFor(context, payload);
    const id = clean(payload.opportunityId, 200);
    const ref = db.collection(COLLECTIONS.opportunities).doc(id);
    const snap = await ref.get();
    if (!snap.exists) throw new HttpsError("not-found", "Coverage opportunity was not found.");
    const current = snap.data() || {};
    const currentInterval = opportunityInterval(current);
    if (!currentInterval) throw new HttpsError("failed-precondition", "Coverage period is invalid.");
    await assertManagementForInterval(functions, db, actor, currentInterval.startMs, currentInterval.endMs, normalizeRole);
    const action = clean(payload.action, 30).toLowerCase();
    if (action === "publish") {
      if (clean(current.status, 40) !== "draft") throw new HttpsError("failed-precondition", "Only a draft can be published.");
      await ref.set({ status: "open", publishedAt: admin.firestore.FieldValue.serverTimestamp(), updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
      await notifyEligibleCoverageEmployees(id);
    } else if (action === "edit") {
      const currentStatus = clean(current.status, 40).toLowerCase();
      if (!["draft", "open", "filling"].includes(currentStatus)) throw new HttpsError("failed-precondition", "Closed coverage cannot be edited.");
      const claims = await loadClaimsForOpportunity(db, id);
      const activeClaims = claims.filter((claim) => !["declined", "cancelled", "canceled"].includes(clean(claim.status, 40).toLowerCase()));
      if (currentStatus !== "draft" && activeClaims.length) throw new HttpsError("failed-precondition", "Coverage with employee requests cannot be edited. Cancel it and create a replacement if the period must change.");
      const date = clean(payload.date, 10);
      const startTime = clean(payload.startTime, 5);
      const durationMode = clean(payload.durationMode, 20).toLowerCase();
      const coverageType = clean(payload.coverageType, 20).toLowerCase();
      if (!FIXED_RULES.allowedCoverageDurationModes.includes(durationMode)) throw new HttpsError("invalid-argument", "Select 6 hours, 12 hours, or Others.");
      if (!FIXED_RULES.allowedCoverageTypes.includes(coverageType)) throw new HttpsError("invalid-argument", "Select Shift, CCTT, or Admin coverage.");
      const interval = coverageIntervalFromFields({
        date,
        startTime,
        endDate: clean(payload.endDate, 10),
        endTime: clean(payload.endTime, 5),
        durationMode,
      });
      if (!interval) throw new HttpsError("invalid-argument", "Select a valid whole-hour coverage period.");
      const durationMinutes = minutesBetween(interval.startMs, interval.endMs);
      if (durationMode === "other" && durationMinutes < FIXED_RULES.minimumCustomCoverageMinutes) throw new HttpsError("invalid-argument", "Others coverage must be at least 1 hour.");
      if (!coverageIntervalFitsCalendarDayCap(interval)) throw new HttpsError("invalid-argument", "Coverage cannot exceed 12 working hours in any calendar day.");
      const employeesNeeded = Number(payload.employeesNeeded);
      if (!Number.isInteger(employeesNeeded) || employeesNeeded < 1 || employeesNeeded > 100) throw new HttpsError("invalid-argument", "Employees needed must be a positive whole number.");
      const allowOvertime = payload.allowOvertime === true;
      const allowTimeBalance = payload.allowTimeBalance === true;
      if (!allowOvertime && !allowTimeBalance) throw new HttpsError("invalid-argument", "Enable at least one settlement option.");
      await assertManagementForInterval(functions, db, actor, interval.startMs, interval.endMs, normalizeRole);
      const nextRevision = Math.max(Number(current.revision || 1), 1) + 1;
      await ref.set({
        date: interval.date,
        endDate: interval.endDate,
        startTime: interval.startTime,
        endTime: interval.endTime,
        durationMode,
        coverageType,
        durationMinutes,
        employeesNeeded,
        allowOvertime,
        allowTimeBalance,
        revision: nextRevision,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedByEmployeeId: actor.employeeId,
        updatedByName: actor.employeeName,
      }, { merge: true });
      // Coverage notification policy: availability is announced only on initial publish.
    } else if (action === "cancel") {
      if (["completed", "cancelled"].includes(clean(current.status, 40))) throw new HttpsError("failed-precondition", "Coverage is already closed.");
      const claims = await loadClaimsForOpportunity(db, id);
      const linkedClaim = claims.find((claim) => {
        const claimStatus = clean(claim.status, 40).toLowerCase();
        return !!clean(claim.linkedEventId, 200) && !["declined", "cancelled", "canceled"].includes(claimStatus);
      });
      if (linkedClaim) {
        throw new HttpsError("failed-precondition", "Cancel the linked Shift Event before cancelling this coverage.");
      }
      await ref.set({ status: "cancelled", cancelledAt: admin.firestore.FieldValue.serverTimestamp(), cancelledByEmployeeId: actor.employeeId, cancelledByName: actor.employeeName, updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
      await Promise.all(claims.filter((claim) => ["pending", "approved", "confirmed"].includes(clean(claim.status, 40))).map((claim) =>
        db.collection(COLLECTIONS.claims).doc(claim.id).set({ status: "cancelled", cancelledAt: admin.firestore.FieldValue.serverTimestamp(), updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true })
      ));
    } else {
      throw new HttpsError("invalid-argument", "Select a valid coverage action.");
    }
    const fresh = await ref.get();
    return { opportunity: opportunityResponse(id, fresh.data() || {}) };
  }

  async function decideCoverageClaim(payload, context) {
    const { identity: actor } = await actorFor(context, payload);
    const claimId = clean(payload.claimId, 200);
    const decision = clean(payload.decision, 20).toLowerCase();
    if (!["approve", "decline"].includes(decision)) throw new HttpsError("invalid-argument", "Select Approve or Decline.");
    const claimRef = db.collection(COLLECTIONS.claims).doc(claimId);
    const initialClaimSnap = await claimRef.get();
    if (!initialClaimSnap.exists) throw new HttpsError("not-found", "Coverage request was not found.");
    const initialClaim = initialClaimSnap.data() || {};
    const opportunityRef = db.collection(COLLECTIONS.opportunities).doc(clean(initialClaim.opportunityId, 200));
    const initialOpportunitySnap = await opportunityRef.get();
    if (!initialOpportunitySnap.exists) throw new HttpsError("failed-precondition", "Coverage opportunity no longer exists.");
    const initialOpportunity = { id: initialOpportunitySnap.id, ...(initialOpportunitySnap.data() || {}) };
    const initialClaimStartMs = readMillis(initialClaim.startAt);
    const initialClaimEndMs = readMillis(initialClaim.endAt);
    await assertManagementForInterval(functions, db, actor, initialClaimStartMs, initialClaimEndMs, normalizeRole);
    const target = await employeeByDocumentId(db, initialClaim.employeeDocumentId, canonicalEmployeeId, normalizeRole);
    if (!target) throw new HttpsError("failed-precondition", "Employee profile unavailable.");
    const employeeLockRefs = employeeScheduleLockRefs(db, target.employeeDocumentId, initialClaimStartMs, initialClaimEndMs);
    let assignedSeat = null;
    let appliedPolicy = null;
    let finalClaim = initialClaim;

    await db.runTransaction(async (transaction) => {
      const latestClaimSnap = await transaction.get(claimRef);
      const latestOpportunitySnap = await transaction.get(opportunityRef);
      const employeeLockSnaps = await Promise.all(employeeLockRefs.map((item) => transaction.get(item.ref)));
      if (!latestClaimSnap.exists || clean(latestClaimSnap.data()?.status, 40).toLowerCase() !== "pending") throw new HttpsError("failed-precondition", "This request has already been decided.");
      if (!latestOpportunitySnap.exists) throw new HttpsError("failed-precondition", "Coverage opportunity no longer exists.");
      const claim = { id: claimId, ...(latestClaimSnap.data() || {}) };
      const opportunity = { id: latestOpportunitySnap.id, ...(latestOpportunitySnap.data() || {}) };
      if (!COVERAGE_OPEN_STATUSES.has(clean(opportunity.status, 40).toLowerCase())) throw new HttpsError("failed-precondition", "Coverage is no longer open.");

      if (decision === "decline") {
        const now = admin.firestore.FieldValue.serverTimestamp();
        transaction.update(claimRef, {
          status: "declined",
          decisionReason: clean(payload.reason, 300),
          decidedAt: now,
          decidedByEmployeeId: actor.employeeId,
          decidedByName: actor.employeeName,
          updatedAt: now,
        });
        employeeLockRefs.forEach((item, index) => bumpLock(transaction, item.ref, employeeLockSnaps[index], admin, actor, "coverage_declined"));
        finalClaim = { ...claim, status: "declined", decisionReason: clean(payload.reason, 300) };
        return;
      }

      const currentClaimsSnap = await transaction.get(db.collection(COLLECTIONS.claims).where("opportunityId", "==", opportunity.id));
      const currentClaims = currentClaimsSnap.docs.map((doc) => ({ id: doc.id, ...(doc.data() || {}) }));
      const [policy, scheduleRaw] = await Promise.all([
        loadPolicy(db),
        loadEmployeeScheduleData(db, target),
      ]);
      const schedule = {
        ...scheduleRaw,
        coverageClaims: scheduleRaw.coverageClaims.filter((item) => item.id !== claimId),
      };
      const windows = await coverageEligibilityForEmployee({ db, opportunity, claims: currentClaims, identity: target, schedule });
      const claimStart = readMillis(claim.startAt);
      const claimEnd = readMillis(claim.endAt);
      const approvalContext = coverageRequestContextSnapshot(schedule, claimStart, claimEnd);
      const valid = windows.find((window) => Date.parse(window.startAt) === claimStart && Date.parse(window.endAt) === claimEnd);
      if (!valid) throw new HttpsError("failed-precondition", "Employee availability has changed and this request can no longer be approved.");

      for (let seat = 0; seat < Number(opportunity.employeesNeeded || 0); seat += 1) {
        const gaps = uncoveredSeatGaps(opportunity, currentClaims, seat);
        if (gaps.some((gap) => claimStart >= gap.startMs && claimEnd <= gap.endMs && validResidualGaps(subtractIntervals(gaps, [{ startMs: claimStart, endMs: claimEnd }])))) {
          assignedSeat = seat;
          break;
        }
      }
      if (assignedSeat == null) throw new HttpsError("failed-precondition", "That coverage period has just been filled.");
      const now = admin.firestore.FieldValue.serverTimestamp();
      transaction.update(claimRef, {
        status: "approved",
        seatIndex: assignedSeat,
        scheduleStatus: "pending_event",
        approvalDailyWorkBeforeMinutes: approvalContext.beforeMinutes,
        approvalDailyWorkAfterMinutes: approvalContext.afterMinutes,
        approvalNextShiftStartAt: approvalContext.nextShiftStartAt ? admin.firestore.Timestamp.fromDate(new Date(approvalContext.nextShiftStartAt)) : null,
        decidedAt: now,
        decidedByEmployeeId: actor.employeeId,
        decidedByName: actor.employeeName,
        updatedAt: now,
      });
      const futureClaims = currentClaims.map((item) => item.id === claimId ? { ...item, status: "approved", seatIndex: assignedSeat } : item);
      const nextStatus = opportunityStatusFromClaims(opportunity, futureClaims);
      transaction.set(opportunityRef, { status: nextStatus, updatedAt: now }, { merge: true });
      employeeLockRefs.forEach((item, index) => bumpLock(transaction, item.ref, employeeLockSnaps[index], admin, actor, "coverage_approved"));
      appliedPolicy = policy;
      finalClaim = { ...claim, status: "approved", seatIndex: assignedSeat, scheduleStatus: "pending_event", approvalDailyWorkBeforeMinutes: approvalContext.beforeMinutes, approvalDailyWorkAfterMinutes: approvalContext.afterMinutes, approvalNextShiftStartAt: approvalContext.nextShiftStartAt };
    });

    if (decision === "approve") {
      await createNotification({ db, admin, identity: target, title: "Coverage request approved", body: "Your coverage request has been approved.", entityId: claimId, subtype: "coverage_approved", data: { opportunityId: initialOpportunity.id, claimId } });
    }
    return { claim: claimResponse(claimId, { ...finalClaim, decidedAt: new Date() }), policy: appliedPolicy };
  }

  async function confirmCoverageSchedulePlacement(payload, context) {
    const { identity: actor } = await actorFor(context, payload);
    const claimId = clean(payload.claimId, 200);
    const claimRef = db.collection(COLLECTIONS.claims).doc(claimId);
    const initialSnap = await claimRef.get();
    if (!initialSnap.exists) throw new HttpsError("not-found", "Coverage request was not found.");
    const initial = initialSnap.data() || {};
    const opportunitySnap = await db.collection(COLLECTIONS.opportunities).doc(clean(initial.opportunityId, 200)).get();
    (opportunitySnap.exists ? opportunitySnap.data() || {} : {});
    const initialStartMs = readMillis(initial.startAt);
    const initialEndMs = readMillis(initial.endAt);
    await assertManagementForInterval(functions, db, actor, initialStartMs, initialEndMs, normalizeRole);
    const target = await employeeByDocumentId(db, initial.employeeDocumentId, canonicalEmployeeId, normalizeRole);
    if (!target) throw new HttpsError("failed-precondition", "Employee profile unavailable.");
    const employeeLockRefs = employeeScheduleLockRefs(db, target.employeeDocumentId, initialStartMs, initialEndMs);
    await db.runTransaction(async (transaction) => {
      const latestSnap = await transaction.get(claimRef);
      const lockSnaps = await Promise.all(employeeLockRefs.map((item) => transaction.get(item.ref)));
      if (!latestSnap.exists || clean(latestSnap.data()?.status, 40).toLowerCase() !== "approved") throw new HttpsError("failed-precondition", "Only approved coverage can be marked as scheduled.");
      const now = admin.firestore.FieldValue.serverTimestamp();
      transaction.update(claimRef, {
        status: "confirmed",
        scheduleStatus: "confirmed_manual_update",
        scheduledAt: now,
        scheduledByEmployeeId: actor.employeeId,
        scheduledByName: actor.employeeName,
        updatedAt: now,
      });
      employeeLockRefs.forEach((item, index) => bumpLock(transaction, item.ref, lockSnaps[index], admin, actor, "coverage_scheduled"));
    });
    // No scheduled push: Coverage notifications are limited to available + approved.
    const fresh = await claimRef.get();
    return { claim: claimResponse(claimId, fresh.data() || {}) };
  }

  async function completeCoverageClaim(payload, context) {
    const { identity: actor } = await actorFor(context, payload);
    const claimId = clean(payload.claimId, 200);
    const claimRef = db.collection(COLLECTIONS.claims).doc(claimId);
    const snap = await claimRef.get();
    if (!snap.exists) throw new HttpsError("not-found", "Coverage request was not found.");
    const claim = snap.data() || {};
    const opportunitySnap = await db.collection(COLLECTIONS.opportunities).doc(clean(claim.opportunityId, 200)).get();
    (opportunitySnap.exists ? opportunitySnap.data() || {} : {});
    await assertManagementForInterval(functions, db, actor, readMillis(claim.startAt), readMillis(claim.endAt), normalizeRole);
    if (!COVERAGE_COMPLETABLE_STATUSES.has(clean(claim.status, 40).toLowerCase())) throw new HttpsError("failed-precondition", "Confirm the schedule placement before completing this coverage.");
    const claimEndMs = readMillis(claim.endAt);
    if (claimEndMs && Date.now() < claimEndMs) throw new HttpsError("failed-precondition", "Coverage cannot be completed before the approved work period ends.");
    const actualWorkedMinutes = Math.round(Number(payload.actualWorkedMinutes));
    if (!Number.isInteger(actualWorkedMinutes) || actualWorkedMinutes < 0 || actualWorkedMinutes > Number(claim.minutes || 0)) throw new HttpsError("invalid-argument", "Enter valid actual worked minutes.");
    const target = await employeeByDocumentId(db, claim.employeeDocumentId, canonicalEmployeeId, normalizeRole);
    if (!target) throw new HttpsError("failed-precondition", "Employee profile unavailable.");
    const policy = await loadPolicy(db);
    const appliedCoverageMultiplier = Number(claim.coverageMultiplierSnapshot || policy.coverageMultiplier);
    const appliedPolicyRevision = Math.max(Number(claim.policyRevisionSnapshot || policy.policyRevision || 1), 1);
    const credited = clean(claim.settlement, 40) === "time_balance" ? Math.round(actualWorkedMinutes * appliedCoverageMultiplier) : 0;
    const movementId = stableId("coverage_credit", claimId);
    const accountRef = db.collection(COLLECTIONS.accounts).doc(target.employeeDocumentId);
    const ledgerRef = db.collection(COLLECTIONS.ledger).doc(movementId);


    await db.runTransaction(async (transaction) => {
      const reads = [transaction.get(claimRef)];
      if (credited > 0) reads.push(transaction.get(accountRef), transaction.get(ledgerRef));
      const results = await Promise.all(reads);
      const latestClaimSnap = results[0];
      if (!latestClaimSnap.exists || !COVERAGE_COMPLETABLE_STATUSES.has(clean(latestClaimSnap.data()?.status, 40).toLowerCase())) throw new HttpsError("failed-precondition", "Coverage is no longer ready for completion.");
      const now = admin.firestore.FieldValue.serverTimestamp();
      if (credited > 0) {
        const accountSnap = results[1];
        const movementSnap = results[2];
        if (movementSnap.exists) throw new HttpsError("failed-precondition", "Coverage completion was already recorded.");
        const raw = accountSnap.exists ? accountSnap.data() || {} : {};
        const posted = Math.round(Number(raw.postedMinutes || 0));
        const reserved = Math.max(Math.round(Number(raw.reservedTimeBackMinutes || 0)), 0);
        transaction.create(ledgerRef, {
          schemaVersion: SCHEMA_VERSION,
          employeeDocumentId: target.employeeDocumentId,
          employeeId: target.employeeId,
          employeeIdNormalized: target.employeeIdNormalized,
          employeeName: target.employeeName,
          minutes: credited,
          source: "coverage",
          sourceId: claimId,
          sourceRevision: 1,
          reason: "Open Coverage",
          note: "",
          reversalOf: "",
          effectiveAt: now,
          createdAt: now,
          createdByEmployeeId: actor.employeeId,
          createdByEmployeeDocumentId: actor.employeeDocumentId,
          createdByName: actor.employeeName,
          metadata: { opportunityId: claim.opportunityId, workedMinutes: actualWorkedMinutes, coverageMultiplier: appliedCoverageMultiplier },
          policySnapshot: { policyRevision: appliedPolicyRevision, coverageMultiplier: appliedCoverageMultiplier },
        });
        transaction.set(accountRef, {
          schemaVersion: SCHEMA_VERSION,
          employeeDocumentId: target.employeeDocumentId,
          employeeId: target.employeeId,
          employeeIdNormalized: target.employeeIdNormalized,
          employeeName: target.employeeName,
          postedMinutes: posted + credited,
          reservedTimeBackMinutes: reserved,
          updatedAt: now,
        }, { merge: true });
        }
      transaction.update(claimRef, {
        status: "completed",
        actualWorkedMinutes,
        completedAt: now,
        completedByEmployeeId: actor.employeeId,
        completedByName: actor.employeeName,
        updatedAt: now,
      });
    });

    // No completion push: Coverage notifications are limited to available + approved.
    return { claim: claimResponse(claimId, { ...claim, status: "completed", actualWorkedMinutes, completedAt: new Date() }), account: await loadAccount(db, target) };
  }

  async function decideTimeBackRequest(payload, context) {
    const { identity: actor } = await actorFor(context, payload);
    const requestId = clean(payload.requestId, 200);
    const decision = clean(payload.decision, 20).toLowerCase();
    if (!["approve", "decline"].includes(decision)) throw new HttpsError("invalid-argument", "Select Approve or Decline.");
    const requestRef = db.collection(COLLECTIONS.timeBack).doc(requestId);
    const initialSnap = await requestRef.get();
    if (!initialSnap.exists) throw new HttpsError("not-found", "Time Back request was not found.");
    const initialRequest = initialSnap.data() || {};
    const initialStartMs = readMillis(initialRequest.startAt);
    const initialEndMs = readMillis(initialRequest.endAt);
    await assertManagementForInterval(functions, db, actor, initialStartMs, initialEndMs, normalizeRole);
    const target = await employeeByDocumentId(db, initialRequest.employeeDocumentId, canonicalEmployeeId, normalizeRole);
    if (!target) throw new HttpsError("failed-precondition", "Employee profile unavailable.");
    const accountRef = db.collection(COLLECTIONS.accounts).doc(target.employeeDocumentId);
    const employeeLockRefs = employeeScheduleLockRefs(db, target.employeeDocumentId, initialStartMs, initialEndMs);
    const capacityLockRef = db.collection(COLLECTIONS.capacityLocks).doc(timeBackCapacityLockId(initialRequest.date, initialRequest.shift));
    let approvedOption = null;

    if (decision === "decline") {
      await db.runTransaction(async (transaction) => {
        const requestSnap = await transaction.get(requestRef);
        const accountSnap = await transaction.get(accountRef);
        const employeeLockSnaps = await Promise.all(employeeLockRefs.map((item) => transaction.get(item.ref)));
        if (!requestSnap.exists || clean(requestSnap.data()?.status, 40).toLowerCase() !== "pending") throw new HttpsError("failed-precondition", "This request has already been decided.");
        const request = requestSnap.data() || {};
        const raw = accountSnap.exists ? accountSnap.data() || {} : {};
        const reserved = Math.max(Math.round(Number(raw.reservedTimeBackMinutes || 0)) - Number(request.minutes || 0), 0);
        const now = admin.firestore.FieldValue.serverTimestamp();
        transaction.update(requestRef, { status: "declined", decisionReason: clean(payload.reason, 300), decidedAt: now, decidedByEmployeeId: actor.employeeId, decidedByName: actor.employeeName, updatedAt: now });
        transaction.set(accountRef, { reservedTimeBackMinutes: reserved, updatedAt: now }, { merge: true });
        employeeLockRefs.forEach((item, index) => bumpLock(transaction, item.ref, employeeLockSnaps[index], admin, actor, "time_back_declined"));
      });
      await createNotification({ db, admin, identity: target, title: "Time Back request declined", body: clean(payload.reason, 180) || "Your Time Back request was not approved.", entityId: requestId, subtype: "time_back_declined", data: { timeBackRequestId: requestId } });
      return { request: timeBackResponse(requestId, { ...initialRequest, status: "declined", decisionReason: payload.reason, decidedAt: new Date() }), account: await loadAccount(db, target) };
    }

    const policy = await loadPolicy(db);
    await db.runTransaction(async (transaction) => {
      const requestSnap = await transaction.get(requestRef);
      const accountSnap = await transaction.get(accountRef);
      const employeeLockSnaps = await Promise.all(employeeLockRefs.map((item) => transaction.get(item.ref)));
      const capacityLockSnap = await transaction.get(capacityLockRef);
      if (!requestSnap.exists || clean(requestSnap.data()?.status, 40).toLowerCase() !== "pending") throw new HttpsError("failed-precondition", "This request has already been decided.");
      const request = requestSnap.data() || {};
      const raw = accountSnap.exists ? accountSnap.data() || {} : {};
      const posted = Math.round(Number(raw.postedMinutes || 0));
      const reserved = Math.max(Math.round(Number(raw.reservedTimeBackMinutes || 0)), 0);
      if (reserved < Number(request.minutes || 0) || posted < reserved) throw new HttpsError("failed-precondition", "The employee Time Balance reservation is no longer valid.");
      const revalidationAvailable = posted - reserved + Number(request.minutes || 0);
      const options = await loadTimeBackOptionsForIdentity({
        db,
        identity: target,
        policy,
        availableOverrideMinutes: revalidationAvailable,
        excludeTimeBackRequestId: requestId,
      });
      const valid = matchesTimeBackOption(options, timestampIso(request.startAt), timestampIso(request.endAt));
      if (!valid) throw new HttpsError("failed-precondition", "Coverage has changed and this Time Back request can no longer be approved.");
      approvedOption = valid;
      const now = admin.firestore.FieldValue.serverTimestamp();
      transaction.update(requestRef, {
        status: "approved",
        scheduleStatus: "pending_manual_update",
        approvedOnDutyStaff: valid.onDutyStaff,
        approvedMinimumOnDutyStaff: valid.minimumOnDutyStaff,
        decidedAt: now,
        decidedByEmployeeId: actor.employeeId,
        decidedByName: actor.employeeName,
        updatedAt: now,
      });
      employeeLockRefs.forEach((item, index) => bumpLock(transaction, item.ref, employeeLockSnaps[index], admin, actor, "time_back_approved"));
      bumpLock(transaction, capacityLockRef, capacityLockSnap, admin, actor, "time_back_capacity_reserved");
    });
    await createNotification({ db, admin, identity: target, title: "Time Back request approved", body: `${balanceMinutesLabel(initialRequest.minutes)} is approved. Operation will update the schedule before it is confirmed.`, entityId: requestId, subtype: "time_back_approved", data: { timeBackRequestId: requestId } });
    return { request: timeBackResponse(requestId, { ...initialRequest, status: "approved", approvedOnDutyStaff: approvedOption?.onDutyStaff, decidedAt: new Date() }), account: await loadAccount(db, target) };
  }

  async function markTimeBackScheduled(payload, context) {
    const { identity: actor } = await actorFor(context, payload);
    const requestId = clean(payload.requestId, 200);
    const requestRef = db.collection(COLLECTIONS.timeBack).doc(requestId);
    const initialSnap = await requestRef.get();
    if (!initialSnap.exists) throw new HttpsError("not-found", "Time Back request was not found.");
    const initial = initialSnap.data() || {};
    const initialStartMs = readMillis(initial.startAt);
    const initialEndMs = readMillis(initial.endAt);
    await assertManagementForInterval(functions, db, actor, initialStartMs, initialEndMs, normalizeRole);
    const target = await employeeByDocumentId(db, initial.employeeDocumentId, canonicalEmployeeId, normalizeRole);
    if (!target) throw new HttpsError("failed-precondition", "Employee profile unavailable.");
    const employeeLockRefs = employeeScheduleLockRefs(db, target.employeeDocumentId, initialStartMs, initialEndMs);
    await db.runTransaction(async (transaction) => {
      const latestSnap = await transaction.get(requestRef);
      const employeeLockSnaps = await Promise.all(employeeLockRefs.map((item) => transaction.get(item.ref)));
      if (!latestSnap.exists || clean(latestSnap.data()?.status, 40).toLowerCase() !== "approved") throw new HttpsError("failed-precondition", "Only approved Time Back can be marked as scheduled.");
      const now = admin.firestore.FieldValue.serverTimestamp();
      transaction.update(requestRef, {
        status: "scheduled",
        scheduleStatus: "confirmed_manual_update",
        scheduledAt: now,
        scheduledByEmployeeId: actor.employeeId,
        scheduledByName: actor.employeeName,
        updatedAt: now,
      });
      employeeLockRefs.forEach((item, index) => bumpLock(transaction, item.ref, employeeLockSnaps[index], admin, actor, "time_back_scheduled"));
    });
    await createNotification({ db, admin, identity: target, title: "Time Back scheduled", body: `${balanceMinutesLabel(initial.minutes)} has been placed in your schedule.`, entityId: requestId, subtype: "time_back_scheduled", data: { timeBackRequestId: requestId } });
    const fresh = await requestRef.get();
    return { request: timeBackResponse(requestId, fresh.data() || {}), account: await loadAccount(db, target) };
  }

  async function cancelTimeBackRequest(payload, context) {
    const { identity: actor } = await actorFor(context, payload);
    const requestId = clean(payload.requestId, 200);
    const ref = db.collection(COLLECTIONS.timeBack).doc(requestId);
    const snap = await ref.get();
    if (!snap.exists) throw new HttpsError("not-found", "Time Back request was not found.");
    const request = snap.data() || {};
    const target = await employeeByDocumentId(db, request.employeeDocumentId, canonicalEmployeeId, normalizeRole);
    if (!target) throw new HttpsError("failed-precondition", "Employee profile unavailable.");
    const initialStatus = clean(request.status, 40).toLowerCase();
    const requestStartMs = readMillis(request.startAt);
    const requestEndMs = readMillis(request.endAt);
    const isSelfPending = actor.employeeDocumentId === target.employeeDocumentId && initialStatus === "pending";
    if (!isSelfPending) await assertManagementForInterval(functions, db, actor, requestStartMs, requestEndMs, normalizeRole);
    if (!TIME_BACK_RESERVATION_STATUSES.has(initialStatus)) throw new HttpsError("failed-precondition", "This request can no longer be cancelled.");
    const accountRef = db.collection(COLLECTIONS.accounts).doc(target.employeeDocumentId);
    const employeeLockRefs = employeeScheduleLockRefs(db, target.employeeDocumentId, requestStartMs, requestEndMs);
    const capacityLockRef = db.collection(COLLECTIONS.capacityLocks).doc(timeBackCapacityLockId(request.date, request.shift));
    await db.runTransaction(async (transaction) => {
      const latest = await transaction.get(ref);
      const accountSnap = await transaction.get(accountRef);
      const employeeLockSnaps = await Promise.all(employeeLockRefs.map((item) => transaction.get(item.ref)));
      const capacityLockSnap = await transaction.get(capacityLockRef);
      const latestStatus = clean(latest.data()?.status, 40).toLowerCase();
      if (!TIME_BACK_RESERVATION_STATUSES.has(latestStatus)) throw new HttpsError("failed-precondition", "This request can no longer be cancelled.");
      if (actor.employeeDocumentId === target.employeeDocumentId && latestStatus !== "pending") throw new HttpsError("permission-denied", "Only management can cancel approved Time Back.");
      const latestRequest = latest.data() || {};
      const raw = accountSnap.exists ? accountSnap.data() || {} : {};
      const reserved = Math.max(Math.round(Number(raw.reservedTimeBackMinutes || 0)) - Number(latestRequest.minutes || 0), 0);
      const now = admin.firestore.FieldValue.serverTimestamp();
      transaction.update(ref, { status: "cancelled", cancelledAt: now, cancelledByEmployeeId: actor.employeeId, cancelledByName: actor.employeeName, updatedAt: now });
      transaction.set(accountRef, { reservedTimeBackMinutes: reserved, updatedAt: now }, { merge: true });
      employeeLockRefs.forEach((item, index) => bumpLock(transaction, item.ref, employeeLockSnaps[index], admin, actor, "time_back_cancelled"));
      if (TIME_BACK_CAPACITY_STATUSES.has(latestStatus)) bumpLock(transaction, capacityLockRef, capacityLockSnap, admin, actor, "time_back_capacity_released");
    });
    await createNotification({ db, admin, identity: target, title: "Scheduled Time Back cancelled", body: `${balanceMinutesLabel(request.minutes)} has been returned to your available balance.`, entityId: requestId, subtype: "time_back_cancelled", data: { timeBackRequestId: requestId } });
    return { request: timeBackResponse(requestId, { ...request, status: "cancelled", cancelledAt: new Date() }), account: await loadAccount(db, target) };
  }

  async function completeTimeBackRequest(payload, context) {
    const { identity: actor } = await actorFor(context, payload);
    const requestId = clean(payload.requestId, 200);
    const requestRef = db.collection(COLLECTIONS.timeBack).doc(requestId);
    const snap = await requestRef.get();
    if (!snap.exists) throw new HttpsError("not-found", "Time Back request was not found.");
    const request = snap.data() || {};
    await assertManagementForInterval(functions, db, actor, readMillis(request.startAt), readMillis(request.endAt), normalizeRole);
    if (!TIME_BACK_COMPLETABLE_STATUSES.has(clean(request.status, 40).toLowerCase())) throw new HttpsError("failed-precondition", "Confirm the schedule update before completing Time Back.");
    const requestEndMs = readMillis(request.endAt);
    if (requestEndMs && Date.now() < requestEndMs) throw new HttpsError("failed-precondition", "Time Back cannot be completed before the approved period ends.");
    const target = await employeeByDocumentId(db, request.employeeDocumentId, canonicalEmployeeId, normalizeRole);
    if (!target) throw new HttpsError("failed-precondition", "Employee profile unavailable.");
    const movementId = stableId("time_back_used", requestId);
    const accountRef = db.collection(COLLECTIONS.accounts).doc(target.employeeDocumentId);
    const ledgerRef = db.collection(COLLECTIONS.ledger).doc(movementId);
    await db.runTransaction(async (transaction) => {
      const [latestRequest, accountSnap, movementSnap] = await Promise.all([transaction.get(requestRef), transaction.get(accountRef), transaction.get(ledgerRef)]);
      if (!TIME_BACK_COMPLETABLE_STATUSES.has(clean(latestRequest.data()?.status, 40).toLowerCase())) throw new HttpsError("failed-precondition", "Time Back is no longer ready for completion.");
      if (movementSnap.exists) return;
      const raw = accountSnap.exists ? accountSnap.data() || {} : {};
      const posted = Math.round(Number(raw.postedMinutes || 0));
      const reserved = Math.max(Math.round(Number(raw.reservedTimeBackMinutes || 0)), 0);
      const minutes = Number(request.minutes || 0);
      const now = admin.firestore.FieldValue.serverTimestamp();
      transaction.create(ledgerRef, {
        schemaVersion: SCHEMA_VERSION,
        employeeDocumentId: target.employeeDocumentId,
        employeeId: target.employeeId,
        employeeIdNormalized: target.employeeIdNormalized,
        employeeName: target.employeeName,
        minutes: -minutes,
        source: "time_back",
        sourceId: requestId,
        sourceRevision: 1,
        reason: "Time Back",
        note: "",
        reversalOf: "",
        effectiveAt: now,
        createdAt: now,
        createdByEmployeeId: actor.employeeId,
        createdByEmployeeDocumentId: actor.employeeDocumentId,
        createdByName: actor.employeeName,
        metadata: { date: request.date, startAt: timestampIso(request.startAt), endAt: timestampIso(request.endAt) },
      });
      transaction.set(accountRef, { postedMinutes: posted - minutes, reservedTimeBackMinutes: Math.max(reserved - minutes, 0), updatedAt: now }, { merge: true });
      transaction.update(requestRef, { status: "completed", completedAt: now, completedByEmployeeId: actor.employeeId, completedByName: actor.employeeName, updatedAt: now });
    });
    await createNotification({ db, admin, identity: target, title: "Time Balance updated", body: `${balanceMinutesLabel(request.minutes)} used for Time Back.`, entityId: movementId, subtype: "time_back_completed", data: { timeBackRequestId: requestId } });
    return { request: timeBackResponse(requestId, { ...request, status: "completed", completedAt: new Date() }), account: await loadAccount(db, target) };
  }

  async function loadTimeBalanceManagement(payload, context) {
    const { identity: actor } = await actorFor(context, payload, { allowViewAs: true });
    const role = actor.role;
    const directManager = role === "owner" || role === "operation";
    const loadManagementRows = () => Promise.all([
      db.collection(COLLECTIONS.opportunities).limit(100).get(),
      db.collection(COLLECTIONS.claims).limit(300).get(),
      db.collection(COLLECTIONS.timeBack).limit(300).get(),
    ]);

    if (directManager) {
      const [policy, rows] = await Promise.all([loadPolicy(db), loadManagementRows()]);
      const [opportunitySnap, claimSnap, timeBackSnap] = rows;
      const opportunities = opportunitySnap.docs.map((doc) => opportunityResponse(doc.id, doc.data() || {}));
      const opportunityIds = new Set(opportunities.map((row) => row.id));
      const coverageClaims = claimSnap.docs
        .map((doc) => ({ id: doc.id, ...(doc.data() || {}) }))
        .filter((claim) => opportunityIds.has(clean(claim.opportunityId, 200)))
        .map((claim) => claimResponse(claim.id, claim));
      const timeBackRequests = timeBackSnap.docs.map((doc) => timeBackResponse(doc.id, doc.data() || {}));
      return {
        canManage: true,
        source: role,
        canManageCoverage: true,
        canApproveTimeBack: true,
        canEditPolicy: role === "owner",
        canManualAdjust: true,
        policy,
        opportunities: opportunities.sort((a, b) => `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`)),
        coverageClaims: coverageClaims.sort((a, b) => (Date.parse(b.createdAt || "") || 0) - (Date.parse(a.createdAt || "") || 0)),
        timeBackRequests: timeBackRequests.sort((a, b) => (Date.parse(b.requestedAt || "") || 0) - (Date.parse(a.requestedAt || "") || 0)),
      };
    }

    const today = todayIsoRiyadh();
    const [todayCapability, policy] = await Promise.all([
      managementCapabilityForDate(db, actor, today, normalizeRole),
      loadPolicy(db),
    ]);
    if (role === "line_manager" && !todayCapability.allowed) {
      return {
        canManage: true,
        source: role,
        canManageCoverage: false,
        canApproveTimeBack: false,
        canEditPolicy: false,
        canManualAdjust: policy.lineManagerManualAdjustmentsEnabled,
        policy,
        opportunities: [],
        coverageClaims: [],
        timeBackRequests: [],
      };
    }
    if (!todayCapability.allowed) {
      return { canManage: false, source: "", opportunities: [], coverageClaims: [], timeBackRequests: [], policy };
    }
    const [opportunitySnap, claimSnap, timeBackSnap] = await loadManagementRows();
    const opportunities = opportunitySnap.docs.map((doc) => ({ id: doc.id, ...(doc.data() || {}) }));
    const timeBackRows = timeBackSnap.docs.map((doc) => ({ id: doc.id, ...(doc.data() || {}) }));
    const opportunityDates = opportunities.flatMap((row) => {
      const interval = opportunityInterval(row);
      return interval ? intervalCalendarDates(interval.startMs, interval.endMs) : [clean(row.date, 10)];
    });
    const capabilityByDate = await managementCapabilitiesForDates(
      db,
      actor,
      [...opportunityDates, ...timeBackRows.map((row) => row.date)].filter((date) => date !== today),
      normalizeRole,
    );
    capabilityByDate.set(today, todayCapability);
    const visibleOpportunities = opportunities
      .filter((opportunity) => {
        const interval = opportunityInterval(opportunity);
        const dates = interval ? intervalCalendarDates(interval.startMs, interval.endMs) : [clean(opportunity.date, 10)];
        return dates.length > 0 && dates.every((date) => capabilityByDate.get(date)?.allowed === true);
      })
      .map((opportunity) => opportunityResponse(opportunity.id, opportunity));
    const visibleOpportunityIds = new Set(visibleOpportunities.map((row) => row.id));
    const coverageClaims = claimSnap.docs.map((doc) => ({ id: doc.id, ...(doc.data() || {}) })).filter((claim) => visibleOpportunityIds.has(clean(claim.opportunityId, 200))).map((claim) => claimResponse(claim.id, claim));
    const visibleTimeBack = timeBackRows
      .filter((request) => capabilityByDate.get(clean(request.date, 10))?.allowed === true)
      .map((request) => timeBackResponse(request.id, request));
    return {
      canManage: true,
      source: todayCapability.source,
      canManageCoverage: todayCapability.source === "on_call",
      canApproveTimeBack: todayCapability.source === "on_call",
      canEditPolicy: false,
      canManualAdjust: role === "line_manager" ? policy.lineManagerManualAdjustmentsEnabled : false,
      policy,
      opportunities: visibleOpportunities.sort((a, b) => `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`)),
      coverageClaims: coverageClaims.sort((a, b) => (Date.parse(b.createdAt || "") || 0) - (Date.parse(a.createdAt || "") || 0)),
      timeBackRequests: visibleTimeBack.sort((a, b) => (Date.parse(b.requestedAt || "") || 0) - (Date.parse(a.requestedAt || "") || 0)),
    };
  }

  async function previewLegacyTimeBalanceMigration(payload, context) {
    const { identity: actor } = await actorFor(context, payload);
    if (actor.role !== "owner") throw new HttpsError("permission-denied", "Only the Owner can preview the legacy Time Balance import.");
    const plan = await buildLegacyMigrationPlan(db, canonicalEmployeeId, normalizeRole);
    const migrationRef = db.collection(COLLECTIONS.migrations).doc("legacy_staff_balance_v1");
    const migrationSnap = await migrationRef.get();
    const migration = migrationSnap.exists ? migrationSnap.data() || {} : {};
    return {
      sourceFileName: plan.sourceFileName,
      sourceFileSha256: plan.sourceFileSha256,
      sourceSheet: plan.sourceSheet,
      rowCount: plan.rowCount,
      totalMinutes: plan.totalMinutes,
      matchedRows: plan.matched.length,
      unmatched: plan.unmatched,
      ambiguous: plan.ambiguous,
      nameWarnings: plan.nameWarnings,
      employeeTotals: plan.employeeTotals,
      importable: plan.importable,
      migrationStatus: clean(migration.status, 40) || "not_started",
      importedRows: Math.max(Number(migration.importedRows || 0), 0),
      completedAt: timestampIso(migration.completedAt),
    };
  }

  async function commitLegacyTimeBalanceMigration(payload, context) {
    const { identity: actor } = await actorFor(context, payload);
    if (actor.role !== "owner") throw new HttpsError("permission-denied", "Only the Owner can import legacy Time Balance movements.");
    const expectedSha = clean(legacyTimeBalanceSeed?.sourceFileSha256, 100).toUpperCase();
    const confirmedSha = clean(payload.confirmSourceFileSha256, 100).toUpperCase();
    if (!expectedSha || confirmedSha !== expectedSha) {
      throw new HttpsError("failed-precondition", "Legacy balance source confirmation does not match the audited file.");
    }
    const plan = await buildLegacyMigrationPlan(db, canonicalEmployeeId, normalizeRole);
    if (!plan.importable) {
      throw new HttpsError("failed-precondition", `Legacy balance import is blocked: ${plan.unmatched.length} unmatched and ${plan.ambiguous.length} ambiguous rows require resolution.`);
    }
    const migrationRef = db.collection(COLLECTIONS.migrations).doc("legacy_staff_balance_v1");
    const migrationSnap = await migrationRef.get();
    const existingMigration = migrationSnap.exists ? migrationSnap.data() || {} : {};
    if (clean(existingMigration.status, 40) === "completed" && clean(existingMigration.sourceFileSha256, 100).toUpperCase() === expectedSha) {
      return {
        completed: true,
        alreadyCompleted: true,
        importedRows: Math.max(Number(existingMigration.importedRows || 0), 0),
        skippedRows: plan.rowCount,
        sourceFileSha256: expectedSha,
      };
    }
    await migrationRef.set({
      schemaVersion: SCHEMA_VERSION,
      status: "running",
      sourceFileName: plan.sourceFileName,
      sourceFileSha256: expectedSha,
      sourceSheet: plan.sourceSheet,
      rowCount: plan.rowCount,
      totalMinutes: plan.totalMinutes,
      startedAt: admin.firestore.FieldValue.serverTimestamp(),
      startedByEmployeeId: actor.employeeId,
      startedByEmployeeDocumentId: actor.employeeDocumentId,
      startedByName: actor.employeeName,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });

    let importedRows = 0;
    let skippedRows = 0;
    const touched = new Map();
    for (const row of plan.matched) {
      const movementId = stableId("legacy_staff_balance_v1", expectedSha, row.sourceRow);
      const result = await postMovement({
        db,
        admin,
        identity: row.identity,
        movementId,
        minutes: row.balanceMinutes,
        source: "legacy_balance",
        sourceId: movementId,
        sourceRevision: 1,
        reason: row.reason || "Legacy Balance",
        note: "Imported from the audited Staff Balance source.",
        createdBy: actor,
        metadata: {
          sourceFileName: plan.sourceFileName,
          sourceFileSha256: expectedSha,
          sourceSheet: plan.sourceSheet,
          sourceRow: row.sourceRow,
          kfmcIdRaw: row.kfmcIdRaw,
          kfmcIdCanonical: row.kfmcIdCanonical,
          sourceStaffName: row.staffName,
          period: row.period,
          year: row.year,
          legacyFinalValue: true,
        },
      });
      if (result.posted) {
        importedRows += 1;
        touched.set(row.identity.employeeDocumentId, row.identity);
      } else {
        skippedRows += 1;
      }
    }

    await migrationRef.set({
      status: "completed",
      importedRows: plan.rowCount,
      newlyImportedRows: importedRows,
      skippedRows,
      employeeCount: plan.employeeTotals.length,
      completedAt: admin.firestore.FieldValue.serverTimestamp(),
      completedByEmployeeId: actor.employeeId,
      completedByEmployeeDocumentId: actor.employeeDocumentId,
      completedByName: actor.employeeName,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });

    for (const identity of touched.values()) {
      const account = await loadAccount(db, identity);
      await createNotification({
        db, admin, identity,
        title: "Time Balance is ready",
        body: `Your historical balance is now available in DutySync: ${balanceMinutesLabel(account.postedMinutes)}.`,
        entityId: "legacy_staff_balance_v1",
        subtype: "legacy_balance_loaded",
        data: { migrationId: "legacy_staff_balance_v1" },
      });
    }
    return {
      completed: true,
      alreadyCompleted: false,
      importedRows,
      skippedRows,
      employeeCount: plan.employeeTotals.length,
      sourceFileSha256: expectedSha,
    };
  }

  async function loadEducationTimeBalanceSettings(payload, context) {
    const { identity: actor } = await actorFor(context, payload);
    const activityId = clean(payload.activityId, 200);
    const policy = await loadPolicy(db);
    if (!activityId) {
      if (!["owner", "operation", "line_manager"].includes(actor.role)) {
        throw new HttpsError("permission-denied", "Education Time Balance settings are restricted to Activity managers.");
      }
      return {
        settings: educationSettingsResponse("", {}),
        locked: false,
        educationMarginMinutes: policy.educationMarginMinutes,
        policyRevision: policy.policyRevision,
      };
    }
    const activitySnap = await db.collection(COLLECTIONS.educationActivities).doc(activityId).get();
    if (!activitySnap.exists) throw new HttpsError("not-found", "Education Activity is unavailable.");
    const activity = activitySnap.data() || {};
    if (!educationActivityManagedBy(actor, activity)) {
      throw new HttpsError("permission-denied", "You cannot change Time Balance settings for this Activity.");
    }
    const [settings, lock] = await Promise.all([
      loadEducationSettings(db, activityId),
      educationSettingsLockState(db, activityId),
    ]);
    return {
      settings,
      locked: lock.started,
      educationMarginMinutes: policy.educationMarginMinutes,
      policyRevision: policy.policyRevision,
    };
  }

  async function saveEducationTimeBalanceSettings(payload, context) {
    const { identity: actor } = await actorFor(context, payload);
    const activityId = clean(payload.activityId, 200);
    if (!activityId) throw new HttpsError("invalid-argument", "Select a valid Education Activity.");
    const enabled = payload.enabled === true;
    const maxCreditHours = Number(payload.maxCreditHours || 0);
    if (enabled && (!Number.isFinite(maxCreditHours) || maxCreditHours <= 0 || maxCreditHours > 24)) {
      throw new HttpsError("invalid-argument", "Maximum session credit must be greater than 0 and no more than 24 hours.");
    }
    const maxCreditMinutes = enabled ? Math.max(Math.round(maxCreditHours * 60), 1) : 0;
    const activityRef = db.collection(COLLECTIONS.educationActivities).doc(activityId);
    const settingsRef = db.collection(COLLECTIONS.educationSettings).doc(activityId);
    const sessionQuery = db.collection(COLLECTIONS.educationSessions).where("activityId", "==", activityId).limit(1000);
    const result = await db.runTransaction(async (transaction) => {
      const [activitySnap, settingsSnap, sessionsSnap] = await Promise.all([
        transaction.get(activityRef),
        transaction.get(settingsRef),
        transaction.get(sessionQuery),
      ]);
      if (!activitySnap.exists) throw new HttpsError("not-found", "Education Activity is unavailable.");
      const activity = activitySnap.data() || {};
      if (!educationActivityManagedBy(actor, activity)) {
        throw new HttpsError("permission-denied", "You cannot change Time Balance settings for this Activity.");
      }
      const started = sessionsSnap.docs.some((doc) => {
        const row = doc.data() || {};
        return !!row.actualStartedAt || ["attendance_open", "in_progress", "ending", "completed"].includes(clean(row.status, 40));
      });
      if (started) throw new HttpsError("failed-precondition", "Time Balance credit settings are locked after the first session starts.");
      const previous = settingsSnap.exists ? settingsSnap.data() || {} : {};
      const revision = Math.max(clampInteger(previous.revision || 0, 0, 1000000000) + 1, 1);
      const now = admin.firestore.FieldValue.serverTimestamp();
      transaction.set(settingsRef, {
        schemaVersion: SCHEMA_VERSION,
        activityId,
        enabled,
        maxCreditMinutes,
        revision,
        updatedAt: now,
        updatedByEmployeeId: actor.employeeId,
        updatedByEmployeeDocumentId: actor.employeeDocumentId,
        updatedByName: actor.employeeName,
        ...(settingsSnap.exists ? {} : { createdAt: now }),
      }, { merge: true });
      return { enabled, maxCreditMinutes, revision };
    });
    const policy = await loadPolicy(db);
    return {
      settings: educationSettingsResponse(activityId, result),
      locked: false,
      educationMarginMinutes: policy.educationMarginMinutes,
      policyRevision: policy.policyRevision,
    };
  }

  async function notifyEligibleCoverageEmployees(opportunityId, subtype = "coverage_available") {
    const opportunitySnap = await db.collection(COLLECTIONS.opportunities).doc(opportunityId).get();
    if (!opportunitySnap.exists) return { notified: 0 };
    const opportunity = { id: opportunityId, ...(opportunitySnap.data() || {}) };
    if (!COVERAGE_OPEN_STATUSES.has(clean(opportunity.status, 40))) return { notified: 0 };
    const [policy, employeeSnap, claims] = await Promise.all([
      loadPolicy(db),
      db.collection(COLLECTIONS.employees).where("isActive", "==", true).get(),
      loadClaimsForOpportunity(db, opportunityId),
    ]);
    const identities = employeeSnap.docs
      .map((doc) => employeeIdentity({ id: doc.id, data: doc.data() || {} }, canonicalEmployeeId, normalizeRole))
      .filter((identity) => identity.role !== "orientee" && activeEmployee(identity, evaluateEmployeeAccess, todayIsoRiyadh));
    const schedules = await loadScheduleDataForIdentities(db, identities);
    const eligible = [];
    for (const identity of identities) {
      const schedule = schedules.get(identity.employeeDocumentId);
      if (!schedule) continue;
      const windows = await coverageEligibilityForEmployee({ db, opportunity, claims, identity, schedule });
      if (windows.length) eligible.push(identity);
    }
    for (let offset = 0; offset < eligible.length; offset += 25) {
      await Promise.all(eligible.slice(offset, offset + 25).map((identity) => createNotification({
        db, admin, identity,
        title: "New coverage opportunity",
        body: `${coverageTypeLabel(opportunity.coverageType)} · ${opportunity.date}${clean(opportunity.endDate, 10) && opportunity.endDate !== opportunity.date ? ` → ${opportunity.endDate}` : ""} · ${opportunity.startTime}–${opportunity.endTime} · ${balanceMinutesLabel(opportunity.durationMinutes)}`,
        entityId: opportunityId,
        subtype,
        data: { opportunityId },
      })));
    }
    return { notified: eligible.length, policyRevision: policy.policyRevision };
  }

  const reconcileEducationSessionCredits = functionsV1.firestore.document("educationalActivitySessions/{sessionId}").onUpdate(async (change) => {
    const before = change.before.data() || {};
    const after = change.after.data() || {};
    const activityId = clean(after.activityId, 200);
    if (!activityId) return null;
    const sessionId = change.after.id;
    const startedNow = !!after.actualStartedAt && (!before.actualStartedAt || readMillis(before.actualStartedAt) !== readMillis(after.actualStartedAt));
    if (startedNow) {
      await ensureEducationSessionCreditSnapshot({ db, admin, sessionId, activityId });
    }
    const becameFinal = after.status === "completed" && !!after.actualEndedAt
      && (before.status !== "completed" || !before.actualEndedAt || readMillis(before.actualEndedAt) !== readMillis(after.actualEndedAt));
    if (!becameFinal) return null;
    await ensureEducationSessionCreditSnapshot({ db, admin, sessionId, activityId });
    const creditConfig = await loadEducationSessionCreditConfig({ db, sessionId, activityId });
    if (!creditConfig.enabled || creditConfig.maxCreditMinutes <= 0) return null;
    const bookingsSnap = await db.collection(COLLECTIONS.educationBookings).where("sessionId", "==", sessionId).limit(1000).get();
    for (let index = 0; index < bookingsSnap.docs.length; index += 20) {
      const slice = bookingsSnap.docs.slice(index, index + 20);
      await Promise.all(slice.map((doc) => reconcileEducationBookingCredit({
        db, admin, bookingId: doc.id,
        attendanceRevision: Math.max(Number(doc.data()?.attendanceRevision || 1), 1),
        canonicalEmployeeId, normalizeRole, creditConfigOverride: creditConfig,
      }).catch((error) => {
        console.error("time_balance_education_credit_failed", { bookingId: doc.id, sessionId, code: error?.code || error?.message || error });
      })));
    }
    return null;
  });

  const reconcileEducationAttendanceCorrection = functionsV1.firestore.document("educationalActivities/{activityId}/attendanceHistory/{historyId}").onCreate(async (snap) => {
    const history = snap.data() || {};
    const bookingId = clean(history.bookingId, 200);
    const sessionId = clean(history.sessionId, 200);
    if (!bookingId || !sessionId) return null;
    const sessionSnap = await db.collection(COLLECTIONS.educationSessions).doc(sessionId).get();
    if (!sessionSnap.exists || sessionSnap.data()?.status !== "completed") return null;
    await reconcileEducationBookingCredit({
      db, admin, bookingId,
      attendanceRevision: Math.max(Number(history.revision || 1), 1),
      canonicalEmployeeId, normalizeRole,
    });
    return null;
  });

  return {
    callables: {
      loadMyTimeBalance,
      loadTimeBalanceHomeSummary,
      loadTimeBackOptions,
      requestCoverageClaim,
      requestTimeBack,
      saveTimeBalancePolicy,
      searchTimeBalanceEmployees,
      adjustTimeBalance,
      createCoverageOpportunity,
      updateCoverageOpportunity,
      decideCoverageClaim,
      confirmCoverageSchedulePlacement,
      completeCoverageClaim,
      decideTimeBackRequest,
      markTimeBackScheduled,
      cancelTimeBackRequest,
      completeTimeBackRequest,
      loadTimeBalanceManagement,
      loadEducationTimeBalanceSettings,
      saveEducationTimeBalanceSettings,
      previewLegacyTimeBalanceMigration,
      commitLegacyTimeBalanceMigration,
    },
    triggers: {
      reconcileEducationSessionCredits,
      reconcileEducationAttendanceCorrection,
    },
    helpers: {
      coverageEligibilityForEmployee,
      coverageEligibilityAnalysis,
      coverageRequestContextSnapshot,
      rosterShiftCandidates,
      loadTimeBackOptionsForIdentity,
      reconcileEducationBookingCredit,
      effectiveWorkIntervalsForRange,
      opportunityStatusFromClaims,
      serializePolicy,
    },
  };
}

module.exports = {
  COLLECTIONS,
  DEFAULT_POLICY,
  FIXED_RULES,
  accountResponse,
  candidateTimeBackWindowsForShift,
  candidateWindowsForSeat,
  coverageIntervalFitsCalendarDayCap,
  coverageIntervalFromFields,
  createTimeBalanceFunctions,
  endsBeforeNextScheduledShift,
  mergeIntervals,
  opportunityStatusFromClaims,
  outsideDutyMinutes,
  rosterShiftCandidates,
  serializePolicy,
  splitIntervalByCalendarDay,
  stableId,
  subtractIntervals,
};
