import { getEmulatorDraftAdapterFlagState } from "./emulatorDraftAdapterFlags";

export interface EmulatorDraftAdapterGuardDecision {
  localOnly: true;
  guardClosed: true;
  firebaseSdkImportIsolated: true;
  canUseEmulatorWrite: false;
  canUseEmulatorRead: false;
  canUseEmulatorList: false;
  canUseEmulatorVersioning: false;
  canUseProductionWrite: false;
  canUseProductionRead: false;
  canShowSaveButton: false;
  canApprove: false;
  canCreateAssignments: false;
  canMutateWorkspace: false;
  canPublish: false;
  guardLines: readonly string[];
}

export function buildEmulatorDraftAdapterGuardDecision(): EmulatorDraftAdapterGuardDecision {
  const flags = getEmulatorDraftAdapterFlagState();

  return {
    localOnly: true,
    guardClosed: true,
    firebaseSdkImportIsolated: true,
    canUseEmulatorWrite: false,
    canUseEmulatorRead: false,
    canUseEmulatorList: false,
    canUseEmulatorVersioning: false,
    canUseProductionWrite: false,
    canUseProductionRead: false,
    canShowSaveButton: false,
    canApprove: false,
    canCreateAssignments: false,
    canMutateWorkspace: false,
    canPublish: false,
    guardLines: [
      `Adapter enabled: ${flags.adapterEnabled}`,
      `Firebase SDK import isolated: ${flags.firebaseSdkImportIsolated}`,
      `Emulator write enabled: ${flags.emulatorWriteEnabled}`,
      `Emulator read enabled: ${flags.emulatorReadEnabled}`,
      `Emulator list enabled: ${flags.emulatorListEnabled}`,
      `Emulator versioning enabled: ${flags.emulatorVersioningEnabled}`,
      `Production write enabled: ${flags.productionWriteEnabled}`,
      `Production read enabled: ${flags.productionReadEnabled}`,
      `Visible Save button enabled: ${flags.visibleSaveButtonEnabled}`,
      `Approval enabled: ${flags.approvalEnabled}`,
      `Assignment creation enabled: ${flags.assignmentCreationEnabled}`,
      `Workspace mutation enabled: ${flags.workspaceMutationEnabled}`,
      `Publish enabled: ${flags.publishEnabled}`,
    ],
  };
}

export function assertEmulatorDraftAdapterGuardClosed(): true {
  const guard = buildEmulatorDraftAdapterGuardDecision();

  if (
    guard.canUseEmulatorWrite ||
    guard.canUseEmulatorRead ||
    guard.canUseEmulatorList ||
    guard.canUseEmulatorVersioning ||
    guard.canUseProductionWrite ||
    guard.canUseProductionRead ||
    guard.canShowSaveButton ||
    guard.canApprove ||
    guard.canCreateAssignments ||
    guard.canMutateWorkspace ||
    guard.canPublish
  ) {
    throw new Error("Isolated emulator draft adapter guard must remain closed.");
  }

  return true;
}
