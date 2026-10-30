import { collection, getDocs, limit, query, where } from 'firebase/firestore';

import { db } from './firebaseConfig';
import { getPeriodForDate } from './usePeriodCalculation';
import { getLeaveAbbreviation, isScheduleImpactingBookingLeave, normalizeLeaveTypeName } from './leaveTypes';

export type BookingScheduleImpact = {
  id: string;
  employeeId: string;
  employeeIdNormalized: string;
  employeeName: string;
  eventType: string;
  eventTypeLabel: string;
  status: string;
  startDate: string;
  endDate: string;
  affectedDates: string[];
  shift: string;
  area: string;
  originalShiftCode?: string;
  newShiftCode?: string;
  code?: string;
  hours?: number;
  notes?: string;
  createdByName?: string;
  updatedAt?: any;
};

const APPROVED_BOOKING_STATUSES = new Set(['approved', 'confirmed', 'accepted', 'completed']);
const BLOCKED_BOOKING_STATUSES = new Set(['pending', 'rejected', 'cancelled', 'canceled', 'withdrawn', 'draft', 'deleted', 'confirmationsent']);

export function normalizeImpactEmployeeId(value: any) {
  return String(value || '').replace(/[^\d]/g, '').replace(/^0+/, '').trim();
}

export function isApprovedBookingStatus(status: any) {
  const key = normalizeStatusKey(status);
  if (!key || BLOCKED_BOOKING_STATUSES.has(key)) return false;
  return APPROVED_BOOKING_STATUSES.has(key) || key.includes('approved') || key.includes('confirmed');
}

export function isLeaveBookingType(value: any) {
  return isScheduleImpactingBookingLeave(value);
}

export function normalizeBookingLeaveImpacts(id: string, raw: any): BookingScheduleImpact[] {
  if (!isApprovedBookingStatus(raw?.status)) return [];
  const employeeId = String(raw?.employeeId || raw?.targetEmployeeId || '').trim();
  const employeeIdNormalized = normalizeImpactEmployeeId(raw?.employeeIdNormalized || employeeId);
  if (!employeeId && !employeeIdNormalized) return [];

  const segments = normalizeBookingSegments(raw);
  return segments.flatMap((segment, index) => {
    const leaveName = normalizeLeaveTypeName(segment.vacationType);
    const leaveCodeValue = getLeaveAbbreviation(leaveName);
    if (!leaveName || !leaveCodeValue) return [];
    if (!segment.from || !segment.to) return [];
    const affectedDates = enumerateDates(segment.from, segment.to);
    if (!affectedDates.length) return [];
    return [{
      id: `booking_${id}_${index}`,
      employeeId,
      employeeIdNormalized,
      employeeName: String(raw?.employeeName || raw?.employee || raw?.fullName || 'Employee').trim(),
      eventType: 'booking_leave',
      eventTypeLabel: leaveName,
      status: 'operation_closed',
      startDate: segment.from,
      endDate: segment.to,
      affectedDates,
      shift: normalizeShift(raw?.shift || segment.shift || ''),
      area: normalizeArea(raw?.area || raw?.rosterType || raw?.scheduleArea || ''),
      originalShiftCode: '',
      newShiftCode: '',
      code: leaveCodeValue,
      hours: 0,
      notes: 'Confirmed Booking Leave',
      createdByName: String(raw?.confirmedByName || raw?.createdByName || '').trim(),
      updatedAt: raw?.confirmedAt || raw?.updatedAt || raw?.createdAt || null,
    }];
  });
}

export function filterBookingImpactsForRange(impacts: BookingScheduleImpact[], startIso: string, endIso: string) {
  return impacts.filter((impact) => impact.affectedDates.some((date) => date >= startIso && date <= endIso));
}

export async function loadConfirmedBookingLeaveImpactsForEmployee(employeeId: string, startIso: string, endIso: string) {
  const rawEmployeeId = String(employeeId || '').trim();
  if (!rawEmployeeId) return [];
  const snap = await getDocs(query(collection(db, 'bookings'), where('employeeId', '==', rawEmployeeId), limit(80)));
  return filterBookingImpactsForRange(
    snap.docs.flatMap((docSnap) => normalizeBookingLeaveImpacts(docSnap.id, docSnap.data())),
    startIso,
    endIso,
  );
}

async function loadConfirmedBookingLeaveImpactMapInternal(dates: string[], strict: boolean) {
  const uniqueDates = Array.from(new Set(dates.filter(isIsoDate)));
  const result: Record<string, BookingScheduleImpact[]> = {};
  uniqueDates.forEach((date) => { result[date] = []; });
  if (!uniqueDates.length) return result;

  const periodLabels = periodLabelsForDates(uniqueDates);
  const seen = new Set<string>();
  const impacts: BookingScheduleImpact[] = [];

  await Promise.all(periodLabels.map(async (label) => {
    try {
      const snap = await getDocs(query(collection(db, 'bookings'), where('periodLabels', 'array-contains', label), limit(300)));
      if (strict && snap.size >= 300) throw new Error('Coverage could not be fully verified.');
      snap.docs.forEach((docSnap) => {
        if (seen.has(docSnap.id)) return;
        seen.add(docSnap.id);
        impacts.push(...normalizeBookingLeaveImpacts(docSnap.id, docSnap.data()));
      });
    } catch (error) {
      if (strict) throw error;
      console.log('Booking leave impact load error:', error);
    }
  }));

  uniqueDates.forEach((date) => {
    result[date] = impacts.filter((impact) => impact.affectedDates.includes(date));
  });
  return result;
}

export function loadConfirmedBookingLeaveImpactMap(dates: string[]) {
  return loadConfirmedBookingLeaveImpactMapInternal(dates, false);
}

export function loadConfirmedBookingLeaveImpactMapStrict(dates: string[]) {
  return loadConfirmedBookingLeaveImpactMapInternal(dates, true);
}

function normalizeBookingSegments(raw: any) {
  const segments = Array.isArray(raw?.segments)
    ? raw.segments
    : Array.isArray(raw?.vacationDetails)
      ? raw.vacationDetails
      : [];
  return segments.map((segment: any) => ({
    vacationType: normalizeLeaveTypeName(segment?.vacationType || segment?.type || raw?.vacationType || raw?.requestType)
      || String(segment?.vacationType || segment?.type || raw?.vacationType || raw?.requestType || '').trim(),
    from: normalizeDate(segment?.from || segment?.startDate || raw?.startDate || raw?.from),
    to: normalizeDate(segment?.to || segment?.endDate || raw?.endDate || raw?.to || segment?.from || segment?.startDate),
    shift: normalizeShift(segment?.shift || segment?.shiftType || raw?.shift || ''),
  }));
}

function normalizeDate(value: any) {
  if (!value) return '';
  if (typeof value === 'string') return value.includes('T') ? value.slice(0, 10) : value.slice(0, 10);
  if (value?.toDate) return value.toDate().toISOString().slice(0, 10);
  if (typeof value?.seconds === 'number') return new Date(value.seconds * 1000).toISOString().slice(0, 10);
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
}

function normalizeStatusKey(value: any) {
  return String(value || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

function normalizeShift(value: any) {
  const shift = String(value || '').trim().toLowerCase();
  if (shift === 'day' || shift === 'd') return 'day';
  if (shift === 'night' || shift === 'n') return 'night';
  return '';
}

function normalizeArea(value: any) {
  const area = String(value || '').trim().toLowerCase();
  if (area === 'critical_care' || area === 'critical care') return 'cc';
  if (area === 'general_care' || area === 'general care') return 'gc';
  if (area === 'clinic' || area === 'clinics' || area === 'amb') return 'ambulatory';
  return area;
}

function enumerateDates(startIso: string, endIso: string) {
  if (!isIsoDate(startIso)) return [];
  const dates: string[] = [];
  const end = isIsoDate(endIso) ? endIso : startIso;
  let cursor = parseIsoDate(startIso);
  const last = parseIsoDate(end);
  for (; cursor <= last; cursor = addDays(cursor, 1)) dates.push(toIsoDate(cursor));
  return dates;
}

function periodLabelsForDates(dates: string[]) {
  const labels = new Set<string>();
  dates.forEach((date) => {
    if (isIsoDate(date)) labels.add(getPeriodForDate(date).label);
  });
  return Array.from(labels);
}

function parseIsoDate(value: string) {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year || 1970, (month || 1) - 1, day || 1, 12, 0, 0, 0);
}

function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function toIsoDate(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isIsoDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));
}
