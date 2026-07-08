import { evaluateAvailabilityForDate, type AvailabilityEvaluationResult } from "./availabilityBlocksEvaluator";
import type { EmployeeAvailabilityProfile } from "./availabilityBookingTypes";

export interface AvailabilityRangeEvaluationInput {
  profiles: readonly EmployeeAvailabilityProfile[];
  startDate: string;
  endDate: string;
}

export interface EmployeeAvailabilityRangeSummary {
  employeeId: string;
  availableDates: string[];
  warningDates: string[];
  blockedDates: string[];
  status: "available" | "warning" | "blocked";
}

export interface AvailabilityRangeEvaluationResult {
  startDate: string;
  endDate: string;
  dates: AvailabilityEvaluationResult[];
  employees: EmployeeAvailabilityRangeSummary[];
}

function parseDateKey(date: string): Date {
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Invalid availability date: ${date}`);
  }
  return parsed;
}

function formatDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function listAvailabilityDateRange(startDate: string, endDate: string): string[] {
  const start = parseDateKey(startDate);
  const end = parseDateKey(endDate);

  if (start.getTime() > end.getTime()) {
    throw new Error("Availability range startDate must be before or equal to endDate.");
  }

  const dates: string[] = [];
  const cursor = new Date(start);

  while (cursor.getTime() <= end.getTime()) {
    dates.push(formatDateKey(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return dates;
}

export function evaluateAvailabilityForRange(
  input: AvailabilityRangeEvaluationInput,
): AvailabilityRangeEvaluationResult {
  const dateKeys = listAvailabilityDateRange(input.startDate, input.endDate);
  const dates = dateKeys.map((date) =>
    evaluateAvailabilityForDate({
      profiles: input.profiles,
      date,
    }),
  );

  const employees = input.profiles.map((profile) => {
    const availableDates: string[] = [];
    const warningDates: string[] = [];
    const blockedDates: string[] = [];

    for (const dateResult of dates) {
      const employee = dateResult.employees.find((item) => item.employeeId === profile.employeeId);

      if (!employee) {
        continue;
      }

      if (employee.status === "blocked") {
        blockedDates.push(dateResult.date);
      } else if (employee.status === "warning") {
        warningDates.push(dateResult.date);
        availableDates.push(dateResult.date);
      } else {
        availableDates.push(dateResult.date);
      }
    }

    const status: EmployeeAvailabilityRangeSummary["status"] =
      blockedDates.length > 0 ? "blocked" : warningDates.length > 0 ? "warning" : "available";

    return {
      employeeId: profile.employeeId,
      availableDates,
      warningDates,
      blockedDates,
      status,
    };
  });

  return {
    startDate: input.startDate,
    endDate: input.endDate,
    dates,
    employees,
  };
}

