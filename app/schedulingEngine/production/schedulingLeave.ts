import type { IsoDate, LeaveImpact, PlannedBooking } from './schedulingBusinessTypes';

const DAY_MS = 86_400_000;

export function parseIsoDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || '').trim());
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return Number.isNaN(date.getTime()) ? null : date;
}
export function formatIsoDate(date: Date): IsoDate {
  return date.toISOString().slice(0, 10);
}

export function dateRange(startDate: IsoDate, endDate: IsoDate): IsoDate[] {
  const start = parseIsoDate(startDate);
  const end = parseIsoDate(endDate);
  if (!start || !end || start > end) return [];
  const result: IsoDate[] = [];
  for (let time = start.getTime(); time <= end.getTime(); time += DAY_MS) result.push(formatIsoDate(new Date(time)));
  return result;
}

export function overlapDateRange(startDate: IsoDate, endDate: IsoDate, periodStart: IsoDate, periodEnd: IsoDate): IsoDate[] {
  return dateRange(startDate > periodStart ? startDate : periodStart, endDate < periodEnd ? endDate : periodEnd);
}

export function normalizePlannedBookings(input: Array<Record<string, any>>, periodStart: IsoDate, periodEnd: IsoDate): PlannedBooking[] {
  const unique = new Map<string, PlannedBooking>();
  input.forEach((record) => {
    const status = String(record.status || '').trim();
    if (status.toLowerCase() === 'cancelled') return;
    const employeeId = String(record.employeeId || '').trim();
    if (!employeeId) return;
    const segments = Array.isArray(record.segments) ? record.segments : [];
    segments.forEach((segment: any, index: number) => {
      const startDate = String(segment.from || segment.startDate || '').slice(0, 10);
      const endDate = String(segment.to || segment.endDate || '').slice(0, 10);
      if (!parseIsoDate(startDate) || !parseIsoDate(endDate) || startDate > periodEnd || endDate < periodStart) return;
      const bookingId = String(record.bookingId || record.id || 'booking');
      const key = `${employeeId}:${startDate}:${endDate}:${String(segment.vacationType || '').toLowerCase()}`;
      unique.set(key, {
        bookingId: `${bookingId}:${index}`,
        employeeId,
        status,
        leaveType: String(segment.vacationType || segment.leaveType || 'Planned leave'),
        startDate,
        endDate,
      });
    });
  });
  return [...unique.values()];
}

export function calculateLeaveImpact(input: {
  bookings: PlannedBooking[];
  employeeId: string;
  periodStart: IsoDate;
  periodEnd: IsoDate;
  weeklyTargetHours: number;
  plannedWorkingDays: number;
  shiftDurationHours: number;
}): LeaveImpact {
  const employeeBookings = input.bookings.filter((item) => item.employeeId === input.employeeId);
  const dates = new Set<IsoDate>();
  employeeBookings.forEach((item) => overlapDateRange(item.startDate, item.endDate, input.periodStart, input.periodEnd).forEach((date) => dates.add(date)));
  const sortedDates = [...dates].sort();
  let completeWeeks = 0;
  let partialDays = 0;
  let index = 0;
  while (index < sortedDates.length) {
    let runLength = 1;
    while (index + runLength < sortedDates.length) {
      const previous = parseIsoDate(sortedDates[index + runLength - 1]);
      const current = parseIsoDate(sortedDates[index + runLength]);
      if (!previous || !current || current.getTime() - previous.getTime() !== DAY_MS) break;
      runLength += 1;
    }
    completeWeeks += Math.floor(runLength / 7);
    partialDays += runLength % 7;
    index += runLength;
  }
  const deductedHours = completeWeeks * input.weeklyTargetHours + partialDays * (input.weeklyTargetHours / input.plannedWorkingDays);
  return {
    employeeId: input.employeeId,
    dates: sortedDates,
    completeWeeks,
    partialDays,
    deductedHours,
    shiftEquivalent: deductedHours / input.shiftDurationHours,
    bookingIds: employeeBookings.map((item) => item.bookingId),
  };
}
