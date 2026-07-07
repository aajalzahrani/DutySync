import {
  evaluateSchedulingQualityGate,
  formatSchedulingQualityGateResult,
} from "./qualityGate";
import {
  formatSchedulingRollbackPlan,
  SCHEDULING_ROLLBACK_PLAN,
} from "./rollbackPlan";
import { getSchedulingCodexReviewPrompt } from "./codexReviewPrompt";
import {
  getRecommendedSchedulingNextDecision,
  SCHEDULING_NEXT_DECISION_MATRIX,
} from "./nextDecisionMatrix";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Quality gate smoke test failed: ${message}`);
  }
}

export function runQualityGateSmokeTest(): void {
  const gate = evaluateSchedulingQualityGate();

  assert(gate.canProceedToFirebaseWrites === false, "Quality gate must block Firebase writes.");
  assert(gate.canProceedToScheduler === false, "Quality gate must block scheduler.");
  assert(gate.requiredCommands.includes("npx tsc --noEmit"), "Quality gate should require TypeScript check.");

  const formattedGate = formatSchedulingQualityGateResult(gate);
  assert(formattedGate.includes("Verdict:"), "Formatted quality gate should include verdict.");

  assert(SCHEDULING_ROLLBACK_PLAN.affectedPaths.includes("app/schedulingEngine/"), "Rollback plan should include schedulingEngine path.");
  assert(
    SCHEDULING_ROLLBACK_PLAN.unaffectedPaths.includes("functions/"),
    "Rollback plan should call out functions as unaffected.",
  );

  const rollbackText = formatSchedulingRollbackPlan();
  assert(rollbackText.includes("git revert"), "Rollback plan should use git revert.");

  const prompt = getSchedulingCodexReviewPrompt();
  assert(prompt.includes("REVIEW ONLY"), "Codex prompt should be review-only.");
  assert(prompt.includes("No Firebase writes"), "Codex prompt should check Firebase writes.");
  assert(prompt.includes("schedulingV1_employees"), "Codex prompt should block schedulingV1_employees.");

  const decision = getRecommendedSchedulingNextDecision();
  assert(decision.decision === "pause_for_codex_review", "Recommended next decision should be Codex review.");

  assert(SCHEDULING_NEXT_DECISION_MATRIX.length >= 5, "Decision matrix should include major next paths.");
}
