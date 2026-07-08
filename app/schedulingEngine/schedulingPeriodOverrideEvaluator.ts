import {
  isSchedulingPeriodOverrideActiveOnDate,
  type SchedulingPeriodOverrideEvaluationInput,
  type SchedulingPeriodOverrideEvaluationResult,
} from "./schedulingPeriodOverrides";

export function evaluateSchedulingPeriodOverrides(
  input: SchedulingPeriodOverrideEvaluationInput,
): SchedulingPeriodOverrideEvaluationResult {
  const activeRules = input.rules.filter((rule) =>
    isSchedulingPeriodOverrideActiveOnDate(rule, input.date),
  );

  const activeRamadanRules = activeRules.filter((rule) => rule.kind === "ramadan");
  const needsReligionReview = activeRules.some((rule) => rule.requiresReligionReview);

  const unknownReligionEmployeeIds = needsReligionReview
    ? input.employees
        .filter((employee) => employee.religion === "Unknown")
        .map((employee) => employee.employeeId)
    : [];

  const warnings: string[] = [];

  if (activeRamadanRules.length > 0 && unknownReligionEmployeeIds.length > 0) {
    warnings.push("Ramadan period is active and some employees have Unknown religion.");
  }

  if (activeRules.some((rule) => rule.affectsDemand)) {
    warnings.push("Active period override affects Demand readiness.");
  }

  const status: SchedulingPeriodOverrideEvaluationResult["status"] =
    unknownReligionEmployeeIds.length > 0 ? "needs_review" : activeRules.length > 0 ? "active" : "clear";

  return {
    date: input.date,
    activeRules,
    activeRamadanRules,
    affectedEmployeeIds: input.employees.map((employee) => employee.employeeId),
    unknownReligionEmployeeIds,
    warnings,
    status,
  };
}
