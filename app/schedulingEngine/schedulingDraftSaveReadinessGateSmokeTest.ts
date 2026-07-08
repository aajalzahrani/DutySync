import { evaluateSchedulingDraftSaveReadiness } from './schedulingDraftSaveReadinessGate';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling draft save readiness gate smoke test failed: ${message}`);
  }
}

const READY_INPUT = {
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

export function runSchedulingDraftSaveReadinessGateSmokeTest(): void {
  const blockedDefault = evaluateSchedulingDraftSaveReadiness({
    ...READY_INPUT,
    isOwner: false,
    targetFirebasePath: 'employeeRosters/live',
    targetPathIsDraftOnly: false,
    employeeIdsAreStrings: false,
    ramadanUnknownReligionBlockerCount: 1,
  });

  assert(blockedDefault.canSaveDraft === false, 'Unsafe input must block save.');
  assert(blockedDefault.blockers.some((blocker) => blocker.includes('Owner')), 'Owner blocker should be present.');
  assert(blockedDefault.blockers.some((blocker) => blocker.includes('draft-only')), 'Live path blocker should be present.');
  assert(blockedDefault.blockers.some((blocker) => blocker.includes('strings')), 'Employee ID string blocker should be present.');
  assert(blockedDefault.blockers.some((blocker) => blocker.includes('Ramadan')), 'Ramadan blocker should be present.');

  const acknowledgementBlocked = evaluateSchedulingDraftSaveReadiness({
    ...READY_INPUT,
    conflictCount: 1,
    missingCoverageCount: 1,
    warningCount: 1,
  });
  assert(acknowledgementBlocked.canSaveDraft === false, 'Unacknowledged review items must block save.');
  assert(acknowledgementBlocked.requiredAcknowledgements.includes('conflictsReviewed'), 'Conflict acknowledgement required.');
  assert(acknowledgementBlocked.requiredAcknowledgements.includes('missingCoverageReviewed'), 'Missing coverage acknowledgement required.');
  assert(acknowledgementBlocked.requiredAcknowledgements.includes('warningsVisible'), 'Warnings visibility acknowledgement required.');

  const ready = evaluateSchedulingDraftSaveReadiness({
    ...READY_INPUT,
    conflictCount: 1,
    missingCoverageCount: 1,
    warningCount: 1,
    acknowledgements: {
      conflictsReviewed: true,
      missingCoverageReviewed: true,
      warningsVisible: true,
    },
  });

  assert(ready.canSaveDraft === true, 'Fully acknowledged safe input should allow draft save.');
  assert(ready.safetyStatus === 'ready_for_draft_save', 'Ready input should return ready safety status.');
  assert(ready.targetPathPreview === 'schedulingDrafts/draft-001', 'Target path preview should be preserved.');
}
