"use strict";

const { classifyScheduleCode, normalizeScheduleCode } = require("./shared/domain/scheduleCodes");
const { createRosterOperationScope } = require('./rosterOperationScope.cjs');

const ACTING_SUPERVISOR_BUFFER_MINUTES = 30;
const ACTING_SUPERVISOR_CODES = new Set(["DS", "NS", "GDS", "GNS"]);
const PHASE_PRIORITY = Object.freeze({ active: 3, pre_shift: 2, handover: 1 });
const OPERATIONAL_LOCK_COLLECTION = "shiftEventOperationalLocks";
const OPERATIONAL_DIRECTORY_COLLECTION = "employeeOperationalDirectory";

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

function normalizeOperationalShift(value) {
  const text = String(value || "").trim().toLowerCase();
  if (text === "day" || text === "d") return "DAY";
  if (text === "night" || text === "n") return "NIGHT";
  return "";
}

function operationalEmployeeLockId(employeeId, dateKey, shift) {
  return `employee__${normalizeEmployeeId(employeeId)}__${dateKey}__${String(shift || "").trim().toLowerCase()}`;
}

function riyadhDateKey(now = new Date()) {
  const shifted = new Date(now.getTime() + (3 * 60 * 60 * 1000));
  return shifted.toISOString().slice(0, 10);
}

function activeWindowSlots(now = new Date()) {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) return [];
  const today = riyadhDateKey(now);
  const dates = [addIsoDateDays(today, -1), today];
  const result = [];
  for (const dateKey of dates) {
    if (!dateKey) continue;
    for (const shift of ["DAY", "NIGHT"]) {
      const window = assignmentWindow(dateKey, shift);
      if (phaseForWindow(now.getTime(), window)) result.push({ dateKey, shift });
    }
  }
  return result;
}

function rosterShiftForCode(code, rosterType, sourceRosterType) {
  const classification = classifyScheduleCode(normalizeScheduleCode(code), {
    rosterType: String(rosterType || sourceRosterType || "").trim().toLowerCase(),
    sourceRosterType: String(sourceRosterType || rosterType || "").trim().toLowerCase(),
  });
  if (classification.shift === "night") return "NIGHT";
  if (classification.shift === "day") return "DAY";
  return "";
}

function applyOperationalAssignmentLocksToRosterDocs(docs, locks) {
  const sourceDocs = Array.isArray(docs) ? docs : [];
  const sourceLocks = Array.isArray(locks) ? locks : [];
  if (!sourceLocks.length) return sourceDocs;

  const lockBySlot = new Map();
  for (const raw of sourceLocks) {
    const lock = raw && typeof raw === "object" ? raw : {};
    const dateKey = normalizeDateKey(lock.date || lock.dateKey);
    const shift = normalizeOperationalShift(lock.shift);
    if (!dateKey || !shift) continue;
    lockBySlot.set(`${dateKey}|${shift}`, lock);
  }
  if (!lockBySlot.size) return sourceDocs;

  const matchedSlots = new Set();
  const effectiveDocs = sourceDocs.map((rawDoc) => {
    const data = rawDoc && typeof rawDoc === "object" ? rawDoc : {};
    const sourceShifts = data.shifts && typeof data.shifts === "object" ? data.shifts : {};
    let changed = false;
    const shifts = { ...sourceShifts };

    for (const [dateKey, rawShift] of Object.entries(sourceShifts)) {
      const shiftData = rawShift && typeof rawShift === "object" ? rawShift : {};
      const currentShift = rosterShiftForCode(
        shiftData.code || shiftData.shiftCode || "",
        shiftData.rosterType || data.rosterType || "",
        shiftData.sourceRosterType || data.sourceRosterType || data.rosterType || "",
      );
      if (!currentShift) continue;

      const slotKey = `${dateKey}|${currentShift}`;
      const lock = lockBySlot.get(slotKey);
      if (!lock) continue;

      matchedSlots.add(slotKey);
      changed = true;
      const reservedCode = lock.conflicted === true ? "" : normalizeScheduleCode(lock.reservedCode);
      const reservedGroup = String(
        lock.reservedGroup
        || shiftData.rosterType
        || data.rosterType
        || "",
      ).trim().toLowerCase();

      shifts[dateKey] = {
        ...shiftData,
        code: reservedCode,
        shiftCode: reservedCode,
        rosterType: reservedGroup || shiftData.rosterType || data.rosterType || "",
        sourceRosterType: reservedGroup || shiftData.sourceRosterType || data.sourceRosterType || data.rosterType || "",
        operationalAssignmentSource: "shiftEventOperationalLocks",
      };
    }

    return changed ? { ...data, shifts } : data;
  });

  for (const [slotKey, lock] of lockBySlot.entries()) {
    if (matchedSlots.has(slotKey)) continue;
    const reservedCode = lock.conflicted === true ? "" : normalizeScheduleCode(lock.reservedCode);
    const reservedGroup = String(lock.reservedGroup || "").trim().toLowerCase();
    if (!reservedCode || !reservedGroup) continue;
    const [dateKey] = slotKey.split("|");
    effectiveDocs.push({
      id: `acting_operational_lock_${slotKey}`,
      rosterType: reservedGroup,
      sourceRosterType: reservedGroup,
      shifts: {
        [dateKey]: {
          code: reservedCode,
          shiftCode: reservedCode,
          rosterType: reservedGroup,
          sourceRosterType: reservedGroup,
          operationalAssignmentSource: "shiftEventOperationalLocks",
        },
      },
    });
  }

  return effectiveDocs;
}

async function loadOperationalAssignmentLocks(db, employeeId, now = new Date()) {
  const normalized = normalizeEmployeeId(employeeId);
  if (!normalized || !db) return [];
  const slots = activeWindowSlots(now);
  const snapshots = await Promise.all(slots.map(async (slot) => {
    const id = operationalEmployeeLockId(normalized, slot.dateKey, slot.shift);
    const snap = await db.collection(OPERATIONAL_LOCK_COLLECTION).doc(id).get();
    if (!snap.exists) return null;
    const data = snap.data() || {};
    return {
      id: snap.id,
      ...data,
      date: normalizeDateKey(data.date) || slot.dateKey,
      shift: normalizeOperationalShift(data.shift) || slot.shift,
    };
  }));
  return snapshots.filter(Boolean);
}

async function resolveActingSupervisorEffectiveAccess({
  db,
  employeeId,
  employeeName,
  docs,
  now = new Date(),
}) {
  const rosterDocs = Array.isArray(docs) ? docs : await loadRosterDocs(db, employeeId);
  const locks = await loadOperationalAssignmentLocks(db, employeeId, now);
  const effectiveDocs = applyOperationalAssignmentLocksToRosterDocs(rosterDocs, locks);
  return resolveActingSupervisorFromRosterDocs({
    employeeId,
    employeeName,
    docs: effectiveDocs,
    now,
  });
}

// Recheck the live Acting assignment inside the SAME Event mutation transaction.
// A preflight role/roster result is not proof of access at commit time.
async function resolveActingSupervisorInTransaction({db,transaction,employeeId,employeeName,now=new Date()}) {
  if(!transaction||typeof transaction.get!=="function"||!employeeId)return null;
  const query=db.collection("employeeRosters").where("employeeIdNormalized","==",normalizeEmployeeId(employeeId)).limit(60);
  const rosterSnap=await transaction.get(query);
  const docs=rosterSnap.docs.map(doc=>({id:doc.id,...(doc.data()||{})}));
  const slots=activeWindowSlots(now),locks=[];
  for(const slot of slots) {
    const id=operationalEmployeeLockId(employeeId,slot.dateKey,slot.shift);
    const snap=await transaction.get(db.collection(OPERATIONAL_LOCK_COLLECTION).doc(id));
    if(snap.exists) {
      const data=snap.data()||{};
      locks.push({id:snap.id,...data,date:normalizeDateKey(data.date)||slot.dateKey,
        shift:normalizeOperationalShift(data.shift)||slot.shift});
    }
  }
  return resolveActingSupervisorFromRosterDocs({employeeId,employeeName,
    docs:applyOperationalAssignmentLocksToRosterDocs(docs,locks),now});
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

function memberShiftForActingScope(member, fallbackRosterType) {
  const explicit = String(member?.shift || member?.sourceShift || member?.shiftType || "").trim().toUpperCase();
  if (explicit === "DAY" || explicit === "D") return "DAY";
  if (explicit === "NIGHT" || explicit === "N") return "NIGHT";
  const rosterType = String(member?.sourceRosterType || member?.rosterType || fallbackRosterType || "").trim().toLowerCase();
  const classified = classifyScheduleCode(member?.shiftCode || member?.code || "", { rosterType, sourceRosterType: rosterType });
  if (classified.shift === "day") return "DAY";
  if (classified.shift === "night") return "NIGHT";
  return "";
}

function coverageContainsEmployeeForActingScope(coverage, employeeId, targetShift, targetArea) {
  const normalized = normalizeEmployeeId(employeeId);
  const shift = normalizeOperationalShift(targetShift);
  const area = String(targetArea || "").trim().toLowerCase();
  if (!normalized || !shift || (area !== "cc" && area !== "gc")) return false;
  const primary = shift === "NIGHT" ? coverage?.onDutyStaffNight : coverage?.onDutyStaffDay;
  const support = Array.isArray(coverage?.coverageStaff) ? coverage.coverageStaff : [];
  const rosterType = String(coverage?.rosterType || area).trim().toLowerCase();
  return [...(Array.isArray(primary) ? primary : []), ...support].some((member) => {
    const memberId = normalizeEmployeeId(member?.employeeIdNormalized || member?.employeeId);
    return memberId === normalized && memberShiftForActingScope(member, rosterType) === shift;
  });
}

async function resolveActingSupervisorTargetEmployee({ db, employeeId, targetDate, targetShift, targetArea }) {
  const normalized = normalizeEmployeeId(employeeId);
  const dateKey = normalizeDateKey(targetDate);
  const shift = normalizeOperationalShift(targetShift);
  const area = String(targetArea || "").trim().toLowerCase();
  if (!normalized || !dateKey || !shift || (area !== "cc" && area !== "gc")) return null;

  const lockId = operationalEmployeeLockId(normalized, dateKey, shift);
  const lockSnap = await db.collection(OPERATIONAL_LOCK_COLLECTION).doc(lockId).get();
  if (lockSnap.exists) {
    const lock = lockSnap.data() || {};
    if (lock.conflicted === true || normalizeEmployeeId(lock.removeEventId)) return null;
    const reservedCode = normalizeScheduleCode(lock.reservedCode);
    const reservedGroup = String(lock.reservedGroup || "").trim().toLowerCase();
    const classified = classifyScheduleCode(reservedCode, { rosterType: reservedGroup, sourceRosterType: reservedGroup });
    const effectiveArea = String(classified.area || reservedGroup).trim().toLowerCase();
    const effectiveShift = classified.shift === "night" ? "NIGHT" : classified.shift === "day" ? "DAY" : shift;
    if (!reservedCode || effectiveArea !== area || effectiveShift !== shift) return null;
  } else {
    const coverageSnap = await db.collection("rosterDailyCoverage").doc(`${dateKey}_${area}`).get();
    if (!coverageSnap.exists || !coverageContainsEmployeeForActingScope(coverageSnap.data() || {}, normalized, shift, area)) return null;
  }

  const directorySnap = await db.collection(OPERATIONAL_DIRECTORY_COLLECTION)
    .where("employeeIdNormalized", "==", normalized)
    .limit(2)
    .get();
  if (directorySnap.size !== 1) return null;
  const data = directorySnap.docs[0].data() || {};
  return {
    employeeId: normalizeEmployeeId(data.employeeId || data.employeeIdNormalized || normalized),
    employeeName: String(data.employeeName || data.fullName || normalized).trim(),
    employeeEmail: String(data.email || "").trim(),
    lineManagerId: normalizeEmployeeId(data.lineManagerId || data.lineManagerEmployeeId),
    lineManagerName: String(data.lineManagerName || "").trim(),
  };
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

    const scope = createRosterOperationScope({ db, unavailable: () => new functions.https.HttpsError(
      'aborted', 'The official roster changed during Acting Supervisor validation.',
    ) });
    return scope.bindCollections(['employeeRosters', 'rosterDailyCoverage'], async operationDb => {
    const rosterDocs = await loadRosterDocs(operationDb, employeeId);
    const access = await resolveActingSupervisorEffectiveAccess({
      db: operationDb,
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

    let scopedEmployee = null;
    const lookupEmployeeId = normalizeEmployeeId(payload.lookupEmployeeId);
    if (lookupEmployeeId) {
      if (String(payload.purpose || "").trim().toLowerCase() !== "event") {
        throw new functions.https.HttpsError("invalid-argument", "Acting Supervisor employee lookup is only available for Event workflows.");
      }
      scopedEmployee = await resolveActingSupervisorTargetEmployee({
        db: operationDb,
        employeeId: lookupEmployeeId,
        targetDate,
        targetShift,
        targetArea,
      });
      if (!scopedEmployee) {
        throw new functions.https.HttpsError("permission-denied", "The requested employee is outside the Acting Supervisor operational scope.");
      }
    }

    await scope.runTransaction(async () => null, { readOnly: true });
    return {
      ok: true,
      permanentRole,
      access,
      ...(scopedEmployee ? { employee: scopedEmployee } : {}),
      validatedAt: new Date().toISOString(),
    };
    });
  };
}

module.exports = {
  ACTING_SUPERVISOR_BUFFER_MINUTES,
  ACTING_SUPERVISOR_CODES,
  OPERATIONAL_LOCK_COLLECTION,
  OPERATIONAL_DIRECTORY_COLLECTION,
  activeWindowSlots,
  applyOperationalAssignmentLocksToRosterDocs,
  assignmentWindow,
  createActingSupervisorAccessHandler,
  nextSlot,
  phaseForWindow,
  resolveActingSupervisorEffectiveAccess,
  resolveActingSupervisorInTransaction,
  resolveActingSupervisorFromRosterDocs,
  resolveActingSupervisorTargetEmployee,
  coverageContainsEmployeeForActingScope,
  slotAllowed,
  supervisorCandidate,
};
