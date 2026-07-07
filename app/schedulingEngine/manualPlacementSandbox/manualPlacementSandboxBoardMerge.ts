import { createLocalScheduleBoardPreview, type LocalScheduleBoardCell } from "../localScheduleBoard";
import { createManualPlacementSandboxPreview } from "./manualPlacementSandboxModel";

export interface ManualPlacementMergedBoardCell extends LocalScheduleBoardCell {
  previewPlacedEmployeeIds: readonly string[];
  previewPlacementCount: number;
  previewGapAfterPlacement: number;
}

export interface ManualPlacementMergedBoard {
  localOnly: true;
  dryRunOnly: true;
  assignmentCreationEnabled: false;
  workspaceMutationEnabled: false;
  firebaseWriteEnabled: false;
  publishEnabled: false;
  cells: readonly ManualPlacementMergedBoardCell[];
}

export function buildManualPlacementMergedBoard(): ManualPlacementMergedBoard {
  const board = createLocalScheduleBoardPreview();
  const sandbox = createManualPlacementSandboxPreview();

  return {
    localOnly: true,
    dryRunOnly: true,
    assignmentCreationEnabled: false,
    workspaceMutationEnabled: false,
    firebaseWriteEnabled: false,
    publishEnabled: false,
    cells: board.cells.map((cell): ManualPlacementMergedBoardCell => {
      const placements = sandbox.placements.filter(
        (placement) => placement.dateIso === cell.dateIso && placement.shiftName === cell.shiftName,
      );
      const previewPlacedEmployeeIds = placements.map((placement) => placement.employeeId);
      const previewGapAfterPlacement = Math.max(cell.requiredStaff - previewPlacedEmployeeIds.length, 0);

      return {
        ...cell,
        previewPlacedEmployeeIds,
        previewPlacementCount: previewPlacedEmployeeIds.length,
        previewGapAfterPlacement,
      };
    }),
  };
}
