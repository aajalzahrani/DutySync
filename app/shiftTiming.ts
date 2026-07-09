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
  const context = getOperationalShiftContext(now);
  const currentShift = context.activeShift === 'Night' ? 'NIGHT' : 'DAY';
  const nextShift = currentShift === 'NIGHT' ? 'DAY' : 'NIGHT';
  return {
    current: { date: context.serviceDate, shift: currentShift },
    next: { date: getServiceDateForShiftOnDashboard(now, nextShift === 'NIGHT' ? 'Night' : 'Day'), shift: nextShift },
  };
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
