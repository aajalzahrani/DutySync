import { buildSchedulingPreviewBatchChecklist } from "./schedulingPreviewBatchChecklist";
import { buildSchedulingPreviewBatchCloseoutAudit } from "./schedulingPreviewBatchCloseoutAudit";
import { buildSchedulingPreviewBatchReviewModel } from "./schedulingPreviewBatchReviewModel";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling preview batch closeout smoke test failed: ${message}`);
  }
}

export function runSchedulingPreviewBatchCloseoutSmokeTest(): void {
  const checklist = buildSchedulingPreviewBatchChecklist();

  assert(checklist.localOnly, "Checklist should remain local-only.");
  assert(checklist.readyForBatchReview, "Checklist should be ready for batch review.");
  assert(checklist.items.length >= 6, "Checklist should contain meaningful review items.");
  assert(checklist.items.every((item) => item.passed), "All batch checklist items should pass.");

  const audit = buildSchedulingPreviewBatchCloseoutAudit();

  assert(audit.localOnly, "Audit should remain local-only.");
  assert(audit.sprintRange === "23-25", "Audit should cover sprint range 23-25.");
  assert(audit.reviewRequiredNow, "Review should be required now.");
  assert(!audit.canProceedWithoutReview, "Proceeding without review should be blocked.");
  assert(audit.firebaseStillBlocked, "Firebase should remain blocked.");
  assert(audit.assignmentsStillBlocked, "Assignments should remain blocked.");
  assert(audit.approvalStillBlocked, "Approval should remain blocked.");
  assert(audit.workspaceMutationStillBlocked, "Workspace mutation should remain blocked.");
  assert(audit.publishStillBlocked, "Publish should remain blocked.");
  assert(audit.autoSchedulingStillBlocked, "Auto scheduling should remain blocked.");
  assert(audit.batchSafe, "Batch should be safe for review.");

  const model = buildSchedulingPreviewBatchReviewModel();

  assert(model.localOnly, "Review model should remain local-only.");
  assert(model.readyForCodexReview, "Review model should be ready for Codex review.");
  assert(model.reviewRequiredNow, "Review model should require review now.");
  assert(!model.canProceedWithoutReview, "Review model should block proceeding without review.");
  assert(model.failedChecklistItems === 0, "There should be no failed checklist items.");
  assert(
    model.checklistLines.some((line) => line.includes("Legacy inline coverage/foundation panels")),
    "Checklist should include duplicate legacy inline panels cleanup."
  );
}

