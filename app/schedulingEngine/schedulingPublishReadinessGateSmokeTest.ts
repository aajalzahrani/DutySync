import { evaluateSchedulingPublishReadiness } from './schedulingPublishReadinessGate';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling publish readiness gate smoke test failed: ${message}`);
  }
}

const READY_INPUT = {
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
  targetSchedulePath: 'verifiedScheduleVersions/2026-07',
  liveScheduleSnapshotAvailable: true,
  affectedDateRange: { startDate: '2026-07-12', endDate: '2026-07-18' },
  publishTargetAmbiguous: false,
  draftVersionChangedSinceApproval: false,
  employeeIdsAreStrings: true,
  ramadanUnknownReligionBlockerCount: 0,
};

export function runSchedulingPublishReadinessGateSmokeTest(): void {
  const blocked = evaluateSchedulingPublishReadiness({
    ...READY_INPUT,
    isOwner: false,
    ownerApprovalExists: false,
    rollbackPlanExists: false,
    targetSchedulePath: undefined,
    liveScheduleSnapshotAvailable: false,
    conflictsAcknowledged: false,
    ramadanUnknownReligionBlockerCount: 1,
  });

  assert(blocked.canPublish === false, 'Unsafe input must block publish.');
  assert(blocked.blockers.some((blocker) => blocker.includes('Owner')), 'Owner blocker should be present.');
  assert(blocked.requiredAcknowledgements.includes('conflictsAcknowledged'), 'Conflict acknowledgement should be required.');
  assert(blocked.blockers.some((blocker) => blocker.includes('Ramadan')), 'Ramadan blocker should be present.');

  const ready = evaluateSchedulingPublishReadiness(READY_INPUT);
  assert(ready.canPublish === true, 'Fully safe input should allow controlled publish.');
  assert(ready.safetyStatus === 'ready_for_controlled_publish', 'Ready input should expose controlled publish status.');
  assert(ready.targetPathPreview === 'verifiedScheduleVersions/2026-07', 'Target path should be visible.');
}
