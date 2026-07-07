import { buildSchedulingNoGoMatrix } from "./governance/schedulingNoGoMatrix";
import { buildSchedulingNextWorkDecisionModel } from "./governance/schedulingNextWorkDecision";
import { buildSchedulingPhaseCompletionManifest } from "./governance/schedulingPhaseCompletionManifest";
import { summarizeSchedulingPreviewSectionRegistry } from "../schedulingPreviewSections/schedulingPreviewSectionRegistry";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling domain barrel cleanup smoke test failed: ${message}`);
  }
}

export function runSchedulingDomainBarrelCleanupSmokeTest(): void {
  const sectionSummary = summarizeSchedulingPreviewSectionRegistry();

  assert(sectionSummary.cleanupOnly, "Preview section registry should remain cleanup-only.");
  assert(sectionSummary.allSectionsSafe, "Preview sections should remain safe.");
  assert(sectionSummary.total === 3, "Late phase grouped panel should still track three sections.");

  const manifest = buildSchedulingPhaseCompletionManifest();

  assert(manifest.cleanupOnly, "Completion manifest should be cleanup-only.");
  assert(manifest.reviewRequiredBeforeBehavior, "Review should be required before behavior.");
  assert(manifest.items.length >= 4, "Completion manifest should include the phase groups.");

  const noGo = buildSchedulingNoGoMatrix();

  assert(noGo.cleanupOnly, "No-go matrix should be cleanup-only.");
  assert(noGo.allBlocked, "All no-go items should be blocked.");
  assert(noGo.items.every((item) => item.requiresSeparateReview), "Every no-go item should require separate review.");

  const decision = buildSchedulingNextWorkDecisionModel();

  assert(decision.cleanupOnly, "Next work decision should be cleanup-only.");
  assert(!decision.canStartBehaviorWork, "Behavior work should be blocked.");
  assert(!decision.canStartFirebaseWrites, "Firebase writes should be blocked.");
  assert(!decision.canStartAssignments, "Assignments should be blocked.");
  assert(!decision.canStartPublishExecution, "Publish execution should be blocked.");
  assert(!decision.canStartSchedulerExecution, "Scheduler execution should be blocked.");
}
