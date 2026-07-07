import { assertControlledDraftWriteHardGateClosed, buildControlledDraftWriteHardGateState } from "./controlledDraftWriteHardGate";

export interface ControlledDraftWriteGuardDecision {
  localOnly: true;
  dryRunOnly: true;
  writeAttemptAllowed: false;
  guardClosed: true;
  firebaseWriteEnabled: false;
  reasonLines: readonly string[];
}

export function buildControlledDraftWriteGuardDecision(): ControlledDraftWriteGuardDecision {
  const gate = buildControlledDraftWriteHardGateState();
  assertControlledDraftWriteHardGateClosed();

  return {
    localOnly: true,
    dryRunOnly: true,
    writeAttemptAllowed: false,
    guardClosed: true,
    firebaseWriteEnabled: false,
    reasonLines: [
      `Gate enabled: ${gate.enabled}`,
      `Firebase SDK import allowed: ${gate.firebaseSdkImportAllowed}`,
      `Firebase write allowed: ${gate.firebaseWriteAllowed}`,
      `Emulator write allowed: ${gate.emulatorWriteAllowed}`,
      `Production write allowed: ${gate.productionWriteAllowed}`,
      gate.reason,
    ],
  };
}
