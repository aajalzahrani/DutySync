export interface SchedulingRollbackLivePayload {
  isOwner: boolean;
  periodId: string;
  publishId: string;
  rollbackSnapshotId: string;
  restoredVersionId: string;
  confirmedBy: string;
  typedConfirmation: string;
}

export interface SchedulingRollbackLiveResult {
  rolledBack: boolean;
  periodId: string;
  restoredVersionId: string;
  rollbackAuditId: string;
  errors: readonly string[];
}

export interface SchedulingRollbackLiveStore {
  getDocument(path: string): Promise<unknown | null>;
  setDocument(path: string, value: unknown): Promise<void>;
  updateDocument(path: string, value: unknown): Promise<void>;
}

function validateRollback(payload: SchedulingRollbackLivePayload): string[] {
  const errors: string[] = [];
  if (!payload.isOwner) errors.push("Owner role is required.");
  if (!payload.periodId) errors.push("Period id is required.");
  if (!payload.publishId) errors.push("Publish id is required.");
  if (!payload.rollbackSnapshotId) errors.push("Rollback snapshot id is required.");
  if (!payload.restoredVersionId) errors.push("Restored version id is required.");
  if (!payload.confirmedBy) errors.push("Confirmed by is required.");
  if (payload.typedConfirmation !== "ROLLBACK SCHEDULE") errors.push('Typed confirmation must be "ROLLBACK SCHEDULE".');
  return errors;
}

export class SchedulingRollbackLiveAdapter {
  constructor(private readonly store: SchedulingRollbackLiveStore) {}

  async rollback(payload: SchedulingRollbackLivePayload): Promise<SchedulingRollbackLiveResult> {
    const errors = validateRollback(payload);
    const snapshotPath = `schedulingRollbackSnapshots/${payload.rollbackSnapshotId}`;
    const activePointerPath = `scheduleActivePeriods/${payload.periodId}`;
    const rollbackAuditId = `rollback-audit-${payload.publishId}`;

    if (errors.length === 0 && !(await this.store.getDocument(snapshotPath))) {
      errors.push("Rollback snapshot is missing.");
    }

    if (errors.length > 0) {
      return {
        rolledBack: false,
        periodId: payload.periodId,
        restoredVersionId: payload.restoredVersionId,
        rollbackAuditId,
        errors,
      };
    }

    const rolledBackAt = new Date().toISOString();
    await this.store.updateDocument(activePointerPath, {
      periodId: payload.periodId,
      activeVersionId: payload.restoredVersionId,
      restoredFromPublishId: payload.publishId,
      rollbackSnapshotId: payload.rollbackSnapshotId,
      rolledBackBy: payload.confirmedBy,
      rolledBackAt,
    });
    await this.store.setDocument(`${activePointerPath}/audit/${rollbackAuditId}`, {
      auditId: rollbackAuditId,
      action: "schedule_rolled_back",
      periodId: payload.periodId,
      publishId: payload.publishId,
      rollbackSnapshotId: payload.rollbackSnapshotId,
      restoredVersionId: payload.restoredVersionId,
      createdBy: payload.confirmedBy,
      createdAt: rolledBackAt,
    });

    return {
      rolledBack: true,
      periodId: payload.periodId,
      restoredVersionId: payload.restoredVersionId,
      rollbackAuditId,
      errors: [],
    };
  }
}
