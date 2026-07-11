import type {
  EmployeeMasterSnapshot,
  EmployeeSchedulingProfile,
  ScheduleHomeGroup,
} from "./types";

export type ProfileValidationSeverity = "error" | "warning" | "info";

export type ProfileValidationCode =
  | "missing_employee_id"
  | "employee_id_mismatch"
  | "missing_created_from"
  | "home_group_unassigned"
  | "home_area_needs_review"
  | "scheduling_category_needs_review"
  | "cross_coverage_needs_review"
  | "invalid_employment_dates"
  | "period_exclusion_reason_required"
  | "period_exclusion_note_required"
  | "invalid_period_exclusion_dates"
  | "needs_review"
  | "unknown_religion"
  | "no_suggested_work_groups"
  | "admin_has_bedside_enabled"
  | "bedside_without_target_groups"
  | "included_only_empty"
  | "excluded_and_included_same_code"
  | "excluded_and_preferred_same_code"
  | "invalid_cross_cover_priority"
  | "invalid_max_consecutive_shifts"
  | "invalid_rest_days"
  | "invalid_target_override";

export interface ProfileValidationIssue {
  code: ProfileValidationCode;
  severity: ProfileValidationSeverity;
  message: string;
}

export interface ProfileValidationResult {
  isValid: boolean;
  errors: ProfileValidationIssue[];
  warnings: ProfileValidationIssue[];
  info: ProfileValidationIssue[];
  issues: ProfileValidationIssue[];
}

function issue(
  code: ProfileValidationCode,
  severity: ProfileValidationSeverity,
  message: string,
): ProfileValidationIssue {
  return {
    code,
    severity,
    message,
  };
}

function hasIntersection(a: string[], b: string[]): boolean {
  const bSet = new Set(b);
  return a.some((value) => bSet.has(value));
}

function duplicateIntersection(a: string[], b: string[]): string[] {
  const bSet = new Set(b);
  return Array.from(new Set(a.filter((value) => bSet.has(value))));
}

function isBedsideGroup(group: ScheduleHomeGroup): boolean {
  return group === "CC_SHIFTS" || group === "GC_SHIFTS";
}

export function validateSchedulingProfile(
  profile: EmployeeSchedulingProfile,
  employee?: EmployeeMasterSnapshot | null,
): ProfileValidationResult {
  const issues: ProfileValidationIssue[] = [];

  if (!profile.employeeId) {
    issues.push(issue("missing_employee_id", "error", "Scheduling profile is missing employeeId."));
  }

  if (employee && employee.employeeId && profile.employeeId && employee.employeeId !== profile.employeeId) {
    issues.push(issue("employee_id_mismatch", "error", "Scheduling profile employeeId does not match Staff Directory employeeId."));
  }

  if (!profile.createdFrom) {
    issues.push(issue("missing_created_from", "error", "Scheduling profile is missing createdFrom."));
  }

  if (profile.homeGroup === "UNASSIGNED") {
    issues.push(issue("home_group_unassigned", "warning", "Home Group is unassigned and requires review."));
  }

  if (!profile.homeScheduleArea || profile.homeScheduleArea === "Needs Review") issues.push(issue("home_area_needs_review", "warning", "Home Schedule Area requires confirmation."));
  if (!profile.schedulingCategory || profile.schedulingCategory === "Needs Review") issues.push(issue("scheduling_category_needs_review", "warning", "Scheduling Category requires confirmation."));
  if (!profile.crossCoverageEligible || profile.crossCoverageEligible === "Needs Review") issues.push(issue("cross_coverage_needs_review", "warning", "Cross Coverage eligibility requires confirmation."));
  const firstWorkingDate = profile.firstWorkingDateOverride || employee?.respiratoryHiringDate;
  if (employee?.lastWorkingDate && firstWorkingDate && employee.lastWorkingDate < firstWorkingDate) issues.push(issue("invalid_employment_dates", "error", "Last Working Date is before First Working Date."));
  const participation = profile.periodParticipation;
  if (participation?.status === "Excluded") {
    if (!participation.reason) issues.push(issue("period_exclusion_reason_required", "error", "Excluded participation requires a structured reason."));
    if (participation.reason === "Other" && !String(participation.note || "").trim()) issues.push(issue("period_exclusion_note_required", "error", "Other exclusion requires a note."));
    if (participation.startDate && participation.endDate && participation.endDate < participation.startDate) issues.push(issue("invalid_period_exclusion_dates", "error", "Period exclusion end date is before its start date."));
  }

  if (profile.reviewStatus === "needs_review") {
    issues.push(issue("needs_review", "warning", "Profile review status is needs_review."));
  }

  if (employee?.religionGroup === "Unknown") {
    issues.push(issue("unknown_religion", "warning", "Religion is Unknown; Ramadan rules may require manual review."));
  }

  if (profile.canWorkGroupsSuggested.length === 0 && profile.homeGroup !== "ADMIN") {
    issues.push(issue("no_suggested_work_groups", "warning", "No suggested work groups were mapped from Working Areas."));
  }

  if (profile.homeGroup === "ADMIN" && (profile.deployment.canBedside || profile.deployment.canCrossCover)) {
    issues.push(issue("admin_has_bedside_enabled", "warning", "ADMIN profile has bedside or cross-cover enabled."));
  }

  if (
    profile.deployment.canBedside &&
    profile.homeGroup !== "UNASSIGNED" &&
    profile.homeGroup !== "ADMIN" &&
    !profile.deployment.targetBedsideGroups.some(isBedsideGroup)
  ) {
    issues.push(issue("bedside_without_target_groups", "warning", "Bedside-enabled profile has no CC/GC target bedside groups."));
  }

  if (profile.eligibility.mode === "only" && (!profile.eligibility.includedOnlyCodes || profile.eligibility.includedOnlyCodes.length === 0)) {
    issues.push(issue("included_only_empty", "error", "Eligibility mode is only, but includedOnlyCodes is empty."));
  }

  if (
    profile.eligibility.includedOnlyCodes &&
    hasIntersection(profile.eligibility.includedOnlyCodes, profile.eligibility.excludedCodes)
  ) {
    const duplicates = duplicateIntersection(profile.eligibility.includedOnlyCodes, profile.eligibility.excludedCodes).join(", ");
    issues.push(issue("excluded_and_included_same_code", "error", `Code cannot be both included-only and excluded: ${duplicates}.`));
  }

  if (hasIntersection(profile.eligibility.preferredCodes, profile.eligibility.excludedCodes)) {
    const duplicates = duplicateIntersection(profile.eligibility.preferredCodes, profile.eligibility.excludedCodes).join(", ");
    issues.push(issue("excluded_and_preferred_same_code", "warning", `Code is both preferred and excluded: ${duplicates}.`));
  }

  if (!Number.isFinite(profile.deployment.crossCoverPriority) || profile.deployment.crossCoverPriority < 0) {
    issues.push(issue("invalid_cross_cover_priority", "error", "crossCoverPriority must be zero or greater."));
  }

  if (profile.shiftPattern.maxConsecutiveShifts < 1) {
    issues.push(issue("invalid_max_consecutive_shifts", "error", "maxConsecutiveShifts must be at least 1."));
  }

  if (profile.shiftPattern.minRestDaysAfterBlock < 0) {
    issues.push(issue("invalid_rest_days", "error", "minRestDaysAfterBlock must be zero or greater."));
  }

  if (
    profile.quota.targetHoursOverride !== null &&
    profile.quota.targetHoursOverride !== undefined &&
    profile.quota.targetHoursOverride < 0
  ) {
    issues.push(issue("invalid_target_override", "error", "targetHoursOverride must be zero or greater."));
  }

  if (
    profile.quota.targetShiftsOverride !== null &&
    profile.quota.targetShiftsOverride !== undefined &&
    profile.quota.targetShiftsOverride < 0
  ) {
    issues.push(issue("invalid_target_override", "error", "targetShiftsOverride must be zero or greater."));
  }

  const errors = issues.filter((item) => item.severity === "error");
  const warnings = issues.filter((item) => item.severity === "warning");
  const info = issues.filter((item) => item.severity === "info");

  return {
    isValid: errors.length === 0,
    errors,
    warnings,
    info,
    issues,
  };
}

export function validateSchedulingProfiles(
  profiles: EmployeeSchedulingProfile[],
  employeesById: Record<string, EmployeeMasterSnapshot | undefined> = {},
): ProfileValidationResult[] {
  return profiles.map((profile) => validateSchedulingProfile(profile, employeesById[profile.employeeId]));
}

export function getProfilesWithValidationErrors(
  profiles: EmployeeSchedulingProfile[],
  employeesById: Record<string, EmployeeMasterSnapshot | undefined> = {},
): EmployeeSchedulingProfile[] {
  return profiles.filter((profile) => !validateSchedulingProfile(profile, employeesById[profile.employeeId]).isValid);
}

export function getProfilesReadyForSave(
  profiles: EmployeeSchedulingProfile[],
  employeesById: Record<string, EmployeeMasterSnapshot | undefined> = {},
): EmployeeSchedulingProfile[] {
  return profiles.filter((profile) => validateSchedulingProfile(profile, employeesById[profile.employeeId]).isValid);
}
