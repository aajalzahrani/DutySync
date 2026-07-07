export interface ControlledDraftRollbackPlan {
  localOnly: true;
  designOnly: true;
  rollbackRequiredBeforeWrite: true;
  rollbackExecutionEnabled: false;
  firebaseDeleteEnabled: false;
  rollbackLines: readonly string[];
}

export function buildControlledDraftRollbackPlan(): ControlledDraftRollbackPlan {
  return {
    localOnly: true,
    designOnly: true,
    rollbackRequiredBeforeWrite: true,
    rollbackExecutionEnabled: false,
    firebaseDeleteEnabled: false,
    rollbackLines: [
      "Future persistence must define rollback before real writes.",
      "Rollback execution is not implemented here.",
      "No Firebase delete is enabled.",
      "Draft versioning should support safe rollback review.",
    ],
  };
}
