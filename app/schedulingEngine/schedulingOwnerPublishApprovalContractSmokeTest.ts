import { buildSchedulingOwnerPublishApprovalContract } from './schedulingOwnerPublishApprovalContract';
import { evaluateSchedulingPublishReadiness } from './schedulingPublishReadinessGate';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling owner publish approval contract smoke test failed: ${message}`);
  }
}

export function runSchedulingOwnerPublishApprovalContractSmokeTest(): void {
  const readiness = evaluateSchedulingPublishReadiness({
    isOwner: true,
    savedDraftExists: true,
    selectedDraftVersionExists: true,
    ownerApprovalExists: true,
    analyzerBlockingIssueCount: 0,
    demandValid: true,
    conflictsAcknowledged: true,
    missingCoverageAcknowledged: true,
    warningsAcknowledged: true,
    rollbackPlanExists: true,
    auditMetadataExists: true,
    targetSchedulePath: 'scheduleVersions/version-001',
    activePointerPath: 'scheduleActivePeriods/period-001',
    rollbackSnapshotPath: 'schedulingRollbackSnapshots/rollback-001',
    strongConfirmationExists: true,
    liveScheduleSnapshotAvailable: true,
    affectedDateRange: { startDate: '2026-07-12', endDate: '2026-07-18' },
    publishTargetAmbiguous: false,
    draftVersionChangedSinceApproval: false,
    employeeIdsAreStrings: true,
    ramadanUnknownReligionBlockerCount: 0,
  });

  const approvalInput = {
    isOwner: true,
    draftId: 'draft-001',
    draftVersion: 1,
    affectedDateRange: { startDate: '2026-07-12', endDate: '2026-07-18' },
    targetPath: 'scheduleVersions/version-001',
    rollbackAvailable: true,
    auditPreviewAvailable: true,
    conflictsAcknowledged: true,
    warningsAcknowledged: true,
    missingCoverageAcknowledged: true,
    typedConfirmation: 'publish schedule',
    readiness,
  };
  const locked = buildSchedulingOwnerPublishApprovalContract(approvalInput);

  assert(locked.publishLocked === true, 'Incorrect typed confirmation must lock publish.');
  assert(locked.canApprovePublish === false, 'Incorrect typed confirmation must not approve publish.');
  assert(locked.visibleToEmployees === false, 'Approval contract must never be employee-visible.');

  const ready = buildSchedulingOwnerPublishApprovalContract({
    ...approvalInput,
    typedConfirmation: 'ISSUE SCHEDULE',
  });

  assert(ready.publishLocked === false, 'Valid approval contract should unlock controlled approval.');
  assert(ready.canApprovePublish === true, 'Valid approval contract should approve controlled publish.');
  assert(ready.summary.some((item) => item.label === 'Rollback' && item.value === 'Available'), 'Rollback summary should be visible.');
}
