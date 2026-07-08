export interface SchedulingPublishReadinessInput {
  isOwner: boolean;
  savedDraftExists: boolean;
  selectedDraftVersionExists: boolean;
  ownerApprovalExists: boolean;
  analyzerBlockingIssueCount: number;
  demandValid: boolean;
  conflictsAcknowledged: boolean;
  missingCoverageAcknowledged: boolean;
  warningsAcknowledged: boolean;
  rollbackPlanExists: boolean;
  auditMetadataExists: boolean;
  targetSchedulePath?: string;
  liveScheduleSnapshotAvailable: boolean;
  affectedDateRange?: { startDate: string; endDate: string };
  publishTargetAmbiguous: boolean;
  draftVersionChangedSinceApproval: boolean;
  employeeIdsAreStrings: boolean;
  ramadanUnknownReligionBlockerCount: number;
}

export interface SchedulingPublishReadinessResult {
  canPublish: boolean;
  safetyStatus: 'blocked' | 'ready_for_controlled_publish';
  blockers: readonly string[];
  warnings: readonly string[];
  requiredAcknowledgements: readonly string[];
  rollbackPlanPreview: string;
  auditPreview: string;
  targetPathPreview: string;
}

export function evaluateSchedulingPublishReadiness(input: SchedulingPublishReadinessInput): SchedulingPublishReadinessResult {
  const blockers: string[] = [];
  const requiredAcknowledgements: string[] = [];

  if (!input.isOwner) blockers.push('Owner role is required to publish.');
  if (!input.savedDraftExists) blockers.push('Saved draft is required.');
  if (!input.selectedDraftVersionExists) blockers.push('Selected draft version is required.');
  if (!input.ownerApprovalExists) blockers.push('Owner approval is required.');
  if (input.analyzerBlockingIssueCount > 0) blockers.push('Analyzer blocking issues must be resolved.');
  if (!input.demandValid) blockers.push('Demand must be valid.');
  if (!input.rollbackPlanExists) blockers.push('Rollback plan is required.');
  if (!input.auditMetadataExists) blockers.push('Audit metadata is required.');
  if (!input.targetSchedulePath) blockers.push('Verified target schedule path is required.');
  if (!input.liveScheduleSnapshotAvailable) blockers.push('Current live schedule snapshot is required for rollback.');
  if (!input.affectedDateRange?.startDate || !input.affectedDateRange?.endDate) blockers.push('Affected date range is required.');
  if (input.publishTargetAmbiguous) blockers.push('Publish target must not be ambiguous.');
  if (input.draftVersionChangedSinceApproval) blockers.push('Draft version changed since approval.');
  if (!input.employeeIdsAreStrings) blockers.push('All employee IDs must be strings.');
  if (input.ramadanUnknownReligionBlockerCount > 0) blockers.push('Unknown religion Ramadan blockers must be resolved.');

  if (!input.conflictsAcknowledged) requiredAcknowledgements.push('conflictsAcknowledged');
  if (!input.missingCoverageAcknowledged) requiredAcknowledgements.push('missingCoverageAcknowledged');
  if (!input.warningsAcknowledged) requiredAcknowledgements.push('warningsAcknowledged');

  if (requiredAcknowledgements.length > 0) {
    blockers.push('Conflicts, missing coverage, and warnings must be acknowledged before publish.');
  }

  const canPublish = blockers.length === 0;

  return {
    canPublish,
    safetyStatus: canPublish ? 'ready_for_controlled_publish' : 'blocked',
    blockers,
    warnings: [],
    requiredAcknowledgements,
    rollbackPlanPreview: input.rollbackPlanExists ? 'Rollback plan available' : 'Rollback plan missing',
    auditPreview: input.auditMetadataExists ? 'Audit metadata available' : 'Audit metadata missing',
    targetPathPreview: input.targetSchedulePath ?? 'not-selected',
  };
}
