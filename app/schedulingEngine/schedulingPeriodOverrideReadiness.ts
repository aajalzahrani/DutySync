import type {
  SchedulingPeriodOverrideEvaluationResult,
  SchedulingPeriodOverrideRule,
} from "./schedulingPeriodOverrides";

export interface SchedulingPeriodOverrideReadinessSummary {
  totalRules: number;
  enabledRules: number;
  activeRules: number;
  activeRamadanRules: number;
  demandAffectingRules: number;
  availabilityAffectingRules: number;
  exceptionAffectingRules: number;
  unknownReligionEmployees: number;
  warnings: string[];
  canProceedToDemand: boolean;
}

export function summarizeSchedulingPeriodOverrideReadiness(
  rules: readonly SchedulingPeriodOverrideRule[],
  evaluation: SchedulingPeriodOverrideEvaluationResult,
): SchedulingPeriodOverrideReadinessSummary {
  const enabledRules = rules.filter((rule) => rule.enabled);

  return {
    totalRules: rules.length,
    enabledRules: enabledRules.length,
    activeRules: evaluation.activeRules.length,
    activeRamadanRules: evaluation.activeRamadanRules.length,
    demandAffectingRules: evaluation.activeRules.filter((rule) => rule.affectsDemand).length,
    availabilityAffectingRules: evaluation.activeRules.filter((rule) => rule.affectsAvailability).length,
    exceptionAffectingRules: evaluation.activeRules.filter((rule) => rule.affectsExceptions).length,
    unknownReligionEmployees: evaluation.unknownReligionEmployeeIds.length,
    warnings: evaluation.warnings,
    canProceedToDemand: evaluation.unknownReligionEmployeeIds.length === 0,
  };
}
