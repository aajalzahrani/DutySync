import {
  addIsoDateDays,
  getIsoDateDayOfWeek,
  getOperationalShiftSlotsForCalendarClock,
} from '../shiftTiming';
import type {
  DashboardContext,
  DashboardLoadToken,
  DashboardShift,
  DashboardSlot,
  DashboardTimeContext,
} from './dashboardTypes';

export const DASHBOARD_TIMEZONE = 'Asia/Riyadh' as const;

const RIYADH_CLOCK_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: DASHBOARD_TIMEZONE,
  calendar: 'gregory',
  numberingSystem: 'latn',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

type DashboardContextInput = {
  now: Date;
  selectedDateKey?: string | null;
  selectedShift?: DashboardShift | null;
  userRole?: string | null;
};

function getRiyadhClockParts(now: Date) {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    throw new Error('Dashboard context requires a valid Date.');
  }

  const parts = RIYADH_CLOCK_FORMATTER.formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return {
    calendarDate: `${values.year}-${values.month}-${values.day}`,
    hour: Number(values.hour),
    minute: Number(values.minute),
    second: Number(values.second),
  };
}

export function getMillisecondsUntilNextRiyadhMidnight(now: Date) {
  const clock = getRiyadhClockParts(now);
  const elapsed = (((clock.hour * 60) + clock.minute) * 60 + clock.second) * 1000
    + now.getUTCMilliseconds();
  return 86_400_000 - elapsed;
}

function isClinicBusinessDate(dateKey: string) {
  const day = getIsoDateDayOfWeek(dateKey);
  return day !== 5 && day !== 6;
}

export function resolveClinicCalendarDate(dateKey: string) {
  let candidate = dateKey;
  while (!isClinicBusinessDate(candidate)) candidate = addIsoDateDays(candidate, 1);
  return candidate;
}

export function resolveNextClinicCalendarDate(dateKey: string) {
  return resolveClinicCalendarDate(addIsoDateDays(dateKey, 1));
}

function toDashboardSlot(slot: { date: string; shift: 'DAY' | 'NIGHT' }): DashboardSlot {
  return Object.freeze({
    dateKey: slot.date,
    shift: slot.shift === 'NIGHT' ? 'night' : 'day',
  });
}

export function buildDashboardTimeContext(now: Date): DashboardTimeContext {
  const clock = getRiyadhClockParts(now);
  const slots = getOperationalShiftSlotsForCalendarClock(clock);
  const currentSlot = toDashboardSlot(slots.current);
  const nextSlot = toDashboardSlot(slots.next);
  const clinicCalendarDateKey = resolveClinicCalendarDate(clock.calendarDate);

  return Object.freeze({
    capturedAtIso: now.toISOString(),
    timezone: DASHBOARD_TIMEZONE,
    riyadhCalendarDateKey: clock.calendarDate,
    operationalServiceDateKey: currentSlot.dateKey,
    operationalShift: currentSlot.shift,
    currentSlot,
    nextSlot,
    clinicCalendarDateKey,
    nextClinicCalendarDateKey: resolveNextClinicCalendarDate(clinicCalendarDateKey),
  });
}

export function buildDashboardContext({
  now,
  selectedDateKey,
  selectedShift,
  userRole,
}: DashboardContextInput): DashboardContext {
  const time = buildDashboardTimeContext(now);
  const resolvedSelectedDateKey = selectedDateKey || time.currentSlot.dateKey;
  const resolvedSelectedShift = selectedShift || time.currentSlot.shift;

  return Object.freeze({
    ...time,
    selectedDateKey: resolvedSelectedDateKey,
    selectedShift: resolvedSelectedShift,
    educationCalendarDateKey: time.riyadhCalendarDateKey,
    loadStatsDateKey: resolvedSelectedDateKey,
    loadStatsShift: resolvedSelectedShift,
    userRole: String(userRole || '').trim(),
  });
}

export function dashboardContextKey(context: DashboardContext) {
  return [
    `${context.currentSlot.dateKey}_${context.currentSlot.shift}`,
    `${context.nextSlot.dateKey}_${context.nextSlot.shift}`,
    context.riyadhCalendarDateKey,
  ].join(':');
}

export function createDashboardLoadToken(previousId: number, context: DashboardContext): DashboardLoadToken {
  return Object.freeze({
    id: previousId + 1,
    contextKey: dashboardContextKey(context),
    context,
  });
}

export function isCurrentDashboardLoadToken(current: DashboardLoadToken, candidate: DashboardLoadToken) {
  return current.id === candidate.id
    && current.contextKey === candidate.contextKey
    && current.context === candidate.context;
}
