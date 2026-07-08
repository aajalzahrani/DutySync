import type { SchedulingRollbackFlowReadinessResult } from "./schedulingRollbackReadinessGate";

export interface SchedulingRollbackDryRunPayload {
  publishId: string;
  rollbackSnapshotId: string;
  readiness: SchedulingRollbackFlowReadinessResult;
}

export interface SchedulingRollbackDryRunResult {
  dryRun: true;
  rolledBack: false;
  publishId: string;
  rollbackSnapshotId: string;
  errors: readonly string[];
}

export function runSchedulingRollbackDryRun(payload: SchedulingRollbackDryRunPayload): SchedulingRollbackDryRunResult {
  return {
    dryRun: true,
    rolledBack: false,
    publishId: payload.publishId,
    rollbackSnapshotId: payload.rollbackSnapshotId,
    errors: payload.readiness.blockers,
  };
}
