import { getHardGatedDraftWriteFlagState } from "./hardGatedDraftWriteFlags";
import type { HardGatedDraftWriteMode } from "./hardGatedDraftWriteTypes";

export interface HardGatedDraftRuntimeGuardDecision {
  localOnly: true;
  mode: HardGatedDraftWriteMode;
  canImportFirebaseSdk: false;
  canWriteEmulator: false;
  canWriteProduction: false;
  canReadProduction: false;
  canShowSaveButton: false;
  canCreateAssignments: false;
  canPublish: false;
  decisionLines: readonly string[];
}

export function buildHardGatedDraftRuntimeGuardDecision(): HardGatedDraftRuntimeGuardDecision {
  const flags = getHardGatedDraftWriteFlagState();

  return {
    localOnly: true,
    mode: flags.enabled ? "production_blocked" : "disabled",
    canImportFirebaseSdk: false,
    canWriteEmulator: false,
    canWriteProduction: false,
    canReadProduction: false,
    canShowSaveButton: false,
    canCreateAssignments: false,
    canPublish: false,
    decisionLines: [
      `Gate enabled: ${flags.enabled}`,
      `Firebase SDK import allowed: ${flags.firebaseSdkImportAllowed}`,
      `Emulator write allowed: ${flags.emulatorWriteAllowed}`,
      `Production write allowed: ${flags.productionWriteAllowed}`,
      `Production read allowed: ${flags.productionReadAllowed}`,
      `Visible Save button allowed: ${flags.visibleSaveButtonAllowed}`,
      "Runtime guard blocks all IO by default.",
    ],
  };
}

export function assertHardGatedDraftRuntimeGuardClosed(): true {
  const decision = buildHardGatedDraftRuntimeGuardDecision();

  if (
    decision.canImportFirebaseSdk ||
    decision.canWriteEmulator ||
    decision.canWriteProduction ||
    decision.canReadProduction ||
    decision.canShowSaveButton ||
    decision.canCreateAssignments ||
    decision.canPublish
  ) {
    throw new Error("Hard-gated draft runtime guard must remain closed.");
  }

  return true;
}
