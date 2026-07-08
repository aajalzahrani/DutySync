import {
  buildSchedulingWorkbenchRealPreviewIntegration,
  buildSchedulingWorkbenchRealPreviewSampleInput,
} from './schedulingWorkbenchRealPreviewIntegration';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling workbench real preview integration smoke test failed: ${message}`);
  }
}

export function runSchedulingWorkbenchRealPreviewIntegrationSmokeTest(): void {
  const connected = buildSchedulingWorkbenchRealPreviewIntegration(buildSchedulingWorkbenchRealPreviewSampleInput());

  assert(connected.isOwnerOnly === true, 'Integration must remain owner-only.');
  assert(connected.isReadOnly === true, 'Integration must remain read-only.');
  assert(connected.canSaveDraft === false, 'Integration must keep draft save locked.');
  assert(connected.canPublish === false, 'Integration must keep publish locked.');
  assert(connected.realDataConnected === true, 'Complete sample should connect real data.');
  assert(Boolean(connected.trialPackage), 'Complete sample should run local trial package.');
  assert(connected.viewModel.safetyNotes.includes('Real data connected'), 'Safety notes should identify real data connection.');
  assert(connected.viewModel.safetyNotes.includes('Draft not saved'), 'Safety notes should keep draft unsaved.');
  assert(connected.viewModel.safetyNotes.includes('Publish locked'), 'Safety notes should keep publish locked.');
  assert(connected.viewModel.metrics.some((metric) => metric.id === 'assignments'), 'Preview should expose assigned count.');
  assert(connected.viewModel.metrics.some((metric) => metric.id === 'readinessWarnings'), 'Preview should expose warnings.');

  const blocked = buildSchedulingWorkbenchRealPreviewIntegration({
    runId: 'blocked',
    generatedAt: '2026-07-08T12:00:00.000Z',
    isRamadanActive: true,
    employeeRecords: [{ employeeId: '009999', fullName: 'Unknown Religion', schedulingProfile: { homeGroup: 'CC_SHIFTS' } }],
    demandRecords: [],
  });

  assert(blocked.realDataConnected === false, 'Blocked readiness should not run a real trial.');
  assert(blocked.trialPackage === null, 'Blocked readiness should not produce a trial package.');
  assert(blocked.readiness.hasBlockingIssues === true, 'Blocked sample should report blockers.');
  assert(blocked.viewModel.primarySeverity === 'blocking', 'Blocked sample should show blocking severity.');
  assert(blocked.canSaveDraft === false, 'Blocked sample must not save.');
  assert(blocked.canPublish === false, 'Blocked sample must not publish.');
}
