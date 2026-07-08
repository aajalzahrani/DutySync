import {
  assertSchedulingDraftCanBePersisted,
  type SchedulingDraftPersistenceAdapter,
  type SchedulingDraftPersistencePayload,
  type SchedulingDraftPersistenceSavedDraft,
} from './schedulingDraftPersistenceAdapter';

export class SchedulingDraftPersistenceDryRunAdapter implements SchedulingDraftPersistenceAdapter {
  readonly mode = 'dry_run' as const;

  private drafts = new Map<string, SchedulingDraftPersistenceSavedDraft>();

  async saveDraft(payload: SchedulingDraftPersistencePayload): Promise<SchedulingDraftPersistenceSavedDraft> {
    assertSchedulingDraftCanBePersisted(payload);

    const saved: SchedulingDraftPersistenceSavedDraft = {
      draftId: payload.draftId,
      version: payload.audit.version,
      savedAt: payload.audit.createdAt,
      source: payload.audit.source,
      assignmentCount: payload.assignments.length,
      requirementCount: payload.requirements.length,
    };

    this.drafts.set(payload.draftId, saved);
    return saved;
  }

  async readDraft(draftId: string): Promise<SchedulingDraftPersistenceSavedDraft | null> {
    return this.drafts.get(draftId) ?? null;
  }

  async listDrafts(): Promise<readonly SchedulingDraftPersistenceSavedDraft[]> {
    return Array.from(this.drafts.values());
  }

  async archiveDraft(draftId: string): Promise<{ draftId: string; archived: boolean }> {
    const archived = this.drafts.delete(draftId);
    return { draftId, archived };
  }
}
