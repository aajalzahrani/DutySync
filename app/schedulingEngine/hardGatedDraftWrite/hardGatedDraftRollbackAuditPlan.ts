export interface HardGatedDraftRollbackAuditPlan {
  localOnly: true;
  planOnly: true;
  rollbackExecutionEnabled: false;
  auditWriteEnabled: false;
  publishRollbackEnabled: false;
  planLines: readonly string[];
}

export function buildHardGatedDraftRollbackAuditPlan(): HardGatedDraftRollbackAuditPlan {
  return {
    localOnly: true,
    planOnly: true,
    rollbackExecutionEnabled: false,
    auditWriteEnabled: false,
    publishRollbackEnabled: false,
    planLines: [
      "Rollback is required before any future production write.",
      "Audit write is required before any future production write.",
      "This phase executes neither rollback nor audit writes.",
      "Publish rollback remains separate and disabled.",
    ],
  };
}
