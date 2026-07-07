import type {
  EmployeeSchedulingPreferences,
  SchedulingDayPreference,
  SchedulingPreferenceDayOfWeek,
  SchedulingPreferenceReligionGroup,
  SchedulingPreferenceShiftName,
  SchedulingPreferenceStrength,
  SchedulingPreferenceValidationIssue,
  SchedulingPreferenceValidationResult,
  SchedulingPreferenceTimeBlock,
} from "./schedulingPreferences";

const SHIFT_NAMES: readonly SchedulingPreferenceShiftName[] = ["Day", "Night", "Admin", "Mixed"];
const STRENGTHS: readonly SchedulingPreferenceStrength[] = ["required", "preferred", "neutral", "avoid"];
const RELIGION_GROUPS: readonly SchedulingPreferenceReligionGroup[] = ["Muslim", "Non-Muslim", "Unknown"];
const DAYS: readonly SchedulingPreferenceDayOfWeek[] = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
const TIME_BLOCKS: readonly SchedulingPreferenceTimeBlock[] = [
  "morning",
  "afternoon",
  "evening",
  "night",
  "full_day",
];

function addIssue(
  issues: SchedulingPreferenceValidationIssue[],
  field: string,
  severity: SchedulingPreferenceValidationIssue["severity"],
  message: string,
): void {
  issues.push({ field, severity, message });
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function validateDayPreference(
  preference: SchedulingDayPreference,
  index: number,
  issues: SchedulingPreferenceValidationIssue[],
): void {
  if (!DAYS.includes(preference.dayOfWeek)) {
    addIssue(issues, `dayPreferences.${index}.dayOfWeek`, "error", "Invalid day of week.");
  }

  if (!STRENGTHS.includes(preference.strength)) {
    addIssue(issues, `dayPreferences.${index}.strength`, "error", "Invalid preference strength.");
  }

  if (!TIME_BLOCKS.includes(preference.timeBlock)) {
    addIssue(issues, `dayPreferences.${index}.timeBlock`, "error", "Invalid time block.");
  }
}

export function validateEmployeeSchedulingPreferences(
  preferences: EmployeeSchedulingPreferences,
): SchedulingPreferenceValidationResult {
  const issues: SchedulingPreferenceValidationIssue[] = [];

  if (!preferences.employeeId || typeof preferences.employeeId !== "string") {
    addIssue(issues, "employeeId", "error", "Employee ID is required and must remain a string.");
  }

  if (!Array.isArray(preferences.shiftPreferences)) {
    addIssue(issues, "shiftPreferences", "error", "Shift preferences must be an array.");
  } else {
    const seen = new Set<string>();

    preferences.shiftPreferences.forEach((preference, index) => {
      if (!SHIFT_NAMES.includes(preference.shiftName)) {
        addIssue(issues, `shiftPreferences.${index}.shiftName`, "error", "Invalid shift name.");
      }

      if (!STRENGTHS.includes(preference.strength)) {
        addIssue(issues, `shiftPreferences.${index}.strength`, "error", "Invalid preference strength.");
      }

      if (seen.has(preference.shiftName)) {
        addIssue(issues, `shiftPreferences.${index}.shiftName`, "warning", "Duplicate shift preference.");
      }

      seen.add(preference.shiftName);
    });
  }

  if (!Array.isArray(preferences.dayPreferences)) {
    addIssue(issues, "dayPreferences", "error", "Day preferences must be an array.");
  } else {
    preferences.dayPreferences.forEach((preference, index) => validateDayPreference(preference, index, issues));
  }

  const workload = preferences.workloadPreference || {};

  if (
    workload.minShiftsPerPeriod !== undefined &&
    !isNonNegativeNumber(workload.minShiftsPerPeriod)
  ) {
    addIssue(issues, "workloadPreference.minShiftsPerPeriod", "error", "Minimum shifts must be zero or greater.");
  }

  if (
    workload.maxShiftsPerPeriod !== undefined &&
    !isNonNegativeNumber(workload.maxShiftsPerPeriod)
  ) {
    addIssue(issues, "workloadPreference.maxShiftsPerPeriod", "error", "Maximum shifts must be zero or greater.");
  }

  if (
    workload.minShiftsPerPeriod !== undefined &&
    workload.maxShiftsPerPeriod !== undefined &&
    workload.minShiftsPerPeriod > workload.maxShiftsPerPeriod
  ) {
    addIssue(issues, "workloadPreference", "error", "Minimum shifts cannot exceed maximum shifts.");
  }

  if (
    workload.targetHoursPerPeriod !== undefined &&
    !isNonNegativeNumber(workload.targetHoursPerPeriod)
  ) {
    addIssue(issues, "workloadPreference.targetHoursPerPeriod", "error", "Target hours must be zero or greater.");
  }

  if (
    workload.maxConsecutiveShifts !== undefined &&
    (!Number.isInteger(workload.maxConsecutiveShifts) || workload.maxConsecutiveShifts < 1)
  ) {
    addIssue(issues, "workloadPreference.maxConsecutiveShifts", "error", "Max consecutive shifts must be at least 1.");
  }

  if (
    workload.minRestDaysAfterBlock !== undefined &&
    (!Number.isInteger(workload.minRestDaysAfterBlock) || workload.minRestDaysAfterBlock < 0)
  ) {
    addIssue(issues, "workloadPreference.minRestDaysAfterBlock", "error", "Minimum rest days must be zero or greater.");
  }

  const weekend = preferences.weekendPreference || {};

  if (
    weekend.maxWeekendsPerPeriod !== undefined &&
    (!Number.isInteger(weekend.maxWeekendsPerPeriod) || weekend.maxWeekendsPerPeriod < 0)
  ) {
    addIssue(issues, "weekendPreference.maxWeekendsPerPeriod", "error", "Maximum weekends must be zero or greater.");
  }

  if (
    weekend.fairnessWeight !== undefined &&
    !isNonNegativeNumber(weekend.fairnessWeight)
  ) {
    addIssue(issues, "weekendPreference.fairnessWeight", "error", "Weekend fairness weight must be zero or greater.");
  }

  if (weekend.prefersWeekends && weekend.avoidWeekends) {
    addIssue(issues, "weekendPreference", "warning", "Employee cannot both prefer and avoid weekends.");
  }

  const ramadan = preferences.ramadanPreference;

  if (!ramadan || !RELIGION_GROUPS.includes(ramadan.religionGroup)) {
    addIssue(issues, "ramadanPreference.religionGroup", "error", "Religion group must be Muslim, Non-Muslim, or Unknown.");
  }

  return {
    valid: issues.every((issue) => issue.severity !== "error"),
    issues,
  };
}

export function assertValidEmployeeSchedulingPreferences(
  preferences: EmployeeSchedulingPreferences,
): void {
  const result = validateEmployeeSchedulingPreferences(preferences);
  if (!result.valid) {
    throw new Error(
      `Invalid scheduling preferences: ${result.issues
        .filter((issue) => issue.severity === "error")
        .map((issue) => `${issue.field}: ${issue.message}`)
        .join("; ")}`,
    );
  }
}
