import {
  SCHEDULING_FIRESTORE_PATH_DESIGN,
  assertSchedulingLivePublishPathVerified,
  assertSchedulingPathIsDraftOnly,
  getSchedulingDraftAuditPath,
  getSchedulingDraftDocumentPath,
  getSchedulingDraftSnapshotPath,
  getSchedulingRollbackSnapshotPath,
} from "./schedulingFirestorePathDesign";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling Firestore path design smoke test failed: ${message}`);
  }
}

function expectThrows(operation: () => void, message: string): void {
  try {
    operation();
  } catch {
    return;
  }

  throw new Error(`Scheduling Firestore path design smoke test failed: ${message}`);
}

export function runSchedulingFirestorePathDesignSmokeTest(): void {
  assert(SCHEDULING_FIRESTORE_PATH_DESIGN.draftCollectionPath === "schedulingDrafts", "Draft collection should be isolated.");
  assert(SCHEDULING_FIRESTORE_PATH_DESIGN.draftPathVerified === true, "Draft path should be available for isolated writes.");
  assert(SCHEDULING_FIRESTORE_PATH_DESIGN.livePublishPathVerified === false, "Live publish path must remain unverified.");
  assert(SCHEDULING_FIRESTORE_PATH_DESIGN.livePublishEnabled === false, "Live publish must stay disabled.");
  assert(
    SCHEDULING_FIRESTORE_PATH_DESIGN.existingLiveScheduleCollections.includes("employeeRosters"),
    "Live employeeRosters path discovery should be documented.",
  );

  const draftPath = getSchedulingDraftDocumentPath("draft-001");
  assert(draftPath === "schedulingDrafts/draft-001", "Draft document path should be deterministic.");
  assert(getSchedulingDraftAuditPath("draft-001", "audit-001").includes("/audit/audit-001"), "Draft audit path should be nested.");
  assert(getSchedulingDraftSnapshotPath("draft-001", "snapshot-001").includes("/snapshots/snapshot-001"), "Draft snapshot path should be nested.");
  assert(getSchedulingRollbackSnapshotPath("rollback-001") === "schedulingRollbackSnapshots/rollback-001", "Rollback path should be isolated.");

  assertSchedulingPathIsDraftOnly(draftPath);
  expectThrows(() => assertSchedulingPathIsDraftOnly("employeeRosters/007838"), "Live schedule path must reject as draft.");
  expectThrows(assertSchedulingLivePublishPathVerified, "Unverified live publish path must throw.");
}
