import { buildPublishDryRunPayloadPreview } from "./publishDryRunPayloadPreview";
import { buildPublishDryRunReadinessModel } from "./publishDryRunReadinessModel";
import { buildPublishOwnerConfirmationRequirements } from "./publishOwnerConfirmationRequirements";
import { buildPublishSafetyContract } from "./publishSafetyContract";
import { buildPublishWorkspaceMutationBlocker } from "./publishWorkspaceMutationBlocker";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Publish safety dry-run smoke test failed: ${message}`);
  }
}

export function runPublishSafetyDryRunSmokeTest(): void {
  const contract = buildPublishSafetyContract();

  assert(contract.contractOnly, "Publish safety contract should be contract-only.");
  assert(contract.dryRunOnly, "Publish safety contract should be dry-run only.");
  assert(!contract.realPublishEnabled, "Real publish should be disabled.");
  assert(!contract.workspaceMutationEnabled, "Workspace mutation should be disabled.");
  assert(!contract.firebaseWriteEnabled, "Firebase writes should be disabled.");
  assert(!contract.assignmentCreationEnabled, "Assignment creation should be disabled.");
  assert(!contract.approvalActionEnabled, "Approval action should be disabled.");
  assert(!contract.autoSchedulingEnabled, "Auto scheduling should be disabled.");
  assert(!contract.existingPublishBehaviorTouched, "Existing publish behavior should be untouched.");
  assert(!contract.existingSyncBehaviorTouched, "Existing sync behavior should be untouched.");

  const payload = buildPublishDryRunPayloadPreview();

  assert(payload.dryRunOnly, "Publish payload should be dry-run only.");
  assert(!payload.realPublishEnabled, "Payload should not enable publish.");
  assert(!payload.workspaceMutationEnabled, "Payload should not enable workspace mutation.");
  assert(!payload.firebaseWriteEnabled, "Payload should not enable Firebase writes.");
  assert(!payload.assignmentCreationEnabled, "Payload should not enable assignments.");
  assert(payload.selectedEmployeeCount === 0, "Payload should not select employees.");
  assert(payload.slots.every((slot) => slot.plannedEmployeeIds.length === 0), "Slots should not include planned employees.");
  assert(payload.slots.every((slot) => !slot.mutationEnabled && !slot.publishEnabled), "Slots should be non-mutating.");

  const blocker = buildPublishWorkspaceMutationBlocker();

  assert(blocker.dryRunOnly, "Blocker should be dry-run only.");
  assert(blocker.mutationBlocked, "Workspace mutation should be blocked.");
  assert(blocker.publishBlocked, "Publish should be blocked.");
  assert(blocker.rollbackRequiredBeforeRealPublish, "Rollback should be required before real publish.");
  assert(blocker.auditRequiredBeforeRealPublish, "Audit should be required before real publish.");
  assert(!blocker.canMutateWorkspace, "Blocker should not mutate workspace.");
  assert(!blocker.canPublish, "Blocker should not publish.");
  assert(!blocker.canRollback, "Blocker should not rollback.");
  assert(!blocker.canWriteAuditEvent, "Blocker should not write audit events.");

  const confirmations = buildPublishOwnerConfirmationRequirements();

  assert(confirmations.dryRunOnly, "Confirmations should be dry-run only.");
  assert(!confirmations.realConfirmationEnabled, "Real confirmation should be disabled.");
  assert(!confirmations.confirmationDialogEnabled, "Confirmation dialog should be disabled.");
  assert(!confirmations.approvalActionEnabled, "Approval action should be disabled.");
  assert(confirmations.requirements.length >= 4, "Future confirmation requirements should be documented.");
  assert(confirmations.requirements.every((item) => item.requiredBeforeRealPublish && !item.implemented), "Confirmations should be required later and not implemented now.");

  const readiness = buildPublishDryRunReadinessModel();

  assert(readiness.contractOnly, "Readiness should be contract-only.");
  assert(readiness.dryRunOnly, "Readiness should be dry-run only.");
  assert(readiness.readyForDryRunReview, "Readiness should be ready for dry-run review.");
  assert(!readiness.readyForRealPublish, "Readiness should not be ready for real publish.");
  assert(!readiness.realPublishEnabled, "Readiness should not enable publish.");
  assert(!readiness.workspaceMutationEnabled, "Readiness should not enable workspace mutation.");
  assert(!readiness.firebaseWriteEnabled, "Readiness should not enable Firebase writes.");
  assert(!readiness.assignmentCreationEnabled, "Readiness should not enable assignments.");
  assert(!readiness.approvalActionEnabled, "Readiness should not enable approval.");
  assert(!readiness.autoSchedulingEnabled, "Readiness should not enable auto scheduling.");
}
