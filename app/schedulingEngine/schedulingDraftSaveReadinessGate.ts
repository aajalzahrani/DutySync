export type SchedulingDraftSaveSafetyStatus = 'blocked' | 'ready_for_draft_save';

export interface SchedulingDraftSaveReadinessAcknowledgements {
  conflictsReviewed?: boolean;
  missingCoverageReviewed?: boolean;
  warningsVisible?: boolean;
}

export interface SchedulingDraftSaveReadinessInput {
  isOwner: boolean;
  runPackageExists: boolean;
  realPreviewDataExists: boolean;
  analyzerBlockingIssueCount: number;
  demandValid: boolean;
  draftExists: boolean;
  conflictCount: number;
  missingCoverageCount: number;
  warningCount: number;
  rollbackContractExists: boolean;
  auditMetadataCanBeGenerated: boolean;
  targetFirebasePath?: string;
  targetPathIsDraftOnly: boolean;
  employeeIdsAreStrings: boolean;
  ramadanUnknownReligionBlockerCount: number;
  acknowledgements?: SchedulingDraftSaveReadinessAcknowledgements;
}

export interface SchedulingDraftSaveReadinessAuditPreview {
  canGenerateAudit: boolean;
  checkedAt: string;
  writeMode: 'draft_only';
}

export interface SchedulingDraftSaveReadinessResult {
  canSaveDraft: boolean;
  safetyStatus: SchedulingDraftSaveSafetyStatus;
  blockers: readonly string[];
  warnings: readonly string[];
  requiredAcknowledgements: readonly string[];
  auditPreview: SchedulingDraftSaveReadinessAuditPreview;
  targetPathPreview: string;
}

function positiveCount(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

export function evaluateSchedulingDraftSaveReadiness(
  input: SchedulingDraftSaveReadinessInput,
): SchedulingDraftSaveReadinessResult {
  const blockers: string[] = [];
  const warnings: string[] = [];
  const requiredAcknowledgements: string[] = [];

  if (!input.isOwner) blockers.push('Owner role is required to save a scheduling draft.');
  if (!input.runPackageExists) blockers.push('Scheduling run package is required.');
  if (!input.realPreviewDataExists) blockers.push('Real preview data is required.');
  if (positiveCount(input.analyzerBlockingIssueCount) > 0) blockers.push('Analyzer blocking issues must be resolved.');
  if (!input.demandValid) blockers.push('Demand must be valid before saving a draft.');
  if (!input.draftExists) blockers.push('A generated draft is required.');
  if (!input.rollbackContractExists) blockers.push('Rollback contract is required before draft save.');
  if (!input.auditMetadataCanBeGenerated) blockers.push('Audit metadata must be generated before draft save.');
  if (!input.targetFirebasePath) blockers.push('Draft target path must be known.');
  if (input.targetFirebasePath && !input.targetPathIsDraftOnly) blockers.push('Draft target path must be explicitly draft-only.');
  if (!input.employeeIdsAreStrings) blockers.push('All employee IDs must be strings.');
  if (positiveCount(input.ramadanUnknownReligionBlockerCount) > 0) blockers.push('Unknown religion Ramadan blockers must be resolved.');

  if (positiveCount(input.conflictCount) > 0 && !input.acknowledgements?.conflictsReviewed) {
    requiredAcknowledgements.push('conflictsReviewed');
    blockers.push('Conflicts must be reviewed or explicitly acknowledged.');
  }

  if (positiveCount(input.missingCoverageCount) > 0 && !input.acknowledgements?.missingCoverageReviewed) {
    requiredAcknowledgements.push('missingCoverageReviewed');
    blockers.push('Missing coverage must be reviewed or explicitly acknowledged.');
  }

  if (positiveCount(input.warningCount) > 0 && !input.acknowledgements?.warningsVisible) {
    requiredAcknowledgements.push('warningsVisible');
    warnings.push('Warnings must remain visible before saving a draft.');
  }

  const canSaveDraft = blockers.length === 0 && requiredAcknowledgements.length === 0;

  return {
    canSaveDraft,
    safetyStatus: canSaveDraft ? 'ready_for_draft_save' : 'blocked',
    blockers,
    warnings,
    requiredAcknowledgements,
    auditPreview: {
      canGenerateAudit: input.auditMetadataCanBeGenerated,
      checkedAt: 'static-readiness-check',
      writeMode: 'draft_only',
    },
    targetPathPreview: input.targetFirebasePath ?? 'not-selected',
  };
}
