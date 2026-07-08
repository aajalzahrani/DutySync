import {
  isSchedulingExceptionActiveOnDate,
  type SchedulingExceptionEvaluationInput,
  type SchedulingExceptionEvaluationResult,
  type SchedulingExceptionRule,
} from "./schedulingExceptions";

function matchesOptionalField(ruleValue: string | undefined, inputValue: string | undefined): boolean {
  return ruleValue === undefined || ruleValue === inputValue;
}

function matchesRule(rule: SchedulingExceptionRule, input: SchedulingExceptionEvaluationInput): boolean {
  if (!isSchedulingExceptionActiveOnDate(rule, input.date)) return false;

  return (
    matchesOptionalField(rule.employeeId, input.employeeId) &&
    matchesOptionalField(rule.codeId, input.codeId) &&
    matchesOptionalField(rule.areaId, input.areaId) &&
    matchesOptionalField(rule.shiftId, input.shiftId)
  );
}

export function evaluateSchedulingExceptions(
  input: SchedulingExceptionEvaluationInput,
): SchedulingExceptionEvaluationResult {
  const matchedRules = input.rules.filter((rule) => matchesRule(rule, input));
  const blockingRules = matchedRules.filter((rule) => rule.severity === "blocking");
  const warningRules = matchedRules.filter((rule) => rule.severity === "warning");

  const status: SchedulingExceptionEvaluationResult["status"] =
    blockingRules.length > 0 ? "blocked" : warningRules.length > 0 ? "warning" : "clear";

  return {
    employeeId: input.employeeId,
    date: input.date,
    matchedRules,
    blockingRules,
    warningRules,
    status,
    canAssign: blockingRules.length === 0,
  };
}
