import {
  createInitialSchedulingProfileFromStaffDirectory,
  suggestScheduleType,
  type StaffDirectoryRow,
} from "./staffDirectoryMapper";
import type {
  CrossCoverageEligibility,
  EmployeeSchedulingProfile,
  EmployeeMasterSnapshot,
  HomeScheduleArea,
  ReligionGroup,
  SchedulingCategory,
  SchedulingHomeGroupValue,
  SchedulingPeriodParticipation,
} from "./types";

export type SchedulingProfileSuggestions = {
  homeScheduleArea: HomeScheduleArea | null;
  schedulingCategory: SchedulingCategory;
  crossCoverageEligible: CrossCoverageEligibility;
  reasons: string[];
};

export function suggestSchedulingProfileFromDirectory(employee: EmployeeMasterSnapshot): SchedulingProfileSuggestions {
  const department = String(employee.department || "").trim().toLowerCase();
  const roleText = [employee.position, employee.leadershipPosition, employee.hrPosition, employee.rmsPosition]
    .map((value) => String(value || "").toLowerCase()).join(" ");
  const groups = employee.canWorkGroupsSuggested || [];
  const reasons: string[] = [];
  let homeScheduleArea: HomeScheduleArea | null = null;
  let schedulingCategory: SchedulingCategory = "Needs Review";

  if (/lead|supervisor|section head|department head|director|chair|manager/.test(roleText)) {
    schedulingCategory = "Special Role";
    reasons.push("Leadership or supervisory position");
  } else if (department.includes("respiratory ambulatory care")) {
    schedulingCategory = "9-Hour Staff";
    reasons.push("Respiratory Ambulatory Care department");
  } else if (department.includes("respiratory critical care")) {
    homeScheduleArea = "CC";
    schedulingCategory = "12-Hour Shift Staff";
    reasons.push("Respiratory Critical Care department");
  } else if (department.includes("respiratory general care")) {
    homeScheduleArea = "GC";
    schedulingCategory = "12-Hour Shift Staff";
    reasons.push("Respiratory General Care department");
  } else {
    reasons.push("Directory fields require Owner or Operation review");
  }

  const bedsideGroups = groups.filter((group) => group === "CC_SHIFTS" || group === "GC_SHIFTS");
  const crossCoverageEligible: CrossCoverageEligibility = bedsideGroups.length > 1 ? "Yes" : "Needs Review";
  if (bedsideGroups.length > 1) reasons.push("Working Areas include both CC and GC");
  return { homeScheduleArea, schedulingCategory, crossCoverageEligible, reasons };
}

export type SchedulingProfileIssueKey =
  | "missing_home_group"
  | "missing_schedule_type"
  | "missing_scheduling_category"
  | "cross_coverage_needs_review"
  | "period_exclusion_reason_required"
  | "period_exclusion_note_required"
  | "invalid_period_exclusion_dates"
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
  periodExcluded: number;
  fullExclusionPlan: number;
}

export function normalizeSchedulingProfileReligion(value: unknown): ReligionGroup {
  const raw = String(value ?? "").trim().toLowerCase();
  if (raw === "muslim" || raw === "islam" || raw === "islamic") return "Muslim";
  if (raw === "non-muslim" || raw === "non muslim" || raw === "nonmuslim") return "Non-Muslim";
  return "Unknown";
}

export function schedulingProfileSourceReligionGroup(profile: EmployeeSchedulingProfile): ReligionGroup {
  if (profile.sourceReligionGroup !== undefined) return normalizeSchedulingProfileReligion(profile.sourceReligionGroup);
  const canonical = normalizeSchedulingProfileReligion(profile.religionGroup);
  if (canonical !== 'Unknown') return canonical;
  return normalizeSchedulingProfileReligion(profile.religion);
}

export function schedulingProfileReligionGroup(profile: EmployeeSchedulingProfile): ReligionGroup {
  const override = normalizeSchedulingProfileReligion(profile.religionOverride?.value);
  if (profile.religionOverride && override) return override;
  return schedulingProfileSourceReligionGroup(profile);
}

export function schedulingProfileDisplayReligion(profile: EmployeeSchedulingProfile): ReligionGroup {
  return schedulingProfileReligionGroup(profile);
}

export function withNormalizedSchedulingProfileReligion(
  profile: EmployeeSchedulingProfile,
): EmployeeSchedulingProfile {
  const sourceReligionGroup = schedulingProfileSourceReligionGroup(profile);
  const religionGroup = schedulingProfileReligionGroup({ ...profile, sourceReligionGroup });
  return {
    ...profile,
    sourceReligionGroup,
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
  if (profile.periodParticipation?.status === "Excluded") {
    if (!profile.periodParticipation.reason) issues.push("period_exclusion_reason_required");
    if (profile.periodParticipation.reason === "Other" && !String(profile.periodParticipation.note || "").trim()) issues.push("period_exclusion_note_required");
    if (profile.periodParticipation.startDate && profile.periodParticipation.endDate && profile.periodParticipation.endDate < profile.periodParticipation.startDate) issues.push("invalid_period_exclusion_dates");
  }

  if (profile.reviewStatus !== "confirmed") {
    issues.push("needs_review");
  }

  return issues;
}

export function isSchedulingProfileReady(profile: EmployeeSchedulingProfile): boolean {
  return getSchedulingProfileIssues(profile).every((issue) => issue === "cross_coverage_needs_review");
}

export function summarizeSchedulingProfiles(profiles: EmployeeSchedulingProfile[]): SchedulingProfileBulkSummary {
  return profiles.reduce<SchedulingProfileBulkSummary>(
    (summary, profile) => {
      const issues = getSchedulingProfileIssues(profile);
      summary.totalProfiles += 1;
      if (issues.every((issue) => issue === "cross_coverage_needs_review")) summary.ready += 1;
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
      periodExcluded: 0,
      fullExclusionPlan: 0,
    },
  );
}

export function mergeStaffDirectorySchedulingProfile(
  row: StaffDirectoryRow,
  existingProfile?: EmployeeSchedulingProfile | null,
): EmployeeSchedulingProfile {
  const mapped = withNormalizedSchedulingProfileReligion(createInitialSchedulingProfileFromStaffDirectory(row, null).profile);
  if (!existingProfile) {
    return mapped;
  }

  const mappedReligion = schedulingProfileSourceReligionGroup(mapped);
  const legacyReligion = schedulingProfileReligionGroup(existingProfile);
  const existingOverride = existingProfile.religionOverride || (
    !existingProfile.sourceReligionGroup && legacyReligion !== 'Unknown' && legacyReligion !== mappedReligion
      ? { value: legacyReligion, reason: 'Legacy profile value preserved during scheduling profile migration', updatedAt: null, updatedBy: null }
      : null
  );
  const religionGroup = existingOverride?.value || mappedReligion;

  return {
    ...existingProfile,
    employeeId: existingProfile.employeeId || mapped.employeeId,
    employeeIdNormalized: existingProfile.employeeIdNormalized || mapped.employeeIdNormalized,
    canWorkGroupsSuggested: mapped.canWorkGroupsSuggested,
    homeScheduleArea: existingProfile.homeScheduleArea || mapped.homeScheduleArea,
    schedulingCategory: existingProfile.schedulingCategory || mapped.schedulingCategory,
    crossCoverageEligible: existingProfile.crossCoverageEligible || mapped.crossCoverageEligible,
    firstWorkingDateOverride: existingProfile.firstWorkingDateOverride || null,
    periodParticipation: existingProfile.periodParticipation || mapped.periodParticipation,
    sourceReligionGroup: mappedReligion,
    religionOverride: existingOverride,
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
  reason = 'Scheduling religion override',
  actorId: string | null = null,
): EmployeeSchedulingProfile {
  const value = normalizeSchedulingProfileReligion(religion);
  return withNormalizedSchedulingProfileReligion({
    ...profile,
    religionOverride: {
      value,
      reason: String(reason || '').trim() || 'Scheduling religion override',
      updatedAt: new Date().toISOString(),
      updatedBy: actorId,
    },
    religionGroup: value,
    religion: value,
    reviewStatus: profile.reviewStatus === "confirmed" ? "confirmed" : "needs_review",
  });
}

export function clearSchedulingProfileReligionOverride(profile: EmployeeSchedulingProfile): EmployeeSchedulingProfile {
  const sourceReligionGroup = schedulingProfileSourceReligionGroup(profile);
  return withNormalizedSchedulingProfileReligion({
    ...profile,
    religionOverride: null,
    religionGroup: sourceReligionGroup,
    religion: sourceReligionGroup,
  });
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

export function setSchedulingProfilePeriodParticipation(profile: EmployeeSchedulingProfile, participation: SchedulingPeriodParticipation): EmployeeSchedulingProfile {
  return { ...profile, periodParticipation: { ...participation }, reviewStatus: "needs_review" };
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
