import { buildDashboardTimeContext } from '../dashboard/dashboardContext';
import { addIsoDateDays } from '../shiftTiming';
import type { RosterItem } from '../useRoster';

const HOME_TIMEZONE = 'Asia/Riyadh' as const;
const HOME_BOUNDARY_SAFETY_MS = 250;

const RIYADH_HOUR_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: HOME_TIMEZONE,
  hour: '2-digit',
  hourCycle: 'h23',
});

const RIYADH_DATE_LABEL_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: HOME_TIMEZONE,
  weekday: 'long',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

const REAL_WORK_TYPES = new Set([
  'DAY_SHIFT',
  'NIGHT_SHIFT',
  'ADMIN_DAY',
  'SHORT_DAY',
  'SUPERVISOR_DAY',
  'SUPERVISOR_NIGHT',
]);

const DAY_WORK_TYPES = new Set([
  'DAY_SHIFT',
  'ADMIN_DAY',
  'SHORT_DAY',
  'SUPERVISOR_DAY',
]);

const NIGHT_WORK_TYPES = new Set(['NIGHT_SHIFT', 'SUPERVISOR_NIGHT']);

type HomeRosterSlot = {
  date: string;
  shift: 'DAY' | 'NIGHT';
};

export type HomeTodaySnapshot = {
  capturedAt: Date;
  calendarDateKey: string;
  calendarDateLabel: string;
  greetingPeriod: 'morning' | 'afternoon' | 'evening';
  todayShift: RosterItem | null;
  nextShift: RosterItem | null;
  nextOff: RosterItem | null;
  nextVacation: RosterItem | null;
  isOvernightCarry: boolean;
  rosterSlot: HomeRosterSlot;
};

function isRealWorkShift(item: RosterItem | null | undefined) {
  return !!item && REAL_WORK_TYPES.has(item.shiftType);
}

function isNightWorkShift(item: RosterItem | null | undefined) {
  return !!item && NIGHT_WORK_TYPES.has(item.shiftType);
}

function matchesSlot(item: RosterItem, slot: 'DAY' | 'NIGHT') {
  return slot === 'NIGHT'
    ? NIGHT_WORK_TYPES.has(item.shiftType)
    : DAY_WORK_TYPES.has(item.shiftType);
}

function sameRosterItem(left: RosterItem | null | undefined, right: RosterItem | null | undefined) {
  if (!left || !right) return false;
  if (left.id && right.id) return left.id === right.id;
  return left.date === right.date
    && left.shiftCode === right.shiftCode
    && left.rosterType === right.rosterType
    && String(left.uploadKey || left.sourceDocId || '') === String(right.uploadKey || right.sourceDocId || '');
}

function chooseDailyRow(rows: RosterItem[]) {
  const work = rows.find(isRealWorkShift);
  if (work) return work;
  const vacation = rows.find((item) => item.shiftType === 'VACATION');
  if (vacation) return vacation;
  const off = rows.find((item) => item.shiftType === 'OFF' || !item.shiftCode);
  return off || rows[0] || null;
}

function getSlotDuty(timeline: RosterItem[], dateKey: string, shift: 'DAY' | 'NIGHT') {
  const rows = timeline.filter((item) => item.date === dateKey);
  const matchingWork = rows.find((item) => isRealWorkShift(item) && matchesSlot(item, shift));
  return matchingWork || chooseDailyRow(rows);
}

function getCalendarDayDuty(timeline: RosterItem[], dateKey: string) {
  return getSlotDuty(timeline, dateKey, 'DAY');
}

function resolveHomeNextDuty(
  timeline: RosterItem[],
  todayShift: RosterItem | null,
  calendarDateKey: string,
  nextSlot: HomeRosterSlot,
) {
  const directNext = getSlotDuty(timeline, nextSlot.date, nextSlot.shift);
  if (isRealWorkShift(directNext) && !sameRosterItem(directNext, todayShift)) return directNext;

  const dates = Array.from(new Set(
    timeline
      .map((item) => item.date)
      .filter((date) => date >= calendarDateKey),
  )).sort();

  for (const date of dates) {
    const daily = getCalendarDayDuty(timeline, date);
    if (isRealWorkShift(daily) && !sameRosterItem(daily, todayShift)) return daily;
  }

  return null;
}

function resolveHomeNearest(
  timeline: RosterItem[],
  calendarDateKey: string,
  targetType: 'OFF' | 'VACATION',
) {
  const dates = Array.from(new Set(
    timeline
      .map((item) => item.date)
      .filter((date) => date >= calendarDateKey),
  )).sort();

  for (const date of dates) {
    const daily = getCalendarDayDuty(timeline, date);
    if (!daily) continue;
    if (targetType === 'OFF' && daily.shiftType === 'OFF') return daily;
    if (targetType === 'VACATION' && daily.shiftType === 'VACATION') return daily;
  }

  return null;
}

function resolveGreetingPeriod(now: Date): HomeTodaySnapshot['greetingPeriod'] {
  const hour = Number(RIYADH_HOUR_FORMATTER.format(now));
  if (hour < 12) return 'morning';
  if (hour < 18) return 'afternoon';
  return 'evening';
}

export function resolveHomeRosterSlot(
  item: RosterItem | null | undefined,
  fallback: HomeRosterSlot,
): HomeRosterSlot {
  if (!item?.date) return fallback;
  return {
    date: item.date,
    shift: isNightWorkShift(item) ? 'NIGHT' : 'DAY',
  };
}

export function resolveHomeTodaySnapshot(timeline: RosterItem[], now = new Date()): HomeTodaySnapshot {
  const context = buildDashboardTimeContext(now);
  const calendarDateKey = context.riyadhCalendarDateKey;
  const beforeDayStart = context.currentSlot.shift === 'night'
    && context.currentSlot.dateKey !== calendarDateKey;

  let todayShift: RosterItem | null = null;
  let isOvernightCarry = false;

  if (beforeDayStart) {
    const previousNight = getSlotDuty(timeline, context.currentSlot.dateKey, 'NIGHT');
    if (previousNight?.date === context.currentSlot.dateKey && isNightWorkShift(previousNight)) {
      todayShift = previousNight;
      isOvernightCarry = true;
    } else {
      todayShift = getCalendarDayDuty(timeline, calendarDateKey);
    }
  } else {
    const currentSlotShift: 'DAY' | 'NIGHT' = context.currentSlot.shift === 'night' ? 'NIGHT' : 'DAY';
    const current = getSlotDuty(timeline, calendarDateKey, currentSlotShift);
    todayShift = current?.date === calendarDateKey ? current : getCalendarDayDuty(timeline, calendarDateKey);
  }

  const nextSlot: HomeRosterSlot = {
    date: context.nextSlot.dateKey,
    shift: context.nextSlot.shift === 'night' ? 'NIGHT' : 'DAY',
  };

  const fallbackRosterSlot: HomeRosterSlot = {
    date: context.currentSlot.dateKey,
    shift: context.currentSlot.shift === 'night' ? 'NIGHT' : 'DAY',
  };

  return {
    capturedAt: now,
    calendarDateKey,
    calendarDateLabel: RIYADH_DATE_LABEL_FORMATTER.format(now),
    greetingPeriod: resolveGreetingPeriod(now),
    todayShift,
    nextShift: resolveHomeNextDuty(timeline, todayShift, calendarDateKey, nextSlot),
    nextOff: resolveHomeNearest(timeline, calendarDateKey, 'OFF'),
    nextVacation: resolveHomeNearest(timeline, calendarDateKey, 'VACATION'),
    isOvernightCarry,
    rosterSlot: resolveHomeRosterSlot(todayShift, fallbackRosterSlot),
  };
}

export function getMillisecondsUntilNextHomeBoundary(now = new Date()) {
  const context = buildDashboardTimeContext(now);
  const dateKey = context.riyadhCalendarDateKey;
  const candidates = [
    new Date(`${dateKey}T07:00:00+03:00`).getTime(),
    new Date(`${dateKey}T19:00:00+03:00`).getTime(),
    new Date(`${addIsoDateDays(dateKey, 1)}T00:00:00+03:00`).getTime(),
  ].filter((value) => Number.isFinite(value) && value > now.getTime());

  const next = candidates.length ? Math.min(...candidates) : now.getTime() + 60_000;
  return Math.max(1_000, next - now.getTime() + HOME_BOUNDARY_SAFETY_MS);
}
