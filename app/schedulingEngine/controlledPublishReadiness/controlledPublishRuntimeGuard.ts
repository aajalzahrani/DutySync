import { getControlledPublishFlagState } from "./controlledPublishFlags";

export interface ControlledPublishRuntimeGuard {
  localOnly: true;
  guardClosed: true;
  canExecutePublish: false;
  canMutateWorkspace: false;
  canWriteFirebase: false;
  canCreateAssignments: false;
  canWriteAudit: false;
  canExecuteRollback: false;
  canWriteProductionSchedule: false;
  guardLines: readonly string[];
}

export function buildControlledPublishRuntimeGuard(): ControlledPublishRuntimeGuard {
  const flags = getControlledPublishFlagState();

  return {
    localOnly: true,
    guardClosed: true,
    canExecutePublish: false,
    canMutateWorkspace: false,
    canWriteFirebase: false,
    canCreateAssignments: false,
    canWriteAudit: false,
    canExecuteRollback: false,
    canWriteProductionSchedule: false,
    guardLines: [
      `Publish flag enabled: ${flags.enabled}`,
      `Publish command enabled: ${flags.publishCommandEnabled}`,
      `Workspace mutation allowed: ${flags.workspaceMutationAllowed}`,
      `Firebase write allowed: ${flags.firebaseWriteAllowed}`,
      `Assignment creation allowed: ${flags.assignmentCreationAllowed}`,
      `Audit write allowed: ${flags.auditWriteAllowed}`,
      `Rollback execution allowed: ${flags.rollbackExecutionAllowed}`,
      `Production schedule write allowed: ${flags.productionScheduleWriteAllowed}`,
    ],
  };
}

export function assertControlledPublishRuntimeGuardClosed(): true {
  const guard = buildControlledPublishRuntimeGuard();

  if (
    guard.canExecutePublish ||
    guard.canMutateWorkspace ||
    guard.canWriteFirebase ||
    guard.canCreateAssignments ||
    guard.canWriteAudit ||
    guard.canExecuteRollback ||
    guard.canWriteProductionSchedule
  ) {
    throw new Error("Controlled publish runtime guard must remain closed.");
  }

  return true;
}
