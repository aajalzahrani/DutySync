import type { CoverageTargetPlan } from "./coverageTargetModel";

export interface CoverageGapCell {
  dateIso: string;
  shiftName: string;
  requiredStaff: number;
  plannedStaff: 0;
  gap: number;
  status: "target_missing" | "gap" | "met";
}

export interface CoverageGapAnalysis {
  localOnly: true;
  totalCells: number;
  targetCellsEntered: number;
  totalRequiredStaff: number;
  totalPlannedStaff: 0;
  totalGap: number;
  cells: CoverageGapCell[];
}

export function analyzeCoverageGaps(plan: CoverageTargetPlan): CoverageGapAnalysis {
  const cells: CoverageGapCell[] = plan.cells.map((cell) => {
    const gap = cell.requiredStaff;

    return {
      dateIso: cell.dateIso,
      shiftName: cell.shiftName,
      requiredStaff: cell.requiredStaff,
      plannedStaff: 0,
      gap,
      status: cell.requiredStaff === 0 ? "target_missing" : gap > 0 ? "gap" : "met",
    };
  });

  const totalRequiredStaff = cells.reduce((sum, cell) => sum + cell.requiredStaff, 0);

  return {
    localOnly: true,
    totalCells: cells.length,
    targetCellsEntered: cells.filter((cell) => cell.requiredStaff > 0).length,
    totalRequiredStaff,
    totalPlannedStaff: 0,
    totalGap: totalRequiredStaff,
    cells,
  };
}

export function formatCoverageGapAnalysis(analysis: CoverageGapAnalysis): string {
  return [
    `Total coverage cells: ${analysis.totalCells}`,
    `Cells with targets: ${analysis.targetCellsEntered}`,
    `Total required staff: ${analysis.totalRequiredStaff}`,
    `Total planned staff: ${analysis.totalPlannedStaff}`,
    `Total gap: ${analysis.totalGap}`,
  ].join("\n");
}
