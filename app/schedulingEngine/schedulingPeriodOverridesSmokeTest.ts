import { evaluateSchedulingPeriodOverrides } from "./schedulingPeriodOverrideEvaluator";
import { summarizeSchedulingPeriodOverrideReadiness } from "./schedulingPeriodOverrideReadiness";
import type {
  SchedulingPeriodEmployeeProfile,
  SchedulingPeriodOverrideRule,
} from "./schedulingPeriodOverrides";

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Scheduling period overrides smoke test failed: ${message}`);
  }
}

export function runSchedulingPeriodOverridesSmokeTest() {
  const rules: SchedulingPeriodOverrideRule[] = [
    {
      id: "ramadan-2026",
      kind: "ramadan",
      label: "Ramadan 2026",
      range: { startDate: "2026-02-17", endDate: "2026-03-18" },
      severity: "warning",
      affectsDemand: true,
      affectsAvailability: true,
      affectsExceptions: true,
      requiresReligionReview: true,
      enabled: true,
    },
    {
      id: "disabled-holiday",
      kind: "holiday",
      label: "Disabled Holiday",
      range: { startDate: "2026-02-20", endDate: "2026-02-20" },
      severity: "info",
      affectsDemand: false,
      affectsAvailability: false,
      affectsExceptions: false,
      requiresReligionReview: false,
      enabled: false,
    },
  ];

  const employees: SchedulingPeriodEmployeeProfile[] = [
    { employeeId: "001", religion: "Muslim" },
    { employeeId: "002", religion: "Unknown" },
    { employeeId: "003", religion: "Non-Muslim" },
  ];

  const evaluation = evaluateSchedulingPeriodOverrides({
    date: "2026-02-20",
    rules,
    employees,
  });

  assert(evaluation.activeRules.length === 1, "Should include one active enabled rule.");
  assert(evaluation.activeRamadanRules.length === 1, "Should include one active Ramadan rule.");
  assert(evaluation.unknownReligionEmployeeIds.includes("002"), "Unknown religion employee should be flagged.");
  assert(evaluation.status === "needs_review", "Unknown religion during Ramadan should need review.");
  assert(evaluation.warnings.length === 2, "Should include Ramadan and Demand warnings.");

  const summary = summarizeSchedulingPeriodOverrideReadiness(rules, evaluation);

  assert(summary.totalRules === 2, "Should count all rules.");
  assert(summary.enabledRules === 1, "Should count enabled rules.");
  assert(summary.activeRules === 1, "Should count active rules.");
  assert(summary.activeRamadanRules === 1, "Should count active Ramadan rules.");
  assert(summary.demandAffectingRules === 1, "Should count Demand-affecting active rules.");
  assert(summary.unknownReligionEmployees === 1, "Should count unknown religion employees.");
  assert(!summary.canProceedToDemand, "Unknown religion during Ramadan should block Demand readiness.");

  const clearEvaluation = evaluateSchedulingPeriodOverrides({
    date: "2026-04-01",
    rules,
    employees,
  });

  assert(clearEvaluation.status === "clear", "Date outside override should be clear.");
  assert(clearEvaluation.activeRules.length === 0, "No active rules outside range.");
}
