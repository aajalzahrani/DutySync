export interface SchedulingRollbackFlowReadinessInput {
  isOwner: boolean;
  publishId?: string;
  rollbackSnapshotId?: string;
  auditRecordAvailable: boolean;
  typedConfirmation?: string;
}

export interface SchedulingRollbackFlowReadinessResult {
  canRollback: boolean;
  dryRunOnly: true;
  blockers: readonly string[];
}

export function evaluateSchedulingRollbackFlowReadiness(input: SchedulingRollbackFlowReadinessInput): SchedulingRollbackFlowReadinessResult {
  const blockers: string[] = [];

  if (!input.isOwner) blockers.push("Owner role is required.");
  if (!input.publishId) blockers.push("Publish id is required.");
  if (!input.rollbackSnapshotId) blockers.push("Rollback snapshot is required.");
  if (!input.auditRecordAvailable) blockers.push("Rollback audit record is required.");
  if (input.typedConfirmation !== "ROLLBACK SCHEDULE") blockers.push('Typed confirmation must be "ROLLBACK SCHEDULE".');

  return {
    canRollback: blockers.length === 0,
    dryRunOnly: true,
    blockers,
  };
}
