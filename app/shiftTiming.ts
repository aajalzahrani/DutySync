export type OperationalShiftCode = 'DAY' | 'NIGHT';

export type OperationalShiftSlot = {
  date: string;
  shift: OperationalShiftCode;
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

export function getOperationalShiftSlots(now = new Date()): {
  current: OperationalShiftSlot;
  next: OperationalShiftSlot;
} {
  const startToday = startOfLocalDay(now);
  const hour = now.getHours();

  if (hour < DAY_SHIFT_START_HOUR) {
    return {
      current: { date: toIsoDateLocal(addDays(startToday, -1)), shift: 'NIGHT' },
      next: { date: toIsoDateLocal(startToday), shift: 'DAY' },
    };
  }

  if (hour < NIGHT_SHIFT_START_HOUR) {
    return {
      current: { date: toIsoDateLocal(startToday), shift: 'DAY' },
      next: { date: toIsoDateLocal(startToday), shift: 'NIGHT' },
    };
  }

  return {
    current: { date: toIsoDateLocal(startToday), shift: 'NIGHT' },
    next: { date: toIsoDateLocal(addDays(startToday, 1)), shift: 'DAY' },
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
