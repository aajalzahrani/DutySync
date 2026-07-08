import type { AvailabilityRangeEvaluationResult } from "./availabilityRangeEvaluator";

export interface AvailabilityRangeReadinessSummary {
  startDate: string;
  endDate: string;
  totalEmployees: number;
  fullyAvailableEmployees: number;
  warningEmployees: number;
  blockedEmployees: number;
  totalDates: number;
  totalBlockedDates: number;
  totalWarningDates: number;
  readinessPercent: number;
  canProceedToDemand: boolean;
}

export function summarizeAvailabilityRangeReadiness(
  range: AvailabilityRangeEvaluationResult,
): AvailabilityRangeReadinessSummary {
  const totalEmployees = range.employees.length;
  const fullyAvailableEmployees = range.employees.filter((employee) => employee.status === "available").length;
  const warningEmployees = range.employees.filter((employee) => employee.status === "warning").length;
  const blockedEmployees = range.employees.filter((employee) => employee.status === "blocked").length;
  const totalBlockedDates = range.employees.reduce((sum, employee) => sum + employee.blockedDates.length, 0);
  const totalWarningDates = range.employees.reduce((sum, employee) => sum + employee.warningDates.length, 0);
  const readinessPercent =
    totalEmployees === 0 ? 0 : Math.round(((totalEmployees - blockedEmployees) / totalEmployees) * 100);

  return {
    startDate: range.startDate,
    endDate: range.endDate,
    totalEmployees,
    fullyAvailableEmployees,
    warningEmployees,
    blockedEmployees,
    totalDates: range.dates.length,
    totalBlockedDates,
    totalWarningDates,
    readinessPercent,
    canProceedToDemand: totalEmployees > 0 && blockedEmployees < totalEmployees,
  };
}
