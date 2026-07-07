import type {
  EmployeeSchedulingPreferences,
  SchedulingPreferenceStrength,
  SchedulingPreferenceValidationIssue,
} from "./schedulingPreferences";
import { validateEmployeeSchedulingPreferences } from "./schedulingPreferenceValidation";

export interface SchedulingPreferenceSummaryCounts {
  required: number;
  preferred: number;
  neutral: number;
  avoid: number;
  warnings: number;
  errors: number;
}

export interface SchedulingPreferenceReviewRow {
  employeeId: string;
  employeeIdNormalized?: string;
  reviewStatus: EmployeeSchedulingPreferences["reviewStatus"];
  source: EmployeeSchedulingPreferences["source"];
  religionGroup: EmployeeSchedulingPreferences["ramadanPreference"]["religionGroup"];
  requiresRamadanReview: boolean;
  preferredShifts: string[];
  avoidedShifts: string[];
  requiredShifts: string[];
  dayPreferenceCount: number;
  maxConsecutiveShifts?: number;
  minRestDaysAfterBlock?: number;
  targetHoursPerPeriod?: number;
  maxWeekendsPerPeriod?: number;
  validationIssues: SchedulingPreferenceValidationIssue[];
  needsOwnerReview: boolean;
}

export interface SchedulingPreferenceReviewModel {
  rows: SchedulingPreferenceReviewRow[];
  counts: SchedulingPreferenceSummaryCounts;
  total: number;
  valid: number;
  invalid: number;
  needsOwnerReview: number;
}

function countStrengths(preferences: EmployeeSchedulingPreferences[]): SchedulingPreferenceSummaryCounts {
  const counts: SchedulingPreferenceSummaryCounts = {
    required: 0,
    preferred: 0,
    neutral: 0,
    avoid: 0,
    warnings: 0,
    errors: 0,
  };

  preferences.forEach((item) => {
    item.shiftPreferences.forEach((shift) => {
      counts[shift.strength] += 1;
    });

    item.dayPreferences.forEach((day) => {
      counts[day.strength] += 1;
    });

    const validation = validateEmployeeSchedulingPreferences(item);
    validation.issues.forEach((issue) => {
      if (issue.severity === "error") counts.errors += 1;
      if (issue.severity === "warning") counts.warnings += 1;
    });
  });

  return counts;
}

function shiftNamesByStrength(
  preferences: EmployeeSchedulingPreferences,
  strength: SchedulingPreferenceStrength,
): string[] {
  return preferences.shiftPreferences
    .filter((shift) => shift.strength === strength)
    .map((shift) => shift.shiftName);
}

export function buildSchedulingPreferenceReviewRow(
  preferences: EmployeeSchedulingPreferences,
): SchedulingPreferenceReviewRow {
  const validation = validateEmployeeSchedulingPreferences(preferences);
  const errors = validation.issues.filter((issue) => issue.severity === "error");
  const warnings = validation.issues.filter((issue) => issue.severity === "warning");

  const needsOwnerReview =
    preferences.reviewStatus !== "approved" ||
    errors.length > 0 ||
    warnings.length > 0 ||
    preferences.ramadanPreference.requiresRamadanReview;

  return {
    employeeId: preferences.employeeId,
    employeeIdNormalized: preferences.employeeIdNormalized,
    reviewStatus: preferences.reviewStatus,
    source: preferences.source,
    religionGroup: preferences.ramadanPreference.religionGroup,
    requiresRamadanReview: preferences.ramadanPreference.requiresRamadanReview,
    preferredShifts: shiftNamesByStrength(preferences, "preferred"),
    avoidedShifts: shiftNamesByStrength(preferences, "avoid"),
    requiredShifts: shiftNamesByStrength(preferences, "required"),
    dayPreferenceCount: preferences.dayPreferences.length,
    maxConsecutiveShifts: preferences.workloadPreference.maxConsecutiveShifts,
    minRestDaysAfterBlock: preferences.workloadPreference.minRestDaysAfterBlock,
    targetHoursPerPeriod: preferences.workloadPreference.targetHoursPerPeriod,
    maxWeekendsPerPeriod: preferences.weekendPreference.maxWeekendsPerPeriod,
    validationIssues: validation.issues,
    needsOwnerReview,
  };
}

export function buildSchedulingPreferenceReviewModel(
  preferences: EmployeeSchedulingPreferences[],
): SchedulingPreferenceReviewModel {
  const rows = preferences.map(buildSchedulingPreferenceReviewRow);
  const invalid = rows.filter((row) =>
    row.validationIssues.some((issue) => issue.severity === "error"),
  ).length;

  return {
    rows,
    counts: countStrengths(preferences),
    total: rows.length,
    valid: rows.length - invalid,
    invalid,
    needsOwnerReview: rows.filter((row) => row.needsOwnerReview).length,
  };
}

export function formatSchedulingPreferenceReviewSummary(
  model: SchedulingPreferenceReviewModel,
): string {
  return [
    `Total preference profiles: ${model.total}`,
    `Valid: ${model.valid}`,
    `Invalid: ${model.invalid}`,
    `Needs owner review: ${model.needsOwnerReview}`,
    `Required preferences: ${model.counts.required}`,
    `Preferred preferences: ${model.counts.preferred}`,
    `Avoid preferences: ${model.counts.avoid}`,
    `Warnings: ${model.counts.warnings}`,
    `Errors: ${model.counts.errors}`,
  ].join("\n");
}
