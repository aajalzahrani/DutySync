import { buildManualPlacementMergedBoard } from "../manualPlacementSandbox";
import type { LocalScheduleValidationIssue } from "./localScheduleValidationTypes";

export function buildCoverageGapValidationIssues(): readonly LocalScheduleValidationIssue[] {
  const merged = buildManualPlacementMergedBoard();

  return merged.cells
    .filter((cell) => cell.previewGapAfterPlacement > 0)
    .map((cell): LocalScheduleValidationIssue => ({
      id: `coverage-gap-${cell.id}`,
      code: "coverage_gap",
      severity: "warning",
      title: "Coverage gap",
      message: `${cell.dateIso} ${cell.shiftName} still needs ${cell.previewGapAfterPlacement} staff.`,
      dateIso: cell.dateIso,
      shiftName: cell.shiftName,
    }));
}
