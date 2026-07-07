import { buildLocalCandidatePool } from "./localCandidatePoolSource";
import type { LocalCandidatePoolEmployee, LocalCandidatePoolFilter } from "./localCandidatePoolTypes";

export function filterLocalCandidates(
  filter: LocalCandidatePoolFilter,
): readonly LocalCandidatePoolEmployee[] {
  const pool = buildLocalCandidatePool();

  return pool.filter((employee) => {
    if (!employee.eligibleShiftNames.includes(filter.shiftName)) {
      return false;
    }

    if (employee.availability === "needs_review_preview" && !filter.includeNeedsReview) {
      return false;
    }

    return true;
  });
}
