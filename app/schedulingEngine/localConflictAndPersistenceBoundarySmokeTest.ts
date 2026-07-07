import {
  applyFirstLocalResolutionPreview,
  buildLocalConflictResolutionActions,
  buildLocalConflictResolutionPreview,
  detectLocalBoardConflicts,
  summarizeLocalConflictResolution,
} from "./localConflictResolution";
import {
  assertDraftPersistenceAdapterDisabled,
  buildDraftPersistenceBoundary,
  buildDraftPersistenceBoundaryReadiness,
  buildDraftPersistenceOwnerReviewGate,
  buildDraftVersionBoundaryModel,
  createDisabledDraftPersistenceAdapter,
  summarizeDraftPersistenceBoundary,
} from "./draftPersistenceBoundary";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Local conflict and persistence boundary smoke test failed: ${message}`);
  }
}

export function runLocalConflictAndPersistenceBoundarySmokeTest(): void {
  const issues = detectLocalBoardConflicts();

  assert(issues.length > 0, "Conflict detector should produce preview issues.");
  assert(issues.some((issue) => issue.type === "coverage_gap"), "Conflict detector should include coverage gaps.");

  const actions = buildLocalConflictResolutionActions();

  assert(actions.length > 0, "Conflict resolution should include preview actions.");
  assert(actions.every((action) => action.localOnly), "Actions should be local-only.");
  assert(actions.every((action) => action.previewOnly), "Actions should be preview-only.");
  assert(actions.every((action) => !action.canCreateAssignment), "Actions should not create assignments.");
  assert(actions.every((action) => !action.canWriteFirebase), "Actions should not write Firebase.");
  assert(actions.every((action) => !action.canMutateWorkspace), "Actions should not mutate workspace.");
  assert(actions.every((action) => !action.canPublish), "Actions should not publish.");

  const preview = buildLocalConflictResolutionPreview();

  assert(preview.localOnly, "Conflict preview should be local-only.");
  assert(preview.dryRunOnly, "Conflict preview should be dry-run only.");
  assert(!preview.canApplyToProduction, "Conflict preview should not apply to production.");
  assert(!preview.canCreateAssignment, "Conflict preview should not create assignments.");
  assert(!preview.canWriteFirebase, "Conflict preview should not write Firebase.");
  assert(!preview.canPublish, "Conflict preview should not publish.");

  const applied = applyFirstLocalResolutionPreview();

  assert(applied.localOnly, "Applied preview should be local-only.");
  assert(applied.dryRunOnly, "Applied preview should be dry-run only.");
  assert(!applied.canCreateAssignment, "Applied preview should not create assignments.");
  assert(!applied.canWriteFirebase, "Applied preview should not write Firebase.");
  assert(!applied.canPublish, "Applied preview should not publish.");

  const conflictSummary = summarizeLocalConflictResolution();

  assert(conflictSummary.localOnly, "Conflict summary should be local-only.");
  assert(conflictSummary.dryRunOnly, "Conflict summary should be dry-run only.");
  assert(!conflictSummary.canCreateAssignment, "Conflict summary should not create assignments.");
  assert(!conflictSummary.canWriteFirebase, "Conflict summary should not write Firebase.");
  assert(!conflictSummary.canPublish, "Conflict summary should not publish.");

  const adapter = createDisabledDraftPersistenceAdapter();
  assertDraftPersistenceAdapterDisabled(adapter);

  assert(adapter.localOnly, "Adapter should be local-only.");
  assert(adapter.dryRunOnly, "Adapter should be dry-run only.");
  assert(!adapter.canRead, "Adapter should not read.");
  assert(!adapter.canWrite, "Adapter should not write.");
  assert(!adapter.canDelete, "Adapter should not delete.");
  assert(!adapter.canList, "Adapter should not list.");

  const version = buildDraftVersionBoundaryModel();

  assert(version.localOnly, "Version boundary should be local-only.");
  assert(version.dryRunOnly, "Version boundary should be dry-run only.");
  assert(!version.realVersionPersistenceEnabled, "Version should not be persisted.");
  assert(!version.firebaseWriteEnabled, "Version should not write Firebase.");

  const ownerGate = buildDraftPersistenceOwnerReviewGate();

  assert(ownerGate.localOnly, "Owner gate should be local-only.");
  assert(ownerGate.dryRunOnly, "Owner gate should be dry-run only.");
  assert(ownerGate.ownerReviewRequired, "Owner review should be required.");
  assert(!ownerGate.canApprove, "Owner approval action should be disabled.");
  assert(!ownerGate.canSave, "Save should be disabled.");
  assert(!ownerGate.canWriteFirebase, "Firebase writes should be disabled.");
  assert(!ownerGate.canCreateAssignments, "Assignments should be disabled.");
  assert(!ownerGate.canPublish, "Publish should be disabled.");

  const boundary = buildDraftPersistenceBoundary();

  assert(boundary.localOnly, "Boundary should be local-only.");
  assert(boundary.dryRunOnly, "Boundary should be dry-run only.");
  assert(!boundary.realPersistenceEnabled, "Real persistence should be disabled.");
  assert(!boundary.firebaseWriteEnabled, "Firebase writes should be disabled.");
  assert(!boundary.firebaseReadEnabled, "Firebase reads should be disabled.");
  assert(boundary.ownerReviewRequired, "Owner review should be required.");
  assert(!boundary.ownerApprovalActionEnabled, "Owner approval action should be disabled.");
  assert(!boundary.assignmentCreationEnabled, "Assignments should be disabled.");
  assert(!boundary.publishEnabled, "Publish should be disabled.");

  const readiness = buildDraftPersistenceBoundaryReadiness();

  assert(readiness.localOnly, "Readiness should be local-only.");
  assert(readiness.dryRunOnly, "Readiness should be dry-run only.");
  assert(readiness.readyForBoundaryReview, "Boundary should be ready for review.");
  assert(!readiness.readyForRealPersistence, "Real persistence should be disabled.");
  assert(!readiness.readyForFirebaseWrite, "Firebase write should be disabled.");
  assert(!readiness.readyForAssignments, "Assignments should be disabled.");
  assert(!readiness.readyForPublish, "Publish should be disabled.");

  const summary = summarizeDraftPersistenceBoundary();

  assert(summary.localOnly, "Summary should be local-only.");
  assert(summary.dryRunOnly, "Summary should be dry-run only.");
  assert(summary.readyForBoundaryReview, "Summary should be ready for boundary review.");
  assert(!summary.readyForRealPersistence, "Real persistence should be disabled in summary.");
  assert(!summary.readyForFirebaseWrite, "Firebase write should be disabled in summary.");
  assert(!summary.readyForAssignments, "Assignments should be disabled in summary.");
  assert(!summary.readyForPublish, "Publish should be disabled in summary.");
}
