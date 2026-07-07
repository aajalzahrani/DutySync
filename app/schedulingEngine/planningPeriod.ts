export type PlanningPeriodStatus =
  | "draft"
  | "review"
  | "approved_for_manual_planning";

export interface PlanningPeriodDay {
  dateIso: string;
  dayOfWeek: string;
  weekend: boolean;
  ramadanSensitive: boolean;
}

export interface PlanningPeriod {
  id: string;
  label: string;
  startDateIso: string;
  endDateIso: string;
  status: PlanningPeriodStatus;
  localOnly: true;
  days: PlanningPeriodDay[];
}

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

function parseIsoDate(value: string): Date {
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid ISO date: ${value}`);
  }
  return date;
}

function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addDays(date: Date, days: number): Date {
  const copy = new Date(date.getTime());
  copy.setUTCDate(copy.getUTCDate() + days);
  return copy;
}

export function buildPlanningPeriod(input: {
  id: string;
  label: string;
  startDateIso: string;
  endDateIso: string;
  status?: PlanningPeriodStatus;
  ramadanSensitiveDates?: readonly string[];
}): PlanningPeriod {
  const start = parseIsoDate(input.startDateIso);
  const end = parseIsoDate(input.endDateIso);

  if (start.getTime() > end.getTime()) {
    throw new Error("Planning period start date cannot be after end date.");
  }

  const ramadanSensitive = new Set(input.ramadanSensitiveDates || []);
  const days: PlanningPeriodDay[] = [];

  for (let cursor = start; cursor.getTime() <= end.getTime(); cursor = addDays(cursor, 1)) {
    const dateIso = toIsoDate(cursor);
    const dayIndex = cursor.getUTCDay();
    const dayOfWeek = DAY_NAMES[dayIndex];
    days.push({
      dateIso,
      dayOfWeek,
      weekend: dayOfWeek === "Friday" || dayOfWeek === "Saturday",
      ramadanSensitive: ramadanSensitive.has(dateIso),
    });
  }

  return {
    id: input.id,
    label: input.label,
    startDateIso: input.startDateIso,
    endDateIso: input.endDateIso,
    status: input.status || "draft",
    localOnly: true,
    days,
  };
}

export function countPlanningPeriodWeekends(period: PlanningPeriod): number {
  return period.days.filter((day) => day.weekend).length;
}
