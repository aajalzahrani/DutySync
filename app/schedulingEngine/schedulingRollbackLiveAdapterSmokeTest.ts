import { SchedulingRollbackLiveAdapter, type SchedulingRollbackLiveStore } from "./schedulingRollbackLiveAdapter";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling rollback live adapter smoke test failed: ${message}`);
  }
}

class Store implements SchedulingRollbackLiveStore {
  readonly writes: string[] = [];

  async getDocument(path: string): Promise<unknown | null> {
    return path === "schedulingRollbackSnapshots/rollback-001" ? { snapshotId: "rollback-001" } : null;
  }

  async setDocument(path: string): Promise<void> {
    this.writes.push(path);
  }

  async updateDocument(path: string): Promise<void> {
    this.writes.push(path);
  }
}

export async function runSchedulingRollbackLiveAdapterSmokeTest(): Promise<void> {
  const store = new Store();
  const adapter = new SchedulingRollbackLiveAdapter(store);
  const blocked = await adapter.rollback({
    isOwner: true,
    periodId: "period-001",
    publishId: "publish-001",
    rollbackSnapshotId: "",
    restoredVersionId: "version-000",
    confirmedBy: "007838",
    typedConfirmation: "ROLLBACK SCHEDULE",
  });

  assert(blocked.rolledBack === false, "Rollback without snapshot should block.");

  const result = await adapter.rollback({
    isOwner: true,
    periodId: "period-001",
    publishId: "publish-001",
    rollbackSnapshotId: "rollback-001",
    restoredVersionId: "version-000",
    confirmedBy: "007838",
    typedConfirmation: "ROLLBACK SCHEDULE",
  });

  assert(result.rolledBack === true, "Approved rollback should update active pointer.");
  assert(store.writes[0] === "scheduleActivePeriods/period-001", "Rollback should update active period pointer.");
  assert(store.writes[1] === "scheduleActivePeriods/period-001/audit/rollback-audit-publish-001", "Rollback should write audit under active period.");
  assert(store.writes.every((path) => !path.startsWith("employeeRosters") && !path.startsWith("rosterDailyCoverage")), "Rollback must not write legacy paths.");
}
