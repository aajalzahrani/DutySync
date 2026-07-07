import { buildPlanningPeriod } from "./planningPeriod";
import { createPlaceholderCoverageTargetPlan } from "./coverageTargetDefaults";
import { analyzeCoverageGaps, formatCoverageGapAnalysis } from "./coverageGapAnalysis";
import { validateCoverageTargetPlan } from "./coverageTargetValidation";

export interface CoverageTargetPreviewModel {
  title: string;
  subtitle: string;
  localOnly: true;
  valid: boolean;
  totalCells: number;
  targetCellsEntered: number;
  totalRequiredStaff: number;
  totalGap: number;
  readyForManualPlanning: false;
  readyForAutoScheduling: false;
  warnings: string[];
  blockers: string[];
  summaryText: string;
}

export function buildCoverageTargetPreviewModel(): CoverageTargetPreviewModel {
  const period = buildPlanningPeriod({
    id: "local-preview-coverage-period",
    label: "Local Coverage Preview Period",
    startDateIso: "2026-01-01",
    endDateIso: "2026-01-14",
  });

  const plan = createPlaceholderCoverageTargetPlan(period);
  const validation = validateCoverageTargetPlan(plan);
  const analysis = analyzeCoverageGaps(plan);
  const warnings: string[] = [];
  const blockers: string[] = [];

  if (!validation.valid) {
    blockers.push("Coverage target plan has validation errors.");
  }

  if (analysis.targetCellsEntered === 0) {
    warnings.push("No coverage targets have been entered. This is expected before owner approval.");
  }

  return {
    title: "Coverage Target Planning",
    subtitle: "Local-only placeholder for Day/Night/Admin staffing targets.",
    localOnly: true,
    valid: validation.valid,
    totalCells: analysis.totalCells,
    targetCellsEntered: analysis.targetCellsEntered,
    totalRequiredStaff: analysis.totalRequiredStaff,
    totalGap: analysis.totalGap,
    readyForManualPlanning: false,
    readyForAutoScheduling: false,
    warnings,
    blockers,
    summaryText: formatCoverageGapAnalysis(analysis),
  };
}
