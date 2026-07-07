export const CONTROLLED_DRAFT_WRITE_HARD_GATE = {
  enabled: false,
  firebaseSdkImportAllowed: false,
  firebaseReadAllowed: false,
  firebaseWriteAllowed: false,
  emulatorWriteAllowed: false,
  productionWriteAllowed: false,
  assignmentCreationAllowed: false,
  publishAllowed: false,
} as const;

export interface ControlledDraftWriteHardGateState {
  localOnly: true;
  gateName: "controlledDraftWriteHardGate";
  enabled: false;
  firebaseSdkImportAllowed: false;
  firebaseReadAllowed: false;
  firebaseWriteAllowed: false;
  emulatorWriteAllowed: false;
  productionWriteAllowed: false;
  assignmentCreationAllowed: false;
  publishAllowed: false;
  reason: string;
}

export function buildControlledDraftWriteHardGateState(): ControlledDraftWriteHardGateState {
  return {
    localOnly: true,
    gateName: "controlledDraftWriteHardGate",
    enabled: CONTROLLED_DRAFT_WRITE_HARD_GATE.enabled,
    firebaseSdkImportAllowed: CONTROLLED_DRAFT_WRITE_HARD_GATE.firebaseSdkImportAllowed,
    firebaseReadAllowed: CONTROLLED_DRAFT_WRITE_HARD_GATE.firebaseReadAllowed,
    firebaseWriteAllowed: CONTROLLED_DRAFT_WRITE_HARD_GATE.firebaseWriteAllowed,
    emulatorWriteAllowed: CONTROLLED_DRAFT_WRITE_HARD_GATE.emulatorWriteAllowed,
    productionWriteAllowed: CONTROLLED_DRAFT_WRITE_HARD_GATE.productionWriteAllowed,
    assignmentCreationAllowed: CONTROLLED_DRAFT_WRITE_HARD_GATE.assignmentCreationAllowed,
    publishAllowed: CONTROLLED_DRAFT_WRITE_HARD_GATE.publishAllowed,
    reason: "Hard gate remains disabled until a separate Codex-reviewed Firebase phase.",
  };
}

export function assertControlledDraftWriteHardGateClosed(): true {
  const gate = buildControlledDraftWriteHardGateState();

  if (
    gate.enabled ||
    gate.firebaseSdkImportAllowed ||
    gate.firebaseReadAllowed ||
    gate.firebaseWriteAllowed ||
    gate.emulatorWriteAllowed ||
    gate.productionWriteAllowed ||
    gate.assignmentCreationAllowed ||
    gate.publishAllowed
  ) {
    throw new Error("Controlled draft write hard gate must remain closed.");
  }

  return true;
}
