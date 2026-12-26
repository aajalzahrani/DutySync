"use strict";

const { classifyScheduleCode, isEducation9DCode, isOrienteeCode } = require("./shared/domain/scheduleCodes");
const viewAsConfig = require("./shared/viewAsConfig.json");
const { principalHasCurrentAccess } = require('./employeeDirectoryRead');

const PULSE_SCHEMA_VERSION = 6;
const PULSE_API_SCHEMA_VERSION = 5;
const DAY_COLLECTION = "operationsPulseDays";
const DOMAIN_COLLECTION = "operationsPulseDomains";
const DOMAIN_SHARD_COUNTS = Object.freeze({ requests: 4, swaps: 2, bookings: 2, education: 2 });
const PERIOD_COLLECTION = "operationsPulsePeriods";
const COVERAGE_TYPES = ["cc", "gc", "admin", "ambulatory"];
const GROUPS = ["cc", "gc", "er"];
const SHIFTS = ["day", "night"];

const ACTIVE_EVENT_IMPACT_STATUSES = new Set([
  "pending_operation_review",
  "approved_schedule_pending_update",
  "pending_line_manager_approval",
  "line_manager_approved",
  "schedule_updated_pending_line_manager_followup",
  "schedule_updated_pending_operation_closure",
  "schedule_updated_pending_line_manager_closure",
  "line_manager_followup_completed",
  "operation_closed",
  "line_manager_closed",
]);
const UNAVAILABLE_EVENT_TYPES = new Set([
  "sick_leave",
  "emergency_leave",
  "annual_leave",
  "death_leave",
  "accompany_leave",
  "absence",
]);
const SUPPORT_EVENT_TYPES = new Set(["overtime", "time_owing"]);
const DEFAULT_CC_AREAS = {
  GICU: { minDay: 5, minNight: 5 }, NCCU: { minDay: 0, minNight: 0 },
  CVICU: { minDay: 1, minNight: 1 }, CCU: { minDay: 1, minNight: 1 },
  PCVICU: { minDay: 2, minNight: 2 }, "Old PICU": { minDay: 2, minNight: 2 },
  "New PICU": { minDay: 2, minNight: 2 }, NICU: { minDay: 3, minNight: 3 },
  "ICU D": { minDay: 1, minNight: 1 },
};
const DEFAULT_GC_AREAS = {
  MH: { minDay: 0, minNight: 0 }, CH: { minDay: 0, minNight: 0 },
  WSH: { minDay: 0, minNight: 0 }, RH: { minDay: 0, minNight: 0 },
  "Adult CCRT": { minDay: 0, minNight: 0 }, "Peds CCRT": { minDay: 0, minNight: 0 },
};
const PERIOD_DAYS = 42;
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const ANCHOR_P1_START_UTC = Date.UTC(2026, 0, 11);
const BUILD_LEASE_MS = 6 * 60 * 1000;
const TRIGGER_BUILD_WAIT_MS = 150 * 1000;

function clean(value) { return String(value == null ? "" : value).trim(); }
function safeNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}
function isIsoDate(value) { return /^\d{4}-\d{2}-\d{2}$/.test(clean(value)); }
function normalizeStatusKey(value) {
  return clean(value).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}
function normalizeEmployeeId(value) {
  const normalized = clean(value).toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!normalized) return "";
  return /^\d+$/.test(normalized) ? normalized.replace(/^0+/, "") : normalized;
}
function parseDateKeyUtc(value) {
  if (!isIsoDate(value)) return new Date(ANCHOR_P1_START_UTC);
  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}
function toIsoDateUtc(date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}
function addIsoDays(value, days) {
  const date = parseDateKeyUtc(value);
  return toIsoDateUtc(new Date(date.getTime() + Number(days || 0) * MS_PER_DAY));
}
function enumerateDates(start, end) {
  const values = [];
  let cursor = start;
  while (cursor <= end) {
    values.push(cursor);
    cursor = addIsoDays(cursor, 1);
  }
  return values;
}
function absolutePeriodIndex(dateKey) {
  return Math.floor((parseDateKeyUtc(dateKey).getTime() - ANCHOR_P1_START_UTC) / (PERIOD_DAYS * MS_PER_DAY));
}
function periodStartFromIndex(index) {
  return toIsoDateUtc(new Date(ANCHOR_P1_START_UTC + index * PERIOD_DAYS * MS_PER_DAY));
}
function firstPeriodIndexOfYear(year) {
  const jan1 = `${year}-01-01`;
  const janIndex = absolutePeriodIndex(jan1);
  return Number(periodStartFromIndex(janIndex).slice(0, 4)) === year ? janIndex : janIndex + 1;
}
function periodForDate(dateKey) {
  const index = absolutePeriodIndex(dateKey);
  const start = periodStartFromIndex(index);
  const year = Number(start.slice(0, 4));
  const period = index - firstPeriodIndexOfYear(year) + 1;
  const end = addIsoDays(start, PERIOD_DAYS - 1);
  return Object.freeze({
    key: `${year}_p${period}`,
    year,
    period,
    label: `Period ${period} ${year}`,
    start,
    end,
    dates: Object.freeze(enumerateDates(start, end)),
  });
}
function periodKeysForDateSpan(start, end) {
  const values = new Map();
  enumerateDates(start, end).forEach((date) => {
    const info = periodForDate(date);
    values.set(info.key, info);
  });
  return [...values.values()];
}
function timestampMillis(value) {
  if (!value) return 0;
  const millis = typeof value.toMillis === "function"
    ? value.toMillis()
    : typeof value.seconds === "number"
      ? value.seconds * 1000
      : new Date(value).getTime();
  return Number.isFinite(millis) ? millis : 0;
}
function dateKeyFromTimestamp(value) {
  const millis = timestampMillis(value);
  if (!millis) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Riyadh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(millis));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}
function timestampRange(admin, start, end) {
  const startMs = Date.parse(`${start}T00:00:00+03:00`);
  const endMs = Date.parse(`${addIsoDays(end, 1)}T00:00:00+03:00`);
  return {
    start: admin.firestore.Timestamp.fromMillis(startMs),
    endExclusive: admin.firestore.Timestamp.fromMillis(endMs),
  };
}
function stableClone(value) {
  if (Array.isArray(value)) return value.map(stableClone);
  if (value && typeof value === "object") {
    const output = {};
    Object.keys(value).sort().forEach((key) => {
      const item = value[key];
      if (item !== undefined) output[key] = stableClone(item);
    });
    return output;
  }
  return value;
}
function activePulseRole(role, normalizeRole) {
  const value = normalizeRole(role);
  return value === "owner" || value === "operation";
}
function principalAllowedNow(principal, normalizeRole) {
  if (!principal || !activePulseRole(principal.role, normalizeRole)) return false;
  if (principal.isActive === false || principal.accessApproved === false || principal.manuallyDisabled === true) return false;
  if (principal.sourceAccessRequired === true && principal.sourceRecordEligible !== true) return false;
  if (principal.legacyAccessAllowed === false && principal.sourceAccessRequired !== true) return false;
  const now = Date.now();
  const starts = principal.accessStartsAt?.toMillis?.() || 0;
  const ends = principal.accessEndsAt?.toMillis?.() || 0;
  if (starts && now < starts) return false;
  if (ends && now >= ends) return false;
  return true;
}

function createOperationsPulseReadModel({ functions, functionsV1, admin, db, normalizeRole, evaluateEmployeeAccess, todayIsoRiyadh, normalizeCallableInvocation, planBaseline = null }) {
  const settingsRef = db.collection("settings").doc("coverage");

  async function resolveRealPulseActor(context) {
    const uid = clean(context?.auth?.uid);
    const tokenEmail = clean(context?.auth?.token?.email).toLowerCase();
    if (!uid) throw new functions.https.HttpsError("unauthenticated", "Authentication is required.");

    const principalSnap = await db.collection("employeeAccessPrincipals").doc(uid).get();
    if (principalSnap.exists && principalAllowedNow(principalSnap.data() || {}, normalizeRole)) {
      const principal = principalSnap.data() || {};
      return {
        uid,
        tokenEmail,
        employeeId: clean(principal.employeeId),
        employeeDocumentId: clean(principal.employeeDocumentId),
        role: normalizeRole(principal.role),
      };
    }

    let employeeSnap = await db.collection("employees").where("authUid", "==", uid).limit(2).get();
    if (employeeSnap.empty && tokenEmail) {
      employeeSnap = await db.collection("employees").where("email", "==", tokenEmail).limit(2).get();
    }
    if (employeeSnap.size !== 1) throw new functions.https.HttpsError("permission-denied", "A unique active employee account is required.");
    const employeeDoc = employeeSnap.docs[0];
    const employee = employeeDoc.data() || {};
    const access = evaluateEmployeeAccess(employee, todayIsoRiyadh());
    if (!access.allowed || !activePulseRole(employee.role, normalizeRole)) {
      throw new functions.https.HttpsError("permission-denied", "Operations Pulse is available to Owner and Operation roles.");
    }
    return {
      uid,
      tokenEmail,
      employeeId: clean(employee.employeeId || employeeDoc.id),
      employeeDocumentId: employeeDoc.id,
      role: normalizeRole(employee.role),
    };
  }

  async function assertPulseViewer(payload, context) {
    const realActor = await resolveRealPulseActor(context);
    const preview = payload?.viewAsPreview && typeof payload.viewAsPreview === "object" ? payload.viewAsPreview : null;
    if (!preview) return realActor;

    const configuredOwnerEmail = clean(viewAsConfig?.ownerEmail).toLowerCase();
    if (!configuredOwnerEmail || realActor.tokenEmail !== configuredOwnerEmail || realActor.role !== "owner") {
      throw new functions.https.HttpsError("permission-denied", "View As is restricted to the configured Owner account.");
    }

    const ownerPrincipal = await db.collection('employeeAccessPrincipals').doc(realActor.uid).get();
    const ownerProfile = await db.collection('employees').doc(realActor.employeeDocumentId).get();
    if ((ownerPrincipal.exists && !principalHasCurrentAccess(ownerPrincipal.data(), realActor.uid))
      || !ownerProfile.exists || ownerProfile.data()?.authUid !== realActor.uid
      || normalizeRole(ownerProfile.data()?.role) !== 'owner'
      || !evaluateEmployeeAccess(ownerProfile.data(), todayIsoRiyadh()).allowed) {
      throw new functions.https.HttpsError('permission-denied', 'Preview is unavailable.');
    }

    const mode = clean(preview.mode).toLowerCase();
    if (mode === "role") {
      const role = normalizeRole(preview.role);
      if (!activePulseRole(role, normalizeRole)) {
        throw new functions.https.HttpsError("permission-denied", "Operations Pulse is unavailable for this View As role.");
      }
      return { ...realActor, role, viewAs: true };
    }

    if (mode === "employee") {
      const employeeDocumentId = clean(preview.employeeDocumentId);
      if (!employeeDocumentId) throw new functions.https.HttpsError("invalid-argument", "Select an employee to preview.");
      const employeeDoc = await db.collection("employees").doc(employeeDocumentId).get();
      if (!employeeDoc.exists) throw new functions.https.HttpsError("not-found", "Employee profile unavailable.");
      const employee = employeeDoc.data() || {};
      const access = evaluateEmployeeAccess(employee, todayIsoRiyadh());
      const role = normalizeRole(employee.role);
      if (!access.allowed || !activePulseRole(role, normalizeRole)) {
        throw new functions.https.HttpsError("permission-denied", "Operations Pulse is unavailable for this View As employee.");
      }
      return {
        ...realActor,
        employeeId: clean(employee.employeeId || employeeDoc.id),
        employeeDocumentId: employeeDoc.id,
        role,
        viewAs: true,
      };
    }

    throw new functions.https.HttpsError("invalid-argument", "Select a valid View As mode.");
  }

  function normalizeCoverageSettings(raw) {
    const ccAreas = { ...DEFAULT_CC_AREAS };
    Object.keys(ccAreas).forEach((key) => {
      ccAreas[key] = {
        minDay: safeNumber(raw?.ccAreas?.[key]?.minDay, ccAreas[key].minDay),
        minNight: safeNumber(raw?.ccAreas?.[key]?.minNight, ccAreas[key].minNight),
      };
    });
    const gcAreas = { ...DEFAULT_GC_AREAS };
    Object.keys(gcAreas).forEach((key) => {
      gcAreas[key] = {
        minDay: safeNumber(raw?.gcAreas?.[key]?.minDay, gcAreas[key].minDay),
        minNight: safeNumber(raw?.gcAreas?.[key]?.minNight, gcAreas[key].minNight),
      };
    });
    return {
      ccAreas,
      gcAreas,
      erArea: {
        minDay: safeNumber(raw?.erArea?.minDay, 2),
        minNight: safeNumber(raw?.erArea?.minNight, 2),
      },
      ccIdealCount: safeNumber(raw?.ccIdealCount, 19),
      gcIdealCount: safeNumber(raw?.gcIdealCount, 14),
      erIdealCount: safeNumber(raw?.erIdealCount, 3),
      version: safeNumber(raw?.version, 2),
    };
  }
  function getMinimum(settings, group, shift) {
    if (group === "er") {
      const value = shift === "day" ? safeNumber(settings?.erArea?.minDay) : safeNumber(settings?.erArea?.minNight);
      return value > 0 ? value : safeNumber(settings?.erIdealCount, 3);
    }
    const source = group === "cc" ? settings?.ccAreas : settings?.gcAreas;
    const sum = Object.values(source || {}).reduce((total, item) => total + safeNumber(shift === "day" ? item?.minDay : item?.minNight), 0);
    if (sum > 0) return sum;
    return safeNumber(group === "cc" ? settings?.ccIdealCount : settings?.gcIdealCount, group === "cc" ? 19 : 14);
  }

  function getDailyNeed(settings, capacityState, group, shift) {
    if (capacityState?.saved === true) {
      const area = capacityState?.config?.areas?.[group] || {};
      const configured = safeNumber(shift === "night" ? area.nightNeed : area.dayNeed);
      if (configured >= 0) return configured;
    }
    return getMinimum(settings, group, shift);
  }

  function compactStaff(item, fallbackRosterType, fallbackDate, fallbackShift, kind) {
    const shiftCode = clean(item?.shiftCode);
    const employeeName = clean(item?.employeeName);
    if (!shiftCode || !employeeName || isOrienteeCode(shiftCode)) return null;
    const employeeIdNormalized = clean(item?.employeeIdNormalized || item?.employeeId);
    const category = clean(item?.category || item?.area).toLowerCase();
    const area = clean(item?.area || (kind === "coverage" ? category : "")).toLowerCase();
    if (kind === "coverage" ? !category : !area) return null;
    return {
      employeeId: clean(item?.employeeId),
      employeeIdNormalized,
      employeeName,
      rosterType: clean(item?.rosterType || fallbackRosterType).toLowerCase(),
      area,
      category,
      shift: clean(item?.shift || fallbackShift).toLowerCase(),
      shiftCode,
      date: clean(item?.date || fallbackDate),
      isExcluded: item?.isExcluded === true,
    };
  }
  function compactRosterSource(raw, id) {
    if (!raw) return null;
    const rosterType = clean(raw.rosterType || id.split("_").pop()).toLowerCase();
    const date = clean(raw.date || id.slice(0, 10));
    const compactList = (value, fallbackShift = "", kind = "duty") => (Array.isArray(value) ? value : [])
      .map((item) => compactStaff(item, rosterType, date, fallbackShift, kind))
      .filter(Boolean);
    return {
      id,
      rosterType,
      date,
      summaryHash: clean(raw.summaryHash),
      uploadKey: clean(raw.uploadKey),
      counts: {
        ccDay: safeNumber(raw.ccDay), ccNight: safeNumber(raw.ccNight),
        gcDay: safeNumber(raw.gcDay), gcNight: safeNumber(raw.gcNight),
        erDay: safeNumber(raw.erDay), erNight: safeNumber(raw.erNight),
        activePftClinic: safeNumber(raw.activePftClinic),
        activePrClinic: safeNumber(raw.activePrClinic),
        activeBronchoscopyClinic: safeNumber(raw.activeBronchoscopyClinic),
        activeAmbulatoryClinic: safeNumber(raw.activeAmbulatoryClinic),
        racdCoordinator: safeNumber(raw.racdCoordinator),
        educator9D: safeNumber(raw.educator9D),
      },
      onDutyStaffDay: compactList(raw.onDutyStaffDay, "day", "duty"),
      onDutyStaffNight: compactList(raw.onDutyStaffNight, "night", "duty"),
      coverageStaff: compactList(raw.coverageStaff, "", "coverage"),
    };
  }
  function dedupeStaff(list, kind) {
    const seen = new Set();
    const output = [];
    (list || []).forEach((item) => {
      const id = clean(item?.employeeIdNormalized || item?.employeeId);
      const name = clean(item?.employeeName).toLowerCase().replace(/\s+/g, "_");
      const code = clean(item?.shiftCode).toUpperCase();
      const area = clean(kind === "coverage" ? item?.category || item?.area : item?.area).toLowerCase();
      if (!code || !area || isOrienteeCode(code)) return;
      const key = `${area}|${id || name || "staff"}|${code}`;
      if (seen.has(key)) return;
      seen.add(key);
      output.push({ ...item, area: clean(item.area).toLowerCase(), category: clean(item.category).toLowerCase() });
    });
    return output;
  }
  function buildCoverageDay(date, rosterMap) {
    const sources = COVERAGE_TYPES.map((type) => rosterMap?.[type]).filter(Boolean);
    const sum = (key) => sources.reduce((total, source) => total + safeNumber(source?.counts?.[key]), 0);
    const dayStaff = dedupeStaff(sources.flatMap((source) => source.onDutyStaffDay || []), "duty");
    const nightStaff = dedupeStaff(sources.flatMap((source) => source.onDutyStaffNight || []), "duty");
    const coverageStaff = dedupeStaff(sources.flatMap((source) => source.coverageStaff || []), "coverage");
    return {
      date,
      ccDay: sum("ccDay"), ccNight: sum("ccNight"),
      gcDay: sum("gcDay"), gcNight: sum("gcNight"),
      erDay: sum("erDay"), erNight: sum("erNight"),
      activePftClinic: sum("activePftClinic"), activePrClinic: sum("activePrClinic"),
      activeBronchoscopyClinic: sum("activeBronchoscopyClinic"), activeAmbulatoryClinic: sum("activeAmbulatoryClinic"),
      racdCoordinator: sum("racdCoordinator"), educator9D: sum("educator9D"),
      onDutyStaffDay: dayStaff,
      onDutyStaffNight: nightStaff,
      coverageStaff,
    };
  }
  function countArea(list, area) {
    const target = clean(area).toLowerCase();
    return (list || []).filter((member) => clean(member?.area).toLowerCase() === target && member?.isExcluded !== true).length;
  }
  function countCategory(list, category) {
    const target = clean(category).toLowerCase();
    return (list || []).filter((member) => clean(member?.category || member?.area).toLowerCase() === target && member?.isExcluded !== true).length;
  }
  function countEducation(list) {
    const seen = new Set();
    let count = 0;
    (list || []).forEach((member) => {
      if (member?.isExcluded || !isEducation9DCode(member?.shiftCode)) return;
      const id = normalizeEmployeeId(member?.employeeIdNormalized || member?.employeeId);
      const name = clean(member?.employeeName).toLowerCase().replace(/\s+/g, " ");
      const key = id ? `id:${id}` : name ? `name:${name}:education` : "";
      if (!key || seen.has(key)) return;
      seen.add(key);
      count += 1;
    });
    return count;
  }
  function recalcCoverage(day) {
    return {
      ...day,
      ccDay: countArea(day.onDutyStaffDay, "cc"),
      ccNight: countArea(day.onDutyStaffNight, "cc"),
      gcDay: countArea(day.onDutyStaffDay, "gc"),
      gcNight: countArea(day.onDutyStaffNight, "gc"),
      erDay: countArea(day.onDutyStaffDay, "er"),
      erNight: countArea(day.onDutyStaffNight, "er"),
      activePftClinic: countCategory(day.coverageStaff, "pft"),
      activePrClinic: countCategory(day.coverageStaff, "pr"),
      activeBronchoscopyClinic: countCategory(day.coverageStaff, "bronchoscopy"),
      activeAmbulatoryClinic: countCategory(day.coverageStaff, "ambulatory"),
      educator9D: countEducation(day.coverageStaff),
    };
  }
  function normalizeEventArea(value) {
    const area = clean(value).toLowerCase();
    if (area === "critical_care") return "cc";
    if (area === "general_care") return "gc";
    if (area === "clinic") return "ambulatory";
    return area;
  }
  function normalizeEvent(id, raw) {
    const startDate = clean(raw?.startDate);
    const endDate = clean(raw?.endDate || startDate);
    return {
      id,
      employeeId: clean(raw?.employeeId),
      employeeIdNormalized: normalizeEmployeeId(raw?.employeeIdNormalized || raw?.employeeId),
      employeeName: clean(raw?.employeeName || "Employee"),
      eventType: clean(raw?.eventType),
      eventTypeLabel: clean(raw?.eventTypeLabel || raw?.eventType || "Event"),
      status: clean(raw?.status),
      startDate,
      endDate,
      affectedDates: Array.isArray(raw?.affectedDates) ? raw.affectedDates.map(clean).filter(isIsoDate) : [],
      shift: clean(raw?.shift).toLowerCase(),
      area: normalizeEventArea(raw?.area),
      originalShiftCode: clean(raw?.originalShiftCode),
      newShiftCode: clean(raw?.newShiftCode),
      code: clean(raw?.code),
      hours: safeNumber(raw?.hours),
      codeChangeSequence: Math.max(0, safeNumber(raw?.codeChangeSequence)),
      createdAtMillis: timestampMillis(raw?.createdAt),
    };
  }
  function eventSequence(event) {
    const sequence = Number(event?.codeChangeSequence);
    return Number.isInteger(sequence) && sequence > 0 ? sequence : 0;
  }
  function compareOperationalEvents(left, right) {
    const leftUnavailable = UNAVAILABLE_EVENT_TYPES.has(clean(left?.eventType)) ? 1 : 0;
    const rightUnavailable = UNAVAILABLE_EVENT_TYPES.has(clean(right?.eventType)) ? 1 : 0;
    if (leftUnavailable !== rightUnavailable) return leftUnavailable - rightUnavailable;
    if (clean(left?.eventType) === "code_change" && clean(right?.eventType) === "code_change") {
      const leftSequence = eventSequence(left);
      const rightSequence = eventSequence(right);
      if (leftSequence && rightSequence && leftSequence !== rightSequence) return leftSequence - rightSequence;
      if (leftSequence && !rightSequence) return 1;
      if (!leftSequence && rightSequence) return -1;
    }
    return safeNumber(left?.createdAtMillis) - safeNumber(right?.createdAtMillis)
      || clean(left?.id).localeCompare(clean(right?.id), "en");
  }
  function orderedOperationalEvents(eventMap) {
    return Object.values(eventMap || {}).sort(compareOperationalEvents);
  }
  function eventOverlapsDate(event, date) {
    if (!event) return false;
    if ((event.affectedDates || []).includes(date)) return true;
    return !!event.startDate && !!event.endDate && event.startDate <= date && event.endDate >= date;
  }
  function eventApplies(event, date) {
    return !!event && ACTIVE_EVENT_IMPACT_STATUSES.has(clean(event.status)) && eventOverlapsDate(event, date);
  }
  function normalizeShift(value) {
    const shift = clean(value).toLowerCase();
    if (shift === "day" || shift === "d") return "day";
    if (shift === "night" || shift === "n") return "night";
    return "";
  }
  function eventMatchesMember(member, event) {
    const eventId = event.employeeIdNormalized || normalizeEmployeeId(event.employeeId);
    const memberId = normalizeEmployeeId(member?.employeeIdNormalized || member?.employeeId);
    if (eventId && memberId && eventId === memberId) return true;
    if (eventId) return false;
    const eventCode = clean(event.originalShiftCode).toUpperCase();
    return !!eventCode && clean(member?.shiftCode).toUpperCase() === eventCode;
  }
  function removeEventEmployee(list, event) {
    const index = list.findIndex((member) => eventMatchesMember(member, event));
    if (index >= 0) list.splice(index, 1);
  }
  function takeEventEmployee(list, event) {
    const index = list.findIndex((member) => eventMatchesMember(member, event));
    if (index < 0) return null;
    return list.splice(index, 1)[0] || null;
  }
  function inferAreaFromShiftCode(code, fallback) {
    const base = normalizeEventArea(fallback);
    const result = classifyScheduleCode(code, { rosterType: base });
    const area = clean(result?.area).toLowerCase();
    return ["cc", "gc", "er", "cctt_bronch", "ambulatory", "education"].includes(area) ? area : base;
  }
  function usesCoverageStaff(area) {
    return ["pft", "pr", "bronchoscopy", "racd", "ambulatory", "educator9d", "education", "cctt_bronch"].includes(clean(area).toLowerCase());
  }
  function coverageStaffKey(member) {
    const id = normalizeEmployeeId(member?.employeeIdNormalized || member?.employeeId);
    const name = clean(member?.employeeName || member?.name).toLowerCase().replace(/\s+/g, "_");
    const code = clean(member?.shiftCode).toUpperCase();
    return id ? `id:${id}` : `name:${name || "staff"}|${code || "code"}`;
  }
  function deduplicateEventStaff(list) {
    const seen = new Set();
    return (list || []).filter((member) => {
      const key = coverageStaffKey(member);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).sort((left, right) => clean(left?.employeeName).localeCompare(clean(right?.employeeName), "en"));
  }
  function applyEvents(planDay, eventMap) {
    const dayStaff = [...(planDay.onDutyStaffDay || [])];
    const nightStaff = [...(planDay.onDutyStaffNight || [])];
    const coverageStaff = [...(planDay.coverageStaff || [])];
    const baseRacdCoverageCount = countCategory(planDay.coverageStaff || [], "racd");
    const consumedUnavailable = new Set();
    orderedOperationalEvents(eventMap).forEach((event) => {
      if (!eventApplies(event, planDay.date)) return;
      const shift = normalizeShift(event.shift);
      if (!shift && (SUPPORT_EVENT_TYPES.has(event.eventType) || event.eventType === "code_change")) return;
      if (UNAVAILABLE_EVENT_TYPES.has(event.eventType)) {
        const personKey = `${planDay.date}|${shift || "any"}|${event.employeeIdNormalized || normalizeEmployeeId(event.employeeId) || clean(event.originalShiftCode || event.code) || event.id}`;
        if (consumedUnavailable.has(personKey)) return;
        consumedUnavailable.add(personKey);
        if (shift === "night") removeEventEmployee(nightStaff, event);
        else if (shift === "day") removeEventEmployee(dayStaff, event);
        else {
          removeEventEmployee(dayStaff, event);
          removeEventEmployee(nightStaff, event);
        }
        removeEventEmployee(coverageStaff, event);
        return;
      }
      if (event.eventType === "code_change") {
        const sourceList = shift === "night" ? nightStaff : dayStaff;
        const member = takeEventEmployee(sourceList, event) || takeEventEmployee(coverageStaff, event);
        if (!member) return;
        const nextCode = event.newShiftCode || event.code || member.shiftCode;
        const nextArea = event.area || inferAreaFromShiftCode(nextCode, member.area);
        const classifiedTarget = classifyScheduleCode(nextCode, { rosterType: nextArea || member.rosterType || member.area });
        const nextCategory = classifiedTarget.classification === "clinic" && classifiedTarget.category
          ? classifiedTarget.category
          : usesCoverageStaff(nextArea)
            ? nextArea
            : (member.category === "cctt_bronch" ? "" : member.category);
        const updated = {
          ...member,
          area: nextArea,
          category: nextCategory,
          shift,
          shiftCode: nextCode,
        };
        (usesCoverageStaff(nextCategory || nextArea) ? coverageStaff : sourceList).push(updated);
        return;
      }
      if (SUPPORT_EVENT_TYPES.has(event.eventType)) {
        const nextArea = event.area || inferAreaFromShiftCode(event.code, "");
        if (!nextArea) return;
        const member = {
          employeeId: event.employeeId || event.employeeIdNormalized,
          employeeIdNormalized: event.employeeIdNormalized || normalizeEmployeeId(event.employeeId),
          employeeName: event.employeeName || "Employee",
          rosterType: "event",
          area: nextArea,
          category: usesCoverageStaff(nextArea) ? nextArea : "",
          shift,
          shiftCode: event.code || event.eventTypeLabel,
          isExcluded: false,
        };
        (usesCoverageStaff(nextArea) ? coverageStaff : (shift === "night" ? nightStaff : dayStaff)).push(member);
      }
    });
    const projectedCoverageStaff = deduplicateEventStaff(coverageStaff);
    const racdCoverageDelta = countCategory(projectedCoverageStaff, "racd") - baseRacdCoverageCount;
    return recalcCoverage({
      ...planDay,
      racdCoordinator: Math.max(0, safeNumber(planDay.racdCoordinator) + racdCoverageDelta),
      onDutyStaffDay: deduplicateEventStaff(dayStaff),
      onDutyStaffNight: deduplicateEventStaff(nightStaff),
      coverageStaff: projectedCoverageStaff,
    });
  }
  function coverageValue(day, group, shift) {
    return safeNumber(day?.[`${group}${shift === "night" ? "Night" : "Day"}`]);
  }
  function loadStatsId(date, shift, group) {
    const shiftKey = shift === "clinic" ? "CLINIC" : shift === "night" ? "NIGHT" : "DAY";
    return `${date}_${shiftKey}_${clean(group).toUpperCase()}`;
  }
  function normalizeLoadStats(raw, fallback = {}) {
    const areasRaw = raw?.areas && typeof raw.areas === "object" ? raw.areas : {};
    const areas = Object.fromEntries(Object.entries(areasRaw).map(([key, area]) => [key, {
      hours: safeNumber(area?.hours ?? area?.actualHours),
      requiredStaff: safeNumber(area?.requiredStaff),
      patientCount: safeNumber(area?.patientCount),
      operationalStatus: ["active", "no_patients", "closed"].includes(clean(area?.operationalStatus).toLowerCase())
        ? clean(area?.operationalStatus).toLowerCase()
        : "",
    }]));
    const areaValues = Object.values(areas);
    return {
      date: clean(raw?.date || fallback.date),
      shift: clean(raw?.shift || fallback.shift).toUpperCase(),
      group: clean(raw?.group || fallback.group).toLowerCase(),
      totalHours: safeNumber(raw?.totalHours) || areaValues.reduce((sum, area) => sum + safeNumber(area.hours), 0),
      totalRequiredStaff: safeNumber(raw?.totalRequiredStaff) || areaValues.reduce((sum, area) => sum + safeNumber(area.requiredStaff), 0),
      totalPatients: safeNumber(raw?.totalPatients) || areaValues.reduce((sum, area) => sum + safeNumber(area.patientCount), 0),
      schemaVersion: safeNumber(raw?.schemaVersion),
      submissionStatus: clean(raw?.submissionStatus),
      submittedAtMillis: typeof raw?.submittedAt?.toMillis === "function" ? raw.submittedAt.toMillis() : 0,
      updatedAtMillis: typeof raw?.updatedAt?.toMillis === "function" ? raw.updatedAt.toMillis() : 0,
      areas,
    };
  }
  function normalizeExactLoadStatsDocument(documentId, raw) {
    const date = clean(raw?.date);
    const shift = clean(raw?.shift).toUpperCase();
    const group = clean(raw?.group).toLowerCase();
    if (!isIsoDate(date) || !["DAY", "NIGHT", "CLINIC"].includes(shift) || !group) return null;
    const expectedId = loadStatsId(date, shift.toLowerCase(), group);
    if (clean(documentId) !== expectedId) return null;
    return normalizeLoadStats(raw, { date, shift, group });
  }
  function compactEventDrivers(planDay, eventMap) {
    const output = {};
    GROUPS.forEach((group) => SHIFTS.forEach((shift) => {
      const key = `${group}_${shift}`;
      const drivers = new Map();
      const applied = {};
      let previous = coverageValue(planDay, group, shift);
      orderedOperationalEvents(eventMap).forEach((event) => {
        applied[event.id] = event;
        const next = applyEvents(planDay, applied);
        const nextValue = coverageValue(next, group, shift);
        const delta = nextValue - previous;
        previous = nextValue;
        if (!delta) return;
        const driverKey = event.eventType || event.eventTypeLabel || "event";
        const current = drivers.get(driverKey) || {
          key: driverKey,
          label: event.eventTypeLabel || driverKey.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
          eventType: event.eventType,
          value: 0,
          negative: 0,
          positive: 0,
          count: 0,
        };
        current.value += delta;
        current.negative += Math.min(delta, 0);
        current.positive += Math.max(delta, 0);
        current.count += 1;
        drivers.set(driverKey, current);
      });
      output[key] = [...drivers.values()].sort((a, b) => Math.abs(b.value) - Math.abs(a.value) || b.count - a.count);
    }));
    return output;
  }
  function eventPlanBuckets(planDay, event) {
    const buckets = new Set();
    const addFromList = (list, shift) => {
      (list || []).forEach((member) => {
        if (!eventMatchesMember(member, event)) return;
        const area = clean(member?.area).toLowerCase();
        if (GROUPS.includes(area)) buckets.add(`${area}_${shift}`);
      });
    };
    addFromList(planDay?.onDutyStaffDay, "day");
    addFromList(planDay?.onDutyStaffNight, "night");
    const rawArea = normalizeEventArea(event?.area);
    const rawShift = normalizeShift(event?.shift);
    if (GROUPS.includes(rawArea) && SHIFTS.includes(rawShift)) buckets.add(`${rawArea}_${rawShift}`);
    return [...buckets].sort();
  }
  function compactEventReport(planDay, eventMap) {
    const applied = {};
    return orderedOperationalEvents(eventMap)
      .filter((event) => eventOverlapsDate(event, planDay.date))
      .map((event) => {
        const beforeDay = applyEvents(planDay, applied);
        applied[event.id] = event;
        const afterDay = applyEvents(planDay, applied);
        const impactByBucket = {};
        GROUPS.forEach((group) => SHIFTS.forEach((shift) => {
          const key = `${group}_${shift}`;
          impactByBucket[key] = coverageValue(afterDay, group, shift) - coverageValue(beforeDay, group, shift);
        }));
        const buckets = eventPlanBuckets(beforeDay, event);
        const sequence = eventSequence(event);
        return {
          id: event.id,
          employeeId: event.employeeId,
          employeeName: event.employeeName,
          eventType: event.eventType,
          eventTypeLabel: event.eventTypeLabel,
          status: event.status,
          date: planDay.date,
          shift: event.shift,
          area: event.area,
          startDate: event.startDate,
          endDate: event.endDate,
          originalShiftCode: event.originalShiftCode,
          newShiftCode: event.newShiftCode,
          code: event.code,
          hours: event.hours,
          ...(sequence > 0 ? { codeChangeSequence: sequence } : {}),
          affectsActual: ACTIVE_EVENT_IMPACT_STATUSES.has(clean(event.status))
            && (UNAVAILABLE_EVENT_TYPES.has(event.eventType) || SUPPORT_EVENT_TYPES.has(event.eventType) || event.eventType === "code_change"),
          buckets,
          impactByBucket,
        };
      });
  }

  function clinicSummary(loadStatsMap, date) {
    const summary = loadStatsMap?.[loadStatsId(date, "clinic", "clinics")] || null;
    const area = (keys) => {
      for (const key of keys) {
        const value = summary?.areas?.[key]?.patientCount;
        if (value != null) return safeNumber(value);
      }
      return 0;
    };
    const pft = area(["PFT", "pft"]);
    const pr = area(["PR", "pr"]);
    const bronchoscopy = area(["BRONCH", "bronchoscopy"]);
    const ambulatory = area(["AMBULATORY", "ambulatory"]);
    return {
      pft, pr, bronchoscopy, ambulatory,
      total: summary ? safeNumber(summary.totalPatients) || pft + pr + bronchoscopy + ambulatory : 0,
      submitted: !!summary,
    };
  }
  function computeDayDocument(dayDoc, settings, capacityState = null) {
    const engine = dayDoc?.engine || {};
    const rosterMap = engine.roster || {};
    const plan = buildCoverageDay(dayDoc.date, rosterMap);
    const actual = applyEvents(plan, engine.events || {});
    const loadStats = engine.loadStats || {};
    const rosterDocuments = COVERAGE_TYPES.filter((type) => !!rosterMap[type]).length;
    const rosterStatus = rosterDocuments <= 0 ? "missing" : rosterDocuments < COVERAGE_TYPES.length ? "partial" : "complete";
    const coveragePoints = [];
    GROUPS.forEach((group) => SHIFTS.forEach((shift) => {
      const stats = loadStats[loadStatsId(dayDoc.date, shift, group)] || null;
      const minimumNeed = getDailyNeed(settings, capacityState, group, shift);
      const loadNeed = stats ? Math.max(0, safeNumber(stats.totalRequiredStaff)) : null;
      const need = minimumNeed;
      const planValue = coverageValue(plan, group, shift);
      const actualValue = coverageValue(actual, group, shift);
      coveragePoints.push({
        date: dayDoc.date,
        group,
        shift,
        need,
        minimumNeed,
        loadNeed,
        loadHours: stats ? safeNumber(stats.totalHours) : null,
        plan: planValue,
        actual: actualValue,
        planImpact: actualValue - planValue,
        gap: actualValue - need,
        loadStatus: stats ? "submitted" : "not_submitted",
        rosterDocuments,
        rosterStatus,
      });
    }));
    const submitted = coveragePoints.filter((point) => point.loadStatus === "submitted").length;
    const latestLoadStatsUpdatedAtMillis = Math.max(0, ...Object.values(loadStats).map((item) => safeNumber(item.updatedAtMillis)));
    return {
      schemaVersion: PULSE_SCHEMA_VERSION,
      date: dayDoc.date,
      periodKey: periodForDate(dayDoc.date).key,
      engine,
      computed: {
        coveragePoints,
        eventDrivers: compactEventDrivers(plan, engine.events || {}),
        eventReport: compactEventReport(plan, engine.events || {}),
        clinic: clinicSummary(loadStats, dayDoc.date),
        completeness: {
          rosterDocumentsFound: rosterDocuments,
          rosterDocumentsExpected: COVERAGE_TYPES.length,
          loadStatsSubmitted: submitted,
          loadStatsExpected: 6,
        },
        latestLoadStatsUpdatedAtMillis,
        planSource: clean(dayDoc?.planSource || "unavailable"),
        baselineVersionId: clean(dayDoc?.baselineVersionId),
        baselineStatus: clean(dayDoc?.baselineStatus || "missing"),
      },
    };
  }

  async function loadSettings() {
    const snap = await settingsRef.get();
    return normalizeCoverageSettings(snap.exists ? snap.data() || {} : {});
  }
  async function loadPlanRosterSourcesForPeriod(period) {
    if (planBaseline && typeof planBaseline.loadActiveBaselineForPeriod === "function") {
      const baseline = await planBaseline.loadActiveBaselineForPeriod(period);
      if (baseline?.status === "ready" && baseline.byDate) {
        const byDate = Object.fromEntries(period.dates.map((date) => [date, {}]));
        period.dates.forEach((date) => {
          COVERAGE_TYPES.forEach((type) => {
            const raw = baseline.byDate?.[date]?.[type];
            if (raw) byDate[date][type] = compactRosterSource(raw, `${date}_${type}`);
          });
        });
        return {
          byDate,
          planSource: "plan_baseline",
          baselineStatus: "ready",
          baselineVersionId: clean(baseline.activeVersionId),
          baselineMeta: baseline.meta || {},
        };
      }
    }
    return {
      byDate: Object.fromEntries(period.dates.map((date) => [date, {}])),
      planSource: "unavailable",
      baselineStatus: "missing",
      baselineVersionId: "",
      baselineMeta: {},
    };
  }
  async function loadLoadStatsForPeriod(period) {
    const snap = await db.collection("loadStatsShifts").where("date", ">=", period.start).where("date", "<=", period.end).get();
    const byDate = Object.fromEntries(period.dates.map((date) => [date, {}]));
    snap.docs.forEach((docSnap) => {
      const data = docSnap.data() || {};
      const date = clean(data.date);
      if (!byDate[date]) return;
      const normalized = normalizeExactLoadStatsDocument(docSnap.id, data);
      if (normalized) byDate[date][docSnap.id] = normalized;
    });
    return byDate;
  }
  async function loadEventsForPeriod(period) {
    const unique = new Map();
    const chunks = [];
    for (let index = 0; index < period.dates.length; index += 30) chunks.push(period.dates.slice(index, index + 30));
    for (const dates of chunks) {
      const snap = await db.collection("shiftEvents").where("affectedDates", "array-contains-any", dates).get();
      snap.docs.forEach((docSnap) => {
        const event = normalizeEvent(docSnap.id, docSnap.data() || {});
        unique.set(docSnap.id, event);
      });
    }
    const byDate = Object.fromEntries(period.dates.map((date) => [date, {}]));
    unique.forEach((event) => {
      period.dates.forEach((date) => {
        if (eventOverlapsDate(event, date)) byDate[date][event.id] = event;
      });
    });
    return byDate;
  }

  function requestItem(id, raw) {
    const typeText = clean(raw?.requestType || raw?.type).toLowerCase();
    const type = typeText.includes("off") ? "days_off" : "vacation";
    const createdDate = dateKeyFromTimestamp(raw?.createdAt);
    const startDate = normalizeRawDate(raw?.startDate || raw?.from || raw?.requestedStartDate);
    const endDate = normalizeRawDate(raw?.endDate || raw?.to || raw?.requestedEndDate || startDate);
    if (!createdDate && !isIsoDate(startDate)) return null;
    const computedDays = isIsoDate(startDate) && isIsoDate(endDate) ? enumerateDates(startDate, endDate).length : 0;
    return {
      id,
      createdDate,
      startDate,
      endDate,
      employeeId: clean(raw?.employeeId),
      employeeName: clean(raw?.employeeName),
      totalDays: Math.max(0, safeNumber(raw?.totalDays, computedDays)),
      type,
      status: normalizeStatusKey(raw?.status),
    };
  }
  function swapItem(id, raw) {
    const yourShiftDate = clean(raw?.yourShiftDate).slice(0, 10);
    const colleagueShiftDate = clean(raw?.colleagueShiftDate).slice(0, 10);
    if (!isIsoDate(yourShiftDate) && !isIsoDate(colleagueShiftDate)) return null;
    return { id, yourShiftDate, colleagueShiftDate, status: normalizeStatusKey(raw?.status) };
  }
  function normalizeBookingSegments(raw) {
    const source = Array.isArray(raw?.segments) ? raw.segments : Array.isArray(raw?.vacationDetails) ? raw.vacationDetails : [];
    return source.map((segment) => ({
      from: normalizeRawDate(segment?.from || segment?.startDate || raw?.startDate || raw?.from),
      to: normalizeRawDate(segment?.to || segment?.endDate || raw?.endDate || raw?.to || segment?.from || segment?.startDate),
    })).filter((segment) => isIsoDate(segment.from) && isIsoDate(segment.to));
  }
  function normalizeRawDate(value) {
    if (!value) return "";
    if (typeof value === "string") return value.slice(0, 10);
    if (typeof value?.toDate === "function") return dateKeyFromTimestamp(value);
    if (typeof value?.seconds === "number") return dateKeyFromTimestamp(value);
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return "";
    return dateKeyFromTimestamp(parsed);
  }
  function bookingItem(id, raw) {
    const segments = normalizeBookingSegments(raw);
    if (!segments.length) return null;
    const segmentDays = segments.reduce((sum, segment) => sum + enumerateDates(segment.from, segment.to).length, 0);
    return {
      id,
      employeeId: clean(raw?.employeeId),
      employeeName: clean(raw?.employeeName),
      status: normalizeStatusKey(raw?.status),
      totalDays: Math.max(0, safeNumber(raw?.totalDays, segmentDays)),
      segments,
    };
  }
  function educationItem(id, raw) {
    const startDateKey = clean(raw?.startDateKey);
    const endDateKey = clean(raw?.endDateKey || startDateKey);
    if (!isIsoDate(startDateKey) || !isIsoDate(endDateKey)) return null;
    return {
      id,
      startDateKey,
      endDateKey,
      status: clean(raw?.status),
      sessionCount: Math.max(0, safeNumber(raw?.sessionCount)),
      capacity: Math.max(0, safeNumber(raw?.capacity)),
      registeredEmployeeCount: Math.max(0, safeNumber(raw?.registeredEmployeeCount || raw?.registrationBookingCount)),
    };
  }
  function itemOverlapsPeriod(item, period, type) {
    if (!item) return false;
    if (type === "requests") {
      if (isIsoDate(item.startDate) && isIsoDate(item.endDate)) return item.startDate <= period.end && item.endDate >= period.start;
      return item.createdDate >= period.start && item.createdDate <= period.end;
    }
    if (type === "swaps") return [item.yourShiftDate, item.colleagueShiftDate].some((date) => isIsoDate(date) && date >= period.start && date <= period.end);
    if (type === "bookings") return item.segments.some((segment) => segment.from <= period.end && segment.to >= period.start);
    if (type === "education") return item.startDateKey <= period.end && item.endDateKey >= period.start;
    return false;
  }
  function domainShardCount(type) {
    return Math.max(1, safeNumber(DOMAIN_SHARD_COUNTS[type], 1));
  }
  function domainShardForId(id, type = "requests") {
    let hash = 2166136261;
    const value = clean(id);
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 16777619) >>> 0;
    }
    return hash % domainShardCount(type);
  }
  function domainRef(periodKey, type, shard) {
    return db.collection(DOMAIN_COLLECTION).doc(`${periodKey}__${type}__${Number(shard)}`);
  }
  function domainRefs(periodKey, type) {
    return Array.from({ length: domainShardCount(type) }, (_, shard) => domainRef(periodKey, type, shard));
  }
  async function loadDomainItemsForPeriod(period, type) {
    if (type === "requests") {
      const range = timestampRange(admin, period.start, period.end);
      const [periodSnap, legacySnap] = await Promise.all([
        db.collection("requests").where("periodLabel", "==", period.label).get(),
        db.collection("requests").where("createdAt", ">=", range.start).where("createdAt", "<", range.endExclusive).get(),
      ]);
      const items = new Map();
      [...periodSnap.docs, ...legacySnap.docs].forEach((docSnap) => {
        const item = requestItem(docSnap.id, docSnap.data() || {});
        if (item && itemOverlapsPeriod(item, period, type)) items.set(item.id, item);
      });
      return Object.fromEntries(items);
    }
    if (type === "swaps") {
      const [left, right] = await Promise.all([
        db.collection("swaps").where("yourShiftDate", ">=", period.start).where("yourShiftDate", "<=", period.end).get(),
        db.collection("swaps").where("colleagueShiftDate", ">=", period.start).where("colleagueShiftDate", "<=", period.end).get(),
      ]);
      const items = new Map();
      [...left.docs, ...right.docs].forEach((docSnap) => {
        const item = swapItem(docSnap.id, docSnap.data() || {});
        if (item) items.set(item.id, item);
      });
      return Object.fromEntries(items);
    }
    if (type === "bookings") {
      const snap = await db.collection("bookings").where("periodLabels", "array-contains", period.label).get();
      return Object.fromEntries(snap.docs.map((docSnap) => bookingItem(docSnap.id, docSnap.data() || {})).filter((item) => itemOverlapsPeriod(item, period, type)).map((item) => [item.id, item]));
    }
    if (type === "education") {
      const snap = await db.collection("educationalActivities")
        .where("endDateKey", ">=", period.start)
        .where("startDateKey", "<=", period.end)
        .get();
      return Object.fromEntries(snap.docs.map((docSnap) => educationItem(docSnap.id, docSnap.data() || {})).filter((item) => itemOverlapsPeriod(item, period, type)).map((item) => [item.id, item]));
    }
    return {};
  }
  function writeDomainShards(period, type, items, batch) {
    const shardCount = domainShardCount(type);
    const shards = Array.from({ length: shardCount }, () => ({}));
    Object.entries(items || {}).forEach(([id, item]) => {
      shards[domainShardForId(id, type)][id] = item;
    });
    shards.forEach((shardItems, shard) => {
      batch.set(domainRef(period.key, type, shard), {
        schemaVersion: PULSE_SCHEMA_VERSION,
        periodKey: period.key,
        type,
        shard,
        shardCount,
        items: shardItems,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: false });
    });
  }

  function emptyPeriodSources(period) {
    return {
      rosterByDate: Object.fromEntries(period.dates.map((date) => [date, {}])),
      loadStatsByDate: Object.fromEntries(period.dates.map((date) => [date, {}])),
      eventsByDate: Object.fromEntries(period.dates.map((date) => [date, {}])),
    };
  }
  function sourceStateFromSettled(results) {
    const [settings, roster, capacity, loadStats, events, requests, swaps, bookings, education] = results;
    return {
      coverage: settings.status === "fulfilled" && roster.status === "fulfilled" && capacity.status === "fulfilled" ? "ready" : "error",
      loadStats: loadStats.status === "fulfilled" ? "ready" : "error",
      events: events.status === "fulfilled" ? "ready" : "error",
      requests: requests.status === "fulfilled" ? "ready" : "error",
      swaps: swaps.status === "fulfilled" ? "ready" : "error",
      bookings: bookings.status === "fulfilled" ? "ready" : "error",
      education: education.status === "fulfilled" ? "ready" : "error",
    };
  }
  function logBuildSourceFailures(period, results) {
    const labels = ["coverageSettings", "planRoster", "capacity", "loadStats", "events", "requests", "swaps", "bookings", "education"];
    results.forEach((result, index) => {
      if (result.status !== "rejected") return;
      console.warn("[operations-pulse-read-model-source-warning]", {
        periodKey: period.key,
        source: labels[index],
        message: clean(result.reason?.message || result.reason).slice(0, 300),
      });
    });
  }
  async function rebuildPeriod(period) {
    const results = await Promise.allSettled([
      loadSettings(),
      loadPlanRosterSourcesForPeriod(period),
      planBaseline && typeof planBaseline.loadCapacitySettingsForPeriod === "function"
        ? planBaseline.loadCapacitySettingsForPeriod(period, { inherit: true })
        : Promise.resolve({ status: "missing", saved: false, config: null, calculated: null }),
      loadLoadStatsForPeriod(period),
      loadEventsForPeriod(period),
      loadDomainItemsForPeriod(period, "requests"),
      loadDomainItemsForPeriod(period, "swaps"),
      loadDomainItemsForPeriod(period, "bookings"),
      loadDomainItemsForPeriod(period, "education"),
    ]);
    logBuildSourceFailures(period, results);
    const sourceState = sourceStateFromSettled(results);
    const empty = emptyPeriodSources(period);
    const settings = results[0].status === "fulfilled" ? results[0].value : normalizeCoverageSettings({});
    const rosterResult = results[1].status === "fulfilled"
      ? results[1].value
      : { byDate: empty.rosterByDate, planSource: "unavailable", baselineStatus: "error", baselineVersionId: "", baselineMeta: {} };
    const capacityState = results[2].status === "fulfilled" ? results[2].value : { status: "missing", saved: false, config: null, calculated: null };
    const rosterByDate = rosterResult.byDate || empty.rosterByDate;
    const loadStatsByDate = results[3].status === "fulfilled" ? results[3].value : empty.loadStatsByDate;
    const eventsByDate = results[4].status === "fulfilled" ? results[4].value : empty.eventsByDate;
    const requestItems = results[5].status === "fulfilled" ? results[5].value : {};
    const swapItems = results[6].status === "fulfilled" ? results[6].value : {};
    const bookingItems = results[7].status === "fulfilled" ? results[7].value : {};
    const educationItems = results[8].status === "fulfilled" ? results[8].value : {};

    let eligibleOperationalEmployeeIds = [];
    let excludedNineCodeEmployeeCount = 0;
    let baselineEligibleOperationalStaffCount = 0;
    if (rosterResult.planSource === "plan_baseline" && planBaseline && typeof planBaseline.baselineEmployeeProfile === "function") {
      const profiles = planBaseline.baselineEmployeeProfile(rosterByDate);
      const values = [...profiles.values()];
      eligibleOperationalEmployeeIds = values
        .filter((profile) => !profile.excludedFromOperationalLeave && profile.employeeIdNormalized)
        .map((profile) => profile.employeeIdNormalized);
      excludedNineCodeEmployeeCount = values.filter((profile) => profile.excludedFromOperationalLeave).length;
      baselineEligibleOperationalStaffCount = eligibleOperationalEmployeeIds.length;
    }

    const batch = db.batch();
    period.dates.forEach((date) => {
      const base = {
        date,
        planSource: rosterResult.planSource,
        baselineVersionId: rosterResult.baselineVersionId,
        baselineStatus: rosterResult.baselineStatus,
        engine: {
          roster: rosterByDate[date] || {},
          events: eventsByDate[date] || {},
          loadStats: loadStatsByDate[date] || {},
        },
      };
      batch.set(db.collection(DAY_COLLECTION).doc(date), {
        ...stableClone(computeDayDocument(base, settings, capacityState)),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: false });
    });
    writeDomainShards(period, "requests", requestItems, batch);
    writeDomainShards(period, "swaps", swapItems, batch);
    writeDomainShards(period, "bookings", bookingItems, batch);
    writeDomainShards(period, "education", educationItems, batch);
    batch.set(db.collection(PERIOD_COLLECTION).doc(period.key), {
      schemaVersion: PULSE_SCHEMA_VERSION,
      periodKey: period.key,
      year: period.year,
      period: period.period,
      label: period.label,
      start: period.start,
      end: period.end,
      status: "ready",
      sourceState,
      planSource: rosterResult.planSource,
      baselineStatus: rosterResult.baselineStatus,
      baselineVersionId: rosterResult.baselineVersionId,
      baselineEligibleOperationalStaffCount,
      excludedNineCodeEmployeeCount,
      eligibleOperationalEmployeeIds,
      capacityStatus: clean(capacityState?.status || "missing"),
      capacitySaved: capacityState?.saved === true,
      buildLeaseUntil: null,
      lastBuildError: "",
      rebuiltAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: false });
    await batch.commit();
    return sourceState;
  }

  async function acquireBuildLease(period) {
    const ref = db.collection(PERIOD_COLLECTION).doc(period.key);
    const token = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const acquired = await db.runTransaction(async (transaction) => {
      const snap = await transaction.get(ref);
      const data = snap.exists ? snap.data() || {} : {};
      if (snap.exists && data.schemaVersion === PULSE_SCHEMA_VERSION && data.status === "ready") return false;
      const leaseUntilMs = data?.buildLeaseUntil?.toMillis?.() || 0;
      if (data.status === "building" && leaseUntilMs > Date.now()) return false;
      transaction.set(ref, {
        schemaVersion: PULSE_SCHEMA_VERSION,
        periodKey: period.key,
        year: period.year,
        period: period.period,
        label: period.label,
        start: period.start,
        end: period.end,
        status: "building",
        buildToken: token,
        buildLeaseUntil: admin.firestore.Timestamp.fromMillis(Date.now() + BUILD_LEASE_MS),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      return true;
    });
    return { acquired, token };
  }
  async function ensurePeriod(period) {
    const ref = db.collection(PERIOD_COLLECTION).doc(period.key);
    const snap = await ref.get();
    const current = snap.exists ? snap.data() || {} : {};
    if (snap.exists && current.schemaVersion === PULSE_SCHEMA_VERSION && current.status === "ready") return current;
    const lease = await acquireBuildLease(period);
    if (lease.acquired) {
      try {
        await rebuildPeriod(period);
        const ready = await ref.get();
        return ready.exists ? ready.data() || {} : {};
      } catch (error) {
        await ref.set({
          status: "error",
          buildLeaseUntil: null,
          lastBuildError: clean(error?.message || error).slice(0, 300),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true }).catch(() => {});
        throw error;
      }
    }
    for (let attempt = 0; attempt < 40; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 400));
      const latest = await ref.get();
      const data = latest.exists ? latest.data() || {} : {};
      if (data.schemaVersion === PULSE_SCHEMA_VERSION && data.status === "ready") return data;
      if (data.status === "error") break;
    }
    const retry = await acquireBuildLease(period);
    if (retry.acquired) {
      await rebuildPeriod(period);
      const ready = await ref.get();
      return ready.exists ? ready.data() || {} : {};
    }
    throw new functions.https.HttpsError("unavailable", "Operations Pulse is preparing this reporting period. Please retry shortly.");
  }

  function sanitizeDay(data) {
    const computed = data?.computed || {};
    return {
      date: clean(data?.date),
      coveragePoints: Array.isArray(computed.coveragePoints) ? computed.coveragePoints : [],
      eventDrivers: computed.eventDrivers || {},
      eventReport: Array.isArray(computed.eventReport) ? computed.eventReport : [],
      clinic: computed.clinic || { pft: 0, pr: 0, bronchoscopy: 0, ambulatory: 0, total: 0, submitted: false },
      completeness: computed.completeness || { rosterDocumentsFound: 0, rosterDocumentsExpected: 4, loadStatsSubmitted: 0, loadStatsExpected: 6 },
      latestLoadStatsUpdatedAtMillis: safeNumber(computed.latestLoadStatsUpdatedAtMillis),
      planSource: clean(computed.planSource || data?.planSource || "unavailable"),
      baselineVersionId: clean(computed.baselineVersionId || data?.baselineVersionId),
      baselineStatus: clean(computed.baselineStatus || data?.baselineStatus || "missing"),
    };
  }
  async function readPeriodBundle(period, metaData = {}, repairMissing = true) {
    const domainTypes = ["requests", "swaps", "bookings", "education"];
    const refs = [
      ...period.dates.map((date) => db.collection(DAY_COLLECTION).doc(date)),
      ...domainTypes.flatMap((type) => domainRefs(period.key, type)),
    ];
    const snaps = await db.getAll(...refs);
    const daySnaps = snaps.slice(0, period.dates.length);
    const domainSnaps = snaps.slice(period.dates.length);
    const dayInvalid = daySnaps.some((daySnap) => !daySnap.exists || safeNumber(daySnap.data()?.schemaVersion) !== PULSE_SCHEMA_VERSION);
    let domainOffset = 0;
    let domainInvalid = false;
    for (const type of domainTypes) {
      const expectedCount = domainShardCount(type);
      for (let shard = 0; shard < expectedCount; shard += 1) {
        const domainSnap = domainSnaps[domainOffset + shard];
        if (!domainSnap?.exists
          || safeNumber(domainSnap.data()?.schemaVersion) !== PULSE_SCHEMA_VERSION
          || safeNumber(domainSnap.data()?.shardCount) !== expectedCount
          || clean(domainSnap.data()?.type) !== type
          || safeNumber(domainSnap.data()?.shard) !== shard) {
          domainInvalid = true;
          break;
        }
      }
      domainOffset += expectedCount;
      if (domainInvalid) break;
    }
    if (dayInvalid || domainInvalid) {
      if (!repairMissing) {
        throw new functions.https.HttpsError("data-loss", "Operations Pulse reporting data is incomplete. Please retry.");
      }
      const sourceState = await rebuildPeriod(period);
      return readPeriodBundle(period, { ...metaData, sourceState }, false);
    }

    const domainData = Object.fromEntries(domainTypes.map((type) => [type, {}]));
    let readOffset = 0;
    domainTypes.forEach((type) => {
      const count = domainShardCount(type);
      for (let shard = 0; shard < count; shard += 1) {
        const snap = domainSnaps[readOffset + shard];
        Object.assign(domainData[type], snap?.data()?.items || {});
      }
      readOffset += count;
    });
    const capacity = planBaseline && typeof planBaseline.loadCapacitySettingsForPeriod === "function"
      ? await planBaseline.loadCapacitySettingsForPeriod(period, { inherit: true })
      : { status: "missing", saved: false, sourcePeriodKey: "", config: null, calculated: null };
    return {
      schemaVersion: PULSE_SCHEMA_VERSION,
      period: { key: period.key, year: period.year, period: period.period, label: period.label, start: period.start, end: period.end },
      sourceState: metaData?.sourceState || { coverage: "ready", loadStats: "ready", events: "ready", requests: "ready", swaps: "ready", bookings: "ready", education: "ready" },
      plan: {
        source: clean(metaData?.planSource || "unavailable"),
        baselineStatus: clean(metaData?.baselineStatus || "missing"),
        baselineVersionId: clean(metaData?.baselineVersionId),
        eligibleOperationalEmployeeIds: Array.isArray(metaData?.eligibleOperationalEmployeeIds) ? metaData.eligibleOperationalEmployeeIds : [],
        baselineEligibleOperationalStaffCount: safeNumber(metaData?.baselineEligibleOperationalStaffCount),
        excludedNineCodeEmployeeCount: safeNumber(metaData?.excludedNineCodeEmployeeCount),
      },
      capacity,
      days: daySnaps.map((daySnap) => sanitizeDay(daySnap.data() || {})),
      domains: domainData,
    };
  }

  async function rewriteDayEngineSource(period, sourceKey, byDate, sourceStateKey) {
    const [settings, capacityState] = await Promise.all([
      loadSettings(),
      planBaseline && typeof planBaseline.loadCapacitySettingsForPeriod === "function"
        ? planBaseline.loadCapacitySettingsForPeriod(period, { inherit: true })
        : Promise.resolve({ status: "missing", saved: false, config: null }),
    ]);
    const refs = period.dates.map((date) => db.collection(DAY_COLLECTION).doc(date));
    const snaps = refs.length ? await db.getAll(...refs) : [];
    const batch = db.batch();
    let writes = 0;
    snaps.forEach((snap, index) => {
      if (!snap.exists || safeNumber(snap.data()?.schemaVersion) !== PULSE_SCHEMA_VERSION) return;
      const date = period.dates[index];
      const current = stableClone(snap.data() || {});
      current.date = date;
      current.engine = current.engine || {};
      current.engine[sourceKey] = byDate?.[date] || {};
      batch.set(refs[index], {
        ...stableClone(computeDayDocument(current, settings, capacityState)),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: false });
      writes += 1;
    });
    const metaRef = db.collection(PERIOD_COLLECTION).doc(period.key);
    batch.update(metaRef, {
      [`sourceState.${sourceStateKey}`]: "ready",
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    await batch.commit();
    return writes;
  }

  async function rewriteCoverageSource(period) {
    const [settings, rosterResult, capacityState] = await Promise.all([
      loadSettings(),
      loadPlanRosterSourcesForPeriod(period),
      planBaseline && typeof planBaseline.loadCapacitySettingsForPeriod === "function"
        ? planBaseline.loadCapacitySettingsForPeriod(period, { inherit: true })
        : Promise.resolve({ status: "missing", saved: false, config: null }),
    ]);
    const rosterByDate = rosterResult.byDate || {};
    const refs = period.dates.map((date) => db.collection(DAY_COLLECTION).doc(date));
    const snaps = refs.length ? await db.getAll(...refs) : [];
    const batch = db.batch();
    let writes = 0;
    snaps.forEach((snap, index) => {
      if (!snap.exists || safeNumber(snap.data()?.schemaVersion) !== PULSE_SCHEMA_VERSION) return;
      const date = period.dates[index];
      const current = stableClone(snap.data() || {});
      current.date = date;
      current.planSource = rosterResult.planSource;
      current.baselineVersionId = rosterResult.baselineVersionId;
      current.baselineStatus = rosterResult.baselineStatus;
      current.engine = current.engine || {};
      current.engine.roster = rosterByDate?.[date] || {};
      batch.set(refs[index], {
        ...stableClone(computeDayDocument(current, settings, capacityState)),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: false });
      writes += 1;
    });
    batch.update(db.collection(PERIOD_COLLECTION).doc(period.key), {
      "sourceState.coverage": "ready",
      planSource: rosterResult.planSource,
      baselineStatus: rosterResult.baselineStatus,
      baselineVersionId: rosterResult.baselineVersionId,
      capacityStatus: clean(capacityState?.status || "missing"),
      capacitySaved: capacityState?.saved === true,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    await batch.commit();
    return writes;
  }

  async function rewriteDomainSource(period, type) {
    const items = await loadDomainItemsForPeriod(period, type);
    const batch = db.batch();
    writeDomainShards(period, type, items, batch);
    batch.update(db.collection(PERIOD_COLLECTION).doc(period.key), {
      [`sourceState.${type}`]: "ready",
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    await batch.commit();
    return Object.keys(items || {}).length;
  }

  async function repairFailedSources(period, sourceState) {
    const failed = Object.entries(sourceState || {})
      .filter(([, state]) => state === "error")
      .map(([key]) => key);
    if (!failed.length) return sourceState || {};

    for (const key of failed) {
      try {
        if (key === "coverage") {
          await rewriteCoverageSource(period);
        } else if (key === "loadStats") {
          await rewriteDayEngineSource(period, "loadStats", await loadLoadStatsForPeriod(period), "loadStats");
        } else if (key === "events") {
          await rewriteDayEngineSource(period, "events", await loadEventsForPeriod(period), "events");
        } else if (["requests", "swaps", "bookings", "education"].includes(key)) {
          await rewriteDomainSource(period, key);
        }
      } catch (error) {
        console.warn("[operations-pulse-read-model-retry-warning]", {
          periodKey: period.key,
          source: key,
          message: clean(error?.message || error).slice(0, 300),
        });
      }
    }
    const latest = await db.collection(PERIOD_COLLECTION).doc(period.key).get();
    return latest.exists ? latest.data()?.sourceState || sourceState || {} : sourceState || {};
  }

  async function loadCallable(payload, context) {
    if (payload?.action === 'operational_slot') {
      // Separate, bounded, read-only contract. Old period envelopes and their
      // historical planning metrics keep their original interpretation.
      try { return await require('./manpowerOperationalReadModel').runRead({db,payload,context}); }
      catch (error) { throw new functions.https.HttpsError(
        error.code === 'unauthenticated' ? 'unauthenticated' : error.code === 'permission_denied' ? 'permission-denied'
          : error.code === 'invalid_request' ? 'invalid-argument' : 'failed-precondition', 'Staffing needs are unavailable.'); }
    }
    const actor = await assertPulseViewer(payload, context);
    const anchorDate = clean(payload?.anchorDate || payload?.date || todayIsoRiyadh()).slice(0, 10);
    if (!isIsoDate(anchorDate)) throw new functions.https.HttpsError("invalid-argument", "A valid reporting date is required.");
    const period = periodForDate(anchorDate);
    if (actor.viewAs) {
      const snapshot = await db.collection(PERIOD_COLLECTION).doc(period.key).get();
      const meta = snapshot.exists ? snapshot.data() || {} : {};
      if (meta.schemaVersion !== PULSE_SCHEMA_VERSION || meta.status !== 'ready') {
        throw new functions.https.HttpsError('unavailable', 'This report is unavailable in preview.');
      }
      // Preview must never acquire build leases, repair shards, or persist a rebuild.
      const bundle = await readPeriodBundle(period, meta, false);
      return safeNumber(payload?.clientSchemaVersion, 4) >= PULSE_API_SCHEMA_VERSION
        ? { ...bundle, schemaVersion: PULSE_API_SCHEMA_VERSION }
        : { ...bundle, schemaVersion: 4 };
    }
    let metaData = await ensurePeriod(period);
    const retrySources = payload?.retrySources === true;
    if (retrySources && Object.values(metaData?.sourceState || {}).includes("error")) {
      const sourceState = await repairFailedSources(period, metaData?.sourceState || {});
      metaData = { ...metaData, sourceState };
    }
    const bundle = await readPeriodBundle(period, metaData);
    const requestedSchema = safeNumber(payload?.clientSchemaVersion, 4);
    return requestedSchema >= PULSE_API_SCHEMA_VERSION
      ? { ...bundle, schemaVersion: PULSE_API_SCHEMA_VERSION }
      : { ...bundle, schemaVersion: 4 };
  }

  async function waitForReadyPeriod(period, maxWaitMs = TRIGGER_BUILD_WAIT_MS) {
    const ref = db.collection(PERIOD_COLLECTION).doc(period.key);
    const deadline = Date.now() + Math.max(0, Number(maxWaitMs || 0));
    while (true) {
      const snap = await ref.get();
      if (!snap.exists) return null;
      const data = snap.data() || {};
      if (safeNumber(data.schemaVersion) !== PULSE_SCHEMA_VERSION) return null;
      if (data.status === "ready") return data;
      if (data.status !== "building" || Date.now() >= deadline) return null;
      await new Promise((resolve) => setTimeout(resolve, 600));
    }
  }

  async function waitForReadyPeriodForTrigger(period) {
    const ready = await waitForReadyPeriod(period);
    if (ready) return ready;
    const snap = await db.collection(PERIOD_COLLECTION).doc(period.key).get();
    const data = snap.exists ? snap.data() || {} : {};
    if (snap.exists && safeNumber(data.schemaVersion) === PULSE_SCHEMA_VERSION && data.status === "building") {
      throw new Error(`Operations Pulse period ${period.key} is still materializing; retry this trigger.`);
    }
    return null;
  }

  async function updateExistingDays(dates, mutator) {
    const validDates = [...new Set((dates || []).filter(isIsoDate))];
    if (!validDates.length) return 0;

    const grouped = new Map();
    validDates.forEach((date) => {
      const period = periodForDate(date);
      if (!grouped.has(period.key)) grouped.set(period.key, { period, dates: [] });
      grouped.get(period.key).dates.push(date);
    });

    let totalWrites = 0;
    for (const entry of grouped.values()) {
      const ready = await waitForReadyPeriodForTrigger(entry.period);
      if (!ready) continue;
      const [settings, capacityState] = await Promise.all([
        loadSettings(),
        planBaseline && typeof planBaseline.loadCapacitySettingsForPeriod === "function"
          ? planBaseline.loadCapacitySettingsForPeriod(entry.period, { inherit: true })
          : Promise.resolve({ status: "missing", saved: false, config: null }),
      ]);
      const refs = entry.dates.map((date) => db.collection(DAY_COLLECTION).doc(date));
      const snaps = refs.length ? await db.getAll(...refs) : [];
      const batch = db.batch();
      let writes = 0;
      snaps.forEach((daySnap, index) => {
        if (!daySnap.exists || safeNumber(daySnap.data()?.schemaVersion) !== PULSE_SCHEMA_VERSION) return;
        const date = entry.dates[index];
        const current = stableClone(daySnap.data() || {});
        const next = mutator(date, current) || current;
        batch.set(refs[index], { ...stableClone(computeDayDocument({ ...next, date }, settings, capacityState)), updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: false });
        writes += 1;
      });
      if (writes) {
        batch.set(db.collection(PERIOD_COLLECTION).doc(entry.period.key), { updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
        await batch.commit();
        totalWrites += writes;
      }
    }
    return totalWrites;
  }




  function eventDates(event) {
    if (!event) return [];
    const values = new Set(Array.isArray(event.affectedDates) ? event.affectedDates.filter(isIsoDate) : []);
    if (!values.size && isIsoDate(event.startDate) && isIsoDate(event.endDate)) {
      enumerateDates(event.startDate, event.endDate).forEach((date) => values.add(date));
    }
    return [...values];
  }
  async function onShiftEventWrite(change, context) {
    const id = clean(context?.params?.eventId || change.after.id || change.before.id);
    const before = change.before.exists ? normalizeEvent(id, change.before.data() || {}) : null;
    const after = change.after.exists ? normalizeEvent(id, change.after.data() || {}) : null;
    const dates = [...new Set([...(before ? eventDates(before) : []), ...(after ? eventDates(after) : [])])];
    await updateExistingDays(dates, (date, current) => {
      current.engine = current.engine || {};
      current.engine.events = current.engine.events || {};
      delete current.engine.events[id];
      if (after && eventOverlapsDate(after, date)) current.engine.events[id] = after;
      return current;
    });
    return null;
  }
  async function onLoadStatsWrite(change, context) {
    const id = clean(context?.params?.loadStatsId || change.after.id || change.before.id);
    const beforeRaw = change.before.exists ? change.before.data() || {} : null;
    const afterRaw = change.after.exists ? change.after.data() || {} : null;
    const after = afterRaw ? normalizeExactLoadStatsDocument(id, afterRaw) : null;
    const dates = [...new Set([clean(beforeRaw?.date), clean(afterRaw?.date)].filter(isIsoDate))];
    await updateExistingDays(dates, (date, current) => {
      current.engine = current.engine || {};
      current.engine.loadStats = current.engine.loadStats || {};
      delete current.engine.loadStats[id];
      if (after && after.date === date) current.engine.loadStats[id] = after;
      return current;
    });
    return null;
  }

  async function mutateDomainForItem(type, id, beforeItem, afterItem) {
    const periods = new Map();
    const collect = (item) => {
      if (!item) return;
      let start = "";
      let end = "";
      if (type === "requests") {
        if (isIsoDate(item.startDate) && isIsoDate(item.endDate)) { start = item.startDate; end = item.endDate; }
        else start = end = item.createdDate;
      }
      else if (type === "swaps") {
        const values = [item.yourShiftDate, item.colleagueShiftDate].filter(isIsoDate).sort();
        start = values[0] || ""; end = values[values.length - 1] || "";
      } else if (type === "bookings") {
        const values = item.segments.flatMap((segment) => [segment.from, segment.to]).filter(isIsoDate).sort();
        start = values[0] || ""; end = values[values.length - 1] || "";
      } else if (type === "education") { start = item.startDateKey; end = item.endDateKey; }
      if (!isIsoDate(start) || !isIsoDate(end)) return;
      periodKeysForDateSpan(start, end).forEach((period) => periods.set(period.key, period));
    };
    collect(beforeItem); collect(afterItem);
    await Promise.all([...periods.values()].map(async (period) => {
      const ready = await waitForReadyPeriodForTrigger(period);
      if (!ready) return;
      const shardCount = domainShardCount(type);
      const shard = domainShardForId(id, type);
      const ref = domainRef(period.key, type, shard);
      await db.runTransaction(async (transaction) => {
        const snap = await transaction.get(ref);
        const data = snap.exists ? snap.data() || {} : { items: {} };
        const items = { ...(data.items || {}) };
        delete items[id];
        if (afterItem && itemOverlapsPeriod(afterItem, period, type)) items[id] = afterItem;
        transaction.set(ref, {
          schemaVersion: PULSE_SCHEMA_VERSION,
          periodKey: period.key,
          type,
          shard,
          shardCount,
          items,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: false });
      });
    }));
  }
  async function onRequestWrite(change, context) {
    const id = clean(context?.params?.requestId || change.after.id || change.before.id);
    return mutateDomainForItem("requests", id,
      change.before.exists ? requestItem(id, change.before.data() || {}) : null,
      change.after.exists ? requestItem(id, change.after.data() || {}) : null);
  }
  async function onSwapWrite(change, context) {
    const id = clean(context?.params?.swapId || change.after.id || change.before.id);
    return mutateDomainForItem("swaps", id,
      change.before.exists ? swapItem(id, change.before.data() || {}) : null,
      change.after.exists ? swapItem(id, change.after.data() || {}) : null);
  }
  async function onBookingWrite(change, context) {
    const id = clean(context?.params?.bookingId || change.after.id || change.before.id);
    return mutateDomainForItem("bookings", id,
      change.before.exists ? bookingItem(id, change.before.data() || {}) : null,
      change.after.exists ? bookingItem(id, change.after.data() || {}) : null);
  }
  async function onEducationalActivityWrite(change, context) {
    const id = clean(context?.params?.activityId || change.after.id || change.before.id);
    return mutateDomainForItem("education", id,
      change.before.exists ? educationItem(id, change.before.data() || {}) : null,
      change.after.exists ? educationItem(id, change.after.data() || {}) : null);
  }

  async function syncRosterImportResult(result) {
    const rosterType = clean(result?.rosterType).toLowerCase();
    if (!COVERAGE_TYPES.includes(rosterType)) return { skipped: true, reason: "not_schedule_roster" };
    const year = safeNumber(result?.year);
    const periodNumber = safeNumber(result?.period);
    if (!year || !periodNumber) return { skipped: true, reason: "missing_period" };

    const startIndex = firstPeriodIndexOfYear(year) + periodNumber - 1;
    const period = periodForDate(periodStartFromIndex(startIndex));
    if (period.year !== year || period.period !== periodNumber) {
      return { skipped: true, reason: "period_mismatch" };
    }
    // Operational roster uploads never mutate Plan. Baseline activation has its own
    // materialized-model trigger, so this completion signal requires no reads or writes.
    return { skipped: true, reason: "plan_baseline_managed", periodKey: period.key };
  }

  async function onRosterUploadWrite(change, context) {
    if (!change.after.exists) return null;
    const uploadId = clean(context?.params?.uploadId || change.after.id);
    const data = change.after.data() || {};
    const uploadKey = clean(data.uploadKey);
    // rosterSync writes both the period-specific upload document and an active
    // roster-type alias. Only the period-specific document is a durable import
    // completion signal for the reporting read model.
    if (!uploadKey || uploadId !== uploadKey) return null;
    if (safeNumber(data.coverageDocsWritten) <= 0) return null;
    await syncRosterImportResult(data);
    return null;
  }

  async function onCoverageSettingsWrite() {
    const settings = await loadSettings();
    const periodSnaps = await db.collection(PERIOD_COLLECTION).where("schemaVersion", "==", PULSE_SCHEMA_VERSION).get();
    for (const periodSnap of periodSnaps.docs) {
      const data = periodSnap.data() || {};
      const start = clean(data.start);
      const end = clean(data.end);
      if (!isIsoDate(start) || !isIsoDate(end)) continue;
      const period = periodForDate(start);
      if (period.key !== clean(data.periodKey || periodSnap.id)) continue;
      const ready = await waitForReadyPeriodForTrigger(period);
      if (!ready) continue;
      const capacityState = planBaseline && typeof planBaseline.loadCapacitySettingsForPeriod === "function"
        ? await planBaseline.loadCapacitySettingsForPeriod(period, { inherit: true })
        : { status: "missing", saved: false, config: null };
      const dates = enumerateDates(start, end);
      const refs = dates.map((date) => db.collection(DAY_COLLECTION).doc(date));
      const snaps = refs.length ? await db.getAll(...refs) : [];
      const batch = db.batch();
      let writes = 0;
      snaps.forEach((snap, index) => {
        if (!snap.exists || safeNumber(snap.data()?.schemaVersion) !== PULSE_SCHEMA_VERSION) return;
        const current = { ...(snap.data() || {}), date: dates[index] };
        batch.set(refs[index], { ...stableClone(computeDayDocument(current, settings, capacityState)), updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: false });
        writes += 1;
      });
      if (writes) {
        batch.set(periodSnap.ref, { updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
        await batch.commit();
      }
    }
    return null;
  }

  async function rebuildMaterializedPeriodIfPresent(periodKey, reason) {
    const metaRef = db.collection(PERIOD_COLLECTION).doc(periodKey);
    const metaSnap = await metaRef.get();
    if (!metaSnap.exists || safeNumber(metaSnap.data()?.schemaVersion) !== PULSE_SCHEMA_VERSION) return null;
    const start = clean(metaSnap.data()?.start);
    if (!isIsoDate(start)) return null;
    const period = periodForDate(start);
    if (period.key !== periodKey) return null;
    console.log("[operations-pulse-rebuild]", { periodKey, reason });
    await rebuildPeriod(period);
    return null;
  }

  async function onPlanBaselinePeriodWrite(change, context) {
    const beforeId = change.before.exists ? clean(change.before.data()?.activeVersionId) : "";
    const afterId = change.after.exists ? clean(change.after.data()?.activeVersionId) : "";
    if (!afterId || beforeId === afterId) return null;
    return rebuildMaterializedPeriodIfPresent(clean(context?.params?.periodKey || change.after.id), "plan_baseline_activated");
  }

  async function onCapacityPeriodWrite(change, context) {
    if (!change.after.exists) return null;
    return rebuildMaterializedPeriodIfPresent(clean(context?.params?.periodKey || change.after.id), "capacity_updated");
  }

  const exportsMap = {
    loadOperationsPulseReadModel: functionsV1
      .runWith({ timeoutSeconds: 120, memory: "512MB" })
      .https.onCall(async (requestOrData, responseOrContext) => {
        const normalized = typeof normalizeCallableInvocation === "function"
          ? normalizeCallableInvocation(requestOrData, responseOrContext)
          : { payload: requestOrData || {}, context: responseOrContext || {} };
        return loadCallable(normalized.payload || {}, normalized.context || {});
      }),
    syncOperationsPulseOnShiftEventWrite: functionsV1.runWith({ timeoutSeconds: 300, memory: "256MB", failurePolicy: true }).firestore.document("shiftEvents/{eventId}").onWrite(onShiftEventWrite),
    syncOperationsPulseOnLoadStatsWrite: functionsV1.runWith({ timeoutSeconds: 300, memory: "256MB", failurePolicy: true }).firestore.document("loadStatsShifts/{loadStatsId}").onWrite(onLoadStatsWrite),
    syncOperationsPulseOnRequestWrite: functionsV1.runWith({ timeoutSeconds: 300, memory: "256MB", failurePolicy: true }).firestore.document("requests/{requestId}").onWrite(onRequestWrite),
    syncOperationsPulseOnSwapWrite: functionsV1.runWith({ timeoutSeconds: 300, memory: "256MB", failurePolicy: true }).firestore.document("swaps/{swapId}").onWrite(onSwapWrite),
    syncOperationsPulseOnBookingWrite: functionsV1.runWith({ timeoutSeconds: 300, memory: "256MB", failurePolicy: true }).firestore.document("bookings/{bookingId}").onWrite(onBookingWrite),
    syncOperationsPulseOnEducationalActivityWrite: functionsV1.runWith({ timeoutSeconds: 300, memory: "256MB", failurePolicy: true }).firestore.document("educationalActivities/{activityId}").onWrite(onEducationalActivityWrite),
    syncOperationsPulseOnRosterUploadWrite: functionsV1.runWith({ timeoutSeconds: 300, memory: "256MB", failurePolicy: true }).firestore.document("rosterUploads/{uploadId}").onWrite(onRosterUploadWrite),
    syncOperationsPulseOnPlanBaselineWrite: functionsV1.runWith({ timeoutSeconds: 300, memory: "256MB", failurePolicy: true }).firestore.document("rosterPlanBaselinePeriods/{periodKey}").onWrite(onPlanBaselinePeriodWrite),
    syncOperationsPulseOnCapacityWrite: functionsV1.runWith({ timeoutSeconds: 300, memory: "256MB", failurePolicy: true }).firestore.document("operationsCapacityPeriods/{periodKey}").onWrite(onCapacityPeriodWrite),
    syncOperationsPulseOnCoverageSettingsWrite: functionsV1.runWith({ timeoutSeconds: 300, memory: "256MB", failurePolicy: true }).firestore.document("settings/coverage").onWrite(onCoverageSettingsWrite),
  };

  return {
    exports: exportsMap,
    syncRosterImportResult,
    __debug: {
      PULSE_SCHEMA_VERSION,
      PULSE_API_SCHEMA_VERSION,
      DOMAIN_SHARD_COUNTS,
      domainShardCount,
      domainShardForId,
      periodForDate,
      computeDayDocument,
      normalizeEvent,
      normalizeLoadStats,
      normalizeExactLoadStatsDocument,
      requestItem,
      swapItem,
      bookingItem,
      educationItem,
      itemOverlapsPeriod,
      mutateDomainForItem,
    },
  };
}

module.exports = {
  PULSE_SCHEMA_VERSION,
  PULSE_API_SCHEMA_VERSION,
  DAY_COLLECTION,
  DOMAIN_COLLECTION,
  DOMAIN_SHARD_COUNTS,
  PERIOD_COLLECTION,
  createOperationsPulseReadModel,
  __debug: {
    periodForDate,
    periodKeysForDateSpan,
    addIsoDays,
  },
};
