import type { SchedulingExceptionRule } from "./schedulingExceptions";

export interface SchedulingExceptionReadinessSummary {
  totalRules: number;
  enabledRules: number;
  disabledRules: number;
  blockingRules: number;
  warningRules: number;
  infoRules: number;
  employeeSpecificRules: number;
  codeSpecificRules: number;
  periodRules: number;
  readinessWarnings: string[];
}

export function summarizeSchedulingExceptionReadiness(
  rules: readonly SchedulingExceptionRule[],
): SchedulingExceptionReadinessSummary {
  const enabled = rules.filter((rule) => rule.enabled);
  const readinessWarnings: string[] = [];

  const enabledWithoutTarget = enabled.filter(
    (rule) => !rule.employeeId && !rule.codeId && !rule.areaId && !rule.shiftId,
  );

  if (enabledWithoutTarget.length > 0) {
    readinessWarnings.push("Some enabled exception rules have no employee, code, area, or shift target.");
  }

  return {
    totalRules: rules.length,
    enabledRules: enabled.length,
    disabledRules: rules.length - enabled.length,
    blockingRules: enabled.filter((rule) => rule.severity === "blocking").length,
    warningRules: enabled.filter((rule) => rule.severity === "warning").length,
    infoRules: enabled.filter((rule) => rule.severity === "info").length,
    employeeSpecificRules: enabled.filter((rule) => Boolean(rule.employeeId)).length,
    codeSpecificRules: enabled.filter((rule) => Boolean(rule.codeId)).length,
    periodRules: enabled.filter((rule) => rule.kind === "period_exception" || Boolean(rule.range)).length,
    readinessWarnings,
  };
}
