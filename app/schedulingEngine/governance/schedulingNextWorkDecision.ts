import { buildSchedulingNoGoMatrix } from "./schedulingNoGoMatrix";
import { buildSchedulingPhaseCompletionManifest } from "./schedulingPhaseCompletionManifest";

export type SchedulingNextWorkDecision =
  | "cleanup_only"
  | "blocked_until_review";

export interface SchedulingNextWorkDecisionModel {
  cleanupOnly: true;
  decision: SchedulingNextWorkDecision;
  canStartBehaviorWork: false;
  canStartFirebaseWrites: false;
  canStartAssignments: false;
  canStartPublishExecution: false;
  canStartSchedulerExecution: false;
  recommendedNextLines: readonly string[];
  blockedLines: readonly string[];
}

export function buildSchedulingNextWorkDecisionModel(): SchedulingNextWorkDecisionModel {
  const manifest = buildSchedulingPhaseCompletionManifest();
  const noGo = buildSchedulingNoGoMatrix();

  const pendingReview = manifest.items.some((item) => item.status === "complete_pending_review");

  return {
    cleanupOnly: true,
    decision: pendingReview ? "blocked_until_review" : "cleanup_only",
    canStartBehaviorWork: false,
    canStartFirebaseWrites: false,
    canStartAssignments: false,
    canStartPublishExecution: false,
    canStartSchedulerExecution: false,
    recommendedNextLines: [
      "Run Codex review after this cleanup batch.",
      "Continue cleanup-only work if review passes.",
      "Reduce SchedulingProfileReviewPreviewScreen further.",
      "Consider grouped smoke registries.",
      "Do not start behavior work without separate approval.",
    ],
    blockedLines: noGo.items.map((item) => `${item.label}: blocked, separate review required`),
  };
}
