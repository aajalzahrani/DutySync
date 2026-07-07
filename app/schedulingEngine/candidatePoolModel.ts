import type { EmployeeSchedulingPreferences } from "./schedulingPreferences";
import type { SchedulingRuleShiftName } from "./schedulingRules";

export type CandidatePoolStatus =
  | "candidate"
  | "needs_owner_review"
  | "blocked";

export interface SchedulingCandidateProfile {
  employeeId: string;
  employeeIdNormalized?: string;
  reviewStatus: EmployeeSchedulingPreferences["reviewStatus"];
  religionGroup: EmployeeSchedulingPreferences["ramadanPreference"]["religionGroup"];
  requiresRamadanReview: boolean;
  preferredShifts: SchedulingRuleShiftName[];
  avoidedShifts: SchedulingRuleShiftName[];
  requiredShifts: SchedulingRuleShiftName[];
  maxConsecutiveShifts?: number;
  minRestDaysAfterBlock?: number;
  maxWeekendsPerPeriod?: number;
  status: CandidatePoolStatus;
  reasons: string[];
}

function toShiftNameArray(
  preferences: EmployeeSchedulingPreferences,
  strength: "required" | "preferred" | "avoid",
): SchedulingRuleShiftName[] {
  return preferences.shiftPreferences
    .filter((item) => item.strength === strength)
    .map((item) => item.shiftName);
}

export function buildSchedulingCandidateProfile(
  preferences: EmployeeSchedulingPreferences,
): SchedulingCandidateProfile {
  const reasons: string[] = [];
  let status: CandidatePoolStatus = "candidate";

  if (preferences.reviewStatus !== "approved") {
    status = "needs_owner_review";
    reasons.push("Preference profile is not owner-approved.");
  }

  if (preferences.ramadanPreference.requiresRamadanReview) {
    status = "needs_owner_review";
    reasons.push("Ramadan-sensitive profile requires owner review.");
  }

  if (!preferences.employeeId) {
    status = "blocked";
    reasons.push("Missing employee ID.");
  }

  if (!reasons.length) {
    reasons.push("Candidate profile has no local-only review warnings.");
  }

  return {
    employeeId: preferences.employeeId,
    employeeIdNormalized: preferences.employeeIdNormalized,
    reviewStatus: preferences.reviewStatus,
    religionGroup: preferences.ramadanPreference.religionGroup,
    requiresRamadanReview: preferences.ramadanPreference.requiresRamadanReview,
    preferredShifts: toShiftNameArray(preferences, "preferred"),
    avoidedShifts: toShiftNameArray(preferences, "avoid"),
    requiredShifts: toShiftNameArray(preferences, "required"),
    maxConsecutiveShifts: preferences.workloadPreference.maxConsecutiveShifts,
    minRestDaysAfterBlock: preferences.workloadPreference.minRestDaysAfterBlock,
    maxWeekendsPerPeriod: preferences.weekendPreference.maxWeekendsPerPeriod,
    status,
    reasons,
  };
}

export function buildSchedulingCandidatePool(
  preferences: EmployeeSchedulingPreferences[],
): SchedulingCandidateProfile[] {
  return preferences.map(buildSchedulingCandidateProfile);
}

export function summarizeSchedulingCandidatePool(candidates: SchedulingCandidateProfile[]): {
  total: number;
  candidate: number;
  needsOwnerReview: number;
  blocked: number;
} {
  return {
    total: candidates.length,
    candidate: candidates.filter((item) => item.status === "candidate").length,
    needsOwnerReview: candidates.filter((item) => item.status === "needs_owner_review").length,
    blocked: candidates.filter((item) => item.status === "blocked").length,
  };
}
