"use strict";

const { classifyScheduleCode, normalizeScheduleCode } = require("./shared/domain/scheduleCodes");

const ACTING_SUPERVISOR_BUFFER_MINUTES = 30;
const ACTING_SUPERVISOR_CODES = new Set(["DS", "NS", "GDS", "GNS"]);
const PHASE_PRIORITY = Object.freeze({ active: 3, pre_shift: 2, handover: 1 });

function normalizeEmployeeId(value) {
  return String(value || "").trim();
}

function normalizeDateKey(value) {
  const text = String(value || "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : "";
}

function addIsoDateDays(dateKey, amount) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ""));
  if (!match) return "";
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  date.setUTCDate(date.getUTCDate() + Number(amount || 0));
  return date.toISOString().slice(0, 10);
}

function riyadhTimestamp(dateKey, hour, minute = 0) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ""));
  if (!match) return Number.NaN;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(hour) - 3, Number(minute), 0, 0);
}

function nextSlot(assignment) {
  if (assignment.shift === "DAY") return { dateKey: assignment.dateKey, shift: "NIGHT" };
  return { dateKey: addIsoDateDays(assignment.dateKey, 1), shift: "DAY" };
}

function assignmentWindow(dateKey, shift) {
  const startsAt = riyadhTimestamp(dateKey, shift === "DAY" ? 7 : 19);
  const endsAt = shift === "DAY"
    ? riyadhTimestamp(dateKey, 19)
    : riyadhTimestamp(addIsoDateDays(dateKey, 1), 7);
  const bufferMs = ACTING_SUPERVISOR_BUFFER_MINUTES * 60 * 1000;
  return {
    startsAt,
    endsAt,
    accessStartsAt: startsAt - bufferMs,
    expiresAt: endsAt + bufferMs,
  };
}

function phaseForWindow(nowMs, window) {
  if (!Number.isFinite(window.startsAt) || nowMs < window.accessStartsAt || nowMs >= window.expiresAt) return "";
  if (nowMs < window.startsAt) return "pre_shift";
  if (nowMs < window.endsAt) return "active";
  return "handover";
}

function supervisorCandidate(input, now = new Date()) {
  const code = normalizeScheduleCode(input.code);
  if (!ACTING_SUPERVISOR_CODES.has(code)) return null;
  const rosterType = String(input.rosterType || input.sourceRosterType || "").trim().toLowerCase();
  const classification = classifyScheduleCode(code, {
    rosterType,
    sourceRosterType: String(input.sourceRosterType || rosterType || "").trim().toLowerCase(),
  });
  if (classification.classification !== "supervisor") return null;
  const area = String(classification.area || "").trim().toLowerCase();
  if (area !== "cc" && area !== "gc") return null;
  const shift = classification.shift === "night" ? "NIGHT" : "DAY";
  const dateKey = normalizeDateKey(input.dateKey);
  if (!dateKey) return null;
  const window = assignmentWindow(dateKey, shift);
  const phase = phaseForWindow(now.getTime(), window);
  if (!phase) return null;
  const assignment = { dateKey, shift };
  return {
    employeeId: normalizeEmployeeId(input.employeeId),
    employeeName: String(input.employeeName || "").trim() || "Employee",
    code,
    area,
    sourceRosterType: rosterType,
    assignment,
    nextSlot: nextSlot(assignment),
    phase,
    shiftStartsAtIso: new Date(window.startsAt).toISOString(),
    shiftEndsAtIso: new Date(window.endsAt).toISOString(),
    accessStartsAtIso: new Date(window.accessStartsAt).toISOString(),
    expiresAtIso: new Date(window.expiresAt).toISOString(),
  };
}

function resolveActingSupervisorFromRosterDocs({ employeeId, employeeName, docs, now = new Date() }) {
  const candidates = [];
  for (const doc of Array.isArray(docs) ? docs : []) {
    const data = doc && typeof doc === "object" ? doc : {};
    const shifts = data.shifts && typeof data.shifts === "object" ? data.shifts : {};
    for (const [dateKey, shiftData] of Object.entries(shifts)) {
      const shift = shiftData && typeof shiftData === "object" ? shiftData : {};
      const candidate = supervisorCandidate({
        employeeId,
        employeeName,
        code: shift.code || shift.shiftCode || "",
        dateKey,
        rosterType: shift.rosterType || data.rosterType || "",
        sourceRosterType: shift.sourceRosterType || data.sourceRosterType || data.rosterType || "",
      }, now);
      if (candidate) candidates.push(candidate);
    }
  }
  candidates.sort((left, right) => {
    const phaseDelta = (PHASE_PRIORITY[right.phase] || 0) - (PHASE_PRIORITY[left.phase] || 0);
    if (phaseDelta) return phaseDelta;
    return Math.abs(new Date(left.shiftStartsAtIso).getTime() - now.getTime())
      - Math.abs(new Date(right.shiftStartsAtIso).getTime() - now.getTime());
  });
  return candidates[0] || null;
}

function slotAllowed(access, { targetDate, targetShift, targetArea }) {
  if (!access) return false;
  const area = String(targetArea || "").trim().toLowerCase();
  const shift = String(targetShift || "").trim().toUpperCase();
  const dateKey = normalizeDateKey(targetDate);
  if (area !== access.area || (shift !== "DAY" && shift !== "NIGHT") || !dateKey) return false;
  return [access.assignment, access.nextSlot].some((slot) => slot.dateKey === dateKey && slot.shift === shift);
}

async function loadRosterDocs(db, employeeId) {
  const normalized = normalizeEmployeeId(employeeId);
  if (!normalized) return [];
  const snap = await db.collection("employeeRosters")
    .where("employeeIdNormalized", "==", normalized)
    .limit(60)
    .get();
  return snap.docs.map((doc) => ({ id: doc.id, ...(doc.data() || {}) }));
}

function createActingSupervisorAccessHandler({
  functions,
  db,
  resolveAuthenticatedEmployee,
  normalizeRole,
}) {
  return async function validateActingSupervisorAccess(payload = {}, context = {}) {
    const employee = await resolveAuthenticatedEmployee(context, payload);
    const permanentRole = normalizeRole(employee?.data?.role);
    if (permanentRole !== "employee") {
      throw new functions.https.HttpsError(
        "permission-denied",
        "Acting Supervisor access is reserved for Employee accounts with a live supervisor roster assignment.",
      );
    }

    const employeeId = normalizeEmployeeId(
      employee?.data?.employeeIdNormalized
      || employee?.data?.employeeId
      || employee?.id,
    );
    if (!employeeId) {
      throw new functions.https.HttpsError("failed-precondition", "Employee ID is missing from the linked profile.");
    }

    const rosterDocs = await loadRosterDocs(db, employeeId);
    const access = resolveActingSupervisorFromRosterDocs({
      employeeId,
      employeeName: employee?.data?.fullName || employee?.data?.employeeName || employee?.data?.name || "",
      docs: rosterDocs,
      now: new Date(),
    });
    if (!access) {
      throw new functions.https.HttpsError("permission-denied", "Acting Supervisor access is not active for this account.");
    }

    const targetDate = normalizeDateKey(payload.targetDate || payload.date);
    const targetShift = String(payload.targetShift || payload.shift || "").trim().toUpperCase();
    const targetArea = String(payload.targetArea || payload.area || "").trim().toLowerCase();
    const affectedDates = Array.isArray(payload.affectedDates)
      ? payload.affectedDates.map(normalizeDateKey).filter(Boolean)
      : targetDate ? [targetDate] : [];

    if (targetDate || targetShift || targetArea || affectedDates.length) {
      if (!targetDate || !targetShift || !targetArea) {
        throw new functions.https.HttpsError("invalid-argument", "targetDate, targetShift and targetArea are required for scoped validation.");
      }
      if (!slotAllowed(access, { targetDate, targetShift, targetArea })) {
        throw new functions.https.HttpsError("permission-denied", "The requested operation is outside the assigned or immediate next supervisor shift.");
      }
      if (affectedDates.some((dateKey) => !slotAllowed(access, {
        targetDate: dateKey,
        targetShift,
        targetArea,
      }))) {
        throw new functions.https.HttpsError("permission-denied", "Multi-day operations cannot extend outside the Acting Supervisor shift scope.");
      }
    }

    return {
      ok: true,
      permanentRole,
      access,
      validatedAt: new Date().toISOString(),
    };
  };
}

module.exports = {
  ACTING_SUPERVISOR_BUFFER_MINUTES,
  ACTING_SUPERVISOR_CODES,
  assignmentWindow,
  createActingSupervisorAccessHandler,
  nextSlot,
  phaseForWindow,
  resolveActingSupervisorFromRosterDocs,
  slotAllowed,
  supervisorCandidate,
};
