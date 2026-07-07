import type { CandidateConstraintEvaluation } from "./candidateConstraintEvaluation";
import { buildCandidateConstraintMatrix } from "./candidateConstraintMatrix";
import { buildSchedulingCandidatePool } from "./candidatePoolModel";
import { buildPlanningPeriod } from "./planningPeriod";
import { buildLocalSchedulingPreferencePreviewData } from "./schedulingPreferenceLocalPreviewData";
import { buildEmptyShiftDemandModel } from "./shiftDemandModel";

export interface CandidateExplanationLine {
  tone: "positive" | "warning" | "blocked" | "neutral";
  message: string;
}

export interface CandidateExplanation {
  employeeId: string;
  dateIso: string;
  shiftName: string;
  score: number;
  result: "review_required" | "blocked" | "informational_only";
  lines: CandidateExplanationLine[];
}

function toneFromEvaluationSignal(
  severity: CandidateConstraintEvaluation["signals"][number]["severity"],
): CandidateExplanationLine["tone"] {
  if (severity === "positive_signal") return "positive";
  if (severity === "soft_warning") return "warning";
  if (severity === "hard_block") return "blocked";
  return "neutral";
}

export function buildCandidateExplanation(
  evaluation: CandidateConstraintEvaluation,
): CandidateExplanation {
  const result = evaluation.hardBlocked
    ? "blocked"
    : evaluation.needsOwnerReview
      ? "review_required"
      : "informational_only";

  return {
    employeeId: evaluation.employeeId,
    dateIso: evaluation.dateIso,
    shiftName: evaluation.shiftName,
    score: evaluation.score,
    result,
    lines: evaluation.signals.map((signal) => ({
      tone: toneFromEvaluationSignal(signal.severity),
      message: signal.message,
    })),
  };
}

export function buildLocalCandidateExplanationPreview(): CandidateExplanation {
  const period = buildPlanningPeriod({
    id: "local-explanation-period",
    label: "Local Explanation Preview Period",
    startDateIso: "2026-01-01",
    endDateIso: "2026-01-03",
    ramadanSensitiveDates: ["2026-01-02"],
  });

  const demand = buildEmptyShiftDemandModel(period);
  const candidates = buildSchedulingCandidatePool(buildLocalSchedulingPreferencePreviewData());
  const matrix = buildCandidateConstraintMatrix({
    candidates,
    demandCells: demand.cells.slice(0, 6),
  });

  const selected =
    matrix.evaluations.find((item) => item.needsOwnerReview && !item.hardBlocked) ||
    matrix.evaluations[0];

  return buildCandidateExplanation(selected);
}
