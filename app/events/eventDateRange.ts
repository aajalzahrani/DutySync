import { getOperationalShiftSlotsForCalendarClock } from '../shiftTiming';
import type { EventDateRange, EventRangePreset, ShiftEvent } from './eventTypes';

export const EVENTS_TIMEZONE = 'Asia/Riyadh' as const;
export const EVENTS_WEEK_STARTS_ON = 'sunday' as const;

export type EventsOperationalContext = {
  serviceDate: string;
  shift: 'day' | 'night';
};

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isCanonicalIsoDate(value: any) {
  const text = String(value || '').trim();
  if (!ISO_DATE_RE.test(text)) return false;
  const [year, month, day] = text.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function riyadhDateTimeParts(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: EVENTS_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const read = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value || '';
  return {
    calendarDate: `${read('year')}-${read('month')}-${read('day')}`,
    hour: Number(read('hour') || 0),
    minute: Number(read('minute') || 0),
    second: Number(read('second') || 0),
  };
}

export function riyadhDateKey(now = new Date()) {
  return riyadhDateTimeParts(now).calendarDate;
}

export function riyadhOperationalContext(now = new Date()): EventsOperationalContext {
  const clock = riyadhDateTimeParts(now);
  const current = getOperationalShiftSlotsForCalendarClock(clock).current;
  return {
    serviceDate: current.date,
    shift: current.shift === 'NIGHT' ? 'night' : 'day',
  };
}

export function millisecondsUntilNextOperationalBoundary(now = new Date()) {
  const clock = riyadhDateTimeParts(now);
  const currentSeconds = clock.hour * 3600 + clock.minute * 60 + clock.second;
  const nextBoundarySeconds = clock.hour < 7
    ? 7 * 3600
    : clock.hour < 19
      ? 19 * 3600
      : (24 + 7) * 3600;
  return Math.max(1000, (nextBoundarySeconds - currentSeconds) * 1000 - now.getMilliseconds() + 250);
}

export function isoDateToUtcMs(value: string) {
  if (!isCanonicalIsoDate(value)) return Number.NaN;
  const [year, month, day] = value.split('-').map(Number);
  return Date.UTC(year, month - 1, day);
}

export function addIsoDays(value: string, days: number) {
  const ms = isoDateToUtcMs(value);
  if (!Number.isFinite(ms)) return '';
  return new Date(ms + days * 86400000).toISOString().slice(0, 10);
}

export function affectedDateKeys(startDate: string, durationDays: number) {
  if (!isCanonicalIsoDate(startDate) || !Number.isInteger(durationDays) || durationDays <= 0) return [];
  return Array.from({ length: durationDays }, (_, index) => addIsoDays(startDate, index));
}

export function isoDayOfWeek(value: string) {
  const ms = isoDateToUtcMs(value);
  return Number.isFinite(ms) ? new Date(ms).getUTCDay() : -1;
}

export function inclusiveDurationDays(startDate: string, endDate: string) {
  const start = isoDateToUtcMs(startDate);
  const end = isoDateToUtcMs(endDate);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0;
  return Math.floor((end - start) / 86400000) + 1;
}

export function resolveEventEndDate(event: Pick<ShiftEvent, 'startDate' | 'endDate' | 'durationDays'>) {
  if (isCanonicalIsoDate(event.endDate) && event.endDate >= event.startDate) return event.endDate;
  const duration = Number(event.durationDays);
  if (Number.isInteger(duration) && duration > 0 && isCanonicalIsoDate(event.startDate)) {
    return addIsoDays(event.startDate, duration - 1);
  }
  return event.startDate;
}

export function resolveEventDurationDays(event: Pick<ShiftEvent, 'startDate' | 'endDate' | 'durationDays'>) {
  const fromDates = inclusiveDurationDays(event.startDate, resolveEventEndDate(event));
  if (fromDates > 0) return fromDates;
  const raw = Number(event.durationDays);
  return Number.isInteger(raw) && raw > 0 ? raw : 1;
}

export function eventOverlapsRange(event: Pick<ShiftEvent, 'startDate' | 'endDate' | 'durationDays'>, range: Pick<EventDateRange, 'startDate' | 'endDate'>) {
  if (!isCanonicalIsoDate(event.startDate) || !isCanonicalIsoDate(range.startDate) || !isCanonicalIsoDate(range.endDate)) return false;
  const endDate = resolveEventEndDate(event);
  return event.startDate <= range.endDate && endDate >= range.startDate;
}

export function resolveEventRange(preset: EventRangePreset, now = new Date(), custom?: { startDate?: string; endDate?: string }): EventDateRange {
  const serviceDate = riyadhOperationalContext(now).serviceDate;
  if (preset === 'custom') {
    const startDate = String(custom?.startDate || '').trim();
    const endDate = String(custom?.endDate || '').trim();
    if (!isCanonicalIsoDate(startDate) || !isCanonicalIsoDate(endDate) || endDate < startDate) {
      throw new Error('invalid_custom_range');
    }
    return { preset, startDate, endDate };
  }
  if (preset === 'this_week') {
    const day = isoDayOfWeek(serviceDate);
    const startDate = addIsoDays(serviceDate, -day);
    return { preset, startDate, endDate: addIsoDays(startDate, 6) };
  }
  if (preset === 'next_7') return { preset, startDate: serviceDate, endDate: addIsoDays(serviceDate, 6) };
  if (preset === 'next_30') return { preset, startDate: serviceDate, endDate: addIsoDays(serviceDate, 29) };
  if (preset === 'previous_30') return { preset, startDate: addIsoDays(serviceDate, -29), endDate: serviceDate };
  if (preset === 'this_month') {
    const startDate = `${serviceDate.slice(0, 8)}01`;
    const nextMonth = new Date(isoDateToUtcMs(startDate));
    nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
    const nextMonthKey = nextMonth.toISOString().slice(0, 10);
    return { preset, startDate, endDate: addIsoDays(nextMonthKey, -1) };
  }
  return { preset: 'today', startDate: serviceDate, endDate: serviceDate };
}

export function eventDateRangeLabel(range: EventDateRange) {
  return range.startDate === range.endDate ? range.startDate : `${range.startDate} to ${range.endDate}`;
}
