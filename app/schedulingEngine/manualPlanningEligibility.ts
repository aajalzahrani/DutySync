import type { EmployeeSchedulingPreferences } from "./schedulingPreferences";
import type { SchedulingRuleShiftName } from "./schedulingRules";
import type { ShiftDemandCell } from "./shiftDemandModel";

export type ManualPlanningEligibilityStatus =
  | "eligible"
  | "needs_owner_review"
  | "blocked";

export interface ManualPlanningEligibilityResult {
  employeeId: string;
  dateIso: string;
  shiftName: SchedulingRuleShiftName;
  status: ManualPlanningEligibilityStatus;
  reasons: string[];
}

export function evaluateManualPlanningEligibility(input: {
  preferences: EmployeeSchedulingPreferences;
  demandCell: ShiftDemandCell;
}): ManualPlanningEligibilityResult {
  const { preferences, demandCell } = input;
  const reasons: string[] = [];
  let status: ManualPlanningEligibilityStatus = "eligible";

  if (!preferences.employeeId) {
    return {
      employeeId: "",
      dateIso: demandCell.dateIso,
      shiftName: demandCell.shiftName,
      status: "blocked",
      reasons: ["Missing employee ID."],
    };
  }

  if (preferences.reviewStatus !== "approved") {
    status = "needs_owner_review";
    reasons.push("Preference profile is not owner-approved.");
  }

  if (preferences.ramadanPreference.requiresRamadanReview) {
    status = status === "blocked" ? status : "needs_owner_review";
    reasons.push("Ramadan-sensitive profile requires owner review.");
  }

  const shiftPreference = preferences.shiftPreferences.find((item) => item.shiftName === demandCell.shiftName);
  if (shiftPreference?.strength === "avoid") {
    status = "needs_owner_review";
    reasons.push(`Employee avoids ${demandCell.shiftName} shift.`);
  }

  if (shiftPreference?.strength === "required") {
    reasons.push(`Employee has required preference for ${demandCell.shiftName}.`);
  }

  if (demandCell.shiftName === "Admin") {
    const adminPreference = preferences.shiftPreferences.find((item) => item.shiftName === "Admin");
    if (adminPreference?.strength === "avoid") {
      status = "blocked";
      reasons.push("Employee avoids Admin shift.");
    }
  }

  if (!reasons.length) {
    reasons.push("No local-only eligibility warning.");
  }

  return {
    employeeId: preferences.employeeId,
    dateIso: demandCell.dateIso,
    shiftName: demandCell.shiftName,
    status,
    reasons,
  };
}

export function summarizeManualPlanningEligibility(results: ManualPlanningEligibilityResult[]): {
  total: number;
  eligible: number;
  needsOwnerReview: number;
  blocked: number;
} {
  return {
    total: results.length,
    eligible: results.filter((item) => item.status === "eligible").length,
    needsOwnerReview: results.filter((item) => item.status === "needs_owner_review").length,
    blocked: results.filter((item) => item.status === "blocked").length,
  };
}
