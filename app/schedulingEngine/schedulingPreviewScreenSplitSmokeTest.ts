import { buildSchedulingFoundationSectionModel } from "./schedulingFoundationSectionModel";
import { buildSchedulingPreviewScreenSplitAudit } from "./schedulingPreviewScreenSplitAudit";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling preview screen split smoke test failed: ${message}`);
  }
}

export function runSchedulingPreviewScreenSplitSmokeTest(): void {
  const model = buildSchedulingFoundationSectionModel();

  assert(model.localOnly, "Foundation section should be local-only.");
  assert(!model.featureEnabled, "Scheduling feature flag should remain disabled by default.");
  assert(model.releaseBlocked, "Release should remain blocked.");
  assert(model.firebaseBlocked, "Firebase should remain blocked.");
  assert(model.assignmentsBlocked, "Assignments should remain blocked.");
  assert(model.publishBlocked, "Publish should remain blocked.");
  assert(model.autoSchedulingBlocked, "Auto scheduling should remain blocked.");
  assert(model.totalPreviewPanels >= 1, "Preview panel registry should contain panels.");
  assert(model.safetyLines.length > 0, "Safety lines should be present.");

  const audit = buildSchedulingPreviewScreenSplitAudit();

  assert(audit.localOnly, "Audit should remain local-only.");
  assert(audit.foundationSectionCreated, "Foundation section should be created.");
  assert(audit.coverageSectionCreated, "Coverage section should be created.");
  assert(audit.duplicateLegacyPanelsRemoved, "Duplicate legacy panels should be removed.");
  assert(audit.mainPreviewStillFeatureLocked, "Main preview should remain feature locked.");
  assert(audit.firebaseStillBlocked, "Firebase should remain blocked.");
  assert(audit.assignmentStillBlocked, "Assignments should remain blocked.");
  assert(audit.approvalStillBlocked, "Approval should remain blocked.");
  assert(audit.publishStillBlocked, "Publish should remain blocked.");
  assert(audit.safeToContinueSplitting, "It should be safe to continue splitting the screen.");
}

