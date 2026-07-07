import type {
  EmployeeSchedulingProfile,
  ReviewStatus,
  ScheduleHomeGroup,
  SchedulingHomeGroupValue,
  ShiftName,
} from "./types";
import {
  validateSchedulingProfile,
  type ProfileValidationResult,
} from "./profileValidation";

export interface ProfileActionContext {
  actorEmployeeId?: string | null;
  actorEmail?: string | null;
  nowIso: string;
  reason?: string | null;
}

export interface ProfileActionResult {
  profile: EmployeeSchedulingProfile;
  validation: ProfileValidationResult;
}

export interface ProfileAuditEntry {
  employeeId: string;
  action:
    | "set_home_group"
    | "set_review_status"
    | "confirm_profile"
    | "set_eligibility"
    | "set_deployment"
    | "set_shift_pattern"
    | "set_quota"
    | "reset_to_review";
  actorEmployeeId?: string | null;
  actorEmail?: string | null;
  reason?: string | null;
  at: string;
}

export interface EligibilityPatch {
  mode?: EmployeeSchedulingProfile["eligibility"]["mode"];
  excludedCodes?: string[];
  includedOnlyCodes?: string[] | null;
  excludedGroups?: ScheduleHomeGroup[];
  excludedShifts?: ShiftName[];
  preferredCodes?: string[];
  avoidCodes?: string[];
}

export interface DeploymentPatch {
  internalRequirementFirst?: boolean;
  canDeployRemainingToBedside?: boolean;
  canBedside?: boolean;
  canCrossCover?: boolean;
  targetBedsideGroups?: ScheduleHomeGroup[];
  crossCoverPriority?: number;
}

export interface ShiftPatternPatch {
  useGroupDefault?: boolean;
  preferredConsecutiveShifts?: number[];
  maxConsecutiveShifts?: number;
  minRestDaysAfterBlock?: number;
  avoidSingleShiftBlocks?: boolean;
  weekendFairness?: boolean;
}

export interface QuotaPatch {
  targetMode?: EmployeeSchedulingProfile["quota"]["targetMode"];
  targetHoursOverride?: number | null;
  targetShiftsOverride?: number | null;
}

function unique<T>(values: T[]): T[] {
  return Array.from(new Set(values));
}

function sortCodes(values: string[]): string[] {
  return unique(values.map((value) => value.trim()).filter(Boolean)).sort();
}

function validateResult(profile: EmployeeSchedulingProfile): ProfileActionResult {
  return {
    profile,
    validation: validateSchedulingProfile(profile),
  };
}

export function createProfileAuditEntry(
  profile: EmployeeSchedulingProfile,
  action: ProfileAuditEntry["action"],
  context: ProfileActionContext,
): ProfileAuditEntry {
  return {
    employeeId: profile.employeeId,
    action,
    actorEmployeeId: context.actorEmployeeId ?? null,
    actorEmail: context.actorEmail ?? null,
    reason: context.reason ?? null,
    at: context.nowIso,
  };
}

export function setProfileHomeGroup(
  profile: EmployeeSchedulingProfile,
  homeGroup: SchedulingHomeGroupValue,
): ProfileActionResult {
  const homeGroupChanged = profile.homeGroup !== homeGroup;

  const next: EmployeeSchedulingProfile = {
    ...profile,
    homeGroup,
    reviewStatus: homeGroup === "UNASSIGNED" || homeGroupChanged ? "needs_review" : profile.reviewStatus,
  };

  return validateResult(next);
}

export function setProfileReviewStatus(
  profile: EmployeeSchedulingProfile,
  reviewStatus: ReviewStatus,
): ProfileActionResult {
  return validateResult({
    ...profile,
    reviewStatus,
  });
}

export function confirmSchedulingProfile(profile: EmployeeSchedulingProfile): ProfileActionResult {
  const next: EmployeeSchedulingProfile = {
    ...profile,
    reviewStatus: profile.homeGroup === "UNASSIGNED" ? "needs_review" : "confirmed",
  };

  return validateResult(next);
}

export function resetSchedulingProfileToReview(profile: EmployeeSchedulingProfile): ProfileActionResult {
  return validateResult({
    ...profile,
    reviewStatus: "needs_review",
  });
}

export function patchProfileEligibility(
  profile: EmployeeSchedulingProfile,
  patch: EligibilityPatch,
): ProfileActionResult {
  const nextEligibility: EmployeeSchedulingProfile["eligibility"] = {
    ...profile.eligibility,
    ...patch,
    excludedCodes: patch.excludedCodes ? sortCodes(patch.excludedCodes) : profile.eligibility.excludedCodes,
    includedOnlyCodes: patch.includedOnlyCodes === undefined ? profile.eligibility.includedOnlyCodes : patch.includedOnlyCodes ? sortCodes(patch.includedOnlyCodes) : null,
    excludedGroups: patch.excludedGroups ? unique(patch.excludedGroups) : profile.eligibility.excludedGroups,
    excludedShifts: patch.excludedShifts ? unique(patch.excludedShifts) : profile.eligibility.excludedShifts,
    preferredCodes: patch.preferredCodes ? sortCodes(patch.preferredCodes) : profile.eligibility.preferredCodes,
    avoidCodes: patch.avoidCodes ? sortCodes(patch.avoidCodes) : profile.eligibility.avoidCodes,
  };

  return validateResult({
    ...profile,
    eligibility: nextEligibility,
    reviewStatus: profile.reviewStatus === "confirmed" ? "needs_review" : profile.reviewStatus,
  });
}

export function patchProfileDeployment(
  profile: EmployeeSchedulingProfile,
  patch: DeploymentPatch,
): ProfileActionResult {
  const nextDeployment: EmployeeSchedulingProfile["deployment"] = {
    ...profile.deployment,
    ...patch,
    targetBedsideGroups: patch.targetBedsideGroups ? unique(patch.targetBedsideGroups) : profile.deployment.targetBedsideGroups,
  };

  if (profile.homeGroup === "ADMIN") {
    nextDeployment.canBedside = false;
    nextDeployment.canCrossCover = false;
    nextDeployment.canDeployRemainingToBedside = false;
    nextDeployment.targetBedsideGroups = [];
    nextDeployment.crossCoverPriority = Math.max(nextDeployment.crossCoverPriority, 999);
  }

  return validateResult({
    ...profile,
    deployment: nextDeployment,
    reviewStatus: profile.reviewStatus === "confirmed" ? "needs_review" : profile.reviewStatus,
  });
}

export function patchProfileShiftPattern(
  profile: EmployeeSchedulingProfile,
  patch: ShiftPatternPatch,
): ProfileActionResult {
  return validateResult({
    ...profile,
    shiftPattern: {
      ...profile.shiftPattern,
      ...patch,
      preferredConsecutiveShifts: patch.preferredConsecutiveShifts
        ? unique(patch.preferredConsecutiveShifts).sort((a, b) => a - b)
        : profile.shiftPattern.preferredConsecutiveShifts,
    },
    reviewStatus: profile.reviewStatus === "confirmed" ? "needs_review" : profile.reviewStatus,
  });
}

export function patchProfileQuota(
  profile: EmployeeSchedulingProfile,
  patch: QuotaPatch,
): ProfileActionResult {
  return validateResult({
    ...profile,
    quota: {
      ...profile.quota,
      ...patch,
    },
    reviewStatus: profile.reviewStatus === "confirmed" ? "needs_review" : profile.reviewStatus,
  });
}

export function bulkSetProfilesToNeedsReview(
  profiles: EmployeeSchedulingProfile[],
): EmployeeSchedulingProfile[] {
  return profiles.map((profile) => ({
    ...profile,
    reviewStatus: "needs_review",
  }));
}

export function bulkConfirmValidProfiles(
  profiles: EmployeeSchedulingProfile[],
): {
  confirmed: EmployeeSchedulingProfile[];
  rejected: ProfileActionResult[];
} {
  const confirmed: EmployeeSchedulingProfile[] = [];
  const rejected: ProfileActionResult[] = [];

  profiles.forEach((profile) => {
    const result = confirmSchedulingProfile(profile);

    if (result.validation.isValid && result.profile.reviewStatus === "confirmed") {
      confirmed.push(result.profile);
    } else {
      rejected.push(result);
    }
  });

  return {
    confirmed,
    rejected,
  };
}

