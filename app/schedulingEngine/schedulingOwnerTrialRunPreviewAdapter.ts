import type { SchedulingRunPreviewViewModel } from './schedulingRunPreviewViewModel';

export interface SchedulingOwnerTrialRunSnapshot {
  mode: 'owner_trial_run';
  source: 'local_preview_adapter';
  isReadOnly: true;
  canSaveDraft: false;
  canPublish: false;
  connectedToFirebaseWrite: false;
  connectedToCurrentSchedulePublish: false;
  generatedDraftCount: number;
  blockingIssueCount: number;
  warningIssueCount: number;
  coverageGapCount: number;
  conflictCount: number;
  workloadRowCount: number;
}

export function buildOwnerTrialRunSnapshot(): SchedulingOwnerTrialRunSnapshot {
  return {
    mode: 'owner_trial_run',
    source: 'local_preview_adapter',
    isReadOnly: true,
    canSaveDraft: false,
    canPublish: false,
    connectedToFirebaseWrite: false,
    connectedToCurrentSchedulePublish: false,
    generatedDraftCount: 0,
    blockingIssueCount: 0,
    warningIssueCount: 0,
    coverageGapCount: 0,
    conflictCount: 0,
    workloadRowCount: 0,
  };
}

export function buildOwnerTrialRunPreviewViewModel(
  snapshot: SchedulingOwnerTrialRunSnapshot = buildOwnerTrialRunSnapshot(),
): SchedulingRunPreviewViewModel {
  return {
    title: 'Scheduling Preview',
    subtitle: 'Owner trial run is wired in read-only mode. Real demand/profile data can be connected next without enabling save or publish.',
    isReadOnly: true,
    canSaveDraft: false,
    canPublish: false,
    primaryStatusLabel: snapshot.blockingIssueCount > 0 ? 'Needs review before draft save' : 'Ready for safe local trial review',
    primarySeverity: snapshot.blockingIssueCount > 0 ? 'blocking' : 'success',
    metrics: [
      { id: 'generatedDrafts', label: 'Generated Drafts', value: String(snapshot.generatedDraftCount), severity: 'info' },
      { id: 'coverageGaps', label: 'Coverage Gaps', value: String(snapshot.coverageGapCount), severity: snapshot.coverageGapCount > 0 ? 'warning' : 'success' },
      { id: 'conflicts', label: 'Conflicts', value: String(snapshot.conflictCount), severity: snapshot.conflictCount > 0 ? 'blocking' : 'success' },
      { id: 'workloadRows', label: 'Workload Rows', value: String(snapshot.workloadRowCount), severity: 'info' },
      { id: 'draftSave', label: 'Draft Save', value: 'Locked', severity: 'info' },
      { id: 'publish', label: 'Publish', value: 'Locked', severity: 'info' },
    ],
    sections: [
      {
        id: 'trialRunSource',
        title: 'Owner Trial Run Source',
        statusLabel: 'Local adapter only',
        severity: 'info',
        items: [
          { id: 'source', label: 'Source', value: snapshot.source, severity: 'info' },
          { id: 'mode', label: 'Mode', value: snapshot.mode, severity: 'info' },
          { id: 'realData', label: 'Real data adapter', value: 'Next step', severity: 'warning' },
        ],
      },
      {
        id: 'safetyLocks',
        title: 'Safety Locks',
        statusLabel: 'Enforced',
        severity: 'success',
        items: [
          { id: 'readOnly', label: 'Read-only', value: snapshot.isReadOnly ? 'Yes' : 'No', severity: snapshot.isReadOnly ? 'success' : 'blocking' },
          { id: 'firebaseWrite', label: 'Firebase writes', value: snapshot.connectedToFirebaseWrite ? 'Connected' : 'Disabled', severity: snapshot.connectedToFirebaseWrite ? 'blocking' : 'success' },
          { id: 'currentSchedulePublish', label: 'Current schedule publish', value: snapshot.connectedToCurrentSchedulePublish ? 'Connected' : 'Disabled', severity: snapshot.connectedToCurrentSchedulePublish ? 'blocking' : 'success' },
          { id: 'saveDraft', label: 'Save draft', value: snapshot.canSaveDraft ? 'Enabled' : 'Locked', severity: snapshot.canSaveDraft ? 'blocking' : 'success' },
          { id: 'publishExecution', label: 'Publish execution', value: snapshot.canPublish ? 'Enabled' : 'Locked', severity: snapshot.canPublish ? 'blocking' : 'success' },
        ],
      },
      {
        id: 'reviewCounts',
        title: 'Review Counts',
        statusLabel: snapshot.blockingIssueCount > 0 ? 'Blocking items found' : 'No blocking items in shell',
        severity: snapshot.blockingIssueCount > 0 ? 'blocking' : 'success',
        items: [
          { id: 'blockingIssues', label: 'Blocking issues', value: String(snapshot.blockingIssueCount), severity: snapshot.blockingIssueCount > 0 ? 'blocking' : 'success' },
          { id: 'warningIssues', label: 'Warnings', value: String(snapshot.warningIssueCount), severity: snapshot.warningIssueCount > 0 ? 'warning' : 'success' },
          { id: 'coverageGaps', label: 'Coverage gaps', value: String(snapshot.coverageGapCount), severity: snapshot.coverageGapCount > 0 ? 'warning' : 'success' },
          { id: 'conflicts', label: 'Conflicts', value: String(snapshot.conflictCount), severity: snapshot.conflictCount > 0 ? 'blocking' : 'success' },
        ],
      },
    ],
    safetyNotes: [
      'This preview is wired for owner trial review only.',
      'No Firebase write path is connected from this adapter.',
      'Save draft and publish remain locked until controlled persistence is approved.',
      'The next implementation step is connecting real profile/demand inputs into this adapter.',
    ],
  };
}

export function assertOwnerTrialRunPreviewIsSafe(viewModel: SchedulingRunPreviewViewModel): void {
  if (!viewModel.isReadOnly) {
    throw new Error('Owner trial preview must remain read-only.');
  }

  if (viewModel.canSaveDraft) {
    throw new Error('Owner trial preview must not enable draft save.');
  }

  if (viewModel.canPublish) {
    throw new Error('Owner trial preview must not enable publish.');
  }
}
