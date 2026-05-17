// app/usePeriodCalculation.ts

//  Anchor 
// Period 3 of 2026 started April 5, 2026
const ANCHOR = new Date(2026, 3, 5); // month is 0-indexed
const ANCHOR_OFFSET = 0;             // absolute index of this period
const PERIOD_DAYS   = 42;            // ~6 weeks
const MS_PER_PERIOD = PERIOD_DAYS * 86400000;

//  Core: date ' absolute period index 
function absIndex(date: Date): number {
  return Math.floor((date.getTime() - ANCHOR.getTime()) / MS_PER_PERIOD);
}

// Absolute index ' period start date
function periodStartDate(idx: number): Date {
  return new Date(ANCHOR.getTime() + idx * MS_PER_PERIOD);
}

// Absolute index ' period end date (inclusive)
function periodEndDate(idx: number): Date {
  return new Date(ANCHOR.getTime() + idx * MS_PER_PERIOD + (PERIOD_DAYS - 1) * 86400000);
}

// First absolute index whose start date falls in year Y
function firstAbsIndexOfYear(year: number): number {
  const jan1    = new Date(year, 0, 1);
  const jan1Idx = absIndex(jan1);
  const jan1Start = periodStartDate(jan1Idx);
  // If the period containing Jan 1 started in the previous year, move to next period
  return jan1Start.getFullYear() === year ? jan1Idx : jan1Idx + 1;
}

//  Public API 
export interface PeriodInfo {
  period:    number;  // 19 (or more)
  year:      number;
  startDate: Date;
  endDate:   Date;
  label:     string;  // "Period 3  2026"
}

/** Get period info for any given date */
export function getPeriodForDate(date: Date): PeriodInfo {
  const idx   = absIndex(date);
  const start = periodStartDate(idx);
  const end   = periodEndDate(idx);
  const year  = start.getFullYear();
  const firstIdx = firstAbsIndexOfYear(year);
  const period   = idx - firstIdx + 1;

  return { period, year, startDate: start, endDate: end, label: `Period ${period}  ${year}` };
}

/** Get period info for today */
export function getCurrentPeriod(): PeriodInfo {
  return getPeriodForDate(new Date());
}

/** Get all periods for a given year (usually 89) */
export function getPeriodsForYear(year: number): PeriodInfo[] {
  const firstIdx = firstAbsIndexOfYear(year);
  const result: PeriodInfo[] = [];
  let idx = firstIdx;
  while (true) {
    const start = periodStartDate(idx);
    if (start.getFullYear() !== year) break;
    const end    = periodEndDate(idx);
    const period = idx - firstIdx + 1;
    result.push({ period, year, startDate: start, endDate: end, label: `Period ${period}  ${year}` });
    idx++;
  }
  return result;
}

/** Format a date as dd/MM/yyyy */
export function fmtPeriodDate(d: Date): string {
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** Available years for dropdown: 3 years back + 3 years forward */
export function getPeriodYears(): number[] {
  const y = new Date().getFullYear();
  return [y - 2, y - 1, y, y + 1, y + 2];
}
