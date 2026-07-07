import { buildCoverageTargetPreviewModel } from "./coverageTargetPreviewModel";
import { createPlaceholderCoverageTargetPlan } from "./coverageTargetDefaults";
import { analyzeCoverageGaps } from "./coverageGapAnalysis";
import { buildPlanningPeriod } from "./planningPeriod";
import { validateCoverageTargetPlan } from "./coverageTargetValidation";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Coverage target planning smoke test failed: ${message}`);
  }
}

export function runCoverageTargetPlanningSmokeTest(): void {
  const period = buildPlanningPeriod({
    id: "coverage-test-period",
    label: "Coverage Test Period",
    startDateIso: "2026-01-01",
    endDateIso: "2026-01-07",
  });

  const plan = createPlaceholderCoverageTargetPlan(period);
  assert(plan.localOnly, "Coverage target plan should be local-only.");
  assert(plan.allowUnassignedCoverage === false, "Unassigned coverage should be disabled.");
  assert(plan.cells.length === 21, "Seven-day target plan should include Day/Night/Admin cells.");

  const validation = validateCoverageTargetPlan(plan);
  assert(validation.valid, "Placeholder target plan should validate.");

  const analysis = analyzeCoverageGaps(plan);
  assert(analysis.localOnly, "Gap analysis should be local-only.");
  assert(analysis.totalPlannedStaff === 0, "Gap analysis should not include planned staff.");
  assert(analysis.targetCellsEntered === 0, "Placeholder plan should not have targets entered.");

  const preview = buildCoverageTargetPreviewModel();
  assert(preview.localOnly, "Preview should remain local-only.");
  assert(!preview.readyForManualPlanning, "Coverage target preview should not be ready for manual planning.");
  assert(!preview.readyForAutoScheduling, "Coverage target preview should not be ready for auto scheduling.");
  assert(preview.warnings.some((warning) => warning.includes("No coverage targets")), "Preview should warn about missing targets.");
}
