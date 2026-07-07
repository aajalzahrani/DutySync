import type {
  EmployeeMasterSnapshot,
  EmployeeSchedulingProfile,
  ReviewStatus,
  ScheduleHomeGroup,
} from "./types";
import {
  createInitialSchedulingProfileFromStaffDirectory,
  normalizeEmployeeIdForSearch,
  type StaffDirectoryRow,
} from "./staffDirectoryMapper";

export type ProfileReviewIssue =
  | "missing_employee_id"
  | "missing_existing_profile"
  | "home_group_requires_review"
  | "unknown_religion"
  | "no_suggested_work_groups"
  | "unassigned_home_group"
  | "auto_mapped_admin"
  | "confirmed_profile"
  | "staff_directory_changed";

export interface ProfileReviewItem {
  employeeId: string;
  employeeIdNormalized?: string;
  displayName?: string;

  employee: EmployeeMasterSnapshot;
  profile: EmployeeSchedulingProfile;

  reviewStatus: ReviewStatus;
  homeGroup: EmployeeSchedulingProfile["homeGroup"];
  canWorkGroupsSuggested: ScheduleHomeGroup[];

  issues: ProfileReviewIssue[];
  mapperWarnings: string[];

  hasExistingProfile: boolean;
}

export interface ProfileReviewSummary {
  totalRows: number;
  totalProfiles: number;
  needsReview: number;
  confirmed: number;
  autoMapped: number;
  unassignedHomeGroup: number;
  unknownReligion: number;
  missingEmployeeId: number;
  noSuggestedWorkGroups: number;
  adminAutoMapped: number;
}

export interface ProfileReviewResult {
  items: ProfileReviewItem[];
  summary: ProfileReviewSummary;
}

export type ExistingProfilesByEmployeeId = Record<string, EmployeeSchedulingProfile | undefined>;

function normalizeWarningToIssue(warning: string): ProfileReviewIssue | null {
  if (warning === "missing_employee_id") {
    return "missing_employee_id";
  }

  if (warning === "home_group_requires_review") {
    return "home_group_requires_review";
  }

  if (warning === "unknown_religion") {
    return "unknown_religion";
  }

  if (warning === "no_suggested_work_groups") {
    return "no_suggested_work_groups";
  }

  return null;
}

export function findExistingSchedulingProfile(
  row: StaffDirectoryRow,
  existingProfiles: ExistingProfilesByEmployeeId = {},
): EmployeeSchedulingProfile | undefined {
  const rawEmployeeId = row["Employee ID"];
  const employeeId = rawEmployeeId === null || rawEmployeeId === undefined ? "" : String(rawEmployeeId).trim();
  const employeeIdNormalized = normalizeEmployeeIdForSearch(employeeId);

  return existingProfiles[employeeId] ?? existingProfiles[employeeIdNormalized];
}

export function buildSchedulingProfileReviewItem(
  row: StaffDirectoryRow,
  existingProfiles: ExistingProfilesByEmployeeId = {},
): ProfileReviewItem {
  const existingProfile = findExistingSchedulingProfile(row, existingProfiles);
  const result = createInitialSchedulingProfileFromStaffDirectory(row, existingProfile);

  const issues = result.warnings
    .map(normalizeWarningToIssue)
    .filter((issue): issue is ProfileReviewIssue => Boolean(issue));

  if (!existingProfile) {
    issues.push("missing_existing_profile");
  }

  if (result.profile.homeGroup === "UNASSIGNED") {
    issues.push("unassigned_home_group");
  }

  if (result.profile.reviewStatus === "confirmed") {
    issues.push("confirmed_profile");
  }

  if (result.profile.reviewStatus === "auto_mapped" && result.profile.homeGroup === "ADMIN") {
    issues.push("auto_mapped_admin");
  }

  return {
    employeeId: result.employee.employeeId,
    employeeIdNormalized: result.employee.employeeIdNormalized,
    displayName: result.employee.displayName,

    employee: result.employee,
    profile: result.profile,

    reviewStatus: result.profile.reviewStatus,
    homeGroup: result.profile.homeGroup,
    canWorkGroupsSuggested: result.profile.canWorkGroupsSuggested,

    issues: Array.from(new Set(issues)),
    mapperWarnings: result.warnings,

    hasExistingProfile: Boolean(existingProfile),
  };
}

export function buildSchedulingProfileReview(
  rows: StaffDirectoryRow[],
  existingProfiles: ExistingProfilesByEmployeeId = {},
): ProfileReviewResult {
  const items = rows.map((row) => buildSchedulingProfileReviewItem(row, existingProfiles));

  const summary: ProfileReviewSummary = {
    totalRows: rows.length,
    totalProfiles: items.length,
    needsReview: items.filter((item) => item.reviewStatus === "needs_review").length,
    confirmed: items.filter((item) => item.reviewStatus === "confirmed").length,
    autoMapped: items.filter((item) => item.reviewStatus === "auto_mapped").length,
    unassignedHomeGroup: items.filter((item) => item.homeGroup === "UNASSIGNED").length,
    unknownReligion: items.filter((item) => item.employee.religionGroup === "Unknown").length,
    missingEmployeeId: items.filter((item) => !item.employeeId).length,
    noSuggestedWorkGroups: items.filter((item) => item.issues.includes("no_suggested_work_groups")).length,
    adminAutoMapped: items.filter((item) => item.issues.includes("auto_mapped_admin")).length,
  };

  return {
    items,
    summary,
  };
}

export function getProfilesReadyForFirstReview(result: ProfileReviewResult): EmployeeSchedulingProfile[] {
  return result.items.map((item) => item.profile);
}

export function getReviewItemsNeedingAction(result: ProfileReviewResult): ProfileReviewItem[] {
  return result.items.filter((item) => item.reviewStatus !== "confirmed" || item.homeGroup === "UNASSIGNED");
}
