import { SchedulingDraftFirestoreReader, type SchedulingDraftFirestoreReaderStore } from "./schedulingDraftFirestoreReader";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling draft Firestore reader smoke test failed: ${message}`);
  }
}

class Store implements SchedulingDraftFirestoreReaderStore {
  async getDocument(path: string): Promise<unknown | null> {
    return path === "schedulingDrafts/draft-001"
      ? {
          draftId: "draft-001",
          version: 1,
          periodId: "period-001",
          periodStart: "2026-07-12",
          periodEnd: "2026-08-22",
          assignmentCount: 10,
          requirementCount: 8,
          publishStatus: "not_published",
          assignments: [{ employeeId: "007838" }],
        }
      : null;
  }

  async listDocuments(collectionPath: string): Promise<readonly unknown[]> {
    return collectionPath === "schedulingDrafts" ? [await this.getDocument("schedulingDrafts/draft-001")] : [];
  }
}

export async function runSchedulingDraftFirestoreReaderSmokeTest(): Promise<void> {
  const reader = new SchedulingDraftFirestoreReader(new Store());
  const list = await reader.listDrafts();
  assert(list.length === 1, "Reader should list saved drafts.");
  assert(list[0]?.periodId === "period-001", "Reader should preserve period id.");

  const draft = await reader.readDraft("draft-001");
  assert(draft?.publishStatus === "not_published", "Reader should expose publish status.");
  assert(draft?.assignments.length === 1, "Reader should expose assignments.");
}
