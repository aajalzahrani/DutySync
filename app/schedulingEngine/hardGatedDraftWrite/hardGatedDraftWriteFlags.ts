export const HARD_GATED_DRAFT_WRITE_FLAGS = {
  enabled: false,
  firebaseSdkImportAllowed: false,
  emulatorWriteAllowed: false,
  productionWriteAllowed: false,
  productionReadAllowed: false,
  visibleSaveButtonAllowed: false,
  assignmentCreationAllowed: false,
  publishAllowed: false,
} as const;

export interface HardGatedDraftWriteFlagState {
  localOnly: true;
  enabled: false;
  firebaseSdkImportAllowed: false;
  emulatorWriteAllowed: false;
  productionWriteAllowed: false;
  productionReadAllowed: false;
  visibleSaveButtonAllowed: false;
  assignmentCreationAllowed: false;
  publishAllowed: false;
}

export function getHardGatedDraftWriteFlagState(): HardGatedDraftWriteFlagState {
  return {
    localOnly: true,
    enabled: HARD_GATED_DRAFT_WRITE_FLAGS.enabled,
    firebaseSdkImportAllowed: HARD_GATED_DRAFT_WRITE_FLAGS.firebaseSdkImportAllowed,
    emulatorWriteAllowed: HARD_GATED_DRAFT_WRITE_FLAGS.emulatorWriteAllowed,
    productionWriteAllowed: HARD_GATED_DRAFT_WRITE_FLAGS.productionWriteAllowed,
    productionReadAllowed: HARD_GATED_DRAFT_WRITE_FLAGS.productionReadAllowed,
    visibleSaveButtonAllowed: HARD_GATED_DRAFT_WRITE_FLAGS.visibleSaveButtonAllowed,
    assignmentCreationAllowed: HARD_GATED_DRAFT_WRITE_FLAGS.assignmentCreationAllowed,
    publishAllowed: HARD_GATED_DRAFT_WRITE_FLAGS.publishAllowed,
  };
}
