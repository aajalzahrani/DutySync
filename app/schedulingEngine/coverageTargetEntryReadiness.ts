import {
  buildCoverageTargetEntryReviewSummary,
  type CoverageTargetEntryReviewSummary,
} from "./coverageTargetEntryReviewSummary";

export interface CoverageTargetEntryReadiness {
  localOnly: true;
  readyForLocalEditing: boolean;
  readyForOwnerReviewAction: false;
  readyForManualPlanning: false;
  readyForFirebaseWrite: false;
  readyForAssignments: false;
  warnings: readonly string[];
  blockers: readonly string[];
}

export function evaluateCoverageTargetEntryReadiness(
  summary: CoverageTargetEntryReviewSummary = buildCoverageTargetEntryReviewSummary(),
): CoverageTargetEntryReadiness {
  const warnings: string[] = [];
  const blockers: string[] = [
    "Owner approval action is not implemented.",
    "Manual planning is not enabled.",
    "Firebase writes are not enabled.",
    "Assignments are not enabled.",
    "Publishing is not enabled.",
  ];

  if (summary.editedCells === 0) {
    warnings.push("No local coverage targets have been entered yet.");
  }

  if (summary.status === "needs_owner_review") {
    warnings.push("Local target draft needs owner review, but approval action is disabled.");
  }

  return {
    localOnly: true,
    readyForLocalEditing: true,
    readyForOwnerReviewAction: false,
    readyForManualPlanning: false,
    readyForFirebaseWrite: false,
    readyForAssignments: false,
    warnings,
    blockers,
  };
}
