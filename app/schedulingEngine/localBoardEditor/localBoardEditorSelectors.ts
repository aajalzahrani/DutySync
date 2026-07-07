import {
  createLocalScheduleBoardPreview,
  type LocalScheduleBoardCellStatus,
} from "../localScheduleBoard";
import type { LocalBoardEditorState } from "./localBoardEditorTypes";

export interface LocalBoardEditorMergedCell {
  id: string;
  dateIso: string;
  shiftName: string;
  requiredStaff: number;
  previewPlacedEmployeeIds: readonly string[];
  previewGap: number;
  previewStatus: LocalScheduleBoardCellStatus;
}

export interface LocalBoardEditorSummary {
  localOnly: true;
  dryRunOnly: true;
  previewEmployeeCount: number;
  previewPlacementCount: number;
  boardCellCount: number;
  totalRequiredStaff: number;
  totalPreviewGap: number;
  coveredPreviewCells: number;
  openGapCells: number;
  changeCount: number;
  canCreateAssignment: false;
  canWriteFirebase: false;
  canPublish: false;
  summaryLines: readonly string[];
}

function resolvePreviewStatus(
  requiredStaff: number,
  previewGap: number,
): LocalScheduleBoardCellStatus {
  if (requiredStaff === 0) {
    return "not_required";
  }

  return previewGap > 0 ? "open_gap" : "covered_preview";
}

export function buildLocalBoardEditorMergedCells(
  state: LocalBoardEditorState,
): readonly LocalBoardEditorMergedCell[] {
  const board = createLocalScheduleBoardPreview();

  return board.cells.map((cell): LocalBoardEditorMergedCell => {
    const placements = state.placements.filter(
      (placement) => placement.dateIso === cell.dateIso && placement.shiftName === cell.shiftName,
    );
    const previewPlacedEmployeeIds = placements.map((placement) => placement.employeeId);
    const previewGap = Math.max(cell.requiredStaff - previewPlacedEmployeeIds.length, 0);

    return {
      id: cell.id,
      dateIso: cell.dateIso,
      shiftName: cell.shiftName,
      requiredStaff: cell.requiredStaff,
      previewPlacedEmployeeIds,
      previewGap,
      previewStatus: resolvePreviewStatus(cell.requiredStaff, previewGap),
    };
  });
}

export function summarizeLocalBoardEditorState(
  state: LocalBoardEditorState,
): LocalBoardEditorSummary {
  const cells = buildLocalBoardEditorMergedCells(state);
  const totalRequiredStaff = cells.reduce((sum, cell) => sum + cell.requiredStaff, 0);
  const totalPreviewGap = cells.reduce((sum, cell) => sum + cell.previewGap, 0);
  const coveredPreviewCells = cells.filter((cell) => cell.previewStatus === "covered_preview").length;
  const openGapCells = cells.filter((cell) => cell.previewStatus === "open_gap").length;

  return {
    localOnly: true,
    dryRunOnly: true,
    previewEmployeeCount: state.previewEmployees.length,
    previewPlacementCount: state.placements.length,
    boardCellCount: cells.length,
    totalRequiredStaff,
    totalPreviewGap,
    coveredPreviewCells,
    openGapCells,
    changeCount: state.changeCount,
    canCreateAssignment: false,
    canWriteFirebase: false,
    canPublish: false,
    summaryLines: [
      `Preview employees: ${state.previewEmployees.length}`,
      `Preview placements: ${state.placements.length}`,
      `Board cells: ${cells.length}`,
      `Total required staff: ${totalRequiredStaff}`,
      `Total preview gap: ${totalPreviewGap}`,
      `Covered preview cells: ${coveredPreviewCells}`,
      "All changes are local UI state only.",
      "No assignment, Firebase write, workspace mutation, or publish path exists.",
    ],
  };
}
