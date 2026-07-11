export type SchedulingLifecycleStatus =
  | 'draft'
  | 'awaitingOwnerReview'
  | 'changesRequested'
  | 'approvedNotPublished'
  | 'published'
  | 'superseded'
  | 'rolledBack';

export type SchedulingLifecycleRole = 'owner' | 'operation';

const TRANSITIONS: Record<SchedulingLifecycleStatus, SchedulingLifecycleStatus[]> = {
  draft: ['awaitingOwnerReview'],
  awaitingOwnerReview: ['changesRequested', 'approvedNotPublished'],
  changesRequested: ['awaitingOwnerReview'],
  approvedNotPublished: ['published'],
  published: ['superseded', 'rolledBack'],
  superseded: [],
  rolledBack: [],
};

export function normalizeSchedulingLifecycleStatus(value: unknown): SchedulingLifecycleStatus {
  if (value === 'awaitingOwnerReview' || value === 'changesRequested' || value === 'approvedNotPublished' || value === 'published' || value === 'superseded' || value === 'rolledBack') return value;
  return 'draft';
}

export function assertSchedulingLifecycleTransition(input: { from: unknown; to: SchedulingLifecycleStatus; role: string }): void {
  const from = normalizeSchedulingLifecycleStatus(input.from);
  const role = String(input.role || '').trim().toLowerCase() as SchedulingLifecycleRole;
  if (!TRANSITIONS[from].includes(input.to)) throw new Error('This schedule action is not available from its current status.');
  if (['changesRequested', 'approvedNotPublished', 'published', 'superseded', 'rolledBack'].includes(input.to) && role !== 'owner') throw new Error('Only an Owner can complete this action.');
  if (input.to === 'awaitingOwnerReview' && role !== 'owner' && role !== 'operation') throw new Error('Only Operation or Owner can send a schedule for review.');
}

export function schedulingStatusLabel(value: unknown): string {
  const status = normalizeSchedulingLifecycleStatus(value);
  if (status === 'awaitingOwnerReview') return 'Awaiting Owner Review';
  if (status === 'changesRequested') return 'Changes Requested';
  if (status === 'approvedNotPublished') return 'Approved - Not Published';
  if (status === 'published') return 'Published';
  if (status === 'superseded') return 'Superseded';
  if (status === 'rolledBack') return 'Rolled Back';
  return 'Draft';
}

export function isSchedulingPublicationAlreadyActive(input: { status: unknown; approvedVersionId: unknown; activeVersionId: unknown }): boolean {
  return normalizeSchedulingLifecycleStatus(input.status) === 'published'
    && Boolean(input.approvedVersionId)
    && String(input.approvedVersionId) === String(input.activeVersionId || '');
}

export function buildSchedulingReviewSnapshotHash(draft: any): string {
  return schedulingInputSignature({ schemaVersion: draft?.schemaVersion || 1, assignments: draft?.assignments || [], inputSnapshot: draft?.inputSnapshot || null, productionReport: draft?.productionReport || null, generationSeed: draft?.generationSeed || null, manualEdits: draft?.manualEdits || [] });
}
import { schedulingInputSignature } from './schedulingDraftSnapshot';
