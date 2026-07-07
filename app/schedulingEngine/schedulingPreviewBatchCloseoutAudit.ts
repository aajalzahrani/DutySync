import { buildSchedulingPreviewBatchChecklist } from "./schedulingPreviewBatchChecklist";

export interface SchedulingPreviewBatchCloseoutAudit {
  localOnly: true;
  sprintRange: "23-25";
  reviewRequiredNow: true;
  canProceedWithoutReview: false;
  firebaseStillBlocked: true;
  assignmentsStillBlocked: true;
  approvalStillBlocked: true;
  workspaceMutationStillBlocked: true;
  publishStillBlocked: true;
  autoSchedulingStillBlocked: true;
  batchSafe: boolean;
  auditLines: readonly string[];
}

export function buildSchedulingPreviewBatchCloseoutAudit(): SchedulingPreviewBatchCloseoutAudit {
  const checklist = buildSchedulingPreviewBatchChecklist();

  return {
    localOnly: true,
    sprintRange: "23-25",
    reviewRequiredNow: true,
    canProceedWithoutReview: false,
    firebaseStillBlocked: true,
    assignmentsStillBlocked: true,
    approvalStillBlocked: true,
    workspaceMutationStillBlocked: true,
    publishStillBlocked: true,
    autoSchedulingStillBlocked: true,
    batchSafe: checklist.readyForBatchReview,
    auditLines: [
      "Sprint 23 grouped coverage entry UI under a dedicated section.",
      "Sprint 24 grouped foundation status under a dedicated section.",
      "Sprint 25 closes the batch and requires review before more work.",
      "No Firebase, approval, assignment, workspace mutation, publish, or auto scheduling path exists.",
    ],
  };
}
