import { SchedulingActiveVersionReader, type SchedulingActiveVersionReaderStore } from "./schedulingActiveVersionReader";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling active version reader smoke test failed: ${message}`);
  }
}

class Store implements SchedulingActiveVersionReaderStore {
  async getDocument(path: string): Promise<unknown | null> {
    if (path === "scheduleActivePeriods/period-001") return { activeVersionId: "version-001" };
    if (path === "scheduleVersions/version-001") return { versionId: "version-001", schedule: [] };
    return null;
  }
}

export async function runSchedulingActiveVersionReaderSmokeTest(): Promise<void> {
  const reader = new SchedulingActiveVersionReader(new Store());
  const active = await reader.readActivePeriod("period-001");
  assert(active.source === "versioned", "Reader should load active version when pointer exists.");
  assert(active.activeVersionId === "version-001", "Reader should preserve active version id.");

  const fallback = await reader.readActivePeriod("missing-period");
  assert(fallback.source === "legacy_fallback", "Reader should fallback when pointer is missing.");
  assert(fallback.schedule === null, "Fallback should not fabricate schedule data.");
}
