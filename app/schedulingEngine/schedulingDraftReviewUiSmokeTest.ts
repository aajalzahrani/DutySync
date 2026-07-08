import { buildSchedulingDraftListViewModel } from "./schedulingDraftListViewModel";
import { buildSchedulingDraftReviewViewModel } from "./schedulingDraftReviewViewModel";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling draft review UI smoke test failed: ${message}`);
  }
}

export function runSchedulingDraftReviewUiSmokeTest(): void {
  const list = buildSchedulingDraftListViewModel({
    isOwner: true,
    persistenceMode: "firebase_isolated",
    drafts: [{ draftId: "draft-001", version: 1, savedAt: "2026-07-08T12:00:00.000Z", source: "firebase_isolated", assignmentCount: 12, requirementCount: 10 }],
  });

  assert(list.ownerOnly === true, "Draft list should be owner-only.");
  assert(list.items.length === 1, "Owner should see draft item.");
  assert(list.items[0]?.canOpen === true, "Draft list item should be openable.");

  const blockedList = buildSchedulingDraftListViewModel({ isOwner: false, persistenceMode: "firebase_isolated", drafts: list.items.map(() => ({ draftId: "draft-002", version: 1, savedAt: "now", source: "x", assignmentCount: 1, requirementCount: 1 })) });
  assert(blockedList.items.length === 0, "Non-owner cannot see draft list.");

  const review = buildSchedulingDraftReviewViewModel({
    isOwner: true,
    draftId: "draft-001",
    runId: "run-001",
    dateRange: { startDate: "2026-07-12", endDate: "2026-07-18" },
    coverageRequirementCount: 10,
    assignmentCount: 12,
    missingCoverageCount: 0,
    conflictCount: 0,
    warningCount: 1,
    workloadEmployeeCount: 12,
    ramadanWarningCount: 0,
    employeeExceptionCount: 0,
    blockedAssignmentCount: 0,
    auditPreviewAvailable: true,
    rollbackReady: true,
    saveGateCanSaveDraft: true,
  });

  assert(review.canPublish === false, "Draft review UI must not publish.");
  assert(review.dryRunOnly === true, "Draft review should remain dry-run for publish.");
  assert(review.publishStatusLabel === "Publish locked", "Publish status should be locked.");
}
