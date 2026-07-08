import { evaluateSchedulingDraftSaveReadiness } from "./schedulingDraftSaveReadinessGate";
import { buildSchedulingSaveDraftUiContract } from "./schedulingSaveDraftUiContract";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling save draft UI contract smoke test failed: ${message}`);
  }
}

export function runSchedulingSaveDraftUiContractSmokeTest(): void {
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

  const ready = buildSchedulingSaveDraftUiContract({
    isOwner: true,
    periodLabel: "Period 5",
    coverageSummaryVisible: true,
    warningsVisible: true,
    conflictsVisible: true,
    missingCoverageVisible: true,
    acknowledgementsComplete: true,
    firebaseAdapterAvailable: true,
    readiness,
  });

  assert(ready.buttonLabel === "Save Draft", "Button label must be Save Draft.");
  assert(ready.canPressSaveDraft === true, "Ready owner can save draft.");

  const blocked = buildSchedulingSaveDraftUiContract({ ...ready, isOwner: false, periodLabel: "Period 5", coverageSummaryVisible: true, warningsVisible: true, conflictsVisible: true, missingCoverageVisible: true, acknowledgementsComplete: true, firebaseAdapterAvailable: true, readiness });
  assert(blocked.canPressSaveDraft === false, "Non-owner cannot save draft.");
  assert(blocked.disabledReason?.includes("Owner") === true, "Owner-only blocker should be visible.");
}
