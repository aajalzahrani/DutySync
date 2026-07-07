import { buildSchedulingLocalPreviewUiAudit } from "./schedulingLocalPreviewUiAudit";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling local preview UI audit smoke test failed: ${message}`);
  }
}

export function runSchedulingLocalPreviewUiAuditSmokeTest(): void {
  const audit = buildSchedulingLocalPreviewUiAudit();

  assert(audit.usesLocalPreferenceData, "Preview UI should use local preference data.");
  assert(audit.usesLocalRuleData, "Preview UI should use local rule data.");
  assert(!audit.firebaseReads, "Preview UI should not require Firebase reads.");
  assert(!audit.firebaseWrites, "Preview UI should not allow Firebase writes.");
  assert(!audit.scheduleGeneration, "Preview UI should not generate schedules.");
  assert(audit.previewRows === 3, "Preview UI should have three local preference rows.");
  assert(audit.ruleReadyForLocalPreview, "Default rule set should be ready for local preview.");
}
