import type { ProfileReviewItem, ProfileReviewResult } from "./profileReview";
import { validateSchedulingProfile } from "./profileValidation";

export type EmployeeProfileQualityStatus = "ready" | "blocked" | "warning";

export type EmployeeProfileQualityMetricKey =
  | "totalProfiles"
  | "activeEmployees"
  | "confirmedProfiles"
  | "readyForDemand"
  | "needsReview"
  | "unassignedHomeGroup"
  | "unknownReligion"
  | "missingRole"
  | "missingScheduleType"
  | "validationErrors"
  | "validationWarnings";

export interface EmployeeProfileQualityMetric {
  key: EmployeeProfileQualityMetricKey;
  label: string;
  value: number;
  status: EmployeeProfileQualityStatus;
  description: string;
}

export interface EmployeeProfileQualityBlocker {
  employeeId: string;
  displayName: string;
  reason: string;
  severity: "error" | "warning";
}

export interface EmployeeProfileDataQualitySummary {
  totalProfiles: number;
  activeEmployees: number;
  inactiveEmployees: number;
  unknownStatusEmployees: number;

  confirmedProfiles: number;
  needsReview: number;
  autoMapped: number;

  readyForDemand: number;
  blockedForDemand: number;
  readinessPercent: number;

  unassignedHomeGroup: number;
  unknownReligion: number;
  missingRole: number;
  missingScheduleType: number;
  validationErrors: number;
  validationWarnings: number;

  canProceedToAvailability: boolean;
  canProceedToDemand: boolean;

  metrics: EmployeeProfileQualityMetric[];
  blockers: EmployeeProfileQualityBlocker[];
}

function isActive(item: ProfileReviewItem): boolean {
  return item.employee.status === "active";
}

function isInactive(item: ProfileReviewItem): boolean {
  return item.employee.status === "inactive";
}

function hasMissingRole(item: ProfileReviewItem): boolean {
  return !item.profile.role || item.profile.role === "Unknown";
}

function hasMissingScheduleType(item: ProfileReviewItem): boolean {
  return !item.profile.scheduleType;
}

function getDisplayName(item: ProfileReviewItem): string {
  return item.displayName || item.employee.displayName || item.employeeId || "Unknown employee";
}

function roundPercent(value: number): number {
  return Math.round(value * 100) / 100;
}

function metric(
  key: EmployeeProfileQualityMetricKey,
  label: string,
  value: number,
  status: EmployeeProfileQualityStatus,
  description: string,
): EmployeeProfileQualityMetric {
  return {
    key,
    label,
    value,
    status,
    description,
  };
}

function buildProfileBlockers(item: ProfileReviewItem): EmployeeProfileQualityBlocker[] {
  const validation = validateSchedulingProfile(item.profile, item.employee);
  const blockers: EmployeeProfileQualityBlocker[] = [];
  const employeeId = item.employeeId || item.profile.employeeId || "missing_employee_id";
  const displayName = getDisplayName(item);

  for (const error of validation.errors) {
    blockers.push({
      employeeId,
      displayName,
      reason: error.code,
      severity: "error",
    });
  }

  if (!isActive(item)) {
    blockers.push({
      employeeId,
      displayName,
      reason: "employee_not_active",
      severity: "warning",
    });
  }

  if (item.homeGroup === "UNASSIGNED") {
    blockers.push({
      employeeId,
      displayName,
      reason: "home_group_unassigned",
      severity: "warning",
    });
  }

  if (item.reviewStatus !== "confirmed") {
    blockers.push({
      employeeId,
      displayName,
      reason: "profile_not_confirmed",
      severity: "warning",
    });
  }

  if (hasMissingRole(item)) {
    blockers.push({
      employeeId,
      displayName,
      reason: "missing_role",
      severity: "warning",
    });
  }

  if (hasMissingScheduleType(item)) {
    blockers.push({
      employeeId,
      displayName,
      reason: "missing_schedule_type",
      severity: "warning",
    });
  }

  if (item.employee.religionGroup === "Unknown") {
    blockers.push({
      employeeId,
      displayName,
      reason: "unknown_religion_ramadan_review",
      severity: "warning",
    });
  }

  return blockers;
}

export function isEmployeeProfileReadyForDemand(item: ProfileReviewItem): boolean {
  const validation = validateSchedulingProfile(item.profile, item.employee);

  return (
    isActive(item) &&
    validation.errors.length === 0 &&
    item.reviewStatus === "confirmed" &&
    item.homeGroup !== "UNASSIGNED" &&
    !hasMissingRole(item) &&
    !hasMissingScheduleType(item)
  );
}

export function buildEmployeeProfileDataQualitySummary(
  result: ProfileReviewResult,
): EmployeeProfileDataQualitySummary {
  const activeItems = result.items.filter(isActive);
  const inactiveEmployees = result.items.filter(isInactive).length;
  const unknownStatusEmployees = result.items.filter((item) => item.employee.status === "unknown").length;

  const confirmedProfiles = result.items.filter((item) => item.reviewStatus === "confirmed").length;
  const needsReview = result.items.filter((item) => item.reviewStatus === "needs_review").length;
  const autoMapped = result.items.filter((item) => item.reviewStatus === "auto_mapped").length;

  const readyForDemand = result.items.filter(isEmployeeProfileReadyForDemand).length;
  const blockedForDemand = activeItems.length - readyForDemand;
  const readinessPercent = activeItems.length === 0 ? 0 : roundPercent((readyForDemand / activeItems.length) * 100);

  const unassignedHomeGroup = result.items.filter((item) => item.homeGroup === "UNASSIGNED").length;
  const unknownReligion = result.items.filter((item) => item.employee.religionGroup === "Unknown").length;
  const missingRole = result.items.filter(hasMissingRole).length;
  const missingScheduleType = result.items.filter(hasMissingScheduleType).length;

  const validations = result.items.map((item) => validateSchedulingProfile(item.profile, item.employee));
  const validationErrors = validations.reduce((sum, validation) => sum + validation.errors.length, 0);
  const validationWarnings = validations.reduce((sum, validation) => sum + validation.warnings.length, 0);

  const blockers = result.items.flatMap(buildProfileBlockers);
  const canProceedToAvailability = validationErrors === 0 && activeItems.length > 0;
  const canProceedToDemand = canProceedToAvailability && blockedForDemand === 0;

  const metrics: EmployeeProfileQualityMetric[] = [
    metric(
      "totalProfiles",
      "Total profiles",
      result.items.length,
      result.items.length > 0 ? "ready" : "blocked",
      "Total employee scheduling profiles included in the review set.",
    ),
    metric(
      "activeEmployees",
      "Active employees",
      activeItems.length,
      activeItems.length > 0 ? "ready" : "blocked",
      "Only active employees should move into scheduling demand planning.",
    ),
    metric(
      "confirmedProfiles",
      "Confirmed profiles",
      confirmedProfiles,
      confirmedProfiles === activeItems.length && activeItems.length > 0 ? "ready" : "warning",
      "Profiles confirmed by the owner and ready for downstream planning checks.",
    ),
    metric(
      "readyForDemand",
      "Ready for demand",
      readyForDemand,
      blockedForDemand === 0 && activeItems.length > 0 ? "ready" : "warning",
      "Active confirmed profiles with valid home group, role, schedule type, and no validation errors.",
    ),
    metric(
      "needsReview",
      "Needs review",
      needsReview,
      needsReview === 0 ? "ready" : "warning",
      "Profiles still marked as needs_review.",
    ),
    metric(
      "unassignedHomeGroup",
      "Unassigned Home Group",
      unassignedHomeGroup,
      unassignedHomeGroup === 0 ? "ready" : "warning",
      "Home Group is a scheduling decision and must not remain UNASSIGNED.",
    ),
    metric(
      "unknownReligion",
      "Unknown religion",
      unknownReligion,
      unknownReligion === 0 ? "ready" : "warning",
      "Unknown religion must remain visible because Ramadan rules require review.",
    ),
    metric(
      "missingRole",
      "Missing role",
      missingRole,
      missingRole === 0 ? "ready" : "warning",
      "Scheduling role is required before demand matching.",
    ),
    metric(
      "missingScheduleType",
      "Missing schedule type",
      missingScheduleType,
      missingScheduleType === 0 ? "ready" : "warning",
      "Schedule type is required before hours and code rules can be trusted.",
    ),
    metric(
      "validationErrors",
      "Validation errors",
      validationErrors,
      validationErrors === 0 ? "ready" : "blocked",
      "Validation errors block the next workflow step.",
    ),
    metric(
      "validationWarnings",
      "Validation warnings",
      validationWarnings,
      validationWarnings === 0 ? "ready" : "warning",
      "Warnings are allowed to surface, but they must be visible before moving forward.",
    ),
  ];

  return {
    totalProfiles: result.items.length,
    activeEmployees: activeItems.length,
    inactiveEmployees,
    unknownStatusEmployees,

    confirmedProfiles,
    needsReview,
    autoMapped,

    readyForDemand,
    blockedForDemand,
    readinessPercent,

    unassignedHomeGroup,
    unknownReligion,
    missingRole,
    missingScheduleType,
    validationErrors,
    validationWarnings,

    canProceedToAvailability,
    canProceedToDemand,

    metrics,
    blockers,
  };
}

export function getEmployeeProfileDataQualityBlockers(
  result: ProfileReviewResult,
): EmployeeProfileQualityBlocker[] {
  return buildEmployeeProfileDataQualitySummary(result).blockers;
}
