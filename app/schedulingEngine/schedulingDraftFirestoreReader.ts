import type { SchedulingDraftPersistenceSavedDraft } from "./schedulingDraftPersistenceAdapter";

export interface SchedulingDraftFirestoreReaderStore {
  getDocument(path: string): Promise<unknown | null>;
  listDocuments(collectionPath: string): Promise<readonly unknown[]>;
}

export interface SchedulingDraftReviewRecord extends SchedulingDraftPersistenceSavedDraft {
  periodId: string;
  periodStart: string;
  periodEnd: string;
  status: string;
  safetyStatus: string;
  publishStatus: string;
  readinessSummary: unknown;
  assignments: readonly unknown[];
}

function toRecord(value: unknown): SchedulingDraftReviewRecord | null {
  if (!value || typeof value !== "object") return null;
  const data = value as Partial<SchedulingDraftReviewRecord>;
  const raw = value as Record<string, unknown>;
  if (!data.draftId || !data.periodId) return null;

  return {
    draftId: String(data.draftId),
    version: Number(data.version ?? 0),
    savedAt: String(data.savedAt ?? raw.createdAt ?? ""),
    source: String(data.source ?? "firebase_isolated"),
    assignmentCount: Number(data.assignmentCount ?? data.assignments?.length ?? 0),
    requirementCount: Number(data.requirementCount ?? 0),
    periodId: String(data.periodId),
    periodStart: String(data.periodStart ?? ""),
    periodEnd: String(data.periodEnd ?? ""),
    status: String(data.status ?? "draft"),
    safetyStatus: String(data.safetyStatus ?? "blocked"),
    publishStatus: String(data.publishStatus ?? "not_published"),
    readinessSummary: data.readinessSummary ?? null,
    assignments: Array.isArray(data.assignments) ? data.assignments : [],
  };
}

export class SchedulingDraftFirestoreReader {
  constructor(private readonly store: SchedulingDraftFirestoreReaderStore) {}

  async listDrafts(): Promise<readonly SchedulingDraftReviewRecord[]> {
    return (await this.store.listDocuments("schedulingDrafts")).map(toRecord).filter((record): record is SchedulingDraftReviewRecord => record !== null);
  }

  async readDraft(draftId: string): Promise<SchedulingDraftReviewRecord | null> {
    return toRecord(await this.store.getDocument(`schedulingDrafts/${draftId}`));
  }
}
