import {
  createLocalScheduleBoardPreview,
  type LocalScheduleBoardCell,
  type LocalScheduleBoardCellStatus,
} from "../localScheduleBoard";
import { createManualPlacementSandboxPreview } from "./manualPlacementSandboxModel";

export interface ManualPlacementMergedBoardCell extends LocalScheduleBoardCell {
  previewPlacedEmployeeIds: readonly string[];
  previewPlacementCount: number;
  previewGapAfterPlacement: number;
  previewStatus: LocalScheduleBoardCellStatus;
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

function resolvePreviewStatus(
  requiredStaff: number,
  previewGapAfterPlacement: number,
): LocalScheduleBoardCellStatus {
  if (requiredStaff === 0) {
    return "not_required";
  }

  return previewGapAfterPlacement > 0 ? "open_gap" : "covered_preview";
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
        previewStatus: resolvePreviewStatus(cell.requiredStaff, previewGapAfterPlacement),
      };
    }),
  };
}
