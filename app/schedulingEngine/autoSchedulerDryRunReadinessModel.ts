import { buildAutoSchedulerCandidateRankingPreview } from "./autoSchedulerCandidateRankingPreview";
import { buildAutoSchedulerDraftGeneratorBlocker } from "./autoSchedulerDraftGeneratorBlocker";
import { buildAutoSchedulerDryRunScoringPreview } from "./autoSchedulerDryRunScoringPreview";
import { buildAutoSchedulerInputContract } from "./autoSchedulerInputContract";
import { buildAutoSchedulerOwnerReviewRequirements } from "./autoSchedulerOwnerReviewRequirements";
import { buildAutoSchedulerValidationGate } from "./autoSchedulerValidationGate";

export interface AutoSchedulerDryRunReadinessModel {
  title: string;
  subtitle: string;
  contractOnly: true;
  dryRunOnly: true;
  readyForDryRunReview: boolean;
  readyForExecution: false;
  realAutoSchedulingEnabled: false;
  scheduleGenerationEnabled: false;
  assignmentDraftCreationEnabled: false;
  employeeSelectionEnabled: false;
  firebaseWriteEnabled: false;
  workspaceMutationEnabled: false;
  publishEnabled: false;
  scoreFactorCount: number;
  rankedPreviewCount: number;
  selectedCandidateCount: 0;
  ownerRequirementCount: number;
  safetyLines: readonly string[];
  inputLines: readonly string[];
  scoringLines: readonly string[];
  rankingLines: readonly string[];
  blockerLines: readonly string[];
  validationLines: readonly string[];
  ownerReviewLines: readonly string[];
}

export function buildAutoSchedulerDryRunReadinessModel(): AutoSchedulerDryRunReadinessModel {
  const contract = buildAutoSchedulerInputContract();
  const scoring = buildAutoSchedulerDryRunScoringPreview();
  const ranking = buildAutoSchedulerCandidateRankingPreview();
  const blocker = buildAutoSchedulerDraftGeneratorBlocker();
  const gate = buildAutoSchedulerValidationGate();
  const ownerReview = buildAutoSchedulerOwnerReviewRequirements();

  return {
    title: "Auto Scheduler Dry-run Contract",
    subtitle: "Input contract, scoring preview, candidate ranking preview, and execution blockers. No scheduler execution.",
    contractOnly: true,
    dryRunOnly: true,
    readyForDryRunReview: gate.readyForDryRunReview,
    readyForExecution: false,
    realAutoSchedulingEnabled: false,
    scheduleGenerationEnabled: false,
    assignmentDraftCreationEnabled: false,
    employeeSelectionEnabled: false,
    firebaseWriteEnabled: false,
    workspaceMutationEnabled: false,
    publishEnabled: false,
    scoreFactorCount: scoring.factors.length,
    rankedPreviewCount: ranking.rankedPreviewCount,
    selectedCandidateCount: 0,
    ownerRequirementCount: ownerReview.requirements.length,
    safetyLines: contract.blockedPathLines,
    inputLines: contract.requiredInputLines,
    scoringLines: scoring.scoreLines,
    rankingLines: ranking.items.map(
      (item) => `${item.displayLabel}: score preview ${item.totalScorePreview}, selectable no`,
    ),
    blockerLines: blocker.blockerLines,
    validationLines: gate.items.map(
      (item) => `${item.passedForDryRun ? "PASS" : "FAIL"} - ${item.label}`,
    ),
    ownerReviewLines: ownerReview.requirements.map(
      (item) => `${item.label}: required later, not implemented`,
    ),
  };
}
