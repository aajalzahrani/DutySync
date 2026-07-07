import { createLocalCoverageTargetEntryDraft, summarizeCoverageTargetDraft } from "./coverageTargetDraftModel";
import { applyCoverageTargetPresetToDraft } from "./coverageTargetPresetApplication";
import { buildCoverageTargetLocalReadinessDashboard } from "./coverageTargetLocalReadinessDashboard";
import { buildCoverageTargetLocalReviewWorkflow } from "./coverageTargetLocalReviewWorkflow";
import { COVERAGE_TARGET_PRESETS } from "./coverageTargetPresetModel";
import { buildCoverageTargetValidationUxModel } from "./coverageTargetValidationUxModel";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Coverage target local UX completion smoke test failed: ${message}`);
  }
}

export function runCoverageTargetLocalUxCompletionSmokeTest(): void {
  assert(COVERAGE_TARGET_PRESETS.length >= 5, "Expected at least five local presets.");
  assert(COVERAGE_TARGET_PRESETS.every((preset) => preset.localOnly), "All presets should be local-only.");
  assert(COVERAGE_TARGET_PRESETS.every((preset) => !preset.firebasePersistenceEnabled), "Preset Firebase persistence should be disabled.");
  assert(COVERAGE_TARGET_PRESETS.every((preset) => !preset.assignmentCreationEnabled), "Preset assignment creation should be disabled.");

  const draft = createLocalCoverageTargetEntryDraft();
  const applied = applyCoverageTargetPresetToDraft(draft, "weekday_balanced");

  assert(applied.localOnly, "Preset application should be local-only.");
  assert(applied.changed, "Preset application should change an empty draft.");
  assert(!applied.firebasePersistenceEnabled, "Preset application should not enable Firebase persistence.");
  assert(!applied.assignmentCreationEnabled, "Preset application should not enable assignment creation.");

  const summary = summarizeCoverageTargetDraft(applied.draft);
  assert(summary.requiredStaffTotal > 0, "Preset should produce required staff targets.");

  const validationUx = buildCoverageTargetValidationUxModel(applied.draft);
  assert(validationUx.localOnly, "Validation UX should remain local-only.");
  assert(validationUx.validForLocalPreview, "Preset draft should be valid for local preview.");
  assert(!validationUx.validForManualPlanning, "Validation UX should not enable manual planning.");
  assert(!validationUx.validForFirebaseWrite, "Validation UX should not enable Firebase writes.");

  const workflow = buildCoverageTargetLocalReviewWorkflow(undefined, "weekday_balanced");
  assert(workflow.localOnly, "Workflow should remain local-only.");
  assert(workflow.canApplyPreset, "Workflow should allow local preset application.");
  assert(workflow.canEditLocally, "Workflow should allow local editing.");
  assert(!workflow.canSave, "Workflow should not save.");
  assert(!workflow.canApprove, "Workflow should not approve.");
  assert(!workflow.canAssign, "Workflow should not assign.");
  assert(!workflow.canPublish, "Workflow should not publish.");
  assert(!workflow.canWriteFirebase, "Workflow should not write Firebase.");

  const dashboard = buildCoverageTargetLocalReadinessDashboard();
  assert(dashboard.localOnly, "Dashboard should remain local-only.");
  assert(dashboard.presetCount >= 5, "Dashboard should list presets.");
  assert(!dashboard.canSave, "Dashboard should not save.");
  assert(!dashboard.canApprove, "Dashboard should not approve.");
  assert(!dashboard.canAssign, "Dashboard should not assign.");
  assert(!dashboard.canPublish, "Dashboard should not publish.");
  assert(!dashboard.canWriteFirebase, "Dashboard should not write Firebase.");
}
