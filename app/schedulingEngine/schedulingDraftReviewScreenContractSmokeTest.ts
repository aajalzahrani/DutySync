import { buildSchedulingDraftReviewScreenContract } from './schedulingDraftReviewScreenContract';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling draft review screen contract smoke test failed: ${message}`);
  }
}

export function runSchedulingDraftReviewScreenContractSmokeTest(): void {
  const readyInput = {
    isOwner: true,
    draftId: 'draft-001',
    runId: 'run-001',
    dateRange: { startDate: '2026-07-12', endDate: '2026-07-18' },
    coverageRequirementCount: 10,
    assignmentCount: 10,
    missingCoverageCount: 0,
    conflictCount: 0,
    warningCount: 1,
    workloadEmployeeCount: 8,
    ramadanWarningCount: 0,
    employeeExceptionCount: 1,
    blockedAssignmentCount: 0,
    auditPreviewAvailable: true,
    rollbackReady: true,
    saveGateCanSaveDraft: true,
  };
  const ready = buildSchedulingDraftReviewScreenContract(readyInput);

  assert(ready.ownerOnly === true, 'Draft review must be owner-only.');
  assert(ready.readOnlyByDefault === true, 'Draft review must be read-only by default.');
  assert(ready.canPublish === false, 'Draft review must not publish.');
  assert(ready.canSaveDraft === true, 'Ready review can expose gated save state.');
  assert(ready.sections.some((section) => section.id === 'rollback' && section.severity === 'success'), 'Rollback section should be visible.');

  const blocked = buildSchedulingDraftReviewScreenContract({
    ...readyInput,
    isOwner: false,
    draftId: undefined,
    runId: undefined,
    dateRange: undefined,
    coverageRequirementCount: 0,
    auditPreviewAvailable: false,
    rollbackReady: false,
    saveGateCanSaveDraft: true,
  });

  assert(blocked.canSaveDraft === false, 'Blocked review cannot save.');
  assert(blocked.canPublish === false, 'Blocked review cannot publish.');
  assert(blocked.blockers.length >= 4, 'Blocked review should expose blockers.');
}
