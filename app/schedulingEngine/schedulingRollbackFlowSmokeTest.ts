import { runSchedulingRollbackDryRun } from "./schedulingRollbackAdapter";
import { evaluateSchedulingRollbackFlowReadiness } from "./schedulingRollbackReadinessGate";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling rollback flow smoke test failed: ${message}`);
  }
}

export function runSchedulingRollbackFlowSmokeTest(): void {
  const ready = evaluateSchedulingRollbackFlowReadiness({
    isOwner: true,
    publishId: "publish-001",
    rollbackSnapshotId: "rollback-001",
    auditRecordAvailable: true,
    typedConfirmation: "ROLLBACK SCHEDULE",
  });
  assert(ready.canRollback === true, "Rollback readiness should pass with owner confirmation.");

  const result = runSchedulingRollbackDryRun({ publishId: "publish-001", rollbackSnapshotId: "rollback-001", readiness: ready });
  assert(result.dryRun === true, "Rollback must stay dry-run.");
  assert(result.rolledBack === false, "Rollback dry-run must not mutate live data.");

  const blocked = evaluateSchedulingRollbackFlowReadiness({ isOwner: true, auditRecordAvailable: true, typedConfirmation: "ROLLBACK SCHEDULE" });
  assert(blocked.canRollback === false, "Rollback must require publish and snapshot ids.");
}
