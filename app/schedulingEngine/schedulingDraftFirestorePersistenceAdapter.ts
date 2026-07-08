import {
  assertSchedulingDraftCanBePersisted,
  type SchedulingDraftPersistenceAdapter,
  type SchedulingDraftPersistencePayload,
  type SchedulingDraftPersistenceSavedDraft,
} from "./schedulingDraftPersistenceAdapter";
import { assertSchedulingPathIsDraftOnly, getSchedulingDraftAuditPath, getSchedulingDraftDocumentPath } from "./schedulingFirestorePathDesign";

export interface SchedulingDraftFirestoreStore {
  setDocument(path: string, value: unknown): Promise<void>;
  getDocument(path: string): Promise<unknown | null>;
  listDocuments(collectionPath: string): Promise<readonly unknown[]>;
  updateDocument(path: string, value: unknown): Promise<void>;
}

function buildSavedDraft(payload: SchedulingDraftPersistencePayload): SchedulingDraftPersistenceSavedDraft {
  return {
    draftId: payload.draftId,
    version: payload.audit.version,
    savedAt: payload.audit.createdAt,
    source: "firebase_isolated",
    assignmentCount: payload.assignments.length,
    requirementCount: payload.requirements.length,
  };
}

function toSavedDraft(value: unknown): SchedulingDraftPersistenceSavedDraft | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const candidate = value as Partial<SchedulingDraftPersistenceSavedDraft>;
  if (!candidate.draftId || typeof candidate.version !== "number" || !candidate.savedAt) {
    return null;
  }

  return {
    draftId: String(candidate.draftId),
    version: candidate.version,
    savedAt: String(candidate.savedAt),
    source: String(candidate.source ?? "firebase_isolated"),
    assignmentCount: Number(candidate.assignmentCount ?? 0),
    requirementCount: Number(candidate.requirementCount ?? 0),
  };
}

export class SchedulingDraftFirestorePersistenceAdapter implements SchedulingDraftPersistenceAdapter {
  readonly mode = "firebase_isolated" as const;

  constructor(private readonly store: SchedulingDraftFirestoreStore) {}

  async saveDraft(payload: SchedulingDraftPersistencePayload): Promise<SchedulingDraftPersistenceSavedDraft> {
    assertSchedulingDraftCanBePersisted(payload);

    const draftPath = getSchedulingDraftDocumentPath(payload.draftId);
    assertSchedulingPathIsDraftOnly(draftPath);

    const savedDraft = buildSavedDraft(payload);
    await this.store.setDocument(draftPath, {
      ...savedDraft,
      status: "saved_draft",
      safetyStatus: payload.readiness.safetyStatus,
      dateRange: payload.audit.dateRange,
      createdBy: payload.audit.createdBy,
      createdAt: payload.audit.createdAt,
      runId: payload.audit.runId,
      payload,
    });

    await this.store.setDocument(getSchedulingDraftAuditPath(payload.draftId, `audit-v${payload.audit.version}`), {
      draftId: payload.draftId,
      version: payload.audit.version,
      action: "save_draft",
      createdBy: payload.audit.createdBy,
      createdAt: payload.audit.createdAt,
      safetyStatus: payload.readiness.safetyStatus,
      blockers: payload.readiness.blockers,
      warnings: payload.readiness.warnings,
    });

    return savedDraft;
  }

  async readDraft(draftId: string): Promise<SchedulingDraftPersistenceSavedDraft | null> {
    return toSavedDraft(await this.store.getDocument(getSchedulingDraftDocumentPath(draftId)));
  }

  async listDrafts(): Promise<readonly SchedulingDraftPersistenceSavedDraft[]> {
    return (await this.store.listDocuments("schedulingDrafts")).map(toSavedDraft).filter((draft): draft is SchedulingDraftPersistenceSavedDraft => draft !== null);
  }

  async archiveDraft(draftId: string): Promise<{ draftId: string; archived: boolean }> {
    await this.store.updateDocument(getSchedulingDraftDocumentPath(draftId), {
      archived: true,
      status: "archived",
    });

    return { draftId, archived: true };
  }
}
