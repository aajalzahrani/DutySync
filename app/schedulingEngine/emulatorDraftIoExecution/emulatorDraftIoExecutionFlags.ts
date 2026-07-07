export const EMULATOR_DRAFT_IO_EXECUTION_FLAGS = {
  defaultClosed: true,
  testOnlyOverrideSupported: true,
  productionWriteSupported: false,
  productionReadSupported: false,
  visibleSaveButtonSupported: false,
  approvalSupported: false,
  assignmentSupported: false,
  workspaceMutationSupported: false,
  publishSupported: false,
} as const;

export interface EmulatorDraftIoExecutionOverride {
  explicitTestOnly: true;
  useEmulatorOnly: true;
  allowCreate: boolean;
  allowRead: boolean;
  allowList: boolean;
  allowVersion: boolean;
  allowProductionWrite: false;
  allowProductionRead: false;
  allowVisibleSaveButton: false;
  allowApproval: false;
  allowAssignments: false;
  allowWorkspaceMutation: false;
  allowPublish: false;
}

export function buildClosedEmulatorDraftIoExecutionOverride(): EmulatorDraftIoExecutionOverride {
  return {
    explicitTestOnly: true,
    useEmulatorOnly: true,
    allowCreate: false,
    allowRead: false,
    allowList: false,
    allowVersion: false,
    allowProductionWrite: false,
    allowProductionRead: false,
    allowVisibleSaveButton: false,
    allowApproval: false,
    allowAssignments: false,
    allowWorkspaceMutation: false,
    allowPublish: false,
  };
}
