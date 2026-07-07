import { buildSchedulingPhaseBatchCloseoutModel } from "./schedulingPhaseBatchCloseoutModel";
import { buildSchedulingPhaseCatalog } from "./schedulingPhaseCatalog";
import { buildSchedulingPhaseConsolidationPlan } from "./schedulingPhaseConsolidationPlan";
import { buildSchedulingPhaseReviewGate } from "./schedulingPhaseReviewGate";
import { buildSchedulingPhaseSafetyMatrix } from "./schedulingPhaseSafetyMatrix";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling phase governance smoke test failed: ${message}`);
  }
}

export function runSchedulingPhaseGovernanceSmokeTest(): void {
  const catalog = buildSchedulingPhaseCatalog();

  assert(catalog.localOnly, "Catalog should be local-only.");
  assert(catalog.reviewRequiredNow, "Catalog should require review now.");
  assert(catalog.items.length >= 3, "Catalog should include Phase 43-60 items.");
  assert(catalog.items.every((item) => !item.behaviorChangeAllowed), "No phase should allow behavior changes.");
  assert(catalog.items.every((item) => !item.firebaseAllowed), "No phase should allow Firebase.");
  assert(catalog.items.every((item) => !item.assignmentsAllowed), "No phase should allow assignments.");
  assert(catalog.items.every((item) => !item.workspaceMutationAllowed), "No phase should allow workspace mutation.");
  assert(catalog.items.every((item) => !item.publishAllowed), "No phase should allow publish.");
  assert(catalog.items.every((item) => !item.autoSchedulerExecutionAllowed), "No phase should allow scheduler execution.");

  const matrix = buildSchedulingPhaseSafetyMatrix();

  assert(matrix.localOnly, "Safety matrix should be local-only.");
  assert(matrix.allSafetyRowsPass, "All safety rows should pass.");
  assert(matrix.rows.every((row) => row.safe), "Every matrix row should be safe.");
  assert(matrix.rows.every((row) => row.firebaseBlocked), "Firebase should be blocked.");
  assert(matrix.rows.every((row) => row.assignmentsBlocked), "Assignments should be blocked.");
  assert(matrix.rows.every((row) => row.workspaceMutationBlocked), "Workspace mutation should be blocked.");
  assert(matrix.rows.every((row) => row.publishBlocked), "Publish should be blocked.");
  assert(matrix.rows.every((row) => row.autoSchedulerExecutionBlocked), "Scheduler execution should be blocked.");

  const gate = buildSchedulingPhaseReviewGate();

  assert(gate.localOnly, "Review gate should be local-only.");
  assert(gate.reviewRequiredNow, "Review should be required now.");
  assert(!gate.canProceedWithoutCodexReview, "Proceeding without Codex review should be blocked.");
  assert(!gate.canProceedToRealPersistence, "Real persistence should be blocked.");
  assert(!gate.canProceedToAssignments, "Assignments should be blocked.");
  assert(!gate.canProceedToPublishExecution, "Publish execution should be blocked.");
  assert(!gate.canProceedToAutoSchedulerExecution, "Scheduler execution should be blocked.");
  assert(gate.canProceedToCleanupOnly, "Cleanup-only work should be allowed after review.");

  const consolidation = buildSchedulingPhaseConsolidationPlan();

  assert(consolidation.localOnly, "Consolidation should be local-only.");
  assert(consolidation.cleanupOnly, "Consolidation should be cleanup-only.");
  assert(!consolidation.behaviorChangeAllowed, "Consolidation should not allow behavior changes.");
  assert(consolidation.recommendedBeforeMoreBehavior, "Consolidation should be recommended before more behavior.");
  assert(consolidation.items.length >= 3, "Consolidation should include meaningful cleanup items.");

  const closeout = buildSchedulingPhaseBatchCloseoutModel();

  assert(closeout.localOnly, "Closeout should be local-only.");
  assert(closeout.cleanupOnly, "Closeout should be cleanup-only.");
  assert(closeout.reviewRequiredNow, "Closeout should require review.");
  assert(closeout.readyForCodexReview, "Closeout should be ready for Codex review.");
  assert(!closeout.canProceedWithoutCodexReview, "Closeout should block proceeding without review.");
  assert(!closeout.canProceedToRealPersistence, "Closeout should block real persistence.");
  assert(!closeout.canProceedToAssignments, "Closeout should block assignments.");
  assert(!closeout.canProceedToPublishExecution, "Closeout should block publish execution.");
  assert(!closeout.canProceedToAutoSchedulerExecution, "Closeout should block scheduler execution.");
}
