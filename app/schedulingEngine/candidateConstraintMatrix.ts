import type { CandidateConstraintEvaluation } from "./candidateConstraintEvaluation";
import { evaluateCandidateForDemandCell } from "./candidateConstraintEvaluation";
import type { SchedulingCandidateProfile } from "./candidatePoolModel";
import type { ShiftDemandCell } from "./shiftDemandModel";

export interface CandidateConstraintMatrix {
  localOnly: true;
  demandCellsEvaluated: number;
  candidatesEvaluated: number;
  evaluations: CandidateConstraintEvaluation[];
}

export function buildCandidateConstraintMatrix(input: {
  candidates: SchedulingCandidateProfile[];
  demandCells: ShiftDemandCell[];
}): CandidateConstraintMatrix {
  const evaluations = input.demandCells.flatMap((demandCell) =>
    input.candidates.map((candidate) =>
      evaluateCandidateForDemandCell({
        candidate,
        demandCell,
      }),
    ),
  );

  return {
    localOnly: true,
    demandCellsEvaluated: input.demandCells.length,
    candidatesEvaluated: input.candidates.length,
    evaluations,
  };
}

export function summarizeCandidateConstraintMatrix(matrix: CandidateConstraintMatrix): {
  totalEvaluations: number;
  hardBlocked: number;
  needsOwnerReview: number;
  averageScore: number;
  highestScore: number;
  lowestScore: number;
} {
  const scores = matrix.evaluations.map((item) => item.score);
  const totalScore = scores.reduce((sum, score) => sum + score, 0);

  return {
    totalEvaluations: matrix.evaluations.length,
    hardBlocked: matrix.evaluations.filter((item) => item.hardBlocked).length,
    needsOwnerReview: matrix.evaluations.filter((item) => item.needsOwnerReview).length,
    averageScore: scores.length ? Math.round(totalScore / scores.length) : 0,
    highestScore: scores.length ? Math.max(...scores) : 0,
    lowestScore: scores.length ? Math.min(...scores) : 0,
  };
}
