export type SchedulingExceptionSeverity = "info" | "warning" | "blocking";

export type SchedulingExceptionSource =
  | "admin"
  | "policy"
  | "employee_profile"
  | "manual_review"
  | "imported_rule";

export type SchedulingExceptionKind =
  | "code_exception"
  | "employee_exception"
  | "area_exception"
  | "shift_exception"
  | "period_exception";

export interface SchedulingExceptionDateRange {
  startDate: string;
  endDate: string;
}

export interface SchedulingExceptionRule {
  id: string;
  kind: SchedulingExceptionKind;
  severity: SchedulingExceptionSeverity;
  source: SchedulingExceptionSource;
  employeeId?: string;
  codeId?: string;
  areaId?: string;
  shiftId?: string;
  range?: SchedulingExceptionDateRange;
  note?: string;
  enabled: boolean;
}

export interface SchedulingExceptionEvaluationInput {
  employeeId: string;
  date: string;
  codeId?: string;
  areaId?: string;
  shiftId?: string;
  rules: readonly SchedulingExceptionRule[];
}

export interface SchedulingExceptionEvaluationResult {
  employeeId: string;
  date: string;
  matchedRules: SchedulingExceptionRule[];
  blockingRules: SchedulingExceptionRule[];
  warningRules: SchedulingExceptionRule[];
  status: "clear" | "warning" | "blocked";
  canAssign: boolean;
}

export function isSchedulingExceptionActiveOnDate(
  rule: SchedulingExceptionRule,
  date: string,
): boolean {
  if (!rule.enabled) return false;
  if (!rule.range) return true;
  return rule.range.startDate <= date && date <= rule.range.endDate;
}
