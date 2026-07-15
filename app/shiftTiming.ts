export type OperationalShiftCode = 'DAY' | 'NIGHT';
export type OperationalShiftLabel = 'Day' | 'Night';

export type OperationalShiftSlot = {
  date: string;
  shift: OperationalShiftCode;
};

export type OperationalShiftContext = {
  activeShift: OperationalShiftLabel;
  serviceDate: string;
};

export type OperationalCalendarClock = {
  calendarDate: string;
  hour: number;
};

export const DAY_SHIFT_START_HOUR = 7;
export const NIGHT_SHIFT_START_HOUR = 19;

function pad(value: number) {
  return String(value).padStart(2, '0');
}

export function toIsoDateLocal(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function startOfLocalDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date: Date, count: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + count);
  return next;
}

export function addIsoDateDays(dateKey: string, count: number) {
  const match = dateKey.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) throw new Error(`Invalid calendar date: ${dateKey}`);
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  date.setUTCDate(date.getUTCDate() + count);
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

export function getIsoDateDayOfWeek(dateKey: string) {
  const match = dateKey.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) throw new Error(`Invalid calendar date: ${dateKey}`);
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))).getUTCDay();
}

export function getOperationalShiftSlotsForCalendarClock({
  calendarDate,
  hour,
}: OperationalCalendarClock): {
  current: OperationalShiftSlot;
  next: OperationalShiftSlot;
} {
  if (hour < DAY_SHIFT_START_HOUR) {
    return {
      current: { date: addIsoDateDays(calendarDate, -1), shift: 'NIGHT' },
      next: { date: calendarDate, shift: 'DAY' },
    };
  }

  if (hour < NIGHT_SHIFT_START_HOUR) {
    return {
      current: { date: calendarDate, shift: 'DAY' },
      next: { date: calendarDate, shift: 'NIGHT' },
    };
  }

  return {
    current: { date: calendarDate, shift: 'NIGHT' },
    next: { date: addIsoDateDays(calendarDate, 1), shift: 'DAY' },
  };
}

export function getOperationalShiftContext(now = new Date()): OperationalShiftContext {
  const startToday = startOfLocalDay(now);
  const hour = now.getHours();

  if (hour < DAY_SHIFT_START_HOUR) {
    return {
      activeShift: 'Night',
      serviceDate: toIsoDateLocal(addDays(startToday, -1)),
    };
  }

  if (hour < NIGHT_SHIFT_START_HOUR) {
    return {
      activeShift: 'Day',
      serviceDate: toIsoDateLocal(startToday),
    };
  }

  return {
    activeShift: 'Night',
    serviceDate: toIsoDateLocal(startToday),
  };
}

export function getServiceDateForShiftOnDashboard(now = new Date(), shift: OperationalShiftLabel): string {
  const startToday = startOfLocalDay(now);
  const hour = now.getHours();

  if (shift === 'Night') {
    return hour < DAY_SHIFT_START_HOUR
      ? toIsoDateLocal(addDays(startToday, -1))
      : toIsoDateLocal(startToday);
  }

  return hour >= NIGHT_SHIFT_START_HOUR
    ? toIsoDateLocal(addDays(startToday, 1))
    : toIsoDateLocal(startToday);
}

export function getOperationalShiftSlots(now = new Date()): {
  current: OperationalShiftSlot;
  next: OperationalShiftSlot;
} {
  return getOperationalShiftSlotsForCalendarClock({
    calendarDate: toIsoDateLocal(now),
    hour: now.getHours(),
  });
}

export function getShiftInfoForPeriod(period: 'this' | 'next', now = new Date()) {
  const slots = getOperationalShiftSlots(now);
  return period === 'next' ? slots.next : slots.current;
}

export function matchesShiftSlotType(shiftType: string, slotShift: OperationalShiftCode) {
  if (slotShift === 'NIGHT') {
    return shiftType === 'NIGHT_SHIFT' || shiftType === 'SUPERVISOR_NIGHT';
  }

  return shiftType === 'DAY_SHIFT' || shiftType === 'ADMIN_DAY' || shiftType === 'SHORT_DAY' || shiftType === 'SUPERVISOR_DAY';
}
