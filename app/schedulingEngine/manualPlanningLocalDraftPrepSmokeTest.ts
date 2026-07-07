import { buildManualPlanningCandidateReviewNotes } from "./manualPlanningCandidateReviewNotes";
import { buildManualPlanningCoverageGapMatchingReport } from "./manualPlanningCoverageGapMatching";
import { buildManualPlanningIntentionPreview } from "./manualPlanningIntentionPreview";
import { buildManualPlanningLocalDraftQualityChecklist } from "./manualPlanningLocalDraftQuality";
import {
  createManualPlanningLocalDraftPreview,
  summarizeManualPlanningLocalDraft,
} from "./manualPlanningLocalDraftModel";
import { buildManualPlanningLocalReadinessReviewModel } from "./manualPlanningLocalReadinessReviewModel";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Manual planning local draft prep smoke test failed: ${message}`);
  }
}

export function runManualPlanningLocalDraftPrepSmokeTest(): void {
  const draft = createManualPlanningLocalDraftPreview();

  assert(draft.localOnly, "Draft should be local-only.");
  assert(draft.dryRunOnly, "Draft should be dry-run only.");
  assert(!draft.assignmentDraftCreationEnabled, "Assignment draft creation should be disabled.");
  assert(!draft.assignmentCreationEnabled, "Assignment creation should be disabled.");
  assert(!draft.workspaceMutationEnabled, "Workspace mutation should be disabled.");
  assert(!draft.firebasePersistenceEnabled, "Firebase persistence should be disabled.");
  assert(!draft.approvalActionEnabled, "Approval action should be disabled.");
  assert(!draft.publishEnabled, "Publish should be disabled.");
  assert(!draft.autoSchedulingEnabled, "Auto scheduling should be disabled.");
  assert(draft.slots.every((slot) => slot.selectedEmployeeIds.length === 0), "No employees should be selected.");

  const summary = summarizeManualPlanningLocalDraft(draft);
  assert(summary.slotCount > 0, "Draft should contain preview slots.");
  assert(summary.requiredStaffTotal > 0, "Draft should show required staff.");
  assert(summary.selectedEmployeeCount === 0, "Selected employee count should remain zero.");
  assert(!summary.assignmentEnabled, "Summary assignment flag should be disabled.");
  assert(!summary.persistenceEnabled, "Summary persistence flag should be disabled.");

  const intention = buildManualPlanningIntentionPreview();
  assert(intention.localOnly, "Intention should be local-only.");
  assert(!intention.canSelectEmployee, "Employee selection should be disabled.");
  assert(!intention.canCreateAssignmentDraft, "Assignment draft creation should be disabled.");
  assert(!intention.canCreateAssignment, "Assignment creation should be disabled.");
  assert(!intention.canMutateWorkspace, "Workspace mutation should be disabled.");
  assert(!intention.canWriteFirebase, "Firebase writes should be disabled.");
  assert(!intention.canPublish, "Publish should be disabled.");

  const gaps = buildManualPlanningCoverageGapMatchingReport();
  assert(gaps.localOnly, "Gap report should be local-only.");
  assert(!gaps.automaticFillEnabled, "Auto fill should be disabled.");
  assert(!gaps.assignmentEnabled, "Assignment should be disabled.");

  const notes = buildManualPlanningCandidateReviewNotes();
  assert(notes.localOnly, "Candidate notes should be local-only.");
  assert(!notes.candidateSelectionEnabled, "Candidate selection should be disabled.");
  assert(!notes.assignmentEnabled, "Candidate notes assignment should be disabled.");

  const quality = buildManualPlanningLocalDraftQualityChecklist();
  assert(quality.localOnly, "Quality checklist should be local-only.");
  assert(quality.readyForLocalReview, "Quality checklist should be ready for local review.");
  assert(!quality.readyForAssignment, "Quality checklist should not be ready for assignment.");
  assert(!quality.readyForPersistence, "Quality checklist should not be ready for persistence.");
  assert(!quality.readyForPublish, "Quality checklist should not be ready for publish.");

  const review = buildManualPlanningLocalReadinessReviewModel();
  assert(review.localOnly, "Review model should be local-only.");
  assert(review.dryRunOnly, "Review model should be dry-run only.");
  assert(review.readyForLocalReview, "Review model should be ready for local review.");
  assert(!review.readyForAssignment, "Review model should not be ready for assignment.");
  assert(!review.readyForPersistence, "Review model should not be ready for persistence.");
  assert(!review.readyForPublish, "Review model should not be ready for publish.");
}
