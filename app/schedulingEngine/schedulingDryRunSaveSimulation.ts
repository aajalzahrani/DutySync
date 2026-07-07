import { buildSchedulingDryRunPersistencePayload } from "./schedulingDryRunPersistencePayload";

export type SchedulingDryRunSaveSimulationStatus =
  | "simulated_blocked"
  | "payload_preview_ready";

export interface SchedulingDryRunSaveSimulation {
  dryRunOnly: true;
  status: SchedulingDryRunSaveSimulationStatus;
  wouldTargetCollection: string;
  wouldWriteDocumentId: string;
  canExecuteWrite: false;
  canReadBack: false;
  canDelete: false;
  canApprove: false;
  canAssign: false;
  canPublish: false;
  simulationLines: readonly string[];
}

export function buildSchedulingDryRunSaveSimulation(): SchedulingDryRunSaveSimulation {
  const payload = buildSchedulingDryRunPersistencePayload();

  return {
    dryRunOnly: true,
    status: payload.payload.cells.length > 0 ? "payload_preview_ready" : "simulated_blocked",
    wouldTargetCollection: payload.targetCollectionName,
    wouldWriteDocumentId: payload.payload.id,
    canExecuteWrite: false,
    canReadBack: false,
    canDelete: false,
    canApprove: false,
    canAssign: false,
    canPublish: false,
    simulationLines: [
      "This simulates what a future save payload might look like.",
      "It does not call Firebase.",
      "It does not create a document.",
      "It does not read back a document.",
      "It does not approve the draft.",
      "It does not create assignments.",
      "It does not publish schedules.",
    ],
  };
}
