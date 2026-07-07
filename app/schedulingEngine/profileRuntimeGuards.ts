import type {
  EmployeeSchedulingProfile,
  ReligionGroup,
  ReviewStatus,
  ScheduleHomeGroup,
  SchedulingHomeGroupValue,
  ShiftName,
} from "./types";

export const RELIGION_GROUP_VALUES: readonly ReligionGroup[] = [
  "Muslim",
  "Non-Muslim",
  "Unknown",
] as const;

export const REVIEW_STATUS_VALUES: readonly ReviewStatus[] = [
  "needs_review",
  "auto_mapped",
  "confirmed",
] as const;

export const SCHEDULING_HOME_GROUP_VALUES: readonly ScheduleHomeGroup[] = [
  "CC_SHIFTS",
  "GC_SHIFTS",
  "CC_SUPERVISORS",
  "GC_SUPERVISORS",
  "AMBULATORY",
  "RESPIRATORY_EDUCATION",
  "RESPIRATORY_ASSISTANT",
  "ADMIN",
] as const;

export const SCHEDULING_HOME_GROUP_WITH_UNASSIGNED_VALUES: readonly SchedulingHomeGroupValue[] = [
  ...SCHEDULING_HOME_GROUP_VALUES,
  "UNASSIGNED",
] as const;

export const SHIFT_NAME_VALUES: readonly ShiftName[] = [
  "Day",
  "Night",
  "Admin",
  "Mixed",
] as const;

export interface RuntimeGuardResult<T> {
  ok: boolean;
  value?: T;
  errors: string[];
}

function isStringIn<T extends string>(value: unknown, values: readonly T[]): value is T {
  return typeof value === "string" && values.includes(value as T);
}

export function isReligionGroup(value: unknown): value is ReligionGroup {
  return isStringIn(value, RELIGION_GROUP_VALUES);
}

export function isReviewStatus(value: unknown): value is ReviewStatus {
  return isStringIn(value, REVIEW_STATUS_VALUES);
}

export function isScheduleHomeGroup(value: unknown): value is ScheduleHomeGroup {
  return isStringIn(value, SCHEDULING_HOME_GROUP_VALUES);
}

export function isSchedulingHomeGroupValue(value: unknown): value is SchedulingHomeGroupValue {
  return isStringIn(value, SCHEDULING_HOME_GROUP_WITH_UNASSIGNED_VALUES);
}

export function isShiftName(value: unknown): value is ShiftName {
  return isStringIn(value, SHIFT_NAME_VALUES);
}

export function guardSchedulingHomeGroupArray(value: unknown, fieldName: string): RuntimeGuardResult<ScheduleHomeGroup[]> {
  if (!Array.isArray(value)) {
    return {
      ok: false,
      errors: [`${fieldName} must be an array.`],
    };
  }

  const invalid = value.filter((item) => !isScheduleHomeGroup(item));

  if (invalid.length > 0) {
    return {
      ok: false,
      errors: [`${fieldName} contains invalid group values: ${invalid.join(", ")}.`],
    };
  }

  return {
    ok: true,
    value: value as ScheduleHomeGroup[],
    errors: [],
  };
}

export function guardShiftNameArray(value: unknown, fieldName: string): RuntimeGuardResult<ShiftName[]> {
  if (!Array.isArray(value)) {
    return {
      ok: false,
      errors: [`${fieldName} must be an array.`],
    };
  }

  const invalid = value.filter((item) => !isShiftName(item));

  if (invalid.length > 0) {
    return {
      ok: false,
      errors: [`${fieldName} contains invalid shift values: ${invalid.join(", ")}.`],
    };
  }

  return {
    ok: true,
    value: value as ShiftName[],
    errors: [],
  };
}

export function guardSchedulingProfileEnums(profile: EmployeeSchedulingProfile): RuntimeGuardResult<EmployeeSchedulingProfile> {
  const errors: string[] = [];

  if (!isSchedulingHomeGroupValue(profile.homeGroup)) {
    errors.push(`Invalid homeGroup: ${String(profile.homeGroup)}.`);
  }

  if (!isReviewStatus(profile.reviewStatus)) {
    errors.push(`Invalid reviewStatus: ${String(profile.reviewStatus)}.`);
  }

  const suggestedGroups = guardSchedulingHomeGroupArray(profile.canWorkGroupsSuggested, "canWorkGroupsSuggested");
  errors.push(...suggestedGroups.errors);

  const excludedGroups = guardSchedulingHomeGroupArray(profile.eligibility.excludedGroups, "eligibility.excludedGroups");
  errors.push(...excludedGroups.errors);

  const excludedShifts = guardShiftNameArray(profile.eligibility.excludedShifts, "eligibility.excludedShifts");
  errors.push(...excludedShifts.errors);

  const targetBedsideGroups = guardSchedulingHomeGroupArray(profile.deployment.targetBedsideGroups, "deployment.targetBedsideGroups");
  errors.push(...targetBedsideGroups.errors);

  return {
    ok: errors.length === 0,
    value: errors.length === 0 ? profile : undefined,
    errors,
  };
}

