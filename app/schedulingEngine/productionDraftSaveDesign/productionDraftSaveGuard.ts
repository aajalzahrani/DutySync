import { PRODUCTION_DRAFT_SAVE_DESIGN_FLAGS } from "./productionDraftSaveDesignFlags";

export interface ProductionDraftSaveGuardDecision {
  designOnly: true;
  guardClosed: true;
  canWriteProductionDraft: false;
  canReadProductionDraft: false;
  canShowSaveButton: false;
  canApprove: false;
  canWriteAudit: false;
  canExecuteRollback: false;
  canCreateAssignments: false;
  canMutateWorkspace: false;
  canPublish: false;
  guardLines: readonly string[];
}

export function buildProductionDraftSaveGuardDecision(): ProductionDraftSaveGuardDecision {
  return {
    designOnly: true,
    guardClosed: true,
    canWriteProductionDraft: false,
    canReadProductionDraft: false,
    canShowSaveButton: false,
    canApprove: false,
    canWriteAudit: false,
    canExecuteRollback: false,
    canCreateAssignments: false,
    canMutateWorkspace: false,
    canPublish: false,
    guardLines: [
      `Production write enabled: ${PRODUCTION_DRAFT_SAVE_DESIGN_FLAGS.productionWriteEnabled}`,
      `Production read enabled: ${PRODUCTION_DRAFT_SAVE_DESIGN_FLAGS.productionReadEnabled}`,
      `Save button enabled: ${PRODUCTION_DRAFT_SAVE_DESIGN_FLAGS.saveButtonEnabled}`,
      `Approval enabled: ${PRODUCTION_DRAFT_SAVE_DESIGN_FLAGS.approvalEnabled}`,
      `Audit write enabled: ${PRODUCTION_DRAFT_SAVE_DESIGN_FLAGS.auditWriteEnabled}`,
      `Rollback execution enabled: ${PRODUCTION_DRAFT_SAVE_DESIGN_FLAGS.rollbackExecutionEnabled}`,
      `Assignment creation enabled: ${PRODUCTION_DRAFT_SAVE_DESIGN_FLAGS.assignmentCreationEnabled}`,
      `Workspace mutation enabled: ${PRODUCTION_DRAFT_SAVE_DESIGN_FLAGS.workspaceMutationEnabled}`,
      `Publish enabled: ${PRODUCTION_DRAFT_SAVE_DESIGN_FLAGS.publishEnabled}`,
    ],
  };
}
