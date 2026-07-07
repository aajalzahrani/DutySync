import type { LocalCandidatePoolEmployee, LocalCandidatePoolFilter } from "./localCandidatePoolTypes";

export interface LocalCandidateSuggestionScore {
  employeeId: string;
  scorePreview: number;
  reasonLines: readonly string[];
}

export function scoreLocalCandidateSuggestion(
  employee: LocalCandidatePoolEmployee,
  filter: LocalCandidatePoolFilter,
): LocalCandidateSuggestionScore {
  const eligibilityScore = employee.eligibleShiftNames.includes(filter.shiftName) ? 60 : 0;
  const availabilityScore = employee.availability === "available_preview" ? 30 : 10;
  const reviewScore = employee.availability === "needs_review_preview" ? -5 : 5;

  return {
    employeeId: employee.employeeId,
    scorePreview: eligibilityScore + availabilityScore + reviewScore,
    reasonLines: [
      "Preview score only.",
      `Eligible for ${filter.shiftName}: ${employee.eligibleShiftNames.includes(filter.shiftName) ? "yes" : "no"}`,
      `Availability: ${employee.availability}`,
      "Score cannot create assignments or select real employees.",
    ],
  };
}
