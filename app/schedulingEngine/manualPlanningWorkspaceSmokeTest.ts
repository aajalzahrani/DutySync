import { buildManualPlanningWorkspaceAudit } from "./manualPlanningWorkspaceAudit";
import {
  buildManualPlanningWorkspace,
  summarizeManualPlanningWorkspace,
} from "./manualPlanningWorkspaceModel";
import { buildManualPlanningWorkspacePreviewModel } from "./manualPlanningWorkspacePreviewModel";
import { evaluateManualPlanningWorkspaceReadiness } from "./manualPlanningWorkspaceReadiness";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Manual planning workspace smoke test failed: ${message}`);
  }
}

export function runManualPlanningWorkspaceSmokeTest(): void {
  const workspace = buildManualPlanningWorkspace();
  assert(workspace.localOnly, "Workspace should be local-only.");
  assert(!workspace.assignmentsAllowed, "Assignments should be disabled.");
  assert(!workspace.autoSchedulingAllowed, "Auto scheduling should be disabled.");
  assert(!workspace.firebaseAllowed, "Firebase should be disabled.");
  assert(workspace.slots.length === 21, "Seven-day workspace should include Day/Night/Admin slots.");
  assert(workspace.slots.every((slot) => slot.assignedEmployeeIds.length === 0), "No slot should contain assignments.");

  const summary = summarizeManualPlanningWorkspace(workspace);
  assert(summary.totalFilledStaff === 0, "Filled staff should remain zero.");
  assert(summary.totalRequiredStaff === 0, "Placeholder workspace should not have required staff yet.");
  assert(summary.notReadySlots === 21, "All placeholder slots should be not ready.");

  const readiness = evaluateManualPlanningWorkspaceReadiness(workspace);
  assert(readiness.readyForDisplay, "Workspace should be ready for locked/local preview display.");
  assert(!readiness.readyForManualAssignments, "Workspace should not be ready for assignments.");
  assert(!readiness.readyForAutoScheduling, "Workspace should not be ready for auto scheduling.");
  assert(!readiness.readyForFirebase, "Workspace should not be ready for Firebase.");

  const audit = buildManualPlanningWorkspaceAudit();
  assert(!audit.assignmentsCreated, "Audit should confirm no assignments.");
  assert(!audit.scheduleGenerated, "Audit should confirm no generated schedule.");
  assert(!audit.firebaseWrites, "Audit should confirm no Firebase writes.");

  const preview = buildManualPlanningWorkspacePreviewModel();
  assert(preview.readyForDisplay, "Preview model should be display-ready.");
  assert(preview.sampleSlots.length > 0, "Preview model should include sample slots.");
  assert(!preview.readyForManualAssignments, "Preview should not allow manual assignments.");
}
