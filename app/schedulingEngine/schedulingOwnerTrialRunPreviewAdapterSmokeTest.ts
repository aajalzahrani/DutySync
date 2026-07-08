import {
  assertOwnerTrialRunPreviewIsSafe,
  buildOwnerTrialRunPreviewViewModel,
  buildOwnerTrialRunSnapshot,
} from './schedulingOwnerTrialRunPreviewAdapter';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Owner trial run preview adapter smoke test failed: ${message}`);
  }
}

export function runSchedulingOwnerTrialRunPreviewAdapterSmokeTest(): void {
  const snapshot = buildOwnerTrialRunSnapshot();
  const viewModel = buildOwnerTrialRunPreviewViewModel(snapshot);

  assert(viewModel.title === 'Scheduling Preview', 'View model should keep the scheduling preview title.');
  assert(viewModel.isReadOnly === true, 'Owner trial preview must be read-only.');
  assert(viewModel.canSaveDraft === false, 'Owner trial preview must keep save locked.');
  assert(viewModel.canPublish === false, 'Owner trial preview must keep publish locked.');
  assert(viewModel.metrics.some((metric) => metric.id === 'generatedDrafts'), 'Preview should expose generated draft metric.');
  assert(viewModel.sections.some((section) => section.id === 'safetyLocks'), 'Preview should expose safety locks section.');
  assert(viewModel.safetyNotes.length >= 3, 'Preview should expose safety notes.');

  assertOwnerTrialRunPreviewIsSafe(viewModel);

  const blockedViewModel = buildOwnerTrialRunPreviewViewModel({
    ...snapshot,
    blockingIssueCount: 2,
    conflictCount: 1,
  });

  assert(blockedViewModel.primarySeverity === 'blocking', 'Blocking snapshot should surface blocking severity.');
  assertOwnerTrialRunPreviewIsSafe(blockedViewModel);
}
