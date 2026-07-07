import { buildCoverageTargetEntrySectionModel } from "./coverageTargetEntrySectionModel";
import { buildCoverageTargetEntryUiHardeningAudit } from "./coverageTargetEntryUiHardeningAudit";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Coverage target entry UI hardening smoke test failed: ${message}`);
  }
}

export function runCoverageTargetEntryUiHardeningSmokeTest(): void {
  const section = buildCoverageTargetEntrySectionModel();

  assert(section.localOnly, "Section model should remain local-only.");
  assert(section.hasLocalInputs, "Section model should acknowledge local inputs.");
  assert(!section.canSave, "Section should not be able to save.");
  assert(!section.canApprove, "Section should not be able to approve.");
  assert(!section.canAssign, "Section should not be able to assign.");
  assert(!section.canPublish, "Section should not be able to publish.");
  assert(!section.canWriteFirebase, "Section should not be able to write Firebase.");
  assert(section.safeForLocalPreview, "Section should be safe for local preview.");
  assert(section.localInputPanels === 1, "There should be exactly one local input panel registered.");

  const audit = buildCoverageTargetEntryUiHardeningAudit();

  assert(audit.localOnly, "Audit should remain local-only.");
  assert(audit.screenSplitStarted, "Screen split should be started.");
  assert(audit.reducesMainScreenComplexity, "Audit should report reduced main screen complexity.");
  assert(audit.hasLocalInputPanel, "Audit should include local input panel.");
  assert(audit.hasReviewPanel, "Audit should include review panel.");
  assert(audit.hasSectionWrapper, "Audit should include section wrapper.");
  assert(audit.firebaseStillBlocked, "Firebase should remain blocked.");
  assert(audit.assignmentsStillBlocked, "Assignments should remain blocked.");
  assert(audit.approvalStillBlocked, "Approval should remain blocked.");
  assert(audit.publishStillBlocked, "Publish should remain blocked.");
  assert(audit.safeToProceedToMoreScreenSplitting, "It should be safe to continue screen splitting.");
}
