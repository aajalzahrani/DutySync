import { createManualPlacementSandboxPreview } from "../manualPlacementSandbox";
import type { LocalBoardEditorPlacement, LocalBoardEditorPreviewEmployee, LocalBoardEditorState } from "./localBoardEditorTypes";

function toEditorEmployee(employee: {
  employeeId: string;
  displayName: string;
  eligibleShiftNames: readonly ("Day" | "Night" | "Admin")[];
}): LocalBoardEditorPreviewEmployee {
  return {
    employeeId: employee.employeeId,
    displayName: employee.displayName,
    eligibleShiftNames: employee.eligibleShiftNames,
    localOnly: true,
    fromProductionEmployeeRecord: false,
  };
}

function toEditorPlacement(placement: {
  id: string;
  dateIso: string;
  shiftName: "Day" | "Night" | "Admin";
  employeeId: string;
}): LocalBoardEditorPlacement {
  return {
    id: placement.id,
    dateIso: placement.dateIso,
    shiftName: placement.shiftName,
    employeeId: placement.employeeId,
    localOnly: true,
    previewOnly: true,
    assignmentCreationEnabled: false,
    workspaceMutationEnabled: false,
    firebaseWriteEnabled: false,
    publishEnabled: false,
  };
}

export function createInitialLocalBoardEditorState(): LocalBoardEditorState {
  const sandbox = createManualPlacementSandboxPreview();

  return {
    localOnly: true,
    dryRunOnly: true,
    canSelectProductionEmployee: false,
    canCreateAssignment: false,
    canWriteFirebase: false,
    canMutateWorkspace: false,
    canPublish: false,
    previewEmployees: sandbox.employees.map(toEditorEmployee),
    placements: sandbox.placements.map(toEditorPlacement),
    lastBlockedReason: null,
    changeCount: 0,
  };
}
