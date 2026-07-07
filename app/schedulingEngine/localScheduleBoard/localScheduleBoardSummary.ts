import { createLocalScheduleBoardPreview, type LocalScheduleBoard } from "./localScheduleBoardModel";

export interface LocalScheduleBoardSummary {
  localOnly: true;
  dryRunOnly: true;
  periodLabel: string;
  dayCount: number;
  cellCount: number;
  requiredStaffTotal: number;
  previewPlacedTotal: number;
  gapTotal: number;
  openGapCells: number;
  coveredPreviewCells: number;
  canWriteFirebase: false;
  canCreateAssignments: false;
  canMutateWorkspace: false;
  canPublish: false;
  summaryLines: readonly string[];
}

export function summarizeLocalScheduleBoard(
  board: LocalScheduleBoard = createLocalScheduleBoardPreview(),
): LocalScheduleBoardSummary {
  const requiredStaffTotal = board.cells.reduce((sum, cell) => sum + cell.requiredStaff, 0);
  const previewPlacedTotal = board.cells.reduce((sum, cell) => sum + cell.previewPlacedEmployeeIds.length, 0);
  const gapTotal = board.cells.reduce((sum, cell) => sum + cell.gap, 0);
  const openGapCells = board.cells.filter((cell) => cell.status === "open_gap").length;
  const coveredPreviewCells = board.cells.filter((cell) => cell.status === "covered_preview").length;

  return {
    localOnly: true,
    dryRunOnly: true,
    periodLabel: board.period.label,
    dayCount: board.period.dayCount,
    cellCount: board.cells.length,
    requiredStaffTotal,
    previewPlacedTotal,
    gapTotal,
    openGapCells,
    coveredPreviewCells,
    canWriteFirebase: false,
    canCreateAssignments: false,
    canMutateWorkspace: false,
    canPublish: false,
    summaryLines: [
      `Period: ${board.period.label}`,
      `Days: ${board.period.dayCount}`,
      `Board cells: ${board.cells.length}`,
      `Required staff total: ${requiredStaffTotal}`,
      `Preview placements: ${previewPlacedTotal}`,
      `Open gaps: ${gapTotal}`,
      "Local board only. No Firebase, assignments, workspace mutation, or publish path.",
    ],
  };
}
