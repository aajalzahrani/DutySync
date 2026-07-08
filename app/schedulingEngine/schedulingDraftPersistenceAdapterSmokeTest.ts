import { SchedulingDraftPersistenceDisabledAdapter } from './schedulingDraftPersistenceAdapter';
import { SchedulingDraftPersistenceDryRunAdapter } from './schedulingDraftPersistenceDryRunAdapter';
import { evaluateSchedulingDraftSaveReadiness } from './schedulingDraftSaveReadinessGate';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling draft persistence adapter smoke test failed: ${message}`);
  }
}

async function expectRejects(operation: Promise<unknown>, message: string): Promise<void> {
  try {
    await operation;
  } catch {
    return;
  }

  throw new Error(`Scheduling draft persistence adapter smoke test failed: ${message}`);
}

export async function runSchedulingDraftPersistenceAdapterSmokeTest(): Promise<void> {
  const readyInput = {
    isOwner: true,
    runPackageExists: true,
    realPreviewDataExists: true,
    analyzerBlockingIssueCount: 0,
    demandValid: true,
    draftExists: true,
    conflictCount: 0,
    missingCoverageCount: 0,
    warningCount: 0,
    rollbackContractExists: true,
    auditMetadataCanBeGenerated: true,
    targetFirebasePath: 'schedulingDrafts/draft-001',
    targetPathIsDraftOnly: true,
    employeeIdsAreStrings: true,
    ramadanUnknownReligionBlockerCount: 0,
  };
  const ready = evaluateSchedulingDraftSaveReadiness(readyInput);
  const blocked = evaluateSchedulingDraftSaveReadiness({
    ...readyInput,
    isOwner: false,
  });

  const payload = {
    draftId: 'draft-001',
    assignments: [{ employeeId: '007838', requirementId: 'cc-day' }],
    requirements: [{ id: 'cc-day' }],
    readiness: ready,
    audit: {
      createdBy: '007838',
      createdAt: '2026-07-08T12:00:00.000Z',
      runId: 'run-001',
      version: 1,
      source: 'dry_run',
      dateRange: { startDate: '2026-07-12', endDate: '2026-07-12' },
      safetyStatus: ready.safetyStatus,
      acknowledgedWarnings: [],
      rollbackMetadata: { rollbackReady: true, rollbackVersionId: 'rollback-001' },
    },
  };

  const disabled = new SchedulingDraftPersistenceDisabledAdapter();
  await expectRejects(disabled.saveDraft(payload), 'Disabled adapter must reject save.');

  const dryRun = new SchedulingDraftPersistenceDryRunAdapter();
  const saved = await dryRun.saveDraft(payload);
  assert(saved.draftId === 'draft-001', 'Dry-run adapter should save safe draft.');
  assert(saved.assignmentCount === 1, 'Dry-run adapter should preserve assignment count.');
  assert((await dryRun.readDraft('draft-001'))?.draftId === 'draft-001', 'Dry-run adapter should read saved draft.');
  assert((await dryRun.listDrafts()).length === 1, 'Dry-run adapter should list saved draft.');
  assert((await dryRun.archiveDraft('draft-001')).archived === true, 'Dry-run adapter should archive draft.');

  await expectRejects(
    dryRun.saveDraft({
      ...payload,
      draftId: 'draft-blocked',
      readiness: blocked,
    }),
    'Blocked readiness must reject dry-run save.',
  );
}
