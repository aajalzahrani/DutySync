"use strict";

const { canonicalEmployeeId, evaluateEmployeeAccess, todayIsoRiyadh } = require("./employeeIdentity");
const { normalizeRole } = require("./roles");
const { notificationEligibility, isValidExpoPushToken } = require("./notificationReliability");
const { classifyScheduleCode } = require("./shared/domain/scheduleCodes");
const {
  ACTIVE_EVENT_STATUSES,
  buildEmployeeSlotState,
  eventAffectedDates,
  periodLabelForDate,
} = require("./shiftEventMutation");

const TIME_ZONE = "Asia/Riyadh";
const MAX_EMPLOYEE_DOCS = 1500;
// Preserve the historical 1500-document budget, but never certify a truncated audience.
const MAX_DEVICE_DOCS = 1500;
const MAX_DEVICE_QUERY_CHUNKS = Math.ceil(MAX_EMPLOYEE_DOCS / 30);

const MAX_SEARCH_RESULTS = 30;
const MAX_PREVIEW_RECIPIENTS = 24;
const MAX_SPECIFIC_EMPLOYEES = 100;
const COVERAGE_TYPES = Object.freeze(["admin", "cc", "gc", "ambulatory"]);
const OPERATIONAL_GROUPS = new Set(["cc", "gc", "er"]);
const ROLE_GROUPS = new Set(["supervisor", "line_manager", "operation"]);
const APPROVED_BOOKING_STATUSES = new Set(["approved", "confirmed", "accepted", "completed"]);
const BLOCKED_BOOKING_STATUSES = new Set(["pending", "rejected", "cancelled", "canceled", "withdrawn", "draft", "deleted", "confirmationsent"]);
const BOOKING_LEAVE_KEYS = new Set([
  "eidalfitr", "eidfitr", "eidaladha", "eidadha", "annualleave", "annual", "annualvacation", "vacation",
  "nationalday", "national", "saudifoundationday", "saudifoundingday", "foundationday", "foundingday",
  "professionalleave", "marriageleave", "paternityleave", "maternityleave", "maternityextendedleave",
  "studyexaminationleave", "studyleave", "examleave", "examinationleave", "educationalday",
  "businessleave", "business", "hajjleave", "hajj", "unpaidleave", "unpaid", "deputationleave", "deputation",
  "ef", "ea", "v", "nd", "fd", "pl", "ml", "ptl", "mtl", "mtel", "exl", "stl", "bl", "hl", "ul", "dl",
]);

function text(value) {
  return String(value == null ? "" : value).trim();
}

function normalizeEmployeeId(value) {
  try {
    return canonicalEmployeeId(value);
  } catch {
    return "";
  }
}

function normalizeSearchText(value) {
  return text(value).normalize("NFKC").toLowerCase().replace(/\s+/g, " ");
}

function normalizeSearchDigits(value) {
  const digits = text(value).replace(/\D/g, "");
  return digits.replace(/^0+/, "") || digits;
}

function normalizeShift(value) {
  const raw = text(value).toLowerCase();
  if (raw === "day" || raw === "d") return "day";
  if (raw === "night" || raw === "n") return "night";
  return "";
}

function normalizeGroup(value) {
  const rawText = text(value).toLowerCase();
  const raw = rawText.replace(/[\s-]+/g, "_");
  const compact = rawText.replace(/[^a-z0-9]+/g, "");
  if (["cc", "critical_care", "criticalcare"].includes(raw) || compact === "criticalcare") return "cc";
  if (["gc", "general_care", "generalcare"].includes(raw) || compact === "generalcare") return "gc";
  if (["er", "emergency", "emergency_room", "cctt_bronch"].includes(raw)
    || ["emergencyroom", "ccttbronch"].includes(compact)) return "er";
  return "";
}

function addIsoDateDays(dateKey, count) {
  const [year, month, day] = text(dateKey).split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

function riyadhClockParts(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return { date: `${map.year}-${map.month}-${map.day}`, hour: Number(map.hour) };
}

function currentOperationalSlot(now = new Date()) {
  const clock = riyadhClockParts(now);
  if (clock.hour < 7) return { serviceDate: addIsoDateDays(clock.date, -1), shift: "night", window: "current" };
  if (clock.hour < 19) return { serviceDate: clock.date, shift: "day", window: "current" };
  return { serviceDate: clock.date, shift: "night", window: "current" };
}

function nextOperationalSlot(now = new Date()) {
  const current = currentOperationalSlot(now);
  if (current.shift === "day") return { serviceDate: current.serviceDate, shift: "night", window: "next" };
  return { serviceDate: addIsoDateDays(current.serviceDate, 1), shift: "day", window: "next" };
}

function operationalSlotForAudience(audience, now = new Date()) {
  if (audience?.kind === "next_shift") return nextOperationalSlot(now);
  if (audience?.kind === "operational_group" && audience.slot === "next") return nextOperationalSlot(now);
  return currentOperationalSlot(now);
}

function normalizeSpecificEmployeeTargets(raw = {}) {
  const supplied = Array.isArray(raw.employees) ? raw.employees : [];
  const legacy = {
    employeeDocumentId: text(raw.employeeDocumentId || raw.documentId),
    employeeId: text(raw.employeeId || raw.employeeIdNormalized),
  };
  const candidates = [...supplied];
  if (legacy.employeeDocumentId || legacy.employeeId) candidates.unshift(legacy);
  if (candidates.length > MAX_SPECIFIC_EMPLOYEES) return null;

  const targets = [];
  const seenDocumentIds = new Map();
  const seenEmployeeIds = new Map();
  for (const candidate of candidates) {
    const employeeDocumentId = text(candidate?.employeeDocumentId || candidate?.documentId);
    const rawId = text(candidate?.employeeId || candidate?.employeeIdNormalized);
    const employeeId = normalizeEmployeeId(rawId);
    if (rawId && !employeeId) return null;
    if (employeeDocumentId && (employeeDocumentId.includes("/") || [".", ".."].includes(employeeDocumentId) || Buffer.byteLength(employeeDocumentId) > 1500)) return null;
    if (!employeeDocumentId && !employeeId) continue;
    const key = JSON.stringify([employeeDocumentId, employeeId]);
    const byDoc = employeeDocumentId && seenDocumentIds.get(employeeDocumentId);
    const byId = employeeId && seenEmployeeIds.get(employeeId);
    if ((byDoc && byDoc !== key) || (byId && byId !== key)) return null;
    if (byDoc || byId) continue;
    if (employeeDocumentId) seenDocumentIds.set(employeeDocumentId, key);
    if (employeeId) seenEmployeeIds.set(employeeId, key);
    targets.push({ employeeDocumentId, employeeId });
  }
  return targets;
}

function normalizeAudience(raw, legacyTargetScope = "all") {
  if (!raw || typeof raw !== "object") {
    const legacy = text(legacyTargetScope || "all").toLowerCase().replace(/[\s-]+/g, "_");
    if (ROLE_GROUPS.has(legacy)) return { kind: "role_group", role: legacy };
    return { kind: "all" };
  }
  const kind = text(raw.kind || raw.type || "all").toLowerCase().replace(/[\s-]+/g, "_");
  if (kind === "all" || kind === "all_eligible" || kind === "employees") return { kind: "all" };
  if (kind === "specific_employee" || kind === "employee") {
    const employees = normalizeSpecificEmployeeTargets(raw);
    if (!employees || !employees.length) return null;
    return { kind: "specific_employee", employees };
  }
  if (kind === "on_duty_now" || kind === "current_shift") {
    return { kind: "on_duty_now", includeOrientees: raw.includeOrientees !== false };
  }
  if (kind === "next_shift") {
    return { kind: "next_shift", includeOrientees: raw.includeOrientees !== false };
  }
  if (kind === "role_group" || kind === "role") {
    const role = text(raw.role).toLowerCase().replace(/[\s-]+/g, "_");
    return ROLE_GROUPS.has(role) ? { kind: "role_group", role } : null;
  }
  if (kind === "operational_group" || kind === "group") {
    const group = normalizeGroup(raw.group);
    const slot = text(raw.slot || "current").toLowerCase() === "next" ? "next" : "current";
    return OPERATIONAL_GROUPS.has(group) ? { kind: "operational_group", group, slot } : null;
  }
  return null;
}

function audienceLabel(audience, context = null) {
  if (!audience) return "Selected audience";
  if (audience.kind === "all") return "All Eligible Staff";
  if (audience.kind === "specific_employee") {
    const count = Array.isArray(audience.employees) ? audience.employees.length : 0;
    return count > 1 ? `${count} Specific Employees` : "Specific Employee";
  }
  if (audience.kind === "on_duty_now") return "On Duty Now";
  if (audience.kind === "next_shift") return "Next Shift";
  if (audience.kind === "role_group") {
    if (audience.role === "supervisor") return "Supervisors";
    if (audience.role === "line_manager") return "Line Managers";
    if (audience.role === "operation") return "Operation";
  }
  if (audience.kind === "operational_group") {
    const groupLabel = String(audience.group || "").toUpperCase();
    return `${groupLabel} · ${audience.slot === "next" ? "Next Shift" : "On Duty Now"}`;
  }
  if (context?.shift) return `${text(context.shift).toUpperCase()} Shift`;
  return "Selected audience";
}

function employeeDisplayName(employee = {}) {
  return text(
    employee.fullName
    || employee.employeeName
    || employee.name
    || employee.staffProfile?.fullName
    || employee.staffProfile?.displayName
    || employee.staffProfile?.staffName
    || employee.orienteeProfileSummary?.fullName
    || employee.orienteeProfileSummary?.displayName
    || "Employee"
  );
}

function employeeDisplayEmail(employee = {}) {
  return text(
    employee.email
    || employee.staffProfile?.email
    || employee.staffProfile?.workEmail
    || employee.orienteeProfileSummary?.kfmcEmail
    || employee.orienteeProfileSummary?.email
  );
}

function employeeSourceLabel(employee = {}) {
  const role = normalizeRole(employee.role);
  if (role === "orientee" || employee.orienteeSourceActive === true || employee.orienteeProfileSummary) return "Orientee";
  if (employee.staffSourceActive === true || employee.staffProfile) return "Staff";
  return role === "employee" ? "Employee" : role.replace(/_/g, " ");
}

function employeeSearchValues(record) {
  const employee = record?.data || record || {};
  return [
    record?.id,
    employee.employeeId,
    employee.employeeIdNormalized,
    employee.employeeIdExact,
    employee.fullName,
    employee.employeeName,
    employee.name,
    employee.email,
    employee.department,
    employee.role,
    employee.staffProfile?.fullName,
    employee.staffProfile?.displayName,
    employee.staffProfile?.staffName,
    employee.staffProfile?.emailDisplayName,
    employee.staffProfile?.email,
    employee.staffProfile?.employeeId,
    employee.staffProfile?.department,
    employee.staffProfile?.area,
    employee.staffProfile?.homeGroup,
    employee.orienteeProfileSummary?.displayName,
    employee.orienteeProfileSummary?.fullName,
    employee.orienteeProfileSummary?.emailDisplayName,
    employee.orienteeProfileSummary?.kfmcEmail,
    employee.orienteeProfileSummary?.email,
    employee.orienteeProfileSummary?.employeeId,
    employee.orienteeProfileSummary?.orienteeId,
    employee.orienteeProfileSummary?.department,
    employee.orienteeProfileSummary?.area,
  ].filter((value) => value !== undefined && value !== null && text(value));
}

function employeeMatchesSearch(record, rawQuery) {
  const queryText = normalizeSearchText(rawQuery);
  if (!queryText) return false;
  const queryDigits = normalizeSearchDigits(rawQuery);
  return employeeSearchValues(record).some((value) => {
    const normalized = normalizeSearchText(value);
    if (normalized.includes(queryText)) return true;
    if (!queryDigits) return false;
    const digits = normalizeSearchDigits(value);
    return !!digits && digits.includes(queryDigits);
  });
}

function searchEmployeeRecords(records, query, now = new Date(), limit = MAX_SEARCH_RESULTS) {
  const matches = records
    .filter((record) => employeeMatchesSearch(record, query))
    .map((record) => {
      const employee = record.data || {};
      const access = evaluateEmployeeAccess(employee, todayIsoRiyadh(now));
      const employeeId = normalizeEmployeeId(employee.employeeIdNormalized || employee.employeeId || record.id);
      return {
        employeeDocumentId: record.id,
        employeeId,
        employeeName: employeeDisplayName(employee),
        email: employeeDisplayEmail(employee),
        role: normalizeRole(employee.role) || "employee",
        department: text(employee.department || employee.staffProfile?.department || employee.orienteeProfileSummary?.department),
        sourceLabel: employeeSourceLabel(employee),
        accessAllowed: access.allowed === true,
        accessReason: text(access.reason || (access.allowed ? "eligible" : "access_blocked")),
      };
    })
    .sort((left, right) => left.employeeName.localeCompare(right.employeeName, "en") || left.employeeId.localeCompare(right.employeeId, "en"));
  return matches.slice(0, Math.max(1, Math.min(Number(limit) || MAX_SEARCH_RESULTS, MAX_SEARCH_RESULTS)));
}

function normalizeBookingKey(value) {
  return text(value).toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "");
}

function isApprovedBookingStatus(value) {
  const key = normalizeBookingKey(value);
  if (!key || BLOCKED_BOOKING_STATUSES.has(key)) return false;
  return APPROVED_BOOKING_STATUSES.has(key) || key.includes("approved") || key.includes("confirmed");
}

function normalizeDateValue(value) {
  if (!value) return "";
  if (typeof value === "string") return value.slice(0, 10);
  if (typeof value.toDate === "function") return value.toDate().toISOString().slice(0, 10);
  if (typeof value.seconds === "number") return new Date(value.seconds * 1000).toISOString().slice(0, 10);
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}

function normalizeBookingSegments(raw) {
  const segments = Array.isArray(raw?.segments)
    ? raw.segments
    : Array.isArray(raw?.vacationDetails)
      ? raw.vacationDetails
      : [];
  return segments.map((segment) => ({
    leaveKey: normalizeBookingKey(segment?.vacationType || segment?.type || raw?.vacationType || raw?.requestType),
    from: normalizeDateValue(segment?.from || segment?.startDate || raw?.startDate || raw?.from),
    to: normalizeDateValue(segment?.to || segment?.endDate || raw?.endDate || raw?.to || segment?.from || segment?.startDate),
    shift: normalizeShift(segment?.shift || segment?.shiftType || raw?.shift || ""),
  }));
}

function normalizeEventRecord(id, raw = {}) {
  const employeeId = normalizeEmployeeId(raw.employeeIdNormalized || raw.employeeId);
  return {
    id,
    ...raw,
    employeeId: text(raw.employeeId || employeeId),
    employeeIdNormalized: employeeId,
    shift: normalizeShift(raw.shift),
    affectedDates: Array.isArray(raw.affectedDates) ? raw.affectedDates.map(text).filter(Boolean) : [],
  };
}

function eventIsActive(event) {
  return ACTIVE_EVENT_STATUSES.has(text(event?.status).toLowerCase())
    && text(event?.scheduleImpactStatus || "active").toLowerCase() !== "superseded";
}

async function loadCoverageDocuments(db, serviceDate) {
  const snaps = await Promise.all(COVERAGE_TYPES.map((type) => db.collection("rosterDailyCoverage").doc(`${serviceDate}_${type}`).get()));
  return snaps.filter((snap) => snap.exists).map((snap) => ({ id: snap.id, ...(snap.data() || {}) }));
}

async function loadShiftEvents(db, serviceDate) {
  const byId = new Map();
  const add = (snap) => snap.docs.forEach((docSnap) => {
    const event = normalizeEventRecord(docSnap.id, docSnap.data() || {});
    if (eventIsActive(event) && eventAffectedDates(event).includes(serviceDate)) byId.set(docSnap.id, event);
  });

  const [affectedDatesSnap, legacyOverlap, legacyStart] = await Promise.all([
    db.collection("shiftEvents").where("affectedDates", "array-contains", serviceDate).get(),
    db.collection("shiftEvents")
      .where("startDate", "<=", serviceDate)
      .where("endDate", ">=", serviceDate)
      .get(),
    db.collection("shiftEvents")
      .where("startDate", ">=", serviceDate)
      .where("startDate", "<=", serviceDate)
      .get(),
  ]);
  add(affectedDatesSnap);
  add(legacyOverlap);
  add(legacyStart);

  return Array.from(byId.values());
}

async function loadConfirmedBookingLeaveEvents(db, serviceDate) {
  const label = periodLabelForDate(serviceDate);
  const snap = await db.collection("bookings").where("periodLabels", "array-contains", label).get();
  const events = [];
  snap.docs.forEach((docSnap) => {
    const raw = docSnap.data() || {};
    if (!isApprovedBookingStatus(raw.status)) return;
    const employeeId = normalizeEmployeeId(raw.employeeIdNormalized || raw.employeeId || raw.targetEmployeeId);
    if (!employeeId) return;
    normalizeBookingSegments(raw).forEach((segment, index) => {
      if (!BOOKING_LEAVE_KEYS.has(segment.leaveKey) || !segment.from || !segment.to) return;
      if (serviceDate < segment.from || serviceDate > segment.to) return;
      events.push({
        id: `booking_${docSnap.id}_${index}`,
        employeeId: text(raw.employeeId || raw.targetEmployeeId || employeeId),
        employeeIdNormalized: employeeId,
        employeeName: text(raw.employeeName || raw.employee || raw.fullName || "Employee"),
        eventType: "booking_leave",
        status: "operation_closed",
        scheduleImpactStatus: "active",
        startDate: segment.from,
        endDate: segment.to,
        affectedDates: [serviceDate],
        shift: segment.shift,
      });
    });
  });
  return events;
}

function coverageMemberGroup(member = {}) {
  const raw = member.area || member.targetArea || member.category || member.rosterType || member.sourceRosterType;
  const operational = normalizeGroup(raw);
  if (operational) return operational;
  return text(raw).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

function coverageMemberShift(member = {}) {
  const explicit = normalizeShift(member.shift || member.targetShift || member.trainerShift || member.sourceShift);
  if (explicit) return explicit;
  const classified = classifyScheduleCode(member.shiftCode || member.code, {
    rosterType: member.rosterType || member.sourceRosterType || member.area || member.category,
  });
  return normalizeShift(classified?.shift);
}

function baseOperationalMembers(coverageDocuments, slot) {
  const byEmployee = new Map();
  const sourcePriority = Object.freeze({ roster: 3, support: 2, orientee: 1 });
  const add = (member, source) => {
    const employeeId = normalizeEmployeeId(member?.employeeIdNormalized || member?.employeeId);
    const group = coverageMemberGroup(member) || (source === 'support' ? 'support' : '');
    const shift = coverageMemberShift(member);
    if (!employeeId || !group || (shift && shift !== slot.shift)) return;
    const existing = byEmployee.get(employeeId);
    const next = {
      employeeId,
      employeeName: text(member?.employeeName || existing?.employeeName || "Employee"),
      group,
      shift: slot.shift,
      shiftCode: text(member?.shiftCode || member?.orienteeCode || existing?.shiftCode),
      source,
      isOrientee: source === "orientee",
    };
    if (!existing || Number(sourcePriority[source] || 0) > Number(sourcePriority[existing.source] || 0)) {
      byEmployee.set(employeeId, next);
    }
  };

  coverageDocuments.forEach((document) => {
    const primary = slot.shift === "night" ? document.onDutyStaffNight : document.onDutyStaffDay;
    (Array.isArray(primary) ? primary : []).forEach((member) => add(member, "roster"));
    // Production schedule consumers include coverageStaff in the active shift
    // (clinics, education, ambulatory and other staffed coverage surfaces).
    // Preserve those employees for On Duty Now / Next Shift while operational
    // group targeting still filters strictly to CC / GC / ER below.
    (Array.isArray(document.coverageStaff) ? document.coverageStaff : []).forEach((member) => {
      const supportShift = coverageMemberShift(member);
      if (supportShift && supportShift !== slot.shift) return;
      add({ ...member, shift: supportShift || slot.shift }, "support");
    });
    (Array.isArray(document.orienteeStaff) ? document.orienteeStaff : []).forEach((member) => {
      if (member?.orienteeUnassigned === true || member?.orienteeResolutionValid === false) return;
      const targetShift = coverageMemberShift(member);
      if (targetShift && targetShift !== slot.shift) return;
      add({ ...member, area: member.targetArea || member.area, shift: targetShift || slot.shift }, "orientee");
    });
  });
  return byEmployee;
}

function relevantEventsByEmployee(events, slot) {
  const map = new Map();
  (events || []).forEach((event) => {
    const employeeId = normalizeEmployeeId(event.employeeIdNormalized || event.employeeId);
    if (!employeeId || !eventIsActive(event) || !eventAffectedDates(event).includes(slot.serviceDate)) return;
    const eventShift = normalizeShift(event.shift);
    if (eventShift && eventShift !== slot.shift) return;
    const list = map.get(employeeId) || [];
    list.push({ ...event, employeeIdNormalized: employeeId });
    map.set(employeeId, list);
  });
  return map;
}

function effectiveOperationalMembers({ coverageDocuments, events, slot }) {
  const base = baseOperationalMembers(coverageDocuments, slot);
  const eventMap = relevantEventsByEmployee(events, slot);
  const employeeIds = new Set([...base.keys(), ...eventMap.keys()]);
  const result = new Map();

  employeeIds.forEach((employeeId) => {
    const baseMember = base.get(employeeId) || null;
    const employeeEvents = eventMap.get(employeeId) || [];
    const baseAssignment = baseMember && baseMember.shiftCode
      ? { code: baseMember.shiftCode, group: baseMember.group, shift: slot.shift }
      : null;
    const state = buildEmployeeSlotState(employeeEvents, employeeId, slot.serviceDate, slot.shift, baseAssignment);

    if (state.removeEvent) return;

    let group = "";
    let shiftCode = "";
    let source = baseMember?.source || "event";
    let isOrientee = baseMember?.isOrientee === true;
    if (state.assignmentEvent) {
      group = normalizeGroup(state.effectiveReservedGroup);
      shiftCode = text(state.effectiveReservedCode);
      source = "event";
    } else if (baseMember) {
      // Orientee and support/clinic codes do not always classify through the
      // standard CC/GC/ER code catalog. Preserve the roster-resolved group for
      // On Duty Now / Next Shift when no Event overrides the slot.
      group = text(baseMember.group).toLowerCase();
      shiftCode = text(baseMember.shiftCode);
    } else if (state.effectiveReservedCode && state.effectiveReservedGroup) {
      group = normalizeGroup(state.effectiveReservedGroup);
      shiftCode = text(state.effectiveReservedCode);
      source = "event";
    }

    if (!group) return;
    result.set(employeeId, {
      employeeId,
      employeeName: text(baseMember?.employeeName || state.assignmentEvent?.employeeName || "Employee"),
      group,
      shift: slot.shift,
      shiftCode,
      source,
      isOrientee,
    });
  });

  return result;
}

async function loadOperationalMembers(db, audience, now = new Date()) {
  const slot = operationalSlotForAudience(audience, now);
  const [coverageDocuments, shiftEvents, bookingEvents] = await Promise.all([
    loadCoverageDocuments(db, slot.serviceDate),
    loadShiftEvents(db, slot.serviceDate),
    loadConfirmedBookingLeaveEvents(db, slot.serviceDate),
  ]);
  const members = effectiveOperationalMembers({ coverageDocuments, events: [...shiftEvents, ...bookingEvents], slot });
  return { slot, members };
}

function chunkValues(values, size = 30) {
  const unique = Array.from(new Set((values || []).map(normalizeEmployeeId).filter(Boolean)));
  const chunks = [];
  for (let index = 0; index < unique.length; index += size) chunks.push(unique.slice(index, index + size));
  return chunks;
}

async function loadEmployeeRecordsByIds(db, employeeIds) {
  const chunks = chunkValues(employeeIds);
  if (!chunks.length) return [];
  const snaps = await Promise.all(chunks.map((ids) => db.collection("employees").where("employeeIdNormalized", "in", ids).get()));
  const byDoc = new Map();
  snaps.forEach((snap) => snap.docs.forEach((docSnap) => byDoc.set(docSnap.id, { id: docSnap.id, data: docSnap.data() || {} })));
  const foundIds = new Set(Array.from(byDoc.values()).map((record) => normalizeEmployeeId(record.data.employeeIdNormalized || record.data.employeeId || record.id)).filter(Boolean));
  const missing = Array.from(new Set(employeeIds.map(normalizeEmployeeId).filter((id) => id && !foundIds.has(id))));
  if (missing.length) {
    const legacySnaps = await Promise.all(chunkValues(missing).map((ids) => db.collection("employees").where("employeeId", "in", ids).get()));
    legacySnaps.forEach((snap) => snap.docs.forEach((docSnap) => byDoc.set(docSnap.id, { id: docSnap.id, data: docSnap.data() || {} })));
  }
  return Array.from(byDoc.values());
}

async function loadSpecificEmployeeRecords(db, audience) {
  const targets = specificEmployeeTargetsForAudience(audience);
  const byDoc = new Map();
  const directIds = Array.from(new Set(targets.map((target) => text(target.employeeDocumentId)).filter(Boolean)));
  if (directIds.length) {
    const snaps = await Promise.all(directIds.map((id) => db.collection("employees").doc(id).get()));
    snaps.forEach((docSnap) => { if (docSnap.exists) byDoc.set(docSnap.id, { id: docSnap.id, data: docSnap.data() || {} }); });
  }
  // A document-specific choice never falls back to another document.
  const employeeIds = targets.filter(target => !target.employeeDocumentId).map(target => normalizeEmployeeId(target.employeeId)).filter(Boolean);
  const fallback = await loadEmployeeRecordsByIds(db, employeeIds);
  fallback.forEach((record) => byDoc.set(record.id, record));
  return Array.from(byDoc.values());
}

async function loadActiveDeviceEmployeesByIds(db, employeeIds) {
  const active = new Set();
  const chunks = chunkValues(employeeIds);
  if (!chunks.length) return active;
  const budgetExceeded = () => {
    const error = new Error("broadcast_device_read_budget_exceeded");
    error.code = "broadcast-device-budget-exceeded";
    throw error;
  };
  if (chunks.length > MAX_DEVICE_QUERY_CHUNKS) budgetExceeded();
  let remaining = MAX_DEVICE_DOCS;
  // Keep the existing single-field IN query and canonical device filters.
  // One sentinel document detects overflow. No partial audience may escape.
  // Sequential chunks share one budget rather than multiplying it per query.
  for (const ids of chunks) {
    const snap = await db.collection("notificationDevices")
      .where("employeeId", "in", ids).limit(remaining + 1).get();
    if (snap.docs.length > remaining) budgetExceeded();
    remaining -= snap.docs.length;
    snap.docs.forEach((docSnap) => {
      const row = docSnap.data() || {};
      if (row.enabled !== true
        || text(row.registrationStatus).toLowerCase() !== "active"
        || text(row.permissionStatus).toLowerCase() !== "granted"
        || !isValidExpoPushToken(row.expoPushToken)) return;
      const employeeId = normalizeEmployeeId(row.employeeId);
      if (employeeId) active.add(employeeId);
    });
  }
  return active;
}

async function loadAllEmployeeRecords(db) {
  const snap = await db.collection("employees").limit(MAX_EMPLOYEE_DOCS).get();
  return snap.docs.map((docSnap) => ({ id: docSnap.id, data: docSnap.data() || {} }));
}

function specificEmployeeTargetMatchesRecord(target, record) {
  if (!target || !record) return false;
  const employee = record.data || {};
  const employeeId = normalizeEmployeeId(employee.employeeIdNormalized || employee.employeeId || record.id);
  return !!(target.employeeDocumentId || target.employeeId)
    && (!target.employeeDocumentId || record.id === target.employeeDocumentId)
    && (!target.employeeId || employeeId === target.employeeId);
}

function specificEmployeeTargetsForAudience(audience) {
  if (!audience || audience.kind !== "specific_employee") return [];
  if (Array.isArray(audience.employees)) return audience.employees;
  return normalizeSpecificEmployeeTargets(audience) || [];
}

function matchSpecificEmployee(record, audience) {
  const targets = specificEmployeeTargetsForAudience(audience);
  return targets.some((target) => specificEmployeeTargetMatchesRecord(target, record));
}

function candidateRecordMap(records) {
  const map = new Map(), ambiguous = new Set();
  records.forEach((record) => {
    const employee = record.data || {};
    const id = normalizeEmployeeId(employee.employeeIdNormalized || employee.employeeId || record.id);
    if (!id || ambiguous.has(id)) return;
    if (map.has(id) && map.get(id).id !== record.id) { map.delete(id); ambiguous.add(id); }
    else map.set(id, record);
  });
  return map;
}

function recipientSummary(record, operationalMember = null) {
  const employee = record?.data || {};
  const employeeId = normalizeEmployeeId(employee.employeeIdNormalized || employee.employeeId || record?.id || operationalMember?.employeeId);
  return {
    employeeId,
    employeeDocumentId: record?.id || "",
    employeeName: employeeDisplayName(employee) || text(operationalMember?.employeeName || "Employee"),
    role: normalizeRole(employee.role) || "employee",
    department: text(employee.department || employee.staffProfile?.department || employee.orienteeProfileSummary?.department),
    sourceLabel: employeeSourceLabel(employee),
    group: text(operationalMember?.group).toUpperCase(),
    shift: text(operationalMember?.shift),
    shiftCode: text(operationalMember?.shiftCode),
  };
}

function resolveRecipientsFromLoaded({ audience, employees, activeDeviceEmployees, operational = null, now = new Date() }) {
  const excludedReasons = {};
  const exclude = (reason) => { excludedReasons[reason] = Number(excludedReasons[reason] || 0) + 1; };
  const recordByEmployeeId = candidateRecordMap(employees);
  let candidateRecords = [];
  let scheduleMembers = null;

  if (audience.kind === "all") {
    candidateRecords = employees;
  } else if (audience.kind === "role_group") {
    candidateRecords = employees.filter((record) => normalizeRole(record.data?.role) === audience.role);
  } else if (audience.kind === "specific_employee") {
    const targets = specificEmployeeTargetsForAudience(audience);
    candidateRecords = employees.filter((record) => matchSpecificEmployee(record, audience));
    targets.forEach((target) => {
      if (!employees.some((record) => specificEmployeeTargetMatchesRecord(target, record))) exclude("employee_not_found");
    });
  } else {
    scheduleMembers = operational?.members || new Map();
    const selectedMembers = Array.from(scheduleMembers.values()).filter((member) => {
      if (audience.kind === "operational_group" && member.group !== audience.group) return false;
      if ((audience.kind === "on_duty_now" || audience.kind === "next_shift")
        && audience.includeOrientees === false
        && member.isOrientee === true) return false;
      return true;
    });
    candidateRecords = selectedMembers
      .map((member) => recordByEmployeeId.get(member.employeeId) || null)
      .filter(Boolean);
    selectedMembers.forEach((member) => {
      if (!recordByEmployeeId.has(member.employeeId)) exclude("missing_employee_profile");
    });
  }

  const recipients = [];
  candidateRecords.forEach((record) => {
    const employee = record.data || {};
    const employeeId = normalizeEmployeeId(employee.employeeIdNormalized || employee.employeeId || record.id);
    if (!employeeId) {
      exclude("missing_employee_id");
      return;
    }
    if (!recordByEmployeeId.has(employeeId)) {
      exclude("ambiguous_employee_identity");
      return;
    }
    const eligibility = notificationEligibility(employee, now);
    if (!eligibility.eligible) {
      exclude(eligibility.reason || "access_blocked");
      return;
    }
    const hasLegacyFallback = isValidExpoPushToken(employee.pushToken || employee.expoPushToken);
    if (!activeDeviceEmployees.has(employeeId) && !hasLegacyFallback) {
      exclude("no_active_device");
      return;
    }
    const member = scheduleMembers?.get(employeeId) || null;
    recipients.push({ id: record.id, employeeId, data: employee, operationalMember: member });
  });

  recipients.sort((left, right) => employeeDisplayName(left.data).localeCompare(employeeDisplayName(right.data), "en"));
  return {
    recipients,
    eligibleCount: recipients.length,
    excludedCount: Object.values(excludedReasons).reduce((sum, count) => sum + Number(count || 0), 0),
    excludedReasons,
    recipientPreview: recipients.slice(0, MAX_PREVIEW_RECIPIENTS).map((row) => recipientSummary({ id: row.id, data: row.data }, row.operationalMember)),
    hiddenRecipientCount: Math.max(0, recipients.length - MAX_PREVIEW_RECIPIENTS),
  };
}

async function resolveBroadcastAudience({ db, audience, now = new Date() }) {
  const loadedAudience = normalizeAudience(audience);
  if (!loadedAudience) throw new Error("invalid_audience");

  const operational = ["on_duty_now", "next_shift", "operational_group"].includes(loadedAudience.kind)
    ? await loadOperationalMembers(db, loadedAudience, now)
    : null;

  let employees = [];
  if (loadedAudience.kind === "specific_employee") {
    employees = await loadSpecificEmployeeRecords(db, loadedAudience);
  } else if (operational) {
    employees = await loadEmployeeRecordsByIds(db, Array.from(operational.members.keys()));
  } else {
    employees = await loadAllEmployeeRecords(db);
  }

  let candidateEmployeeIds = [];
  if (loadedAudience.kind === "specific_employee") {
    candidateEmployeeIds = employees.map((record) => normalizeEmployeeId(record.data?.employeeIdNormalized || record.data?.employeeId || record.id));
  } else if (operational) {
    candidateEmployeeIds = Array.from(operational.members.keys());
  } else if (loadedAudience.kind === "role_group") {
    candidateEmployeeIds = employees
      .filter((record) => normalizeRole(record.data?.role) === loadedAudience.role)
      .map((record) => normalizeEmployeeId(record.data?.employeeIdNormalized || record.data?.employeeId || record.id));
  } else {
    candidateEmployeeIds = employees.map((record) => normalizeEmployeeId(record.data?.employeeIdNormalized || record.data?.employeeId || record.id));
  }
  const activeDeviceEmployees = await loadActiveDeviceEmployeesByIds(db, candidateEmployeeIds);
  const resolved = resolveRecipientsFromLoaded({ audience: loadedAudience, employees, activeDeviceEmployees, operational, now });
  return {
    ...resolved,
    audience: loadedAudience,
    targetLabel: audienceLabel(loadedAudience, operational?.slot),
    context: operational?.slot || null,
  };
}

async function loadBroadcastEmployeeDirectory({ db, now = new Date() }) {
  const records = await loadAllEmployeeRecords(db);
  return records
    .map((record) => {
      const row = recipientSummary(record);
      const access = evaluateEmployeeAccess(record.data || {}, todayIsoRiyadh(now));
      return {
        employeeDocumentId: record.id,
        employeeId: row.employeeId,
        employeeName: row.employeeName,
        email: employeeDisplayEmail(record.data || {}),
        role: row.role,
        department: row.department,
        sourceLabel: row.sourceLabel,
        accessAllowed: access.allowed === true,
        accessReason: text(access.reason),
      };
    })
    .filter((row) => row.employeeId || row.employeeName)
    .sort((left, right) => left.employeeName.localeCompare(right.employeeName, "en"));
}

async function searchBroadcastEmployees({ db, query, now = new Date() }) {
  const rawQuery = text(query);
  if (!rawQuery) return [];
  const snap = await db.collection("employees").limit(MAX_EMPLOYEE_DOCS).get();
  const records = snap.docs.map((docSnap) => ({ id: docSnap.id, data: docSnap.data() || {} }));
  return searchEmployeeRecords(records, rawQuery, now);
}

// Freeze the selected server row. This is not a claim of verified push delivery.
// The existing createNotificationOnce transaction verifies the supplied tuple.
function validBroadcastBinding(row) {
  if (!row || typeof row !== "object" || Array.isArray(row)) return false;
  const { employeeId, recipientAuthUid, recipientEmployeeDocumentId, recipientEmployeeIdExact } = row;
  return typeof employeeId === "string" && !!employeeId && normalizeEmployeeId(employeeId) === employeeId
    && [recipientAuthUid, recipientEmployeeDocumentId, recipientEmployeeIdExact].every(v => typeof v === "string" && !!v && v.trim() === v)
    && !recipientAuthUid.includes("/") && Buffer.byteLength(recipientAuthUid) <= 128
    && !recipientEmployeeDocumentId.includes("/") && ![".", ".."].includes(recipientEmployeeDocumentId) && Buffer.byteLength(recipientEmployeeDocumentId) <= 1500
    && Buffer.byteLength(recipientEmployeeIdExact) <= 256 && normalizeEmployeeId(recipientEmployeeIdExact) === employeeId;
}
function freezeBroadcastRecipientBindings(resolved) {
  const reasons = { ...resolved.excludedReasons }, recipients = [], seen = new Set();
  for (const row of resolved.recipients) {
    const employee = row.data || {};
    const exact = employee.employeeIdExact || employee.employeeIdRaw || employee.employeeId;
    const binding = { employeeId: row.employeeId,
      recipientAuthUid: typeof employee.authUid === "string" ? employee.authUid.trim() : "",
      recipientEmployeeDocumentId: row.id,
      recipientEmployeeIdExact: typeof exact === "string" ? exact.trim() : "" };
    if (!validBroadcastBinding(binding) || seen.has(binding.employeeId)) {
      reasons.unverified_employee_binding = Number(reasons.unverified_employee_binding || 0) + 1;
      continue;
    }
    seen.add(binding.employeeId);
    recipients.push({ ...row, binding });
  }
  const recipientBindings = recipients.map(row => row.binding);
  if (recipientBindings.length > MAX_EMPLOYEE_DOCS || Buffer.byteLength(JSON.stringify(recipientBindings)) > 500000) {
    const err = new Error("broadcast_binding_budget_exceeded");
    err.code = "broadcast-binding-budget-exceeded";
    throw err;
  }
  return { ...resolved, recipients, recipientBindings, eligibleCount: recipients.length,
    excludedReasons: reasons, excludedCount: Object.values(reasons).reduce((sum, n) => sum + Number(n || 0), 0),
    recipientPreview: recipients.slice(0, MAX_PREVIEW_RECIPIENTS).map(row => recipientSummary({id:row.id,data:row.data},row.operationalMember)),
    hiddenRecipientCount: Math.max(0, recipients.length - MAX_PREVIEW_RECIPIENTS) };
}
function readFrozenBroadcastRecipients(preview) {
  const ids = preview.recipientEmployeeIds, bindings = preview.recipientBindings;
  if (preview.recipientBindingVersion !== 1 || !Array.isArray(ids) || !Array.isArray(bindings)
      || ids.length !== bindings.length || ids.length > MAX_EMPLOYEE_DOCS
      || Buffer.byteLength(JSON.stringify(bindings)) > 500000) return null;
  const seen = new Set(), recipients = [];
  for (let i = 0; i < ids.length; i++) {
    const row = bindings[i];
    if (!validBroadcastBinding(row) || row.employeeId !== ids[i] || seen.has(row.employeeId)
        || Object.keys(row).sort().join(",") !== "employeeId,recipientAuthUid,recipientEmployeeDocumentId,recipientEmployeeIdExact") return null;
    seen.add(row.employeeId);
    recipients.push({ employeeId: row.employeeId, binding: row });
  }
  return recipients;
}

module.exports = {
  MAX_PREVIEW_RECIPIENTS,
  MAX_SPECIFIC_EMPLOYEES,
  audienceLabel,
  currentOperationalSlot,
  effectiveOperationalMembers,
  nextOperationalSlot,
  normalizeAudience,
  operationalSlotForAudience,
  loadBroadcastEmployeeDirectory,
  resolveBroadcastAudience,
  freezeBroadcastRecipientBindings,
  readFrozenBroadcastRecipients,
  resolveRecipientsFromLoaded,
  searchBroadcastEmployees,
  searchEmployeeRecords,
};
