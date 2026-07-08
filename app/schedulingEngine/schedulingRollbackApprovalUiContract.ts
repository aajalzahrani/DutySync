export interface SchedulingRollbackApprovalUiInput {
  isOwner: boolean;
  periodId?: string;
  rollbackSnapshotId?: string;
  restoredVersionId?: string;
  typedConfirmation?: string;
}

export interface SchedulingRollbackApprovalUiContract {
  ownerOnly: true;
  canRollback: boolean;
  confirmationRequired: "ROLLBACK SCHEDULE";
  blockers: readonly string[];
}

export function buildSchedulingRollbackApprovalUiContract(input: SchedulingRollbackApprovalUiInput): SchedulingRollbackApprovalUiContract {
  const blockers: string[] = [];
  if (!input.isOwner) blockers.push("Owner role is required.");
  if (!input.periodId) blockers.push("Period id is required.");
  if (!input.rollbackSnapshotId) blockers.push("Rollback snapshot is required.");
  if (!input.restoredVersionId) blockers.push("Restored version is required.");
  if (input.typedConfirmation !== "ROLLBACK SCHEDULE") blockers.push('Typed confirmation must be "ROLLBACK SCHEDULE".');

  return {
    ownerOnly: true,
    canRollback: blockers.length === 0,
    confirmationRequired: "ROLLBACK SCHEDULE",
    blockers,
  };
}
