import {
  createInitialSchedulingProfileFromStaffDirectory,
  suggestScheduleType,
  type StaffDirectoryRow,
} from "./staffDirectoryMapper";
import type {
  EmployeeSchedulingProfile,
  ReligionGroup,
  SchedulingHomeGroupValue,
} from "./types";

export type SchedulingProfileIssueKey =
  | "missing_home_group"
  | "unknown_religion"
  | "needs_review"
  | "inactive";

export interface SchedulingProfileBulkSummary {
  totalProfiles: number;
  ready: number;
  needsReview: number;
  missingHomeGroup: number;
  unknownReligion: number;
  inactive: number;
}

export function getSchedulingProfileIssues(profile: EmployeeSchedulingProfile): SchedulingProfileIssueKey[] {
  const issues: SchedulingProfileIssueKey[] = [];

  if (profile.homeGroup === "UNASSIGNED") {
    issues.push("missing_home_group");
  }

  if ((profile.religion ?? "Unknown") === "Unknown") {
    issues.push("unknown_religion");
  }

  if (profile.reviewStatus !== "confirmed") {
    issues.push("needs_review");
  }

  return issues;
}

export function isSchedulingProfileReady(profile: EmployeeSchedulingProfile): boolean {
  return getSchedulingProfileIssues(profile).length === 0;
}

export function summarizeSchedulingProfiles(profiles: EmployeeSchedulingProfile[]): SchedulingProfileBulkSummary {
  return profiles.reduce<SchedulingProfileBulkSummary>(
    (summary, profile) => {
      const issues = getSchedulingProfileIssues(profile);
      summary.totalProfiles += 1;
      if (issues.length === 0) summary.ready += 1;
      if (issues.includes("needs_review")) summary.needsReview += 1;
      if (issues.includes("missing_home_group")) summary.missingHomeGroup += 1;
      if (issues.includes("unknown_religion")) summary.unknownReligion += 1;
      return summary;
    },
    {
      totalProfiles: 0,
      ready: 0,
      needsReview: 0,
      missingHomeGroup: 0,
      unknownReligion: 0,
      inactive: 0,
    },
  );
}

export function mergeStaffDirectorySchedulingProfile(
  row: StaffDirectoryRow,
  existingProfile?: EmployeeSchedulingProfile | null,
): EmployeeSchedulingProfile {
  const mapped = createInitialSchedulingProfileFromStaffDirectory(row, existingProfile ?? null).profile;
  if (!existingProfile) {
    return mapped;
  }

  return {
    ...existingProfile,
    employeeId: existingProfile.employeeId || mapped.employeeId,
    employeeIdNormalized: existingProfile.employeeIdNormalized || mapped.employeeIdNormalized,
    canWorkGroupsSuggested: mapped.canWorkGroupsSuggested,
    religion: existingProfile.religion && existingProfile.religion !== "Unknown" ? existingProfile.religion : mapped.religion,
    createdFrom: existingProfile.createdFrom || "staffDirectory",
  };
}

export function autoFillMissingSchedulingProfile(profile: EmployeeSchedulingProfile): EmployeeSchedulingProfile {
  const suggestedHomeGroup = profile.canWorkGroupsSuggested[0];
  const nextHomeGroup = profile.homeGroup === "UNASSIGNED" && suggestedHomeGroup ? suggestedHomeGroup : profile.homeGroup;
  const nextScheduleType = nextHomeGroup !== profile.homeGroup ? suggestScheduleType(nextHomeGroup, profile.role) : profile.scheduleType;
  const canBedside = nextHomeGroup !== "ADMIN" && nextHomeGroup !== "UNASSIGNED";
  const targetBedsideGroups = canBedside
    ? Array.from(new Set([
        ...profile.deployment.targetBedsideGroups,
        ...profile.canWorkGroupsSuggested.filter((group) => group === "CC_SHIFTS" || group === "GC_SHIFTS"),
      ]))
    : [];

  return {
    ...profile,
    homeGroup: nextHomeGroup,
    scheduleType: nextScheduleType,
    deployment: {
      ...profile.deployment,
      canBedside,
      canCrossCover: canBedside,
      targetBedsideGroups,
      crossCoverPriority: nextHomeGroup === "ADMIN" ? 999 : profile.deployment.crossCoverPriority,
    },
    reviewStatus: profile.reviewStatus === "confirmed" ? "confirmed" : "needs_review",
  };
}

export function setSchedulingProfileReligion(
  profile: EmployeeSchedulingProfile,
  religion: ReligionGroup,
): EmployeeSchedulingProfile {
  return {
    ...profile,
    religion,
    reviewStatus: profile.reviewStatus === "confirmed" ? "confirmed" : "needs_review",
  };
}

export function setSchedulingProfileHomeGroup(
  profile: EmployeeSchedulingProfile,
  homeGroup: SchedulingHomeGroupValue,
): EmployeeSchedulingProfile {
  const canBedside = homeGroup !== "ADMIN" && homeGroup !== "UNASSIGNED";

  return {
    ...profile,
    homeGroup,
    scheduleType: suggestScheduleType(homeGroup, profile.role),
    deployment: {
      ...profile.deployment,
      canBedside,
      canCrossCover: canBedside,
      targetBedsideGroups: canBedside
        ? profile.canWorkGroupsSuggested.filter((group) => group === "CC_SHIFTS" || group === "GC_SHIFTS")
        : [],
      crossCoverPriority: homeGroup === "ADMIN" ? 999 : Math.min(profile.deployment.crossCoverPriority, 10),
    },
    reviewStatus: profile.reviewStatus === "confirmed" ? "confirmed" : "needs_review",
  };
}

export function markSchedulingProfileReady(profile: EmployeeSchedulingProfile): EmployeeSchedulingProfile {
  if (!isSchedulingProfileReady({ ...profile, reviewStatus: "confirmed" })) {
    return profile;
  }

  return {
    ...profile,
    reviewStatus: "confirmed",
  };
}
