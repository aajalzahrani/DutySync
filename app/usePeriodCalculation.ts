// app/usePeriodCalculation.ts

const PERIOD_DAYS = 42;
const MS_PER_DAY = 86400000;
const MS_PER_PERIOD = PERIOD_DAYS * MS_PER_DAY;

// Current approved anchor based on the uploaded 2026 roster cycle:
// P1 starts Jan 11, 2026. P3 starts Apr 5, 2026. P4 starts May 17, 2026.
const ANCHOR_P1_START = new Date(2026, 0, 11);

function cleanDate(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function absIndex(date: Date): number {
  return Math.floor((cleanDate(date).getTime() - ANCHOR_P1_START.getTime()) / MS_PER_PERIOD);
}

function periodStartDate(idx: number): Date {
  return new Date(ANCHOR_P1_START.getTime() + idx * MS_PER_PERIOD);
}

function periodEndDate(idx: number): Date {
  return new Date(ANCHOR_P1_START.getTime() + idx * MS_PER_PERIOD + (PERIOD_DAYS - 1) * MS_PER_DAY);
}

function firstAbsIndexOfYear(year: number): number {
  const jan1 = new Date(year, 0, 1);
  const jan1Idx = absIndex(jan1);
  const jan1Start = periodStartDate(jan1Idx);
  return jan1Start.getFullYear() === year ? jan1Idx : jan1Idx + 1;
}

export interface PeriodInfo {
  period: number;
  year: number;
  startDate: Date;
  endDate: Date;
  label: string;
}

export function getPeriodForDate(input: Date | string): PeriodInfo {
  const date = typeof input === 'string' ? new Date(`${input}T00:00:00`) : input;
  const idx = absIndex(date);
  const start = periodStartDate(idx);
  const end = periodEndDate(idx);
  const year = start.getFullYear();
  const firstIdx = firstAbsIndexOfYear(year);
  const period = idx - firstIdx + 1;

  return { period, year, startDate: start, endDate: end, label: `Period ${period} ${year}` };
}

export function getCurrentPeriod(): PeriodInfo {
  return getPeriodForDate(new Date());
}

export function getPeriodsForYear(year: number): PeriodInfo[] {
  const firstIdx = firstAbsIndexOfYear(year);
  const result: PeriodInfo[] = [];
  let idx = firstIdx;

  while (true) {
    const start = periodStartDate(idx);
    if (start.getFullYear() !== year) break;
    const end = periodEndDate(idx);
    const period = idx - firstIdx + 1;
    result.push({ period, year, startDate: start, endDate: end, label: `Period ${period} ${year}` });
    idx++;
  }

  return result;
}

export function fmtPeriodDate(d: Date): string {
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function getPeriodYears(): number[] {
  const y = new Date().getFullYear();
  return [y - 2, y - 1, y, y + 1, y + 2];
}
