import { buildManualPlanningWorkspace } from "./manualPlanningWorkspaceModel";
import { evaluateManualPlanningWorkspaceReadiness } from "./manualPlanningWorkspaceReadiness";

export interface ManualPlanningWorkspaceAudit {
  localOnly: true;
  assignmentsCreated: false;
  scheduleGenerated: false;
  firebaseReads: false;
  firebaseWrites: false;
  rosterSyncPublishTouched: false;
  safeForLockedPreview: boolean;
  slotCount: number;
  warnings: readonly string[];
  blockers: readonly string[];
}

export function buildManualPlanningWorkspaceAudit(): ManualPlanningWorkspaceAudit {
  const workspace = buildManualPlanningWorkspace();
  const readiness = evaluateManualPlanningWorkspaceReadiness(workspace);

  return {
    localOnly: true,
    assignmentsCreated: false,
    scheduleGenerated: false,
    firebaseReads: false,
    firebaseWrites: false,
    rosterSyncPublishTouched: false,
    safeForLockedPreview: readiness.readyForDisplay,
    slotCount: workspace.slots.length,
    warnings: readiness.warnings,
    blockers: readiness.blockers,
  };
}
