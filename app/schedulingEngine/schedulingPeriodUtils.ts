import type { SchedulingPeriodInput, SchedulingShiftSlot } from "./schedulingCoreTypes";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function assertLocalIsoDate(value: string, field: string) {
  if (!ISO_DATE_RE.test(value)) {
    throw new Error(`${field} must be a local YYYY-MM-DD date.`);
  }
}

function parseLocalIsoDate(value: string): Date {
  assertLocalIsoDate(value, "date");
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

export function formatLocalIsoDate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function addLocalDays(isoDate: string, days: number): string {
  const date = parseLocalIsoDate(isoDate);
  date.setDate(date.getDate() + days);
  return formatLocalIsoDate(date);
}

export function validateSchedulingPeriod(period: SchedulingPeriodInput): string[] {
  const issues: string[] = [];
  try {
    assertLocalIsoDate(period.startDate, "startDate");
  } catch (error: any) {
    issues.push(error?.message || "Invalid start date.");
  }
  try {
    assertLocalIsoDate(period.endDate, "endDate");
  } catch (error: any) {
    issues.push(error?.message || "Invalid end date.");
  }
  if (!issues.length && period.startDate > period.endDate) {
    issues.push("Start date must be before or equal to end date.");
  }
  return issues;
}

export function buildLocalDateRange(startDate: string, endDate: string): string[] {
  const issues = validateSchedulingPeriod({ startDate, endDate });
  if (issues.length) throw new Error(issues.join(" "));

  const dates: string[] = [];
  let cursor = startDate;
  while (cursor <= endDate) {
    dates.push(cursor);
    cursor = addLocalDays(cursor, 1);
  }
  return dates;
}

export function buildPeriodShiftSlots(period: SchedulingPeriodInput): SchedulingShiftSlot[] {
  return buildLocalDateRange(period.startDate, period.endDate).flatMap((date) => [
    { date, shift: "Day" as const },
    { date, shift: "Night" as const },
  ]);
}
