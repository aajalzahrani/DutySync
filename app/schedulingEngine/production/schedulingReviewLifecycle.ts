import { isSchedulingPointerActive } from './schedulingCalendarProjection';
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

export function schedulingDateRangesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return Boolean(aStart && aEnd && bStart && bEnd && aStart <= bEnd && aEnd >= bStart);
}

export function findOverlappingActiveSchedulingPointers(pointers: any[], startDate: string, endDate: string, versionId: string): { sameVersion: any[]; conflicting: any[] } {
  const overlapping = pointers.filter((pointer) => isSchedulingPointerActive({ ...pointer, periodId: String(pointer?.periodId || pointer?.id || '') })
    && schedulingDateRangesOverlap(String(pointer.startDate || ''), String(pointer.endDate || ''), startDate, endDate));
  return {
    sameVersion: overlapping.filter((pointer) => String(pointer.activeVersionId) === versionId),
    conflicting: overlapping.filter((pointer) => String(pointer.activeVersionId) !== versionId),
  };
}

export function buildSchedulingReviewSnapshotHash(draft: any): string {
  return schedulingInputSignature({ schemaVersion: draft?.schemaVersion || 1, assignments: draft?.assignments || [], inputSnapshot: draft?.inputSnapshot || null, productionReport: draft?.productionReport || null, generationSeed: draft?.generationSeed || null, manualEdits: draft?.manualEdits || [] });
}

export function buildImmutableApprovedExportRecord(input: { draftMetadata: any; version: any }): any {
  const draft = input.draftMetadata;
  const version = input.version;
  if (!draft || !version || !['approvedNotPublished', 'published'].includes(String(draft.status || ''))) {
    throw new Error('Only an approved schedule version can be exported as final.');
  }
  const approvedVersionId = String(draft.approvedVersionId || '');
  const approvedHash = String(draft.approvedSnapshotHash || '');
  if (!approvedVersionId || !approvedHash || String(version.versionId || '') !== approvedVersionId || String(version.draftId || '') !== String(draft.draftId || '')) {
    throw new Error('The approved schedule version does not match this draft.');
  }
  if (!['approvedNotPublished', 'published'].includes(String(version.status || ''))) {
    throw new Error('The approved schedule version is not export eligible.');
  }
  if (String(version.snapshotHash || '') !== approvedHash) {
    throw new Error('The approved schedule version hash does not match the approval record.');
  }
  const record = {
    ...version,
    draftId: draft.draftId,
    periodId: version.periodId || draft.periodId,
    status: version.status,
    publishStatus: version.status === 'published' ? 'published' : 'notPublished',
    approvedVersionId,
    approvedSnapshotHash: approvedHash,
    approvedBy: version.approvedBy || draft.approvedBy || null,
    approvedByName: version.approvedByName || draft.approvedByName || null,
    approvedAt: version.approvedAt || draft.approvedAt || null,
  };
  if (buildSchedulingReviewSnapshotHash(record) !== approvedHash) {
    throw new Error('The immutable approved schedule payload failed hash verification.');
  }
  return record;
}
import { schedulingInputSignature } from './schedulingDraftSnapshot';
