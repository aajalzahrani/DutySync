import { buildSchedulingRollbackApprovalUiContract } from "./schedulingRollbackApprovalUiContract";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling rollback approval UI smoke test failed: ${message}`);
  }
}

export function runSchedulingRollbackApprovalUiSmokeTest(): void {
  const ready = buildSchedulingRollbackApprovalUiContract({
    isOwner: true,
    periodId: "period-001",
    rollbackSnapshotId: "rollback-001",
    restoredVersionId: "version-000",
    typedConfirmation: "ROLLBACK SCHEDULE",
  });
  assert(ready.canRollback === true, "Owner with confirmation can rollback.");

  const blocked = buildSchedulingRollbackApprovalUiContract({ ...ready, isOwner: false });
  assert(blocked.canRollback === false, "Non-owner rollback must block.");
}
