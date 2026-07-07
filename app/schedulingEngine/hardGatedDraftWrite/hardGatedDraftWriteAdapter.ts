import { buildHardGatedDraftRuntimeGuardDecision } from "./hardGatedDraftRuntimeGuard";
import { buildHardGatedDraftWriteRequestPreview } from "./hardGatedDraftPayloadBuilder";
import type { HardGatedDraftReadResult, HardGatedDraftWriteRequest, HardGatedDraftWriteResult } from "./hardGatedDraftWriteTypes";

export interface HardGatedDraftWriteAdapter {
  name: "hardGatedDraftWriteAdapter";
  localOnly: true;
  isolatedAdapter: true;
  firebaseSdkImported: false;
  canWriteEmulator: false;
  canWriteProduction: false;
  canReadProduction: false;
  canCreateAssignments: false;
  canPublish: false;
}

export function createHardGatedDraftWriteAdapter(): HardGatedDraftWriteAdapter {
  return {
    name: "hardGatedDraftWriteAdapter",
    localOnly: true,
    isolatedAdapter: true,
    firebaseSdkImported: false,
    canWriteEmulator: false,
    canWriteProduction: false,
    canReadProduction: false,
    canCreateAssignments: false,
    canPublish: false,
  };
}

export function previewHardGatedDraftWrite(
  request: HardGatedDraftWriteRequest = buildHardGatedDraftWriteRequestPreview(),
): HardGatedDraftWriteResult {
  const guard = buildHardGatedDraftRuntimeGuardDecision();

  return {
    localOnly: true,
    dryRunOnly: true,
    attempted: false,
    saved: false,
    mode: request.mode,
    blockedBy:
      guard.mode === "disabled"
        ? "hard_gate_closed"
        : request.mode === "emulator_only"
          ? "emulator_not_enabled"
          : "production_blocked",
    message: `Draft write for ${request.payload.draftId} is blocked. ${guard.decisionLines.join(" ")}`,
  };
}

export function previewHardGatedDraftRead(): HardGatedDraftReadResult {
  return {
    localOnly: true,
    dryRunOnly: true,
    attempted: false,
    loaded: false,
    blockedBy: "read_gate_closed",
    message: "Draft read is blocked because production and emulator reads are disabled.",
  };
}
