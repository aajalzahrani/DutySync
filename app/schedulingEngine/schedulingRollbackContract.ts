export type SchedulingRollbackStatus = "not_ready" | "ready" | "blocked";

export interface SchedulingRollbackVersionRef {
  draftId: string;
  version: number;
  createdAt: string;
  createdBy: string;
  assignmentCount: number;
}

export interface SchedulingRollbackReadinessInput {
  currentVersion?: SchedulingRollbackVersionRef;
  previousVersion?: SchedulingRollbackVersionRef;
  ownerApproved: boolean;
}

export interface SchedulingRollbackReadinessResult {
  status: SchedulingRollbackStatus;
  canRollback: boolean;
  blockedReasons: string[];
}

export function evaluateSchedulingRollbackReadiness(
  input: SchedulingRollbackReadinessInput,
): SchedulingRollbackReadinessResult {
  const blockedReasons: string[] = [];

  if (!input.currentVersion) {
    blockedReasons.push("Current schedule version is missing.");
  }

  if (!input.previousVersion) {
    blockedReasons.push("Previous rollback version is missing.");
  }

  if (!input.ownerApproved) {
    blockedReasons.push("Owner approval is required for rollback.");
  }

  const canRollback = blockedReasons.length === 0;

  return {
    status: canRollback ? "ready" : "blocked",
    canRollback,
    blockedReasons,
  };
}
