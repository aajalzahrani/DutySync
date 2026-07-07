import { buildCandidateConstraintMatrix, summarizeCandidateConstraintMatrix } from "./candidateConstraintMatrix";
import { buildCandidatePoolPreviewModel } from "./candidatePoolPreviewModel";
import { buildSchedulingCandidatePool, summarizeSchedulingCandidatePool } from "./candidatePoolModel";
import { buildPlanningPeriod } from "./planningPeriod";
import { buildLocalSchedulingPreferencePreviewData } from "./schedulingPreferenceLocalPreviewData";
import { buildEmptyShiftDemandModel } from "./shiftDemandModel";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Candidate pool planning smoke test failed: ${message}`);
  }
}

export function runCandidatePoolPlanningSmokeTest(): void {
  const preferences = buildLocalSchedulingPreferencePreviewData();
  const candidates = buildSchedulingCandidatePool(preferences);
  const candidateSummary = summarizeSchedulingCandidatePool(candidates);

  assert(candidateSummary.total === 3, "Candidate pool should include three local preview candidates.");
  assert(candidates[0].employeeId === "000101", "Candidate pool should preserve leading zeros.");

  const period = buildPlanningPeriod({
    id: "candidate-test-period",
    label: "Candidate Test Period",
    startDateIso: "2026-01-01",
    endDateIso: "2026-01-02",
  });
  const demand = buildEmptyShiftDemandModel(period);
  const matrix = buildCandidateConstraintMatrix({
    candidates,
    demandCells: demand.cells.slice(0, 3),
  });
  const matrixSummary = summarizeCandidateConstraintMatrix(matrix);

  assert(matrix.localOnly, "Candidate matrix should remain local-only.");
  assert(matrixSummary.totalEvaluations === 9, "Three candidates by three cells should produce nine evaluations.");
  assert(matrixSummary.needsOwnerReview > 0, "Preview matrix should include owner-review signals.");

  const preview = buildCandidatePoolPreviewModel();
  assert(preview.localOnly, "Candidate preview should remain local-only.");
  assert(preview.readyForPreview, "Candidate preview should be ready.");
  assert(!preview.readyForAssignments, "Assignments should remain disabled.");
  assert(!preview.readyForAutoScheduling, "Auto scheduling should remain disabled.");
  assert(!preview.readyForFirebase, "Firebase should remain disabled.");
}
