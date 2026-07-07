import { buildSchedulingPhaseSafetyMatrix } from "./schedulingPhaseSafetyMatrix";

export interface SchedulingPhaseReviewGate {
  localOnly: true;
  reviewRequiredNow: true;
  canProceedWithoutCodexReview: false;
  canProceedToRealPersistence: false;
  canProceedToAssignments: false;
  canProceedToPublishExecution: false;
  canProceedToAutoSchedulerExecution: false;
  canProceedToCleanupOnly: boolean;
  gateLines: readonly string[];
}

export function buildSchedulingPhaseReviewGate(): SchedulingPhaseReviewGate {
  const matrix = buildSchedulingPhaseSafetyMatrix();

  return {
    localOnly: true,
    reviewRequiredNow: true,
    canProceedWithoutCodexReview: false,
    canProceedToRealPersistence: false,
    canProceedToAssignments: false,
    canProceedToPublishExecution: false,
    canProceedToAutoSchedulerExecution: false,
    canProceedToCleanupOnly: matrix.allSafetyRowsPass,
    gateLines: [
      "Codex review is required after Phase 55-60.",
      "Do not proceed to real persistence without separate approval.",
      "Do not proceed to assignments without separate approval.",
      "Do not proceed to publish execution without separate approval.",
      "Do not proceed to auto-scheduler execution without separate approval.",
      "Cleanup-only work can proceed after review if Codex passes.",
    ],
  };
}
