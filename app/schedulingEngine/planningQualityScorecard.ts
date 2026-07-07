import { buildCandidatePoolPreviewModel } from "./candidatePoolPreviewModel";
import { buildCoverageTargetPreviewModel } from "./coverageTargetPreviewModel";
import { buildManualPlanningWorkspacePreviewModel } from "./manualPlanningWorkspacePreviewModel";
import { buildPlanningDecisionPreviewModel } from "./planningDecisionPreviewModel";

export interface PlanningQualityScorecard {
  localOnly: true;
  score: number;
  maxScore: 100;
  grade: "blocked" | "foundation_ready" | "preview_ready";
  positiveSignals: string[];
  blockers: string[];
  warnings: string[];
}

export function buildPlanningQualityScorecard(): PlanningQualityScorecard {
  const coverage = buildCoverageTargetPreviewModel();
  const candidates = buildCandidatePoolPreviewModel();
  const workspace = buildManualPlanningWorkspacePreviewModel();
  const decision = buildPlanningDecisionPreviewModel();

  const positiveSignals: string[] = [];
  const blockers: string[] = [];
  const warnings: string[] = [];

  if (candidates.readyForPreview) positiveSignals.push("Candidate pool preview is structurally ready.");
  if (workspace.readyForDisplay) positiveSignals.push("Manual workspace shell is display-ready.");
  if (decision.blockerCount > 0) positiveSignals.push("Decision guardrails are actively blocking unsafe actions.");

  if (coverage.targetCellsEntered === 0) {
    blockers.push("Coverage targets are missing.");
  }

  if (coverage.readyForManualPlanning === false) {
    warnings.push("Manual planning remains disabled until coverage targets are approved.");
  }

  if (candidates.candidateNeedsOwnerReview > 0) {
    warnings.push("Some candidate profiles require owner review.");
  }

  if (decision.canCreateAssignment === false) {
    warnings.push("Assignment creation is intentionally disabled.");
  }

  let score = 0;
  score += positiveSignals.length * 15;
  score += coverage.valid ? 10 : 0;
  score += candidates.readyForPreview ? 15 : 0;
  score += workspace.readyForDisplay ? 15 : 0;
  score += decision.blockerCount > 0 ? 15 : 0;
  score = Math.min(score, 100);

  return {
    localOnly: true,
    score,
    maxScore: 100,
    grade: blockers.length > 0 ? "blocked" : score >= 70 ? "preview_ready" : "foundation_ready",
    positiveSignals,
    blockers,
    warnings,
  };
}
