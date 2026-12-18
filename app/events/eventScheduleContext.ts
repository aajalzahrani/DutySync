import { openScheduleReadForCurrentMode } from '../versionedScheduleReader';
import { collection, doc, getDoc, getDocs, limit, query, where } from 'firebase/firestore';

import { loadConfirmedBookingLeaveImpactMap, loadConfirmedBookingLeaveImpactMapStrict, normalizeBookingLeaveImpacts } from '../bookingScheduleImpact';
import { db } from '../firebaseConfig';
import { loadDashboardCoverageProjection } from '../dashboard/dashboardCoverageService';
import { classifyScheduleCode, getDisplayLabelForCode, normalizeScheduleCode } from '../scheduleCodeContract';
import { getPeriodForDate } from '../usePeriodCalculation';
import {
  selectCoverageDayFromDocuments,
  selectCoverageDayWithEventImpacts,
} from '../dashboard/coverage/coverageSelectors';
import type { CoverageDay, DashboardEventImpact, OnDutyStaffMember } from '../dashboard/coverage/coverageTypes';
import { ACTIVE_EVENT_IMPACT_STATUSES, normalizeEmployeeId } from './eventTypes';

const COVERAGE_TYPES = ['admin', 'cc', 'gc', 'ambulatory'] as const;
const UNAVAILABLE_EVENT_TYPES = new Set(['sick_leave', 'emergency_leave', 'annual_leave', 'death_leave', 'accompany_leave', 'absence', 'booking_leave']);

export type EffectiveEmployeeAssignment = {
  date: string;
  code: string;
  label: string;
  area: string;
  shift: 'day' | 'night' | '';
  isWorking: boolean;
  isOff: boolean;
  source: 'effective_coverage' | 'event_unavailable' | 'employee_roster' | 'missing';
};

export type EventScheduleContext = {
  days: CoverageDay[];
  assignments: Record<string, EffectiveEmployeeAssignment>;
  effectiveAssignments: Record<string, EffectiveEmployeeAssignment>;
  /** Server-computed slot availability; populated only for the managed scope. */
  authorizedAvailableCodeKeys?: Record<string, { day: string[]; night: string[] }>;
};

function normalizeEventImpact(id: string, raw: any): DashboardEventImpact {
  const startDate = String(raw?.startDate || '').trim();
  return {
    id,
    employeeId: String(raw?.employeeId || '').trim(),
    employeeIdNormalized: normalizeEmployeeId(raw?.employeeIdNormalized || raw?.employeeId),
    employeeName: String(raw?.employeeName || 'Employee').trim(),
    eventType: String(raw?.eventType || '').trim(),
    eventTypeLabel: String(raw?.eventTypeLabel || raw?.eventType || 'Event').trim(),
    status: String(raw?.status || '').trim(),
    startDate,
    endDate: String(raw?.endDate || startDate).trim(),
    affectedDates: Array.isArray(raw?.affectedDates) ? raw.affectedDates.map((value: any) => String(value || '').trim()).filter(Boolean) : [],
    shift: String(raw?.shift || '').trim().toLowerCase(),
    area: String(raw?.area || '').trim().toLowerCase(),
    originalShiftCode: String(raw?.originalShiftCode || '').trim(),
    newShiftCode: String(raw?.newShiftCode || '').trim(),
    code: String(raw?.code || '').trim(),
    hours: Number(raw?.hours) || 0,
    codeChangeSequence: Math.max(0, Number(raw?.codeChangeSequence) || 0),
    createdAt: raw?.createdAt,
  };
}

async function loadCoverageDocs(dates: string[]) {
  const reads = await openScheduleReadForCurrentMode(db);
  const snaps = await Promise.all(dates.flatMap((date) => COVERAGE_TYPES.map((type) => reads.readDocument('rosterDailyCoverage', `${date}_${type}`))));
  const result: Record<string, any[]> = {};
  dates.forEach((date, dateIndex) => {
    result[date] = COVERAGE_TYPES.map((type, typeIndex) => {
      const snap = snaps[(dateIndex * COVERAGE_TYPES.length) + typeIndex];
      return { rosterType: type, coverageDocumentId: `${date}_${type}`, ...(snap.exists() ? snap.data() : {}) };
    });
  });
  return result;
}

async function loadEventImpacts(dates: string[], excludeEventId = '', strict = false) {
  const result: Record<string, DashboardEventImpact[]> = {};
  const excludedId = String(excludeEventId || '').trim();
  const bookingMap = await (strict ? loadConfirmedBookingLeaveImpactMapStrict(dates) : loadConfirmedBookingLeaveImpactMap(dates));
  await Promise.all(dates.map(async (date) => {
    const snap = await getDocs(query(
      collection(db, 'shiftEvents'),
      where('affectedDates', 'array-contains', date),
      where('status', 'in', Array.from(ACTIVE_EVENT_IMPACT_STATUSES)),
      limit(120),
    ));
    if (strict && snap.size >= 120) throw new Error('Coverage could not be fully verified.');
    result[date] = [
      ...snap.docs.filter((entry) => !excludedId || entry.id !== excludedId).map((entry) => normalizeEventImpact(entry.id, entry.data())),
      ...((bookingMap[date] || []) as DashboardEventImpact[]),
    ].filter((event) => !excludedId || event.id !== excludedId);
  }));
  return result;
}

function readMillis(value: any) {
  if (!value) return 0;
  if (typeof value?.toMillis === 'function') return Number(value.toMillis()) || 0;
  if (typeof value?.seconds === 'number') return value.seconds * 1000;
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

function rosterPriority(value: any) {
  const type = String(value || '').trim().toLowerCase();
  if (type === 'admin') return 1;
  if (type === 'cc') return 2;
  if (type === 'gc') return 3;
  if (type === 'ambulatory') return 4;
  return 9;
}

function rosterCodeForDate(docs: any[], date: string) {
  const candidates = docs.flatMap((entry) => {
    const shifts = entry?.shifts && typeof entry.shifts === 'object' ? entry.shifts : {};
    const shift = shifts[date];
    if (!shift) return [];
    return [{
      code: String(shift.code || '').trim(),
      rosterType: String(shift.rosterType || entry.rosterType || '').trim().toLowerCase(),
      label: String(shift.label || '').trim(),
      sortTime: Math.max(readMillis(entry.importedAt), readMillis(entry.uploadedAt), readMillis(entry.updatedAt), readMillis(entry.createdAt)),
      year: Number(shift.year || entry.year) || 0,
      period: Number(shift.period || entry.period) || 0,
    }];
  });
  candidates.sort((a, b) => b.sortTime - a.sortTime || b.year - a.year || b.period - a.period || rosterPriority(a.rosterType) - rosterPriority(b.rosterType));
  return candidates[0] || null;
}

function findEmployeeMember(day: CoverageDay, employeeId: string) {
  const target = normalizeEmployeeId(employeeId);
  const list = [...(day.onDutyStaffDay || []), ...(day.onDutyStaffNight || []), ...(day.coverageStaff || [])];
  return list.find((member) => normalizeEmployeeId(member.employeeIdNormalized || member.employeeId) === target && !member.isExcluded) || null;
}

function assignmentFromMember(date: string, member: OnDutyStaffMember): EffectiveEmployeeAssignment {
  const code = normalizeScheduleCode(member.shiftCode);
  const classified = classifyScheduleCode(code, { rosterType: member.rosterType || member.area });
  return {
    date,
    code,
    label: getDisplayLabelForCode(code, { rosterType: member.rosterType || member.area }) || member.shiftLabel || code,
    area: String(classified.area || member.area || member.category || '').trim().toLowerCase(),
    shift: classified.shift === 'night' ? 'night' : classified.shift === 'day' ? 'day' : '',
    isWorking: classified.isWorking === true,
    isOff: classified.classification === 'off',
    source: 'effective_coverage',
  };
}

function assignmentFromRoster(date: string, row: any): EffectiveEmployeeAssignment {
  if (!row || !String(row.code ?? '').trim()) return { date, code: '', label: 'Schedule unavailable', area: '', shift: '', isWorking: false, isOff: false, source: 'missing' };
  const code = normalizeScheduleCode(row.code);
  const classified = classifyScheduleCode(code, { rosterType: row.rosterType });
  return {
    date,
    code,
    label: row.label || getDisplayLabelForCode(code, { rosterType: row.rosterType }) || code,
    area: String(classified.area || row.rosterType || '').trim().toLowerCase(),
    shift: classified.shift === 'night' ? 'night' : classified.shift === 'day' ? 'day' : '',
    isWorking: classified.isWorking === true,
    isOff: classified.classification === 'off',
    source: 'employee_roster',
  };
}

function unavailableEventForEmployee(events: DashboardEventImpact[], employeeId: string) {
  const target = normalizeEmployeeId(employeeId);
  return events.find((event) => UNAVAILABLE_EVENT_TYPES.has(event.eventType) && normalizeEmployeeId(event.employeeIdNormalized || event.employeeId) === target) || null;
}

async function loadEmployeeRosterDocs(employeeId: string, dates: string[], accessMode: 'operational' | 'managed' = 'operational') {
  const reads = await openScheduleReadForCurrentMode(db);
  // For a managed employee, probing deterministic IDs across roster types is
  // not a permitted way to test missing documents. Firestore rules evaluate
  // resource.data for each GET, and a missing document is not a valid scope proof.
  // Querying a single indexed identity is authorized only for that employee.
  if (accessMode === 'managed') {
    const snap = await reads.readQuery('employeeRosters', where('employeeIdNormalized', '==', employeeId), limit(61));
    if (snap.size >= 61) throw new Error('Employee roster could not be fully verified.');
    const docs = snap.docs.map((entry) => entry.data());
    if (docs.some((row) => normalizeEmployeeId(row?.employeeIdNormalized) !== employeeId)) {
      throw new Error('Employee roster identity mismatch.');
    }
    return docs;
  }
  const periods = Array.from(new Map(dates.map((date) => {
    const period = getPeriodForDate(date);
    return [`${period.year}|${period.period}`, period] as const;
  })).values());
  const directIds = periods.flatMap((period) => COVERAGE_TYPES.map((type) => `${type}_${employeeId}_${period.year}_p${period.period}`));
  const directSnaps = await Promise.all(directIds.map((id) => reads.readDocument('employeeRosters', id)));
  const docsById = new Map<string, any>();
  directSnaps.forEach((snap, index) => {
    if (snap.exists()) docsById.set(directIds[index], snap.data());
  });

  const directDocs = Array.from(docsById.values());
  const missingDate = dates.some((date) => !rosterCodeForDate(directDocs, date));
  if (!missingDate) return directDocs;

  const fallbackSnap = await reads.readQuery('employeeRosters', where('employeeIdNormalized', '==', employeeId), limit(60));
  fallbackSnap.docs.forEach((entry) => {
    if (!docsById.has(entry.id)) docsById.set(entry.id, entry.data());
  });
  return Array.from(docsById.values());
}

export async function loadEmployeeRosterScheduleContext(input: { employeeId: string; dates: string[]; accessMode?: 'managed' }): Promise<EventScheduleContext> {
  const dates = Array.from(new Set(input.dates.filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date))));
  const employeeId = normalizeEmployeeId(input.employeeId);
  if (!dates.length || !employeeId) return { days: [], assignments: {}, effectiveAssignments: {} };

  const rosterDocs = await loadEmployeeRosterDocs(employeeId, dates, input.accessMode || 'operational');
  const assignments: Record<string, EffectiveEmployeeAssignment> = {};
  dates.forEach((date) => {
    assignments[date] = assignmentFromRoster(date, rosterCodeForDate(rosterDocs, date));
  });
  if (input.accessMode === 'managed' && dates.some((date) => assignments[date].source === 'missing')) {
    throw new Error('The selected employee roster is not verified.');
  }
  return { days: [], assignments, effectiveAssignments: assignments };
}

/** This is a managed-user reader, not an alternative global Event projection.
 * It uses the deployed server-authorized dashboard coverage read-model for
 * whole-shift availability. It never loads unrelated Events/Bookings in the
 * manager's Firestore session, and refuses capped/incomplete evidence. */
async function loadManagedEventScheduleContext(employeeId: string, employeeIdRaw: string, dates: string[], excludedId: string): Promise<EventScheduleContext> {
  if (dates.length > 8) throw new Error('The selected schedule range cannot be fully verified.');
  const slots = dates.flatMap((date) => ([
    { date, shift: 'DAY' as const, area: 'all' as const },
    { date, shift: 'NIGHT' as const, area: 'all' as const },
  ]));
  const [rosterDocs, projection, eventSnap, bookingSnap] = await Promise.all([
    loadEmployeeRosterDocs(employeeId, dates, 'managed'),
    loadDashboardCoverageProjection(slots, true, 'events'),
    getDocs(query(collection(db, 'shiftEvents'), where('employeeIdNormalized', '==', employeeId), limit(501))),
    getDocs(query(collection(db, 'bookings'), where('employeeId', '==', employeeIdRaw), limit(81))),
  ]);
  if (eventSnap.size >= 501 || bookingSnap.size >= 81) throw new Error('Schedule impacts could not be fully verified.');
  if (projection?.completeness !== 'complete') throw new Error('Authorized schedule coverage is incomplete.');
  const eventRows = eventSnap.docs.map((entry) => normalizeEventImpact(entry.id, entry.data()))
    .filter((entry) => (!excludedId || entry.id !== excludedId)
      && Array.from(ACTIVE_EVENT_IMPACT_STATUSES).includes(entry.status)
      && entry.employeeIdNormalized === employeeId);
  const bookingRows = bookingSnap.docs.flatMap((entry) => normalizeBookingLeaveImpacts(entry.id, entry.data()))
    .filter((entry) => normalizeEmployeeId(entry.employeeIdNormalized || entry.employeeId) === employeeId);
  const days: CoverageDay[] = [];
  const assignments: Record<string, EffectiveEmployeeAssignment> = {};
  const effectiveAssignments: Record<string, EffectiveEmployeeAssignment> = {};
  const authorizedAvailableCodeKeys: Record<string, { day: string[]; night: string[] }> = {};
  for (const date of dates) {
    const dayEntry = projection.coverage.find((entry) => entry.slot.date === date && entry.slot.shift === 'DAY');
    const nightEntry = projection.coverage.find((entry) => entry.slot.date === date && entry.slot.shift === 'NIGHT');
    if (!dayEntry || !nightEntry) throw new Error('Authorized schedule slots are incomplete.');
    const day = dayEntry.day as CoverageDay & { availableCodeKeys?: { day?: string[]; night?: string[] } };
    const night = nightEntry.day as CoverageDay & { availableCodeKeys?: { day?: string[]; night?: string[] } };
    const availability = day.availableCodeKeys;
    if (day.date !== date || night.date !== date || !availability
        || !Array.isArray(availability.day) || !Array.isArray(availability.night)) {
      throw new Error('Authorized shift availability could not be verified.');
    }
    if (availability.day.some((key) => typeof key !== 'string') || availability.night.some((key) => typeof key !== 'string')) {
      throw new Error('Authorized shift keys are invalid.');
    }
    authorizedAvailableCodeKeys[date] = { day: availability.day, night: availability.night };
    days.push(day);
    const baseAssignment = assignmentFromRoster(date, rosterCodeForDate(rosterDocs, date));
    assignments[date] = baseAssignment;
    const impacts = [...eventRows, ...bookingRows].filter((event) => event.affectedDates.includes(date)
      || (event.startDate <= date && date <= event.endDate));
    const unavailable = unavailableEventForEmployee(impacts as DashboardEventImpact[], employeeId);
    if (unavailable) {
      effectiveAssignments[date] = {
        date,
        code: normalizeScheduleCode(unavailable.code) || unavailable.eventTypeLabel,
        label: unavailable.eventTypeLabel || 'Unavailable',
        area: String(unavailable.area || '').trim().toLowerCase(),
        shift: unavailable.shift === 'night' ? 'night' : unavailable.shift === 'day' ? 'day' : baseAssignment.shift,
        isWorking: false,
        isOff: false,
        source: 'event_unavailable',
      };
      continue;
    }
    const member = findEmployeeMember(day, employeeId) || findEmployeeMember(night, employeeId);
    effectiveAssignments[date] = member ? assignmentFromMember(date, member) : baseAssignment;
  }
  return { days, assignments, effectiveAssignments, authorizedAvailableCodeKeys };
}

export async function loadEventScheduleContext(input: { employeeId: string; dates: string[]; excludeEventId?: string; accessMode?: 'managed' }): Promise<EventScheduleContext> {
  const dates = Array.from(new Set(input.dates.filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date))));
  const employeeId = normalizeEmployeeId(input.employeeId);
  if (!dates.length || !employeeId) return { days: [], assignments: {}, effectiveAssignments: {} };
  if (input.accessMode === 'managed') {
    return loadManagedEventScheduleContext(employeeId, String(input.employeeId || '').trim(), dates, String(input.excludeEventId || '').trim());
  }

  const [coverageDocs, eventMap, rosterDocs] = await Promise.all([
    loadCoverageDocs(dates),
    loadEventImpacts(dates, input.excludeEventId),
    loadEmployeeRosterDocs(employeeId, dates),
  ]);
  const days = dates.map((date) => {
    const base = selectCoverageDayFromDocuments({
      date,
      docs: coverageDocs[date] || [],
      forcedShift: 'DAY',
      currentSlot: { date, shift: 'DAY' },
    });
    return selectCoverageDayWithEventImpacts(base, eventMap[date] || []);
  });
  const assignments: Record<string, EffectiveEmployeeAssignment> = {};
  const effectiveAssignments: Record<string, EffectiveEmployeeAssignment> = {};
  dates.forEach((date, index) => {
    const baseAssignment = assignmentFromRoster(date, rosterCodeForDate(rosterDocs, date));
    assignments[date] = baseAssignment;
    const unavailable = unavailableEventForEmployee(eventMap[date] || [], employeeId);
    if (unavailable) {
      effectiveAssignments[date] = {
        date,
        code: normalizeScheduleCode(unavailable.code) || unavailable.eventTypeLabel,
        label: unavailable.eventTypeLabel || 'Unavailable',
        area: String(unavailable.area || '').trim().toLowerCase(),
        shift: unavailable.shift === 'night' ? 'night' : unavailable.shift === 'day' ? 'day' : baseAssignment.shift,
        isWorking: false,
        isOff: false,
        source: 'event_unavailable',
      };
      return;
    }
    const member = findEmployeeMember(days[index], employeeId);
    effectiveAssignments[date] = member ? assignmentFromMember(date, member) : baseAssignment;
  });
  return { days, assignments, effectiveAssignments };
}

export async function loadEducationEventImpactMap(dates: string[], excludeEventId = '') {
  return loadEventImpacts(dates, excludeEventId);
}

/** One date only, using the same imported coverage and Event/Booking projection
 * as Dashboard. A capped or failed impact read never becomes complete evidence. */
export async function loadOperationalReportDay(date: string): Promise<CoverageDay & {sourceDocumentCount:number}> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Choose a valid date.');
  const [docs, impacts] = await Promise.all([loadCoverageDocs([date]), loadEventImpacts([date], '', true)]);
  if (!(docs[date] || []).some(row => Array.isArray(row.onDutyStaffDay) || Array.isArray(row.coverageStaff))) {
    throw new Error('Schedule unavailable.');
  }
  const base = selectCoverageDayFromDocuments({date, docs:docs[date], forcedShift:'DAY', currentSlot:{date,shift:'DAY'}});
  return {...selectCoverageDayWithEventImpacts(base, impacts[date]),
    sourceDocumentCount:docs[date].filter(row => Array.isArray(row.onDutyStaffDay) || Array.isArray(row.coverageStaff)).length};
}
