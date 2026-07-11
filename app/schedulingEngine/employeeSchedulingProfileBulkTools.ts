import {
  createInitialSchedulingProfileFromStaffDirectory,
  suggestScheduleType,
  type StaffDirectoryRow,
} from "./staffDirectoryMapper";
import type {
  CrossCoverageEligibility,
  EmployeeSchedulingProfile,
  HomeScheduleArea,
  ReligionGroup,
  SchedulingCategory,
  SchedulingHomeGroupValue,
} from "./types";

export type SchedulingProfileIssueKey =
  | "missing_home_group"
  | "missing_schedule_type"
  | "missing_scheduling_category"
  | "cross_coverage_needs_review"
  | "unknown_religion"
  | "needs_review"
  | "inactive";

export interface SchedulingProfileBulkSummary {
  totalProfiles: number;
  ready: number;
  needsReview: number;
  missingHomeGroup: number;
  missingScheduleType: number;
  missingSchedulingCategory: number;
  crossCoverageNeedsReview: number;
  unknownReligion: number;
  inactive: number;
}

export function normalizeSchedulingProfileReligion(value: unknown): ReligionGroup {
  const raw = String(value ?? "").trim().toLowerCase();
  if (raw === "muslim" || raw === "islam" || raw === "islamic") return "Muslim";
  if (raw === "non-muslim" || raw === "non muslim" || raw === "nonmuslim") return "Non-Muslim";
  return "Unknown";
}

export function schedulingProfileReligionGroup(profile: EmployeeSchedulingProfile): ReligionGroup {
  const canonical = normalizeSchedulingProfileReligion(profile.religionGroup);
  if (canonical !== "Unknown") return canonical;
  return normalizeSchedulingProfileReligion(profile.religion);
}

export function schedulingProfileDisplayReligion(profile: EmployeeSchedulingProfile): ReligionGroup {
  return schedulingProfileReligionGroup(profile);
}

export function withNormalizedSchedulingProfileReligion(
  profile: EmployeeSchedulingProfile,
): EmployeeSchedulingProfile {
  const religionGroup = schedulingProfileReligionGroup(profile);
  return {
    ...profile,
    religionGroup,
    religion: religionGroup,
  };
}

export function getSchedulingProfileIssues(profile: EmployeeSchedulingProfile): SchedulingProfileIssueKey[] {
  const issues: SchedulingProfileIssueKey[] = [];

  if (profile.homeGroup === "UNASSIGNED") {
    issues.push("missing_home_group");
  }

  if (!profile.scheduleType) {
    issues.push("missing_schedule_type");
  }

  if (schedulingProfileCategory(profile) === "Needs Review") issues.push("missing_scheduling_category");
  if (schedulingProfileCrossCoverage(profile) === "Needs Review") issues.push("cross_coverage_needs_review");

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
      if (issues.includes("missing_schedule_type")) summary.missingScheduleType += 1;
      if (issues.includes("missing_scheduling_category")) summary.missingSchedulingCategory += 1;
      if (issues.includes("cross_coverage_needs_review")) summary.crossCoverageNeedsReview += 1;
      if (schedulingProfileReligionGroup(profile) === "Unknown") summary.unknownReligion += 1;
      return summary;
    },
    {
      totalProfiles: 0,
      ready: 0,
      needsReview: 0,
      missingHomeGroup: 0,
      missingScheduleType: 0,
      missingSchedulingCategory: 0,
      crossCoverageNeedsReview: 0,
      unknownReligion: 0,
      inactive: 0,
    },
  );
}

export function mergeStaffDirectorySchedulingProfile(
  row: StaffDirectoryRow,
  existingProfile?: EmployeeSchedulingProfile | null,
): EmployeeSchedulingProfile {
  const mapped = withNormalizedSchedulingProfileReligion(createInitialSchedulingProfileFromStaffDirectory(row, existingProfile ?? null).profile);
  if (!existingProfile) {
    return mapped;
  }

  const existingReligion = schedulingProfileReligionGroup(existingProfile);
  const mappedReligion = schedulingProfileReligionGroup(mapped);
  const religionGroup = existingReligion !== "Unknown" ? existingReligion : mappedReligion;

  return {
    ...existingProfile,
    employeeId: existingProfile.employeeId || mapped.employeeId,
    employeeIdNormalized: existingProfile.employeeIdNormalized || mapped.employeeIdNormalized,
    canWorkGroupsSuggested: mapped.canWorkGroupsSuggested,
    homeScheduleArea: existingProfile.homeScheduleArea || mapped.homeScheduleArea,
    schedulingCategory: existingProfile.schedulingCategory || mapped.schedulingCategory,
    crossCoverageEligible: existingProfile.crossCoverageEligible || mapped.crossCoverageEligible,
    firstWorkingDateOverride: existingProfile.firstWorkingDateOverride || null,
    religionGroup,
    religion: religionGroup,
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

  return withNormalizedSchedulingProfileReligion({
    ...profile,
    homeGroup: nextHomeGroup,
    scheduleType: nextScheduleType,
    deployment: {
      ...profile.deployment,
      canBedside,
      canCrossCover: canBedside && profile.crossCoverageEligible === "Yes",
      targetBedsideGroups,
      crossCoverPriority: nextHomeGroup === "ADMIN" ? 999 : profile.deployment.crossCoverPriority,
    },
    reviewStatus: profile.reviewStatus === "confirmed" ? "confirmed" : "needs_review",
  });
}

export function setSchedulingProfileReligion(
  profile: EmployeeSchedulingProfile,
  religion: ReligionGroup,
): EmployeeSchedulingProfile {
  return {
    ...profile,
    religionGroup: normalizeSchedulingProfileReligion(religion),
    religion,
    reviewStatus: profile.reviewStatus === "confirmed" ? "confirmed" : "needs_review",
  };
}

export function setSchedulingProfileHomeGroup(
  profile: EmployeeSchedulingProfile,
  homeGroup: SchedulingHomeGroupValue,
): EmployeeSchedulingProfile {
  const canBedside = homeGroup !== "ADMIN" && homeGroup !== "UNASSIGNED";

  return withNormalizedSchedulingProfileReligion({
    ...profile,
    homeGroup,
    homeScheduleArea: homeGroup === "CC_SHIFTS" ? "CC" : homeGroup === "GC_SHIFTS" ? "GC" : homeGroup === "UNASSIGNED" ? "Needs Review" : "None",
    scheduleType: suggestScheduleType(homeGroup, profile.role),
    deployment: {
      ...profile.deployment,
      canBedside,
      canCrossCover: canBedside && profile.crossCoverageEligible === "Yes",
      targetBedsideGroups: canBedside
        ? profile.canWorkGroupsSuggested.filter((group) => group === "CC_SHIFTS" || group === "GC_SHIFTS")
        : [],
      crossCoverPriority: homeGroup === "ADMIN" ? 999 : Math.min(profile.deployment.crossCoverPriority, 10),
    },
    reviewStatus: profile.reviewStatus === "confirmed" ? "confirmed" : "needs_review",
  });
}

export function schedulingProfileHomeArea(profile: EmployeeSchedulingProfile): HomeScheduleArea {
  if (profile.homeScheduleArea) return profile.homeScheduleArea;
  if (profile.reviewStatus !== "confirmed") return "Needs Review";
  if (profile.homeGroup === "CC_SHIFTS") return "CC";
  if (profile.homeGroup === "GC_SHIFTS") return "GC";
  if (profile.homeGroup === "UNASSIGNED") return "Needs Review";
  return "None";
}

export function schedulingProfileCategory(profile: EmployeeSchedulingProfile): SchedulingCategory {
  if (profile.schedulingCategory) return profile.schedulingCategory;
  if (profile.reviewStatus !== "confirmed") return "Needs Review";
  if (profile.scheduleType === "12H" && profile.role === "Staff") return "12-Hour Shift Staff";
  if (profile.scheduleType === "9H") return "9-Hour Staff";
  if (["Supervisor", "SectionHead", "Educator", "Quality", "Assistant", "Ambulatory", "Admin", "AdminSupport", "Operation"].includes(profile.role)) return "Special Role";
  return "Needs Review";
}

export function schedulingProfileCrossCoverage(profile: EmployeeSchedulingProfile): CrossCoverageEligibility {
  return profile.crossCoverageEligible || "Needs Review";
}

export function setSchedulingProfileCategory(profile: EmployeeSchedulingProfile, category: SchedulingCategory): EmployeeSchedulingProfile {
  return { ...profile, schedulingCategory: category, scheduleType: category === "12-Hour Shift Staff" ? "12H" : category === "9-Hour Staff" ? "9H" : profile.scheduleType, reviewStatus: "needs_review" };
}

export function setSchedulingProfileCrossCoverage(profile: EmployeeSchedulingProfile, eligibility: CrossCoverageEligibility): EmployeeSchedulingProfile {
  return { ...profile, crossCoverageEligible: eligibility, deployment: { ...profile.deployment, canCrossCover: eligibility === "Yes" }, reviewStatus: "needs_review" };
}

export function markSchedulingProfileReady(profile: EmployeeSchedulingProfile): EmployeeSchedulingProfile {
  const normalized = withNormalizedSchedulingProfileReligion(profile);
  if (!isSchedulingProfileReady({ ...normalized, reviewStatus: "confirmed" })) {
    return profile;
  }

  return {
    ...normalized,
    reviewStatus: "confirmed",
  };
}
