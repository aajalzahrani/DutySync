export const EMULATOR_DRAFT_ADAPTER_FLAGS = {
  adapterEnabled: false,
  firebaseSdkImportIsolated: true,
  emulatorWriteEnabled: false,
  emulatorReadEnabled: false,
  emulatorListEnabled: false,
  emulatorVersioningEnabled: false,
  productionWriteEnabled: false,
  productionReadEnabled: false,
  visibleSaveButtonEnabled: false,
  approvalEnabled: false,
  assignmentCreationEnabled: false,
  workspaceMutationEnabled: false,
  publishEnabled: false,
} as const;

export interface EmulatorDraftAdapterFlagState {
  localOnly: true;
  adapterEnabled: boolean;
  firebaseSdkImportIsolated: boolean;
  emulatorWriteEnabled: boolean;
  emulatorReadEnabled: boolean;
  emulatorListEnabled: boolean;
  emulatorVersioningEnabled: boolean;
  productionWriteEnabled: boolean;
  productionReadEnabled: boolean;
  visibleSaveButtonEnabled: boolean;
  approvalEnabled: boolean;
  assignmentCreationEnabled: boolean;
  workspaceMutationEnabled: boolean;
  publishEnabled: boolean;
}

export function getEmulatorDraftAdapterFlagState(): EmulatorDraftAdapterFlagState {
  return {
    localOnly: true,
    adapterEnabled: EMULATOR_DRAFT_ADAPTER_FLAGS.adapterEnabled,
    firebaseSdkImportIsolated: EMULATOR_DRAFT_ADAPTER_FLAGS.firebaseSdkImportIsolated,
    emulatorWriteEnabled: EMULATOR_DRAFT_ADAPTER_FLAGS.emulatorWriteEnabled,
    emulatorReadEnabled: EMULATOR_DRAFT_ADAPTER_FLAGS.emulatorReadEnabled,
    emulatorListEnabled: EMULATOR_DRAFT_ADAPTER_FLAGS.emulatorListEnabled,
    emulatorVersioningEnabled: EMULATOR_DRAFT_ADAPTER_FLAGS.emulatorVersioningEnabled,
    productionWriteEnabled: EMULATOR_DRAFT_ADAPTER_FLAGS.productionWriteEnabled,
    productionReadEnabled: EMULATOR_DRAFT_ADAPTER_FLAGS.productionReadEnabled,
    visibleSaveButtonEnabled: EMULATOR_DRAFT_ADAPTER_FLAGS.visibleSaveButtonEnabled,
    approvalEnabled: EMULATOR_DRAFT_ADAPTER_FLAGS.approvalEnabled,
    assignmentCreationEnabled: EMULATOR_DRAFT_ADAPTER_FLAGS.assignmentCreationEnabled,
    workspaceMutationEnabled: EMULATOR_DRAFT_ADAPTER_FLAGS.workspaceMutationEnabled,
    publishEnabled: EMULATOR_DRAFT_ADAPTER_FLAGS.publishEnabled,
  };
}
