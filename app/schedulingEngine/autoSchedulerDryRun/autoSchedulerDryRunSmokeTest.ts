import { buildAutoSchedulerCandidateRankingPreview } from "./autoSchedulerCandidateRankingPreview";
import { buildAutoSchedulerDraftGeneratorBlocker } from "./autoSchedulerDraftGeneratorBlocker";
import { buildAutoSchedulerDryRunReadinessModel } from "./autoSchedulerDryRunReadinessModel";
import { buildAutoSchedulerDryRunScoringPreview } from "./autoSchedulerDryRunScoringPreview";
import { buildAutoSchedulerInputContract } from "./autoSchedulerInputContract";
import { buildAutoSchedulerOwnerReviewRequirements } from "./autoSchedulerOwnerReviewRequirements";
import { buildAutoSchedulerValidationGate } from "./autoSchedulerValidationGate";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Auto scheduler dry-run smoke test failed: ${message}`);
  }
}

export function runAutoSchedulerDryRunSmokeTest(): void {
  const contract = buildAutoSchedulerInputContract();

  assert(contract.contractOnly, "Contract should be contract-only.");
  assert(contract.dryRunOnly, "Contract should be dry-run only.");
  assert(!contract.realAutoSchedulingEnabled, "Real auto scheduling should be disabled.");
  assert(!contract.scheduleGenerationEnabled, "Schedule generation should be disabled.");
  assert(!contract.assignmentDraftCreationEnabled, "Assignment draft creation should be disabled.");
  assert(!contract.employeeSelectionEnabled, "Employee selection should be disabled.");
  assert(!contract.firebaseWriteEnabled, "Firebase writes should be disabled.");
  assert(!contract.workspaceMutationEnabled, "Workspace mutation should be disabled.");
  assert(!contract.publishEnabled, "Publish should be disabled.");

  const scoring = buildAutoSchedulerDryRunScoringPreview();

  assert(scoring.dryRunOnly, "Scoring should be dry-run only.");
  assert(!scoring.scoringExecutionEnabled, "Scoring execution should be disabled.");
  assert(!scoring.canSelectCandidate, "Scoring should not select candidates.");
  assert(!scoring.canCreateAssignmentDraft, "Scoring should not create assignment drafts.");
  assert(scoring.factors.every((factor) => !factor.enabledForExecution), "Score factors should not be executable.");

  const ranking = buildAutoSchedulerCandidateRankingPreview();

  assert(ranking.dryRunOnly, "Ranking should be dry-run only.");
  assert(!ranking.rankingExecutionEnabled, "Ranking execution should be disabled.");
  assert(!ranking.candidateSelectionEnabled, "Candidate selection should be disabled.");
  assert(!ranking.assignmentDraftCreationEnabled, "Assignment draft creation should be disabled.");
  assert(ranking.selectedCandidateCount === 0, "No candidate should be selected.");
  assert(ranking.items.every((item) => typeof item.employeeIdPreview === "string"), "Employee ID previews should be strings.");
  assert(ranking.items.every((item) => !item.selectable && !item.assignmentEnabled), "Ranking items should not be selectable or assignable.");

  const blocker = buildAutoSchedulerDraftGeneratorBlocker();

  assert(blocker.dryRunOnly, "Blocker should be dry-run only.");
  assert(blocker.generatorBlocked, "Draft generator should be blocked.");
  assert(!blocker.scheduleGenerationEnabled, "Schedule generation should be disabled.");
  assert(!blocker.assignmentDraftCreationEnabled, "Assignment drafts should be disabled.");
  assert(!blocker.workspaceMutationEnabled, "Workspace mutation should be disabled.");
  assert(!blocker.firebaseWriteEnabled, "Firebase writes should be disabled.");
  assert(!blocker.publishEnabled, "Publish should be disabled.");
  assert(!blocker.canGenerateDraft, "Should not generate draft.");
  assert(!blocker.canPersistDraft, "Should not persist draft.");
  assert(!blocker.canAssignEmployees, "Should not assign employees.");

  const gate = buildAutoSchedulerValidationGate();

  assert(gate.dryRunOnly, "Validation gate should be dry-run only.");
  assert(gate.readyForDryRunReview, "Validation gate should be ready for dry-run review.");
  assert(!gate.readyForExecution, "Validation gate should not be ready for execution.");
  assert(gate.executionBlocked, "Execution should be blocked.");
  assert(gate.items.every((item) => !item.passedForExecution), "No item should pass for execution.");

  const ownerReview = buildAutoSchedulerOwnerReviewRequirements();

  assert(ownerReview.dryRunOnly, "Owner review should be dry-run only.");
  assert(!ownerReview.ownerReviewEnabled, "Owner review action should be disabled.");
  assert(!ownerReview.ownerApprovalActionEnabled, "Owner approval action should be disabled.");
  assert(!ownerReview.executionApprovalEnabled, "Execution approval should be disabled.");
  assert(ownerReview.requirements.every((item) => item.requiredBeforeExecution && !item.implemented), "Requirements should be required later and not implemented now.");

  const readiness = buildAutoSchedulerDryRunReadinessModel();

  assert(readiness.contractOnly, "Readiness should be contract-only.");
  assert(readiness.dryRunOnly, "Readiness should be dry-run only.");
  assert(readiness.readyForDryRunReview, "Readiness should be ready for dry-run review.");
  assert(!readiness.readyForExecution, "Readiness should not be ready for execution.");
  assert(!readiness.realAutoSchedulingEnabled, "Real auto scheduling should be disabled.");
  assert(!readiness.scheduleGenerationEnabled, "Schedule generation should be disabled.");
  assert(!readiness.assignmentDraftCreationEnabled, "Assignment drafts should be disabled.");
  assert(!readiness.employeeSelectionEnabled, "Employee selection should be disabled.");
  assert(!readiness.firebaseWriteEnabled, "Firebase writes should be disabled.");
  assert(!readiness.workspaceMutationEnabled, "Workspace mutation should be disabled.");
  assert(!readiness.publishEnabled, "Publish should be disabled.");
}
