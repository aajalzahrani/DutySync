export type SchedulingPeriodOverrideKind =
  | "ramadan"
  | "hajj"
  | "holiday"
  | "emergency"
  | "custom";

export type SchedulingPeriodOverrideSeverity = "info" | "warning" | "blocking";

export type SchedulingReligionGroup = "Muslim" | "Non-Muslim" | "Unknown";

export interface SchedulingPeriodOverrideRange {
  startDate: string;
  endDate: string;
}

export interface SchedulingPeriodOverrideRule {
  id: string;
  kind: SchedulingPeriodOverrideKind;
  label: string;
  range: SchedulingPeriodOverrideRange;
  severity: SchedulingPeriodOverrideSeverity;
  affectsDemand: boolean;
  affectsAvailability: boolean;
  affectsExceptions: boolean;
  requiresReligionReview: boolean;
  enabled: boolean;
  note?: string;
}

export interface SchedulingPeriodEmployeeProfile {
  employeeId: string;
  religion: SchedulingReligionGroup;
}

export interface SchedulingPeriodOverrideEvaluationInput {
  date: string;
  rules: readonly SchedulingPeriodOverrideRule[];
  employees: readonly SchedulingPeriodEmployeeProfile[];
}

export interface SchedulingPeriodOverrideEvaluationResult {
  date: string;
  activeRules: SchedulingPeriodOverrideRule[];
  activeRamadanRules: SchedulingPeriodOverrideRule[];
  affectedEmployeeIds: string[];
  unknownReligionEmployeeIds: string[];
  warnings: string[];
  status: "clear" | "active" | "needs_review";
}

export function isSchedulingPeriodOverrideActiveOnDate(
  rule: SchedulingPeriodOverrideRule,
  date: string,
): boolean {
  if (!rule.enabled) return false;
  return rule.range.startDate <= date && date <= rule.range.endDate;
}
