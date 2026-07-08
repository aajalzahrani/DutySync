import {
  SCHEDULING_FIRESTORE_PATH_DESIGN,
  assertSchedulingLivePublishPathVerified,
  assertSchedulingPathIsDraftOnly,
  assertSchedulingPublishPathApproved,
  getSchedulingActivePeriodPath,
  getSchedulingDraftAuditPath,
  getSchedulingDraftDocumentPath,
  getSchedulingDraftSnapshotPath,
  getSchedulingRollbackSnapshotPath,
  getSchedulingVersionPath,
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
  assert(SCHEDULING_FIRESTORE_PATH_DESIGN.livePublishPathVerified === true, "Owner-approved live publish path should be verified.");
  assert(SCHEDULING_FIRESTORE_PATH_DESIGN.livePublishEnabled === true, "Live publish design should be enabled behind gates.");
  assert(
    SCHEDULING_FIRESTORE_PATH_DESIGN.existingLiveScheduleCollections.includes("employeeRosters"),
    "Live employeeRosters path discovery should be documented.",
  );

  const draftPath = getSchedulingDraftDocumentPath("draft-001");
  assert(draftPath === "schedulingDrafts/draft-001", "Draft document path should be deterministic.");
  assert(getSchedulingDraftAuditPath("draft-001", "audit-001").includes("/audit/audit-001"), "Draft audit path should be nested.");
  assert(getSchedulingDraftSnapshotPath("draft-001", "snapshot-001").includes("/snapshots/snapshot-001"), "Draft snapshot path should be nested.");
  assert(getSchedulingRollbackSnapshotPath("rollback-001") === "schedulingRollbackSnapshots/rollback-001", "Rollback path should be isolated.");
  assert(getSchedulingVersionPath("version-001") === "scheduleVersions/version-001", "Version path should use approved collection.");
  assert(getSchedulingActivePeriodPath("period-001") === "scheduleActivePeriods/period-001", "Active period path should use approved collection.");

  assertSchedulingPathIsDraftOnly(draftPath);
  expectThrows(() => assertSchedulingPathIsDraftOnly("employeeRosters/007838"), "Live schedule path must reject as draft.");
  assertSchedulingLivePublishPathVerified();
  assertSchedulingPublishPathApproved("scheduleVersions/version-001");
  assertSchedulingPublishPathApproved("scheduleActivePeriods/period-001");
  expectThrows(() => assertSchedulingPublishPathApproved("employeeRosters/007838"), "Legacy path must reject as publish target.");
}
