export type DateRangeCalendarField = 'start' | 'end';

export type DateRangeCalendarSelection = Readonly<{
  startDate: Date | null;
  endDate: Date | null;
  nextField: DateRangeCalendarField;
}>;

export type DateRangeCalendarDay = Readonly<{
  key: string;
  date: Date;
  inCurrentMonth: boolean;
  disabled: boolean;
}>;

export function cleanCalendarDate(value: Date | null | undefined) {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) return null;
  return new Date(value.getFullYear(), value.getMonth(), value.getDate());
}

export function calendarDateKey(value: Date) {
  const date = cleanCalendarDate(value);
  if (!date) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function calendarDayNumber(value: Date) {
  const date = cleanCalendarDate(value);
  if (!date) return Number.NaN;
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
}

export function compareCalendarDates(left: Date, right: Date) {
  return calendarDayNumber(left) - calendarDayNumber(right);
}

export function sameCalendarDate(left: Date | null | undefined, right: Date | null | undefined) {
  if (!left || !right) return false;
  return compareCalendarDates(left, right) === 0;
}

export function isCalendarDateInRange(date: Date, startDate: Date | null, endDate: Date | null) {
  if (!startDate || !endDate) return false;
  return compareCalendarDates(date, startDate) >= 0 && compareCalendarDates(date, endDate) <= 0;
}

export function calendarRangeDays(startDate: Date | null, endDate: Date | null) {
  if (!startDate || !endDate) return 0;
  const difference = compareCalendarDates(endDate, startDate);
  return difference < 0 ? 0 : difference + 1;
}

export function startOfCalendarMonth(value: Date) {
  const date = cleanCalendarDate(value) || new Date();
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

export function addCalendarMonths(value: Date, months: number) {
  const date = startOfCalendarMonth(value);
  return new Date(date.getFullYear(), date.getMonth() + months, 1);
}

export function calendarMonthContainsSelectableDate(
  month: Date,
  minimumDate?: Date | null,
  maximumDate?: Date | null,
) {
  const monthStart = startOfCalendarMonth(month);
  const monthEnd = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 0);
  const minimum = cleanCalendarDate(minimumDate);
  const maximum = cleanCalendarDate(maximumDate);
  if (minimum && compareCalendarDates(monthEnd, minimum) < 0) return false;
  if (maximum && compareCalendarDates(monthStart, maximum) > 0) return false;
  return true;
}

export function isCalendarDateDisabled(
  date: Date,
  minimumDate?: Date | null,
  maximumDate?: Date | null,
) {
  const minimum = cleanCalendarDate(minimumDate);
  const maximum = cleanCalendarDate(maximumDate);
  if (minimum && compareCalendarDates(date, minimum) < 0) return true;
  if (maximum && compareCalendarDates(date, maximum) > 0) return true;
  return false;
}

export function buildCalendarMonth(
  month: Date,
  minimumDate?: Date | null,
  maximumDate?: Date | null,
): DateRangeCalendarDay[] {
  const firstOfMonth = startOfCalendarMonth(month);
  const leadingDays = firstOfMonth.getDay();
  const gridStart = new Date(firstOfMonth.getFullYear(), firstOfMonth.getMonth(), 1 - leadingDays);
  const days: DateRangeCalendarDay[] = [];

  for (let index = 0; index < 42; index += 1) {
    const date = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + index);
    days.push({
      key: calendarDateKey(date),
      date,
      inCurrentMonth: date.getMonth() === firstOfMonth.getMonth() && date.getFullYear() === firstOfMonth.getFullYear(),
      disabled: isCalendarDateDisabled(date, minimumDate, maximumDate),
    });
  }

  return days;
}

export function createDateRangeCalendarSelection(
  startDate?: Date | null,
  endDate?: Date | null,
  initialField: DateRangeCalendarField = 'start',
): DateRangeCalendarSelection {
  const start = cleanCalendarDate(startDate);
  const end = cleanCalendarDate(endDate);
  const normalizedEnd = start && end && compareCalendarDates(end, start) >= 0 ? end : null;
  return {
    startDate: start,
    endDate: normalizedEnd,
    nextField: initialField === 'end' && start ? 'end' : 'start',
  };
}

export function selectDateRangeCalendarDay(
  current: DateRangeCalendarSelection,
  pressedDate: Date,
  minimumDate?: Date | null,
  maximumDate?: Date | null,
): DateRangeCalendarSelection {
  const candidate = cleanCalendarDate(pressedDate);
  if (!candidate || isCalendarDateDisabled(candidate, minimumDate, maximumDate)) return current;

  if (current.nextField === 'start') {
    const keepEnd = current.endDate && compareCalendarDates(current.endDate, candidate) >= 0
      ? current.endDate
      : null;
    return {
      startDate: candidate,
      endDate: keepEnd,
      nextField: 'end',
    };
  }

  if (!current.startDate || compareCalendarDates(candidate, current.startDate) < 0) {
    return {
      startDate: candidate,
      endDate: null,
      nextField: 'end',
    };
  }

  return {
    startDate: current.startDate,
    endDate: candidate,
    nextField: 'start',
  };
}
