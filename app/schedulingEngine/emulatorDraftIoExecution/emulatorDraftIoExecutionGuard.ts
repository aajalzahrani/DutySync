import {
  buildClosedEmulatorDraftIoExecutionOverride,
  type EmulatorDraftIoExecutionOverride,
} from "./emulatorDraftIoExecutionFlags";

export interface EmulatorDraftIoExecutionGuardDecision {
  emulatorOnly: true;
  guardClosedByDefault: boolean;
  canCreate: boolean;
  canRead: boolean;
  canList: boolean;
  canVersion: boolean;
  canProductionWrite: false;
  canProductionRead: false;
  canShowSaveButton: false;
  canApprove: false;
  canCreateAssignments: false;
  canMutateWorkspace: false;
  canPublish: false;
  guardLines: readonly string[];
}

export function buildEmulatorDraftIoExecutionGuardDecision(
  override: EmulatorDraftIoExecutionOverride = buildClosedEmulatorDraftIoExecutionOverride(),
): EmulatorDraftIoExecutionGuardDecision {
  const isExplicitTestOnly = override.explicitTestOnly && override.useEmulatorOnly;

  return {
    emulatorOnly: true,
    guardClosedByDefault:
      !override.allowCreate &&
      !override.allowRead &&
      !override.allowList &&
      !override.allowVersion,
    canCreate: isExplicitTestOnly && override.allowCreate,
    canRead: isExplicitTestOnly && override.allowRead,
    canList: isExplicitTestOnly && override.allowList,
    canVersion: isExplicitTestOnly && override.allowVersion,
    canProductionWrite: false,
    canProductionRead: false,
    canShowSaveButton: false,
    canApprove: false,
    canCreateAssignments: false,
    canMutateWorkspace: false,
    canPublish: false,
    guardLines: [
      `Explicit test only: ${override.explicitTestOnly}`,
      `Use emulator only: ${override.useEmulatorOnly}`,
      `Create allowed: ${override.allowCreate}`,
      `Read allowed: ${override.allowRead}`,
      `List allowed: ${override.allowList}`,
      `Version allowed: ${override.allowVersion}`,
      "Production write/read, Save button, approval, assignments, workspace mutation, and publish are never allowed by this guard.",
    ],
  };
}

export function assertEmulatorDraftIoNoProductionPaths(
  decision: EmulatorDraftIoExecutionGuardDecision = buildEmulatorDraftIoExecutionGuardDecision(),
): true {
  if (
    decision.canProductionWrite ||
    decision.canProductionRead ||
    decision.canShowSaveButton ||
    decision.canApprove ||
    decision.canCreateAssignments ||
    decision.canMutateWorkspace ||
    decision.canPublish
  ) {
    throw new Error("Emulator Draft IO must never open production, approval, assignment, workspace, or publish paths.");
  }

  return true;
}
