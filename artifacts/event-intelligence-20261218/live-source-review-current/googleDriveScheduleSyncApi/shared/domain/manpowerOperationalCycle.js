"use strict";
/**
 * Manpower Needed operational calendar, target cycle and projection contract.
 * Pure functions, no Firestore, timers, scheduler or Staff Request dependency.
 * Missing certified calendar dates intentionally prevent routing.
 */
const policy = require("./manpowerNeededPolicy");
const importedWorkweek = require("./manpowerImportedWorkweek");
const calendarCollection = "manpowerOfficialCalendar";
const calendarDocument = "current";
const requestsCollection = "manpowerNeededRequests";
const CALENDAR_SCHEMA = 1;
const REQUEST_SCHEMA = 1;
const SERVICES = Object.freeze([
  "critical_care", "general_care", "ambulatory_clinics", "ambulatory_er",
]);
const WORKDAY = "workday";
const NON_WORKDAY = "non_workday";

function approvedCalendar(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)
    || raw.schemaVersion !== CALENDAR_SCHEMA || raw.status !== "approved"
    || !Number.isSafeInteger(raw.revision) || raw.revision < 1
    || typeof raw.approvedByAuthUid !== "string" || !raw.approvedByAuthUid.trim()
    || !raw.days || typeof raw.days !== "object" || Array.isArray(raw.days)) return null;
  return raw;
}

function workdayForDate(calendar, dateKey) {
  if (importedWorkweek.isTrustedWorkweek(calendar)) return importedWorkweek.workdayForDate(calendar, dateKey);
  if (!approvedCalendar(calendar) || !policy.createTarget || !/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || ""))) return null;
  let validDate;
  try { validDate = policy.createTarget({service: "critical_care", dateKey, shift: "DAY"}); }
  catch { return null; }
  if (!validDate) return null;
  const status = Object.prototype.hasOwnProperty.call(calendar.days, dateKey) ? calendar.days[dateKey] : null;
  return status === WORKDAY ? true : status === NON_WORKDAY ? false : null;
}

/** Never skip an unknown date while finding the next Clinics workday. */
function nextCertifiedClinicDate(calendar, requestDate, maxDays = 14) {
  if (workdayForDate(calendar, requestDate) === null || !Number.isSafeInteger(maxDays) || maxDays < 1 || maxDays > 31) return null;
  for (let i = 1; i <= maxDays; i += 1) {
    const dateKey = policy.datePlus(requestDate, i);
    const status = workdayForDate(calendar, dateKey);
    if (status === null) return null;
    if (status === true) return dateKey;
  }
  return null;
}

/**
 * This function is used at the actual 13:00 Riyadh dispatch. Its *delivery*
 * duty slot is DAY (the head's current shift), while staffing targets the
 * next operational NIGHT shift. They must never be confused when verifying Acting.
 */
function plan1300({now, calendar}) {
  const clock = policy.getRiyadhClock(now);
  const officialWorkday = workdayForDate(calendar, clock.dateKey);
  if (clock.hour !== 13) return Object.freeze({state:"outside_window", requestDate:clock.dateKey, slots:[]});
  if (officialWorkday === null) return Object.freeze({state:"calendar_unknown", requestDate:clock.dateKey, slots:[]});
  if (officialWorkday === false) return Object.freeze({state:"non_workday", requestDate:clock.dateKey, slots:[]});
  const base = [
    {service:"critical_care", dateKey:clock.dateKey, shift:"NIGHT", department:"critical_care"},
    {service:"general_care", dateKey:clock.dateKey, shift:"NIGHT", department:"general_care"},
    {service:"ambulatory_er", dateKey:clock.dateKey, shift:"NIGHT", department:"ambulatory"},
  ];
  const clinicDate = nextCertifiedClinicDate(calendar, clock.dateKey);
  if (clinicDate) base.push({service:"ambulatory_clinics", dateKey:clinicDate, shift:"CLINIC", department:"ambulatory"});
  const slots = base.map(({service,dateKey,shift,department}) => Object.freeze({
    target:policy.createTarget({service,dateKey,shift}), department,
    requestDate:clock.dateKey,
    deliverySlot:Object.freeze({dateKey:clock.dateKey,shift:"DAY"}),
  }));
  return Object.freeze({state:clinicDate ? "ready" : "partial_clinics_calendar_unknown",
    requestDate:clock.dateKey, slots:Object.freeze(slots)});
}

function strictClinicResponse(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).length !== 3) return null;
  const fields = ["PFT", "PR", "BRONCH"];
  const parts = fields.map((field) => policy.parseStaffCount(value[field]));
  if (parts.some((part) => part === null)) return null;
  const total = parts.reduce((sum, part) => sum + part, 0);
  if (!Number.isSafeInteger(total)) return null;
  return Object.freeze({PFT:parts[0],PR:parts[1],BRONCH:parts[2],total});
}

function strictResponse(target, raw) {
  if (!target || !SERVICES.includes(target.service)) return null;
  if (target.service === "ambulatory_clinics") return strictClinicResponse(raw);
  const count = policy.parseStaffCount(raw);
  if (count === null || (target.service === "general_care" && count < 2)) return null;
  return Object.freeze({total:count});
}

/**
 * A saved reply is only projection-eligible with a server-proven target,
 * submission time and explicit 'accepted' state. This function does not grant
 * caller authority to submit, and rejects all client-supplied proof assumptions.
 */
function extractAcceptedResponse({target, requestDate, request, now}) {
  if (!request || request.schemaVersion !== REQUEST_SCHEMA || request.serverAuthorized !== true
    || request.targetId !== target.id || request.requestDate !== requestDate
    || request.state !== "issued" || !request.recipientAuthUid || !request.verifiedRecipient) return null;
  const response = request.response;
  if (!response || response.state !== "accepted" || response.targetId !== target.id
    || response.recipientAuthUid !== request.recipientAuthUid) return null;
  const start = new Date(`${requestDate}T13:00:00+03:00`).getTime();
  const receivedAt = response.acceptedAtMillis;
  const nowAt = new Date(now).getTime();
  if (!Number.isFinite(receivedAt) || receivedAt < start || receivedAt >= start + 10800000
    || receivedAt > nowAt) return null;
  const parsed = strictResponse(target, response.value);
  return parsed ? Object.freeze({total:parsed.total, breakdown:target.service === "ambulatory_clinics" ? parsed : null,
    acceptedAtMillis:receivedAt}) : null;
}

function projectNeed({target, requestDate, calendar, request, loadStats, now}) {
  if (!target || !SERVICES.includes(target.service) || !target.id || !requestDate) {
    return Object.freeze({state:"unresolved",source:"none",reason:"invalid_target"});
  }
  const workday = workdayForDate(calendar, requestDate);
  if (workday === null) return Object.freeze({state:"unresolved",source:"none",reason:"calendar_unknown"});
  const fallback = () => {
    const result = policy.validateLoadStats(target, loadStats);
    return result.valid
      ? Object.freeze({state:"ready",source:"load_stats",value:result.staff})
      : Object.freeze({state:"incomplete",source:"load_stats",reason:result.reason});
  };
  if (!workday) return fallback();
  const clock = policy.getRiyadhClock(now);
  if (clock.dateKey < requestDate || (clock.dateKey === requestDate && clock.hour < 13)) {
    return Object.freeze({state:"upcoming",source:"none"});
  }
  const accepted = extractAcceptedResponse({target, requestDate, request, now});
  if (accepted) {
    return Object.freeze({state:"ready",source:"department_chairperson",value:accepted.total,
      ...(accepted.breakdown ? {breakdown:accepted.breakdown} : {})});
  }
  if (clock.dateKey === requestDate && clock.hour < 16) {
    return Object.freeze({state:"awaiting_reply",source:"none"});
  }
  return fallback();
}

function projectCoverageNeed({area, dateKey, shift, requestDate, calendar, request, loadStats, now}) {
  const service = {cc:"critical_care",gc:"general_care",er:"ambulatory_er"}[area];
  if (!service) return Object.freeze({state:"unresolved",source:"none",reason:"unsupported_coverage_area"});
  try {
    return projectNeed({target:policy.createTarget({service,dateKey,shift}),requestDate,calendar,request,loadStats,now});
  } catch {
    return Object.freeze({state:"unresolved",source:"none",reason:"invalid_target"});
  }
}

module.exports = {
  CALENDAR_SCHEMA, REQUEST_SCHEMA, SERVICES, calendarCollection, calendarDocument,
  requestsCollection, approvedCalendar, workdayForDate, nextCertifiedClinicDate,
  plan1300, strictClinicResponse, strictResponse, extractAcceptedResponse,
  projectNeed, projectCoverageNeed,
};
