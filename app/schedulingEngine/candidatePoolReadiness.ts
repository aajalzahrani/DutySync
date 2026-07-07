import type { CandidateConstraintMatrix } from "./candidateConstraintMatrix";
import { summarizeCandidateConstraintMatrix } from "./candidateConstraintMatrix";
import type { SchedulingCandidateProfile } from "./candidatePoolModel";
import { summarizeSchedulingCandidatePool } from "./candidatePoolModel";

export interface CandidatePoolReadiness {
  localOnly: true;
  readyForPreview: boolean;
  readyForAssignments: false;
  readyForAutoScheduling: false;
  readyForFirebase: false;
  blockers: string[];
  warnings: string[];
}

export function evaluateCandidatePoolReadiness(input: {
  candidates: SchedulingCandidateProfile[];
  matrix: CandidateConstraintMatrix;
}): CandidatePoolReadiness {
  const candidateSummary = summarizeSchedulingCandidatePool(input.candidates);
  const matrixSummary = summarizeCandidateConstraintMatrix(input.matrix);
  const blockers: string[] = [];
  const warnings: string[] = [];

  if (!input.matrix.localOnly) {
    blockers.push("Candidate matrix must remain local-only.");
  }

  if (candidateSummary.total === 0) {
    blockers.push("No candidate profiles are available.");
  }

  if (candidateSummary.needsOwnerReview > 0) {
    warnings.push("Some candidates need owner review.");
  }

  if (matrixSummary.needsOwnerReview > 0) {
    warnings.push("Some candidate/shift combinations need owner review.");
  }

  if (matrixSummary.hardBlocked > 0) {
    warnings.push("Some candidate/shift combinations are hard-blocked.");
  }

  return {
    localOnly: true,
    readyForPreview: blockers.length === 0,
    readyForAssignments: false,
    readyForAutoScheduling: false,
    readyForFirebase: false,
    blockers,
    warnings,
  };
}
