import { evaluateSchedulingPublishReadiness } from "./schedulingPublishReadinessGate";
import {
  SchedulingVersionedPublishLiveAdapter,
  buildSchedulingVersionedPublishDryRunResult,
  type SchedulingVersionedPublishStore,
} from "./schedulingVersionedPublishAdapter";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling versioned publish adapter smoke test failed: ${message}`);
  }
}

class Store implements SchedulingVersionedPublishStore {
  readonly writes: string[] = [];

  async setDocument(path: string): Promise<void> {
    this.writes.push(path);
  }

  async updateDocument(path: string): Promise<void> {
    this.writes.push(path);
  }
}

export async function runSchedulingVersionedPublishAdapterSmokeTest(): Promise<void> {
  const readiness = evaluateSchedulingPublishReadiness({
    isOwner: true,
    savedDraftExists: true,
    selectedDraftVersionExists: true,
    ownerApprovalExists: true,
    strongConfirmationExists: true,
    analyzerBlockingIssueCount: 0,
    demandValid: true,
    conflictsAcknowledged: true,
    missingCoverageAcknowledged: true,
    warningsAcknowledged: true,
    rollbackPlanExists: true,
    auditMetadataExists: true,
    targetSchedulePath: "scheduleVersions/version-001",
    activePointerPath: "scheduleActivePeriods/period-001",
    rollbackSnapshotPath: "schedulingRollbackSnapshots/rollback-001",
    liveScheduleSnapshotAvailable: true,
    affectedDateRange: { startDate: "2026-07-12", endDate: "2026-07-18" },
    publishTargetAmbiguous: false,
    draftVersionChangedSinceApproval: false,
    employeeIdsAreStrings: true,
    ramadanUnknownReligionBlockerCount: 0,
  });

  const result = buildSchedulingVersionedPublishDryRunResult({
    draftId: "draft-001",
    versionId: "version-001",
    publishId: "publish-001",
    rollbackSnapshotId: "rollback-001",
    periodId: "period-001",
    approvedBy: "007838",
    typedConfirmation: "ISSUE SCHEDULE",
    readiness,
  });

  assert(result.dryRun === true, "Versioned dry-run result should be marked dry-run.");
  assert(result.published === false, "Dry-run must not publish.");
  assert(result.activePointerUpdated === false, "Dry-run must not update active pointer.");
  assert(result.errors.length === 0, "Approved dry-run payload should have no errors.");
  assert(result.plannedWriteOrder[0] === "create rollback snapshot", "Rollback snapshot should be planned first.");

  const store = new Store();
  const live = new SchedulingVersionedPublishLiveAdapter(store);
  const liveResult = await live.publish({
    draftId: "draft-001",
    versionId: "version-001",
    publishId: "publish-001",
    rollbackSnapshotId: "rollback-001",
    periodId: "period-001",
    approvedBy: "007838",
    typedConfirmation: "ISSUE SCHEDULE",
    readiness,
  });

  assert(liveResult.published === true, "Live adapter should publish with approved paths and gates.");
  assert(liveResult.activePointerUpdated === true, "Active pointer should update last.");
  assert(store.writes[0] === "schedulingRollbackSnapshots/rollback-001", "Rollback snapshot must be written first.");
  assert(store.writes[1] === "scheduleVersions/version-001", "Schedule version must be written second.");
  assert(store.writes[2] === "schedulingPublishes/publish-001", "Publish audit must be written third.");
  assert(store.writes[3] === "scheduleActivePeriods/period-001", "Active pointer must be updated last.");
  assert(
    store.writes.every((path) => !path.startsWith("employeeRosters") && !path.startsWith("rosterDailyCoverage")),
    "Live adapter must not write legacy paths.",
  );
}
