import { buildCoverageTargetEntryLocalOnlyContract } from "./coverageTargetEntryLocalOnlyContract";
import { buildCoverageTargetEntryPanelModel } from "./coverageTargetEntryPanelModel";
import {
  buildCoverageTargetEntryReviewSummary,
  buildSampleCoverageTargetEntryReviewSummary,
} from "./coverageTargetEntryReviewSummary";
import { evaluateCoverageTargetEntryReadiness } from "./coverageTargetEntryReadiness";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Coverage target entry review summary smoke test failed: ${message}`);
  }
}

export function runCoverageTargetEntryReviewSummarySmokeTest(): void {
  const emptySummary = buildCoverageTargetEntryReviewSummary();
  assert(emptySummary.localOnly, "Review summary should be local-only.");
  assert(emptySummary.status === "not_started", "Empty summary should be not_started.");
  assert(!emptySummary.canProceedToManualPlanning, "Summary should not proceed to manual planning.");
  assert(!emptySummary.canPersistToFirebase, "Summary should not persist to Firebase.");
  assert(!emptySummary.canCreateAssignments, "Summary should not create assignments.");
  assert(!emptySummary.canPublish, "Summary should not publish.");

  const sampleSummary = buildSampleCoverageTargetEntryReviewSummary();
  assert(sampleSummary.editedCells > 0, "Sample summary should include edited cells.");
  assert(sampleSummary.status === "needs_owner_review", "Sample summary should require owner review.");

  const readiness = evaluateCoverageTargetEntryReadiness(sampleSummary);
  assert(readiness.localOnly, "Readiness should be local-only.");
  assert(readiness.readyForLocalEditing, "Readiness should allow local editing.");
  assert(!readiness.readyForOwnerReviewAction, "Owner review action should remain disabled.");
  assert(!readiness.readyForManualPlanning, "Manual planning should remain disabled.");
  assert(!readiness.readyForFirebaseWrite, "Firebase writes should remain disabled.");
  assert(!readiness.readyForAssignments, "Assignments should remain disabled.");

  const contract = buildCoverageTargetEntryLocalOnlyContract();
  assert(contract.contractSafe, "Local-only contract should be safe.");
  assert(contract.textInputAllowed, "TextInput should be allowed locally.");
  assert(!contract.firebaseWriteAllowed, "Firebase writes should be blocked.");
  assert(!contract.assignmentAllowed, "Assignments should be blocked.");
  assert(!contract.workspaceMutationAllowed, "Workspace mutation should be blocked.");
  assert(!contract.publishAllowed, "Publish should be blocked.");

  const panel = buildCoverageTargetEntryPanelModel();
  assert(panel.localOnly, "Panel model should be local-only.");
  assert(panel.readyForLocalEditing, "Panel should be ready for local editing.");
  assert(!panel.readyForManualPlanning, "Panel should not be ready for manual planning.");
  assert(!panel.readyForFirebaseWrite, "Panel should not be ready for Firebase writes.");
  assert(!panel.readyForAssignments, "Panel should not be ready for assignments.");
}
