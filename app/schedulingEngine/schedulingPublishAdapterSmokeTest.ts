import { SchedulingPublishDryRunAdapter } from './schedulingPublishDryRunAdapter';
import { evaluateSchedulingPublishReadiness } from './schedulingPublishReadinessGate';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling publish adapter smoke test failed: ${message}`);
  }
}

async function expectRejects(operation: Promise<unknown>, message: string): Promise<void> {
  try {
    await operation;
  } catch {
    return;
  }

  throw new Error(`Scheduling publish adapter smoke test failed: ${message}`);
}

export async function runSchedulingPublishAdapterSmokeTest(): Promise<void> {
  const readyInput = {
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
  };
  const readiness = evaluateSchedulingPublishReadiness(readyInput);
  const blocked = evaluateSchedulingPublishReadiness({
    ...readyInput,
    isOwner: false,
  });

  const adapter = new SchedulingPublishDryRunAdapter();
  const payload = {
    draftId: 'draft-001',
    draftVersion: 1,
    approvalToken: 'APPROVE-001',
    targetPath: 'scheduleVersions/version-001',
    rollbackSnapshotId: 'rollback-001',
    readiness,
    auditRecord: {
      approvedBy: '007838',
      approvedAt: '2026-07-08T12:00:00.000Z',
      runId: 'run-001',
      affectedDateRange: { startDate: '2026-07-12', endDate: '2026-07-18' },
    },
  };

  const result = await adapter.publishDraft(payload);
  assert(result.dryRun === true, 'Dry-run adapter should identify dry run.');
  assert(result.published === false, 'Dry-run adapter must not live publish.');
  assert(result.auditRecordId === 'audit-draft-001-v1', 'Dry-run adapter should build audit id.');
  assert((await adapter.rollbackPublish(result)).rolledBack === true, 'Dry-run rollback should require rollback metadata.');

  await expectRejects(
    adapter.publishDraft({
      ...payload,
      readiness: blocked,
    }),
    'Blocked readiness must reject publish.',
  );

  await expectRejects(
    adapter.publishDraft({
      ...payload,
      approvalToken: '',
    }),
    'Missing approval token must reject publish.',
  );
}
