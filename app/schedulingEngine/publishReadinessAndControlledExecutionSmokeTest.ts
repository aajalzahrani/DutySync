import {
  buildPublishConflictLockReadiness,
  buildPublishDiffPreview,
  buildPublishOwnerConfirmationReadiness,
  buildPublishValidationPreview,
  summarizePublishPreparation,
} from "./publishPreparationReadiness";
import {
  assertControlledPublishRuntimeGuardClosed,
  buildControlledPublishCommandPreview,
  buildControlledPublishRollbackAuditReadiness,
  buildControlledPublishRuntimeGuard,
  getControlledPublishFlagState,
  summarizeControlledPublishReadiness,
} from "./controlledPublishReadiness";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Publish readiness and controlled execution smoke test failed: ${message}`);
  }
}

export function runPublishReadinessAndControlledExecutionSmokeTest(): void {
  const diff = buildPublishDiffPreview();

  assert(diff.localOnly, "Diff should be local-only.");
  assert(diff.dryRunOnly, "Diff should be dry-run only.");
  assert(diff.diffPreviewOnly, "Diff should be preview-only.");
  assert(!diff.comparesProductionSchedule, "Diff should not compare production schedule.");
  assert(!diff.workspaceMutationEnabled, "Diff should not mutate workspace.");
  assert(!diff.publishExecutionEnabled, "Diff should not execute publish.");
  assert(diff.items.every((item) => item.localOnly), "Diff items should be local-only.");
  assert(diff.items.every((item) => !item.fromProductionSchedule), "Diff should not come from production schedule.");
  assert(diff.items.every((item) => !item.mutatesWorkspace), "Diff items should not mutate workspace.");

  const validation = buildPublishValidationPreview();

  assert(validation.localOnly, "Validation should be local-only.");
  assert(validation.dryRunOnly, "Validation should be dry-run only.");
  assert(validation.validForPublishReview, "Validation should be ready for publish review.");
  assert(!validation.validForRealPublish, "Validation should not allow real publish.");
  assert(!validation.workspaceMutationEnabled, "Validation should not mutate workspace.");
  assert(!validation.firebaseWriteEnabled, "Validation should not write Firebase.");
  assert(validation.issues.some((issue) => issue.severity === "blocked"), "Validation should include blocked issue.");

  const lock = buildPublishConflictLockReadiness();

  assert(lock.localOnly, "Lock readiness should be local-only.");
  assert(lock.designOnly, "Lock readiness should be design-only.");
  assert(lock.conflictLockRequired, "Conflict lock should be required.");
  assert(!lock.lockAcquisitionEnabled, "Lock acquisition should be disabled.");
  assert(!lock.lockReleaseEnabled, "Lock release should be disabled.");
  assert(!lock.firebaseWriteEnabled, "Lock should not write Firebase.");
  assert(!lock.workspaceMutationEnabled, "Lock should not mutate workspace.");

  const confirmation = buildPublishOwnerConfirmationReadiness();

  assert(confirmation.localOnly, "Confirmation should be local-only.");
  assert(confirmation.designOnly, "Confirmation should be design-only.");
  assert(confirmation.confirmationRequired, "Confirmation should be required.");
  assert(!confirmation.confirmationDialogEnabled, "Confirmation dialog should be disabled.");
  assert(!confirmation.approvalActionEnabled, "Approval action should be disabled.");
  assert(!confirmation.publishButtonEnabled, "Publish button should be disabled.");

  const prep = summarizePublishPreparation();

  assert(prep.localOnly, "Publish prep should be local-only.");
  assert(prep.dryRunOnly, "Publish prep should be dry-run only.");
  assert(prep.readyForCodexReview, "Publish prep should be ready for Codex review.");
  assert(!prep.readyForRealPublish, "Publish prep should not allow real publish.");
  assert(!prep.readyForWorkspaceMutation, "Publish prep should not allow workspace mutation.");
  assert(!prep.readyForAssignments, "Publish prep should not allow assignments.");
  assert(!prep.firebaseWriteEnabled, "Publish prep should not write Firebase.");
  assert(!prep.publishExecutionEnabled, "Publish prep should not execute publish.");

  const flags = getControlledPublishFlagState();

  assert(flags.localOnly, "Publish flags should be local-only.");
  assert(!flags.enabled, "Publish flags should be disabled.");
  assert(!flags.publishCommandEnabled, "Publish command should be disabled.");
  assert(!flags.workspaceMutationAllowed, "Workspace mutation should be disabled.");
  assert(!flags.firebaseWriteAllowed, "Firebase write should be disabled.");
  assert(!flags.assignmentCreationAllowed, "Assignment creation should be disabled.");
  assert(!flags.auditWriteAllowed, "Audit write should be disabled.");
  assert(!flags.rollbackExecutionAllowed, "Rollback execution should be disabled.");
  assert(!flags.productionScheduleWriteAllowed, "Production schedule write should be disabled.");

  const guard = buildControlledPublishRuntimeGuard();
  assertControlledPublishRuntimeGuardClosed();

  assert(guard.localOnly, "Publish guard should be local-only.");
  assert(guard.guardClosed, "Publish guard should be closed.");
  assert(!guard.canExecutePublish, "Publish guard should not execute publish.");
  assert(!guard.canMutateWorkspace, "Publish guard should not mutate workspace.");
  assert(!guard.canWriteFirebase, "Publish guard should not write Firebase.");
  assert(!guard.canCreateAssignments, "Publish guard should not create assignments.");
  assert(!guard.canWriteAudit, "Publish guard should not write audit.");
  assert(!guard.canExecuteRollback, "Publish guard should not execute rollback.");
  assert(!guard.canWriteProductionSchedule, "Publish guard should not write production schedule.");

  const command = buildControlledPublishCommandPreview();

  assert(command.localOnly, "Publish command should be local-only.");
  assert(command.dryRunOnly, "Publish command should be dry-run only.");
  assert(!command.executable, "Publish command should not be executable.");
  assert(!command.attempted, "Publish command should not be attempted.");
  assert(!command.published, "Publish command should not publish.");
  assert(!command.canMutateWorkspace, "Publish command should not mutate workspace.");
  assert(!command.canWriteFirebase, "Publish command should not write Firebase.");
  assert(!command.canCreateAssignments, "Publish command should not create assignments.");
  assert(!command.canWriteProductionSchedule, "Publish command should not write production schedule.");

  const rollbackAudit = buildControlledPublishRollbackAuditReadiness();

  assert(rollbackAudit.localOnly, "Rollback/audit readiness should be local-only.");
  assert(rollbackAudit.designOnly, "Rollback/audit readiness should be design-only.");
  assert(rollbackAudit.rollbackRequired, "Rollback should be required.");
  assert(rollbackAudit.auditRequired, "Audit should be required.");
  assert(!rollbackAudit.rollbackExecutionEnabled, "Rollback should not execute.");
  assert(!rollbackAudit.auditWriteEnabled, "Audit write should be disabled.");
  assert(!rollbackAudit.firebaseWriteEnabled, "Firebase write should be disabled.");

  const controlled = summarizeControlledPublishReadiness();

  assert(controlled.localOnly, "Controlled publish summary should be local-only.");
  assert(controlled.dryRunOnly, "Controlled publish summary should be dry-run only.");
  assert(controlled.readyForCodexReview, "Controlled publish should be ready for Codex review.");
  assert(!controlled.readyForRealPublish, "Controlled publish should not allow real publish.");
  assert(!controlled.readyForWorkspaceMutation, "Controlled publish should not allow workspace mutation.");
  assert(!controlled.readyForFirebaseWrite, "Controlled publish should not allow Firebase write.");
  assert(!controlled.readyForAssignments, "Controlled publish should not allow assignments.");
}
