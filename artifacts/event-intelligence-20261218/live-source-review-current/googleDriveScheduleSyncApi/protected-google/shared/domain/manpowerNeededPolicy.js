"use strict";

/**
 * Manpower Needed business policy. Deliberately pure: no database reads, mutable
 * caches, timers, or UI dependencies. The authenticated server is responsible
 * for obtaining authoritative inputs and calling these guards.
 *
 * Staff Request is a distinct existing workflow and is never touched here.
 */

const SLOTS = Object.freeze({
  critical_care: Object.freeze({ group: "cc", shifts: ["DAY", "NIGHT"] }),
  general_care: Object.freeze({ group: "gc", shifts: ["DAY", "NIGHT"] }),
  ambulatory_clinics: Object.freeze({ group: "clinics", shifts: ["CLINIC"] }),
  ambulatory_er: Object.freeze({ group: "er", shifts: ["DAY", "NIGHT"] }),
});
const AREA_ORDER = Object.freeze({
  cc: Object.freeze(["GICU", "NCCU", "CVICU", "CCU", "PCVICU", "Old PICU", "New PICU", "NICU", "ICU D"]),
  gc: Object.freeze(["MH", "CH", "WSH", "RH", "Adult CCRT", "Peds CCRT"]),
  er: Object.freeze(["ER"]),
  clinics: Object.freeze(["PFT", "PR", "BRONCH"]),
});
const GC_CCRT_AREAS = Object.freeze(["Adult CCRT", "Peds CCRT"]);
const COMPLETE = "complete";

function isDateKey(dateKey) {
  if (typeof dateKey !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return false;
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function datePlus(dateKey, days) {
  if (!isDateKey(dateKey) || !Number.isInteger(days)) throw new Error("invalid_target_date");
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

function getRiyadhClock(now) {
  const source = now instanceof Date ? now : new Date(now);
  if (!Number.isFinite(source.getTime())) throw new Error("invalid_clock");
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(source);
  const part = (type) => parts.find((item) => item.type === type)?.value;
  const dateKey = `${part("year")}-${part("month")}-${part("day")}`;
  const hour = Number(part("hour"));
  const minute = Number(part("minute"));
  if (!isDateKey(dateKey) || !Number.isInteger(hour) || !Number.isInteger(minute)) throw new Error("invalid_clock");
  return Object.freeze({ dateKey, hour, minute });
}

function createTarget({ service, dateKey, shift }) {
  const spec = SLOTS[service];
  const normalizedShift = String(shift || "").trim().toUpperCase();
  if (!spec || !isDateKey(dateKey) || !spec.shifts.includes(normalizedShift)) {
    throw new Error("invalid_manpower_target");
  }
  return Object.freeze({
    service, dateKey, shift: normalizedShift, group: spec.group,
    id: `${dateKey}_${normalizedShift}_${service}`,
    loadStatsId: `${dateKey}_${normalizedShift}_${spec.group.toUpperCase()}`,
  });
}

/** There is one text input in the OS notification. Do not parse comma pairs. */
function parseStaffCount(value) {
  if (typeof value === "number") return Number.isSafeInteger(value) && value >= 0 ? value : null;
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!/^\d{1,15}$/.test(text)) return null;
  const number = Number(text);
  return Number.isSafeInteger(number) && number >= 0 ? number : null;
}

function isExplicitValidNumber(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

/**
 * Reject any missing status/area, any normalization-to-zero, and stale dates.
 * Clinics need an explicit-input marker written from the form: historical
 * persisted zeros cannot distinguish a blank input from an intentional zero.
 */
function validateLoadStats(target, data) {
  if (!target || !SLOTS[target.service] || !data || typeof data !== "object") {
    return { valid: false, reason: "missing_record" };
  }
  if (data.date !== target.dateKey || String(data.group || "").toLowerCase() !== target.group
      || String(data.shift || "").toUpperCase() !== target.shift) {
    return { valid: false, reason: "target_mismatch" };
  }
  if (data.submissionStatus !== COMPLETE) return { valid: false, reason: "not_complete" };
  if (!data.areas || typeof data.areas !== "object") return { valid: false, reason: "missing_areas" };
  const expected = AREA_ORDER[target.group];
  if (!expected) return { valid: false, reason: "invalid_group" };

  let total = 0;
  for (const area of expected) {
    const row = data.areas[area];
    if (!row || typeof row !== "object") return { valid: false, reason: `missing_area:${area}` };
    if (target.group === "clinics") {
      // Strict opt-in marker; legacy data with blank-to-zero saves is ineligible.
      if (data.explicitInputSchemaVersion !== 1
          || !Array.isArray(data.explicitAreas)
          || !data.explicitAreas.includes(area)) {
        return { valid: false, reason: `ambiguous_clinic_input:${area}` };
      }
      if (!Number.isSafeInteger(row.patientCount) || row.patientCount < 0) {
        return { valid: false, reason: `invalid_clinic_value:${area}` };
      }
      total += row.patientCount;
    } else {
      if (!["active", "no_patients", "closed"].includes(row.operationalStatus)) {
        return { valid: false, reason: `missing_operational_status:${area}` };
      }
      if (!isExplicitValidNumber(row.requiredStaff) || !isExplicitValidNumber(row.hours)) {
        return { valid: false, reason: `invalid_area_value:${area}` };
      }
      if (row.operationalStatus === "active" && row.hours <= 0) {
        return { valid: false, reason: `invalid_active_hours:${area}` };
      }
      if (row.operationalStatus !== "active" && (row.hours !== 0 || row.requiredStaff !== 0)) {
        return { valid: false, reason: `invalid_inactive_area:${area}` };
      }
      total += row.requiredStaff;
    }
  }
  if (target.group === "gc") {
    const combined = GC_CCRT_AREAS.reduce((value, area) => value + data.areas[area].requiredStaff, 0);
    // Two for Adult + Peds combined, never two for each and never add CCRT twice.
    total += Math.max(0, 2 - combined);
  }
  return Object.freeze({ valid: true, staff: Math.ceil(total), source: "load_stats" });
}

/**
 * Authoritative workday status MUST be supplied by the organization roster/
 * event/booking resolver. Booking approval is independent of Acting assignment.
 * Unknown is fail-closed, not weekday guess.
 * Response must already have passed authenticated server role/acting checks.
 * The 16:00 deadline is inclusive for the fallback (>= 16:00 local time).
 */
function resolveNeed({ target, officialWorkday, requestDate, now, response, loadStats }) {
  if (!target || !SLOTS[target.service] || !isDateKey(requestDate) || typeof officialWorkday !== "boolean") {
    return Object.freeze({ state: "unresolved", source: "none", reason: "missing_official_workday" });
  }
  const clock = getRiyadhClock(now);
  const fallBack = () => {
    const valid = validateLoadStats(target, loadStats);
    return valid.valid
      ? Object.freeze({ state: "ready", source: "load_stats", value: valid.staff })
      : Object.freeze({ state: "incomplete", source: "load_stats", reason: valid.reason });
  };
  if (!officialWorkday) return fallBack();
  if (clock.dateKey < requestDate || (clock.dateKey === requestDate && clock.hour < 13)) {
    return Object.freeze({ state: "upcoming", source: "none" });
  }
  const pastDeadline = clock.dateKey > requestDate
    || (clock.dateKey === requestDate && clock.hour >= 16);
  const responseValue = response && parseStaffCount(response.value);
  const requestStartMillis = new Date(`${requestDate}T13:00:00+03:00`).getTime();
  const responseAccepted = !!response
    && response.targetId === target.id
    && response.state === "accepted"
    && responseValue !== null
    && Number.isFinite(response.acceptedAtMillis)
    && response.acceptedAtMillis >= requestStartMillis
    && response.acceptedAtMillis <= new Date(now).getTime()
    && response.acceptedAtMillis < requestStartMillis + 3 * 60 * 60 * 1000
    && (target.service !== 'general_care' || responseValue >= 2);
  if (responseAccepted) {
    return Object.freeze({ state: "ready", source: "department_head", value: responseValue });
  }
  if (!pastDeadline) return Object.freeze({ state: "awaiting_reply", source: "none" });
  return fallBack();
}

/**
 * A SAVED Vacation Booking can designate Acting immediately after creation:
 * `Confirmation Sent` and `Confirmed` are both eligible. Approval is not a
 * prerequisite for Acting; `Cancelled` and unknown statuses remain ineligible.
 * The assignment only routes during its exact saved segment date range.
 * `assignments` MUST be server-derived from persisted bookings/events and
 * authorized for the correct department head, not supplied by a push client.
 */
function selectActingForTarget({ targetDate, headEmployeeId, assignments }) {
  if (!isDateKey(targetDate) || !headEmployeeId || !Array.isArray(assignments)) {
    return Object.freeze({ state: "unresolved", reason: "missing_context" });
  }
  const eligibleBookingStatuses = new Set(["Confirmation Sent", "Confirmed"]);
  const active = assignments.filter((row) => row && row.headEmployeeId === headEmployeeId
    && isDateKey(row.startDate) && isDateKey(row.endDate)
    && row.startDate <= row.endDate
    && row.startDate <= targetDate && row.endDate >= targetDate
    && ((row.origin === "event" && row.eventEffective === true)
      || (row.origin === "vacation_booking" && eligibleBookingStatuses.has(row.bookingStatus)))
    && typeof row.actingEmployeeId === "string" && row.actingEmployeeId.trim() !== "");
  if (!active.length) return Object.freeze({ state: "head", employeeId: headEmployeeId });
  const candidateIds = [...new Set(active.map((item) => item.actingEmployeeId.trim()))];
  if (candidateIds.length !== 1 || candidateIds[0] === headEmployeeId) {
    return Object.freeze({ state: "conflict", reason: "acting_assignment_conflict" });
  }
  return Object.freeze({ state: "acting", employeeId: candidateIds[0] });
}

module.exports = {
  SLOTS,
  AREA_ORDER,
  GC_CCRT_AREAS,
  datePlus,
  getRiyadhClock,
  createTarget,
  parseStaffCount,
  validateLoadStats,
  resolveNeed,
  selectActingForTarget,
};
