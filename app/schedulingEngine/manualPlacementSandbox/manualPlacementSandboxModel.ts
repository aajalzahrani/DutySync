import { createLocalScheduleBoardPreview, type LocalScheduleBoardShiftName } from "../localScheduleBoard";

export interface ManualPlacementPreviewEmployee {
  employeeId: string;
  displayName: string;
  eligibleShiftNames: readonly LocalScheduleBoardShiftName[];
  localOnly: true;
  fromProductionEmployeeRecord: false;
}

export interface ManualPlacementPreviewPlacement {
  id: string;
  dateIso: string;
  shiftName: LocalScheduleBoardShiftName;
  employeeId: string;
  localOnly: true;
  assignmentCreationEnabled: false;
  workspaceMutationEnabled: false;
  firebaseWriteEnabled: false;
  publishEnabled: false;
}

export interface ManualPlacementSandbox {
  id: string;
  localOnly: true;
  dryRunOnly: true;
  placementPreviewOnly: true;
  canSelectRealEmployee: false;
  canCreateAssignmentDraft: false;
  canCreateAssignment: false;
  canMutateWorkspace: false;
  canWriteFirebase: false;
  canPublish: false;
  employees: readonly ManualPlacementPreviewEmployee[];
  placements: readonly ManualPlacementPreviewPlacement[];
}

export function createManualPlacementSandboxPreview(): ManualPlacementSandbox {
  const board = createLocalScheduleBoardPreview();
  const firstDay = board.cells[0]?.dateIso ?? "2026-01-01";

  return {
    id: "manual-placement-sandbox-preview",
    localOnly: true,
    dryRunOnly: true,
    placementPreviewOnly: true,
    canSelectRealEmployee: false,
    canCreateAssignmentDraft: false,
    canCreateAssignment: false,
    canMutateWorkspace: false,
    canWriteFirebase: false,
    canPublish: false,
    employees: [
      {
        employeeId: "000001",
        displayName: "Preview Employee 000001",
        eligibleShiftNames: ["Day", "Admin"],
        localOnly: true,
        fromProductionEmployeeRecord: false,
      },
      {
        employeeId: "000002",
        displayName: "Preview Employee 000002",
        eligibleShiftNames: ["Night"],
        localOnly: true,
        fromProductionEmployeeRecord: false,
      },
      {
        employeeId: "000003",
        displayName: "Preview Employee 000003",
        eligibleShiftNames: ["Day", "Night"],
        localOnly: true,
        fromProductionEmployeeRecord: false,
      },
    ],
    placements: [
      {
        id: "placement-preview-001",
        dateIso: firstDay,
        shiftName: "Day",
        employeeId: "000001",
        localOnly: true,
        assignmentCreationEnabled: false,
        workspaceMutationEnabled: false,
        firebaseWriteEnabled: false,
        publishEnabled: false,
      },
    ],
  };
}
