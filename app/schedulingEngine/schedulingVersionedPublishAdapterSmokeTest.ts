import { evaluateSchedulingPublishReadiness } from "./schedulingPublishReadinessGate";
import { buildSchedulingVersionedPublishDryRunResult } from "./schedulingVersionedPublishAdapter";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling versioned publish adapter smoke test failed: ${message}`);
  }
}

export function runSchedulingVersionedPublishAdapterSmokeTest(): void {
  const readiness = evaluateSchedulingPublishReadiness({
    isOwner: true,
    savedDraftExists: true,
    selectedDraftVersionExists: true,
    ownerApprovalExists: true,
    analyzerBlockingIssueCount: 0,
    demandValid: true,
    conflictsAcknowledged: true,
    missingCoverageAcknowledged: true,
    warningsAcknowledged: true,
    rollbackPlanExists: true,
    auditMetadataExists: true,
    targetSchedulePath: "scheduleVersions/version-001",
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
    typedConfirmation: "PUBLISH SCHEDULE",
    readiness,
  });

  assert(result.dryRun === true, "Versioned publish must remain dry-run.");
  assert(result.published === false, "Versioned publish must not publish while path unverified.");
  assert(result.activePointerUpdated === false, "Active pointer must not update.");
  assert(result.errors.some((error) => error.includes("Active schedule version pointer")), "Unverified active pointer should block live publish.");
  assert(result.plannedWriteOrder[0] === "create rollback snapshot", "Rollback snapshot should be planned first.");
}
