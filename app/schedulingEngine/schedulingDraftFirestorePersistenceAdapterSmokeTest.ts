import { evaluateSchedulingDraftSaveReadiness } from "./schedulingDraftSaveReadinessGate";
import { SchedulingDraftFirestorePersistenceAdapter, type SchedulingDraftFirestoreStore } from "./schedulingDraftFirestorePersistenceAdapter";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling draft Firestore persistence adapter smoke test failed: ${message}`);
  }
}

class MemoryStore implements SchedulingDraftFirestoreStore {
  readonly writes: string[] = [];
  private readonly data = new Map<string, unknown>();

  async setDocument(path: string, value: unknown): Promise<void> {
    this.writes.push(path);
    this.data.set(path, value);
  }

  async getDocument(path: string): Promise<unknown | null> {
    return this.data.get(path) ?? null;
  }

  async listDocuments(collectionPath: string): Promise<readonly unknown[]> {
    return [...this.data.entries()].filter(([path]) => path.split("/").length === 2 && path.startsWith(`${collectionPath}/`)).map(([, value]) => value);
  }

  async updateDocument(path: string, value: unknown): Promise<void> {
    this.writes.push(path);
    this.data.set(path, { ...(this.data.get(path) as object), ...(value as object) });
  }
}

export async function runSchedulingDraftFirestorePersistenceAdapterSmokeTest(): Promise<void> {
  const readiness = evaluateSchedulingDraftSaveReadiness({
    isOwner: true,
    runPackageExists: true,
    realPreviewDataExists: true,
    analyzerBlockingIssueCount: 0,
    demandValid: true,
    draftExists: true,
    conflictCount: 0,
    missingCoverageCount: 0,
    warningCount: 0,
    rollbackContractExists: true,
    auditMetadataCanBeGenerated: true,
    targetFirebasePath: "schedulingDrafts/draft-001",
    targetPathIsDraftOnly: true,
    employeeIdsAreStrings: true,
    ramadanUnknownReligionBlockerCount: 0,
  });
  const store = new MemoryStore();
  const adapter = new SchedulingDraftFirestorePersistenceAdapter(store);
  const saved = await adapter.saveDraft({
    draftId: "draft-001",
    assignments: [{ employeeId: "007838", requirementId: "cc-day" }],
    requirements: [{ id: "cc-day" }],
    readiness,
    audit: {
      createdBy: "007838",
      createdAt: "2026-07-08T12:00:00.000Z",
      runId: "run-001",
      periodId: "period-2026-07",
      version: 1,
      source: "owner_trial",
      dateRange: { startDate: "2026-07-12", endDate: "2026-07-18" },
      safetyStatus: readiness.safetyStatus,
      acknowledgedWarnings: [],
      rollbackMetadata: { rollbackReady: true, rollbackVersionId: "rollback-001" },
    },
  });

  assert(saved.draftId === "draft-001", "Saved draft id should be returned.");
  assert(store.writes.every((path) => path.startsWith("schedulingDrafts/")), "Adapter must only write isolated draft paths.");
  assert(store.writes.some((path) => path.includes("/audit/")), "Adapter should write audit subdocument.");
  assert((await adapter.readDraft("draft-001"))?.assignmentCount === 1, "Adapter should read saved draft summary.");
  assert((await adapter.listDrafts()).length === 1, "Adapter should list isolated draft summaries.");
  assert((await adapter.archiveDraft("draft-001")).archived === true, "Adapter should archive drafts in isolated path.");
}
