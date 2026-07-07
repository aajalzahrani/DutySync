import { buildSchedulingDisabledPersistenceCommandPlan } from "./schedulingDisabledPersistenceCommand";
import { buildSchedulingDraftVersioningReadiness } from "./schedulingDraftVersioningReadiness";
import { buildSchedulingDryRunPersistencePayload } from "./schedulingDryRunPersistencePayload";
import { buildSchedulingDryRunSaveSimulation } from "./schedulingDryRunSaveSimulation";

export interface SchedulingSafePersistencePrepReviewModel {
  title: string;
  subtitle: string;
  dryRunOnly: true;
  canExecuteWrite: false;
  canReadBack: false;
  canDelete: false;
  canApprove: false;
  canAssign: false;
  canPublish: false;
  payloadCellCount: number;
  targetCollectionName: string;
  previewVersion: number;
  commandCount: number;
  safetyLines: readonly string[];
  payloadLines: readonly string[];
  simulationLines: readonly string[];
  commandLines: readonly string[];
  versioningLines: readonly string[];
}

export function buildSchedulingSafePersistencePrepReviewModel(): SchedulingSafePersistencePrepReviewModel {
  const payload = buildSchedulingDryRunPersistencePayload();
  const simulation = buildSchedulingDryRunSaveSimulation();
  const commandPlan = buildSchedulingDisabledPersistenceCommandPlan();
  const versioning = buildSchedulingDraftVersioningReadiness();

  return {
    title: "Safe Persistence Preparation",
    subtitle: "Dry-run payload preview, disabled commands, and versioning readiness. No Firebase execution.",
    dryRunOnly: true,
    canExecuteWrite: false,
    canReadBack: false,
    canDelete: false,
    canApprove: false,
    canAssign: false,
    canPublish: false,
    payloadCellCount: payload.payload.cells.length,
    targetCollectionName: payload.targetCollectionName,
    previewVersion: versioning.currentPreviewVersion,
    commandCount: commandPlan.commands.length,
    safetyLines: [
      "No Firebase SDK import.",
      "No Firestore read/write/delete.",
      "No save button.",
      "No approval action.",
      "No assignment or assignment draft.",
      "No workspace mutation.",
      "No publish path.",
    ],
    payloadLines: payload.summaryLines,
    simulationLines: simulation.simulationLines,
    commandLines: commandPlan.lines,
    versioningLines: [...versioning.futureRules, ...versioning.blockerLines],
  };
}
