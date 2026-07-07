import { evaluateManualPlanningEligibility } from "./manualPlanningEligibility";
import { buildManualPlanningSandboxReadiness } from "./manualPlanningSandboxReadiness";
import { buildPlanningPeriod, countPlanningPeriodWeekends } from "./planningPeriod";
import { buildLocalSchedulingPreferencePreviewData } from "./schedulingPreferenceLocalPreviewData";
import { buildEmptyShiftDemandModel, summarizeShiftDemand } from "./shiftDemandModel";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Manual planning sandbox smoke test failed: ${message}`);
  }
}

export function runManualPlanningSandboxSmokeTest(): void {
  const period = buildPlanningPeriod({
    id: "test-period",
    label: "Test Period",
    startDateIso: "2026-01-01",
    endDateIso: "2026-01-07",
    ramadanSensitiveDates: ["2026-01-02"],
  });

  assert(period.localOnly, "Planning period should be local-only.");
  assert(period.days.length === 7, "Planning period should include seven days.");
  assert(countPlanningPeriodWeekends(period) >= 2, "Planning period should identify weekends.");

  const demand = buildEmptyShiftDemandModel(period);
  const demandSummary = summarizeShiftDemand(demand);

  assert(demand.localOnly, "Demand model should be local-only.");
  assert(demandSummary.totalCells === 21, "Seven-day demand should include Day/Night/Admin cells.");
  assert(!demandSummary.coverageTargetsEntered, "Default demand should not include coverage targets.");

  const preferences = buildLocalSchedulingPreferencePreviewData();
  const result = evaluateManualPlanningEligibility({
    preferences: preferences[0],
    demandCell: demand.cells[0],
  });

  assert(result.employeeId === "000101", "Eligibility should preserve employee ID.");
  assert(result.status === "needs_owner_review", "Preview Muslim profile should need owner review.");

  const readiness = buildManualPlanningSandboxReadiness();
  assert(readiness.localOnly, "Readiness should remain local-only.");
  assert(readiness.readyForManualSandbox, "Manual sandbox structure should be ready.");
  assert(!readiness.readyForAutoScheduling, "Auto scheduling should remain disabled.");
  assert(!readiness.readyForFirebase, "Firebase should remain disabled.");
}
