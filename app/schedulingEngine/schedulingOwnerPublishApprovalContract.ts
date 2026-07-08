import type { SchedulingPublishReadinessResult } from './schedulingPublishReadinessGate';

export interface SchedulingOwnerPublishApprovalContractInput {
  isOwner: boolean;
  draftId?: string;
  draftVersion?: number;
  affectedDateRange?: { startDate: string; endDate: string };
  targetPath?: string;
  rollbackAvailable: boolean;
  auditPreviewAvailable: boolean;
  conflictsAcknowledged: boolean;
  warningsAcknowledged: boolean;
  missingCoverageAcknowledged: boolean;
  typedConfirmation?: string;
  readiness: SchedulingPublishReadinessResult;
}

export interface SchedulingOwnerPublishApprovalContract {
  ownerOnly: true;
  visibleToEmployees: false;
  publishLocked: boolean;
  canApprovePublish: boolean;
  confirmationRequired: string;
  blockers: readonly string[];
  summary: readonly { label: string; value: string }[];
}

const REQUIRED_CONFIRMATION = 'PUBLISH SCHEDULE';

export function buildSchedulingOwnerPublishApprovalContract(
  input: SchedulingOwnerPublishApprovalContractInput,
): SchedulingOwnerPublishApprovalContract {
  const blockers: string[] = [...input.readiness.blockers];

  if (!input.isOwner) blockers.push('Owner role is required.');
  if (!input.draftId) blockers.push('Draft id is required.');
  if (!input.draftVersion) blockers.push('Draft version is required.');
  if (!input.affectedDateRange?.startDate || !input.affectedDateRange?.endDate) blockers.push('Affected date range is required.');
  if (!input.targetPath) blockers.push('Verified publish target path is required.');
  if (!input.rollbackAvailable) blockers.push('Rollback must be available.');
  if (!input.auditPreviewAvailable) blockers.push('Audit preview must be available.');
  if (!input.conflictsAcknowledged) blockers.push('Conflicts must be acknowledged.');
  if (!input.warningsAcknowledged) blockers.push('Warnings must be acknowledged.');
  if (!input.missingCoverageAcknowledged) blockers.push('Missing coverage must be acknowledged.');
  if (input.typedConfirmation !== REQUIRED_CONFIRMATION) blockers.push(`Typed confirmation must be "${REQUIRED_CONFIRMATION}".`);

  return {
    ownerOnly: true,
    visibleToEmployees: false,
    publishLocked: blockers.length > 0 || !input.readiness.canPublish,
    canApprovePublish: blockers.length === 0 && input.readiness.canPublish,
    confirmationRequired: REQUIRED_CONFIRMATION,
    blockers,
    summary: [
      { label: 'Draft version', value: input.draftVersion ? String(input.draftVersion) : 'Missing' },
      { label: 'Affected date range', value: input.affectedDateRange ? `${input.affectedDateRange.startDate} to ${input.affectedDateRange.endDate}` : 'Missing' },
      { label: 'Target path', value: input.targetPath ?? 'Missing' },
      { label: 'Rollback', value: input.rollbackAvailable ? 'Available' : 'Missing' },
      { label: 'Audit record', value: input.auditPreviewAvailable ? 'Available' : 'Missing' },
    ],
  };
}
