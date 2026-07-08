import {
  buildSchedulingWorkbenchRealPreviewIntegration,
  buildSchedulingWorkbenchRealPreviewSampleInput,
} from './schedulingWorkbenchRealPreviewIntegration';
import { buildSchedulingOwnerTrialRunUxContract } from './schedulingOwnerTrialRunUxContract';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling owner trial run UX contract smoke test failed: ${message}`);
  }
}

export function runSchedulingOwnerTrialRunUxContractSmokeTest(): void {
  const preview = buildSchedulingWorkbenchRealPreviewIntegration(buildSchedulingWorkbenchRealPreviewSampleInput());
  const contract = buildSchedulingOwnerTrialRunUxContract(preview);

  assert(contract.ownerOnly === true, 'Contract must be owner-only.');
  assert(contract.isLocalOnly === true, 'Contract must remain local only.');
  assert(contract.mutatesCurrentSchedule === false, 'Contract must not mutate current schedule.');
  assert(contract.canSaveDraft === false, 'Contract must keep draft save locked.');
  assert(contract.canPublish === false, 'Contract must keep publish locked.');
  assert(contract.actions.some((action) => action.label === 'Preview Trial Schedule'), 'Contract should expose safe preview label.');
  assert(contract.actions.every((action) => !/publish|commit|final/i.test(action.label)), 'Contract must not expose unsafe wording.');
  assert(contract.actions.every((action) => action.enabled === true), 'Ready preview should enable safe local actions.');

  const blockedPreview = buildSchedulingWorkbenchRealPreviewIntegration({
    runId: 'blocked',
    generatedAt: '2026-07-08T12:00:00.000Z',
    employeeRecords: [],
    demandRecords: [],
  });
  const blockedContract = buildSchedulingOwnerTrialRunUxContract(blockedPreview);
  assert(blockedContract.actions.every((action) => action.enabled === false), 'Blocked preview should disable actions.');
  assert(blockedContract.blockers.length > 0, 'Blocked preview should expose blockers.');
}
