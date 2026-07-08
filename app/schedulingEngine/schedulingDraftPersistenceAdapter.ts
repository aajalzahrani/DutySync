import type { SchedulingDraftSaveReadinessResult } from './schedulingDraftSaveReadinessGate';

export interface SchedulingDraftPersistenceAuditMetadata {
  createdBy: string;
  createdAt: string;
  runId: string;
  periodId?: string;
  version: number;
  source: string;
  dateRange: {
    startDate: string;
    endDate: string;
  };
  safetyStatus: string;
  acknowledgedWarnings: readonly string[];
  rollbackMetadata: {
    rollbackReady: boolean;
    rollbackVersionId?: string;
  };
}

export interface SchedulingDraftPersistencePayload {
  draftId: string;
  assignments: readonly unknown[];
  requirements: readonly unknown[];
  demandSummary?: unknown;
  coverageSummary?: unknown;
  conflictSummary?: unknown;
  workloadSummary?: unknown;
  acknowledgements?: unknown;
  audit: SchedulingDraftPersistenceAuditMetadata;
  readiness: SchedulingDraftSaveReadinessResult;
}

export interface SchedulingDraftPersistenceSavedDraft {
  draftId: string;
  version: number;
  savedAt: string;
  source: string;
  assignmentCount: number;
  requirementCount: number;
}

export interface SchedulingDraftPersistenceAdapter {
  readonly mode: 'disabled' | 'dry_run' | 'firebase_isolated';
  saveDraft(payload: SchedulingDraftPersistencePayload): Promise<SchedulingDraftPersistenceSavedDraft>;
  readDraft(draftId: string): Promise<SchedulingDraftPersistenceSavedDraft | null>;
  listDrafts(): Promise<readonly SchedulingDraftPersistenceSavedDraft[]>;
  archiveDraft(draftId: string): Promise<{ draftId: string; archived: boolean }>;
}

export class SchedulingDraftPersistenceDisabledAdapter implements SchedulingDraftPersistenceAdapter {
  readonly mode = 'disabled' as const;

  async saveDraft(_payload: SchedulingDraftPersistencePayload): Promise<SchedulingDraftPersistenceSavedDraft> {
    throw new Error('Scheduling draft persistence is disabled by default.');
  }

  async readDraft(): Promise<null> {
    return null;
  }

  async listDrafts(): Promise<readonly SchedulingDraftPersistenceSavedDraft[]> {
    return [];
  }

  async archiveDraft(draftId: string): Promise<{ draftId: string; archived: boolean }> {
    return { draftId, archived: false };
  }
}

export function assertSchedulingDraftCanBePersisted(payload: SchedulingDraftPersistencePayload): void {
  if (!payload.readiness.canSaveDraft) {
    throw new Error(`Scheduling draft cannot be saved: ${payload.readiness.blockers.join('; ') || 'readiness gate is blocked'}`);
  }

  if (!payload.audit.createdBy) {
    throw new Error('Scheduling draft audit metadata requires createdBy.');
  }

  if (!payload.audit.rollbackMetadata.rollbackReady) {
    throw new Error('Scheduling draft requires rollback metadata before save.');
  }

  if (payload.assignments.length === 0 || payload.requirements.length === 0) {
    throw new Error('Scheduling draft requires assignments and requirements.');
  }
}
