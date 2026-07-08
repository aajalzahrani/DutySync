import { buildSchedulingOwnerPublishApprovalContract } from "./schedulingOwnerPublishApprovalContract";
import { buildSchedulingPublishApprovalUiContract } from "./schedulingPublishApprovalUiContract";
import { evaluateSchedulingPublishReadiness } from "./schedulingPublishReadinessGate";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling publish approval UI smoke test failed: ${message}`);
  }
}

export function runSchedulingPublishApprovalUiSmokeTest(): void {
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
  const approval = buildSchedulingOwnerPublishApprovalContract({
    isOwner: true,
    draftId: "draft-001",
    draftVersion: 1,
    affectedDateRange: { startDate: "2026-07-12", endDate: "2026-07-18" },
    targetPath: "scheduleVersions/version-001",
    rollbackAvailable: true,
    auditPreviewAvailable: true,
    conflictsAcknowledged: true,
    warningsAcknowledged: true,
    missingCoverageAcknowledged: true,
    typedConfirmation: "ISSUE SCHEDULE",
    readiness,
  });
  const ui = buildSchedulingPublishApprovalUiContract(approval);
  assert(ui.ownerOnly === true, "Publish approval UI should be owner-only.");
  assert(ui.dryRunOnly === false, "Publish approval UI should become live-enabled when all gates pass.");
  assert(ui.canExecuteLivePublish === true, "Publish approval UI should allow approved live publish.");
  assert(ui.warningText.includes("issue the schedule"), "Live publish warning should be explicit.");
}
