import type { ManualPlanningWorkspace } from "./manualPlanningWorkspaceModel";
import { summarizeManualPlanningWorkspace } from "./manualPlanningWorkspaceModel";

export interface ManualPlanningWorkspaceReadiness {
  localOnly: true;
  readyForDisplay: boolean;
  readyForManualAssignments: false;
  readyForAutoScheduling: false;
  readyForFirebase: false;
  blockers: string[];
  warnings: string[];
}

export function evaluateManualPlanningWorkspaceReadiness(
  workspace: ManualPlanningWorkspace,
): ManualPlanningWorkspaceReadiness {
  const summary = summarizeManualPlanningWorkspace(workspace);
  const blockers: string[] = [];
  const warnings: string[] = [];

  if (!workspace.localOnly) {
    blockers.push("Workspace must remain local-only.");
  }

  if (workspace.assignmentsAllowed) {
    blockers.push("Assignments must remain disabled in this sprint.");
  }

  if (workspace.autoSchedulingAllowed) {
    blockers.push("Auto scheduling must remain disabled.");
  }

  if (workspace.firebaseAllowed) {
    blockers.push("Firebase must remain disabled.");
  }

  if (summary.totalSlots === 0) {
    blockers.push("Workspace has no slots.");
  }

  if (summary.notReadySlots > 0) {
    warnings.push("Some slots are not ready because coverage targets are missing.");
  }

  if (summary.totalRequiredStaff === 0) {
    warnings.push("No required staffing targets entered yet.");
  }

  return {
    localOnly: true,
    readyForDisplay: blockers.length === 0,
    readyForManualAssignments: false,
    readyForAutoScheduling: false,
    readyForFirebase: false,
    blockers,
    warnings,
  };
}
