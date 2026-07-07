import { buildCandidateConstraintMatrix, summarizeCandidateConstraintMatrix } from "./candidateConstraintMatrix";
import { buildSchedulingCandidatePool, summarizeSchedulingCandidatePool } from "./candidatePoolModel";
import { evaluateCandidatePoolReadiness } from "./candidatePoolReadiness";
import { buildManualPlanningSandboxReadiness } from "./manualPlanningSandboxReadiness";
import { buildPlanningPeriod } from "./planningPeriod";
import { buildLocalSchedulingPreferencePreviewData } from "./schedulingPreferenceLocalPreviewData";
import { buildEmptyShiftDemandModel } from "./shiftDemandModel";

export interface CandidatePoolPreviewModel {
  title: string;
  subtitle: string;
  localOnly: true;
  readyForPreview: boolean;
  readyForAssignments: false;
  readyForAutoScheduling: false;
  readyForFirebase: false;
  candidateTotal: number;
  candidateNeedsOwnerReview: number;
  demandCellsEvaluated: number;
  totalEvaluations: number;
  hardBlocked: number;
  needsOwnerReview: number;
  averageScore: number;
  highestScore: number;
  lowestScore: number;
  warnings: readonly string[];
  blockers: readonly string[];
  safetyLines: readonly string[];
}

export function buildCandidatePoolPreviewModel(): CandidatePoolPreviewModel {
  const planningPeriod = buildPlanningPeriod({
    id: "local-candidate-period",
    label: "Local Candidate Preview Period",
    startDateIso: "2026-01-01",
    endDateIso: "2026-01-03",
    ramadanSensitiveDates: ["2026-01-02"],
  });

  const demand = buildEmptyShiftDemandModel(planningPeriod);
  const demandCells = demand.cells.slice(0, 6);
  const preferences = buildLocalSchedulingPreferencePreviewData();
  const candidates = buildSchedulingCandidatePool(preferences);
  const candidateSummary = summarizeSchedulingCandidatePool(candidates);
  const matrix = buildCandidateConstraintMatrix({
    candidates,
    demandCells,
  });
  const matrixSummary = summarizeCandidateConstraintMatrix(matrix);
  const readiness = evaluateCandidatePoolReadiness({
    candidates,
    matrix,
  });

  // Keep dependency visible for readiness alignment with the manual sandbox foundation.
  const sandboxReadiness = buildManualPlanningSandboxReadiness();

  return {
    title: "Candidate Pool + Constraint Matrix",
    subtitle: "Local-only preview of candidate suitability signals. No assignments are created.",
    localOnly: true,
    readyForPreview: readiness.readyForPreview && sandboxReadiness.readyForManualSandbox,
    readyForAssignments: false,
    readyForAutoScheduling: false,
    readyForFirebase: false,
    candidateTotal: candidateSummary.total,
    candidateNeedsOwnerReview: candidateSummary.needsOwnerReview,
    demandCellsEvaluated: matrix.demandCellsEvaluated,
    totalEvaluations: matrixSummary.totalEvaluations,
    hardBlocked: matrixSummary.hardBlocked,
    needsOwnerReview: matrixSummary.needsOwnerReview,
    averageScore: matrixSummary.averageScore,
    highestScore: matrixSummary.highestScore,
    lowestScore: matrixSummary.lowestScore,
    warnings: readiness.warnings,
    blockers: readiness.blockers,
    safetyLines: [
      "This is a scoring preview only.",
      "No employee is assigned to a shift.",
      "No optimizer or auto-scheduler is active.",
      "No Firebase read or write is active.",
      "Roster, sync, and publish flows are untouched.",
    ],
  };
}
