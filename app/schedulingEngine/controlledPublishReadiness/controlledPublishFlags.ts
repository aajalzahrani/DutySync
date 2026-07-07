export const CONTROLLED_PUBLISH_FLAGS = {
  enabled: false,
  publishCommandEnabled: false,
  workspaceMutationAllowed: false,
  firebaseWriteAllowed: false,
  assignmentCreationAllowed: false,
  auditWriteAllowed: false,
  rollbackExecutionAllowed: false,
  productionScheduleWriteAllowed: false,
} as const;

export interface ControlledPublishFlagState {
  localOnly: true;
  enabled: false;
  publishCommandEnabled: false;
  workspaceMutationAllowed: false;
  firebaseWriteAllowed: false;
  assignmentCreationAllowed: false;
  auditWriteAllowed: false;
  rollbackExecutionAllowed: false;
  productionScheduleWriteAllowed: false;
}

export function getControlledPublishFlagState(): ControlledPublishFlagState {
  return {
    localOnly: true,
    enabled: CONTROLLED_PUBLISH_FLAGS.enabled,
    publishCommandEnabled: CONTROLLED_PUBLISH_FLAGS.publishCommandEnabled,
    workspaceMutationAllowed: CONTROLLED_PUBLISH_FLAGS.workspaceMutationAllowed,
    firebaseWriteAllowed: CONTROLLED_PUBLISH_FLAGS.firebaseWriteAllowed,
    assignmentCreationAllowed: CONTROLLED_PUBLISH_FLAGS.assignmentCreationAllowed,
    auditWriteAllowed: CONTROLLED_PUBLISH_FLAGS.auditWriteAllowed,
    rollbackExecutionAllowed: CONTROLLED_PUBLISH_FLAGS.rollbackExecutionAllowed,
    productionScheduleWriteAllowed: CONTROLLED_PUBLISH_FLAGS.productionScheduleWriteAllowed,
  };
}
