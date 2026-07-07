import {
  assertHardGatedDraftRuntimeGuardClosed,
  buildHardGatedDraftPayloadPreview,
  buildHardGatedDraftRollbackAuditPlan,
  buildHardGatedDraftRuntimeGuardDecision,
  buildHardGatedDraftWriteRequestPreview,
  createHardGatedDraftWriteAdapter,
  getHardGatedDraftWriteFlagState,
  previewHardGatedDraftRead,
  previewHardGatedDraftWrite,
  summarizeHardGatedDraftWrite,
} from "./hardGatedDraftWrite";
import {
  buildDraftOwnerReviewPreview,
  buildDraftReadModelPreview,
  buildDraftVersionHistoryPreview,
  buildOwnerDraftListPreview,
  buildOwnerReviewActionGate,
  summarizeDraftOwnerReviewReadiness,
} from "./draftOwnerReviewReadiness";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Hard-gated draft write and owner review smoke test failed: ${message}`);
  }
}

export function runHardGatedDraftWriteAndOwnerReviewSmokeTest(): void {
  const flags = getHardGatedDraftWriteFlagState();

  assert(flags.localOnly, "Flags should be local-only.");
  assert(!flags.enabled, "Hard gate should be disabled by default.");
  assert(!flags.firebaseSdkImportAllowed, "Firebase SDK import should not be allowed.");
  assert(!flags.emulatorWriteAllowed, "Emulator write should not be allowed.");
  assert(!flags.productionWriteAllowed, "Production write should not be allowed.");
  assert(!flags.productionReadAllowed, "Production read should not be allowed.");
  assert(!flags.visibleSaveButtonAllowed, "Visible Save button should not be allowed.");
  assert(!flags.assignmentCreationAllowed, "Assignments should not be allowed.");
  assert(!flags.publishAllowed, "Publish should not be allowed.");

  const guard = buildHardGatedDraftRuntimeGuardDecision();
  assertHardGatedDraftRuntimeGuardClosed();

  assert(!guard.canImportFirebaseSdk, "Guard should not allow Firebase SDK import.");
  assert(!guard.canWriteEmulator, "Guard should not allow emulator write.");
  assert(!guard.canWriteProduction, "Guard should not allow production write.");
  assert(!guard.canReadProduction, "Guard should not allow production read.");
  assert(!guard.canShowSaveButton, "Guard should not allow Save button.");
  assert(!guard.canCreateAssignments, "Guard should not allow assignments.");
  assert(!guard.canPublish, "Guard should not allow publish.");

  const payload = buildHardGatedDraftPayloadPreview();

  assert(typeof payload.draftId === "string", "Draft ID should be string.");
  assert(payload.schemaVersion === 1, "Schema version should be 1.");
  assert(payload.status === "draft_review", "Draft status should be draft_review.");

  const request = buildHardGatedDraftWriteRequestPreview();

  assert(request.localOnly, "Write request should be local-only.");
  assert(request.previewOnly, "Write request should be preview-only.");
  assert(request.mode === "disabled", "Write request should be disabled.");
  assert(request.collectionName === "schedulingV1_manualPlanningDrafts", "Write request should target the draft collection preview.");

  const adapter = createHardGatedDraftWriteAdapter();

  assert(adapter.localOnly, "Adapter should be local-only.");
  assert(adapter.isolatedAdapter, "Adapter should be isolated.");
  assert(!adapter.firebaseSdkImported, "Adapter should not import Firebase SDK.");
  assert(!adapter.canWriteEmulator, "Adapter should not write emulator.");
  assert(!adapter.canWriteProduction, "Adapter should not write production.");
  assert(!adapter.canReadProduction, "Adapter should not read production.");
  assert(!adapter.canCreateAssignments, "Adapter should not create assignments.");
  assert(!adapter.canPublish, "Adapter should not publish.");

  const write = previewHardGatedDraftWrite(request);

  assert(write.localOnly, "Write preview should be local-only.");
  assert(write.dryRunOnly, "Write preview should be dry-run only.");
  assert(!write.attempted, "Write should not be attempted.");
  assert(!write.saved, "Write should not be saved.");
  assert(write.blockedBy === "hard_gate_closed", "Write should be blocked by hard gate.");

  const read = previewHardGatedDraftRead();

  assert(read.localOnly, "Read preview should be local-only.");
  assert(read.dryRunOnly, "Read preview should be dry-run only.");
  assert(!read.attempted, "Read should not be attempted.");
  assert(!read.loaded, "Read should not load.");
  assert(read.blockedBy === "read_gate_closed", "Read should be blocked by read gate.");

  const rollback = buildHardGatedDraftRollbackAuditPlan();

  assert(rollback.localOnly, "Rollback/audit plan should be local-only.");
  assert(rollback.planOnly, "Rollback/audit should be plan-only.");
  assert(!rollback.rollbackExecutionEnabled, "Rollback execution should be disabled.");
  assert(!rollback.auditWriteEnabled, "Audit write should be disabled.");
  assert(!rollback.publishRollbackEnabled, "Publish rollback should be disabled.");

  const writeSummary = summarizeHardGatedDraftWrite();

  assert(writeSummary.localOnly, "Write summary should be local-only.");
  assert(writeSummary.dryRunOnly, "Write summary should be dry-run only.");
  assert(writeSummary.readyForCodexReview, "Write summary should be ready for Codex review.");
  assert(!writeSummary.readyForRealFirebaseWrite, "Write summary should not allow real Firebase write.");
  assert(!writeSummary.readyForRealFirebaseRead, "Write summary should not allow real Firebase read.");
  assert(!writeSummary.readyForAssignments, "Write summary should not allow assignments.");
  assert(!writeSummary.readyForPublish, "Write summary should not allow publish.");

  const readModel = buildDraftReadModelPreview();

  assert(readModel.localOnly, "Read model should be local-only.");
  assert(readModel.previewOnly, "Read model should be preview-only.");
  assert(readModel.readModelReady, "Read model should be ready.");
  assert(!readModel.realFirebaseReadEnabled, "Read model should not enable Firebase read.");
  assert(readModel.ownerOnlyFilterRequired, "Owner-only filter should be required.");
  assert(readModel.draftStatusFilterRequired, "Draft status filter should be required.");

  const list = buildOwnerDraftListPreview();

  assert(list.localOnly, "Draft list should be local-only.");
  assert(list.previewOnly, "Draft list should be preview-only.");
  assert(list.ownerOnly, "Draft list should be owner-only.");
  assert(!list.realFirebaseListEnabled, "Real Firebase list should be disabled.");
  assert(list.items.every((item) => typeof item.draftId === "string"), "Draft IDs should be strings.");
  assert(list.items.every((item) => !item.fromFirebase), "Draft list should not come from Firebase.");

  const versions = buildDraftVersionHistoryPreview();

  assert(versions.localOnly, "Version history should be local-only.");
  assert(versions.previewOnly, "Version history should be preview-only.");
  assert(!versions.realVersionReadEnabled, "Version reads should be disabled.");
  assert(!versions.realVersionWriteEnabled, "Version writes should be disabled.");
  assert(versions.items.length > 0, "Version preview should contain items.");
  assert(versions.items.every((item) => !item.fromFirebase), "Versions should not come from Firebase.");

  const actionGate = buildOwnerReviewActionGate();

  assert(actionGate.localOnly, "Owner review action gate should be local-only.");
  assert(actionGate.gateOnly, "Owner review action gate should be gate-only.");
  assert(!actionGate.approveEnabled, "Approve should be disabled.");
  assert(!actionGate.rejectEnabled, "Reject should be disabled.");
  assert(!actionGate.saveEnabled, "Save should be disabled.");
  assert(!actionGate.publishEnabled, "Publish should be disabled.");
  assert(!actionGate.assignmentCreationEnabled, "Assignments should be disabled.");
  assert(!actionGate.firebaseWriteEnabled, "Firebase writes should be disabled.");

  const review = buildDraftOwnerReviewPreview();

  assert(review.localOnly, "Owner review preview should be local-only.");
  assert(review.reviewOnly, "Owner review should be review-only.");
  assert(review.status === "review_preview_ready", "Owner review should be preview-ready.");
  assert(!review.canLoadFromFirebase, "Owner review should not load from Firebase.");
  assert(!review.canApprove, "Owner review should not approve.");
  assert(!review.canReject, "Owner review should not reject.");
  assert(!review.canSave, "Owner review should not save.");
  assert(!review.canPublish, "Owner review should not publish.");

  const reviewSummary = summarizeDraftOwnerReviewReadiness();

  assert(reviewSummary.localOnly, "Owner review summary should be local-only.");
  assert(reviewSummary.reviewOnly, "Owner review summary should be review-only.");
  assert(reviewSummary.readyForCodexReview, "Owner review summary should be ready for Codex review.");
  assert(!reviewSummary.readyForRealFirebaseRead, "Owner review should not enable real Firebase read.");
  assert(!reviewSummary.readyForRealFirebaseWrite, "Owner review should not enable real Firebase write.");
  assert(!reviewSummary.readyForApproval, "Owner review should not enable approval.");
  assert(!reviewSummary.readyForAssignments, "Owner review should not enable assignments.");
  assert(!reviewSummary.readyForPublish, "Owner review should not enable publish.");
}
