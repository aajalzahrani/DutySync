import type { SchedulingWorkbenchRealPreviewIntegrationResult } from './schedulingWorkbenchRealPreviewIntegration';

export type SchedulingOwnerTrialRunActionId = 'preview_trial_schedule' | 'refresh_trial_preview';

export interface SchedulingOwnerTrialRunUxAction {
  id: SchedulingOwnerTrialRunActionId;
  label: string;
  enabled: boolean;
  blockedReason?: string;
}

export interface SchedulingOwnerTrialRunUxContract {
  ownerOnly: true;
  isLocalOnly: true;
  mutatesCurrentSchedule: false;
  canSaveDraft: false;
  canPublish: false;
  statusLabel: string;
  actions: readonly SchedulingOwnerTrialRunUxAction[];
  blockers: readonly string[];
  warnings: readonly string[];
  safetyNotes: readonly string[];
}

export function buildSchedulingOwnerTrialRunUxContract(
  preview: SchedulingWorkbenchRealPreviewIntegrationResult,
): SchedulingOwnerTrialRunUxContract {
  const blockers = preview.readiness.issues
    .filter((issue) => issue.severity === 'blocking')
    .map((issue) => issue.message);
  const warnings = preview.readiness.issues
    .filter((issue) => issue.severity === 'warning')
    .map((issue) => issue.message);

  const canRunPreview = preview.realDataConnected && blockers.length === 0;

  return {
    ownerOnly: true,
    isLocalOnly: true,
    mutatesCurrentSchedule: false,
    canSaveDraft: false,
    canPublish: false,
    statusLabel: canRunPreview ? 'Generated local draft preview' : 'Trial preview needs readiness review',
    actions: [
      {
        id: 'preview_trial_schedule',
        label: 'Preview Trial Schedule',
        enabled: canRunPreview,
        blockedReason: canRunPreview ? undefined : 'Resolve readiness blockers before running a trial preview.',
      },
      {
        id: 'refresh_trial_preview',
        label: 'Refresh Trial Preview',
        enabled: canRunPreview,
        blockedReason: canRunPreview ? undefined : 'Refresh is available after readiness blockers are resolved.',
      },
    ],
    blockers,
    warnings,
    safetyNotes: [
      'Local trial preview only.',
      'Current schedule data is not mutated.',
      'Draft Save remains locked for a later gated phase.',
      'Publish remains locked.',
    ],
  };
}
