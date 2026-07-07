import {
  createLocalCoverageTargetEntryDraft,
  summarizeCoverageTargetDraft,
} from "./coverageTargetDraftModel";
import { reduceCoverageTargetDraft } from "./coverageTargetDraftReducer";
import { buildCoverageTargetEntryAudit } from "./coverageTargetEntryAudit";
import { buildCoverageTargetEntryPreviewModel } from "./coverageTargetEntryPreviewModel";
import { validateCoverageTargetEntryDraft } from "./coverageTargetEntryValidation";
import {
  getSchedulingPreviewPanelRegistry,
  summarizeSchedulingPreviewPanelRegistry,
} from "./schedulingPreviewPanelRegistry";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Coverage target entry foundation smoke test failed: ${message}`);
  }
}

export function runCoverageTargetEntryFoundationSmokeTest(): void {
  const draft = createLocalCoverageTargetEntryDraft();

  assert(draft.localOnly, "Draft should be local-only.");
  assert(!draft.firebasePersistenceEnabled, "Firebase persistence should be disabled.");
  assert(!draft.ownerApprovalActionEnabled, "Owner approval action should be disabled.");
  assert(!draft.assignmentCreationEnabled, "Assignment creation should be disabled.");
  assert(draft.cells.length === 21, "Seven-day local draft should include Day/Night/Admin cells.");

  const editedDraft = reduceCoverageTargetDraft(draft, {
    type: "set_required_staff",
    dateIso: draft.cells[0].dateIso,
    shiftName: draft.cells[0].shiftName,
    value: 3,
  });

  const summary = summarizeCoverageTargetDraft(editedDraft);
  assert(summary.requiredStaffTotal === 3, "Reducer should update local required staff.");
  assert(summary.changeCount === 1, "Reducer should track local changes.");

  const invalidNegativeDraft = reduceCoverageTargetDraft(editedDraft, {
    type: "set_optional_staff",
    dateIso: draft.cells[0].dateIso,
    shiftName: draft.cells[0].shiftName,
    value: -50,
  });
  const negativeSummary = summarizeCoverageTargetDraft(invalidNegativeDraft);
  assert(negativeSummary.optionalStaffTotal === 0, "Reducer should clamp negative values to zero.");
  const beforeNoOpSummary = summarizeCoverageTargetDraft(invalidNegativeDraft);
  const noOpDraft = reduceCoverageTargetDraft(invalidNegativeDraft, {
    type: "set_optional_staff",
    dateIso: draft.cells[0].dateIso,
    shiftName: draft.cells[0].shiftName,
    value: 0,
  });
  const afterNoOpSummary = summarizeCoverageTargetDraft(noOpDraft);
  assert(afterNoOpSummary.changeCount === beforeNoOpSummary.changeCount, "No-op edit should not increment change count.");

  const validation = validateCoverageTargetEntryDraft(editedDraft);
  assert(validation.validForLocalPreview, "Edited draft should be valid for local preview.");
  assert(!validation.validForManualPlanning, "Draft should not be valid for manual planning.");
  assert(!validation.validForFirebaseWrite, "Draft should not be valid for Firebase writes.");

  const audit = buildCoverageTargetEntryAudit();
  assert(audit.localOnly, "Audit should be local-only.");
  assert(!audit.createsAssignments, "Audit should confirm no assignments.");
  assert(!audit.createsAssignmentDrafts, "Audit should confirm no assignment drafts.");
  assert(!audit.writesFirebase, "Audit should confirm no Firebase writes.");
  assert(!audit.enablesManualPlanning, "Audit should confirm no manual planning action.");

  const preview = buildCoverageTargetEntryPreviewModel();
  assert(preview.localOnly, "Preview should be local-only.");
  assert(preview.validForLocalPreview, "Preview should be valid for local preview.");
  assert(!preview.validForManualPlanning, "Preview should not be valid for manual planning.");
  assert(!preview.validForFirebaseWrite, "Preview should not be valid for Firebase writes.");

  const panels = getSchedulingPreviewPanelRegistry();
  const panelSummary = summarizeSchedulingPreviewPanelRegistry();
  assert(panels.some((panel) => panel.id === "coverage-target-entry"), "Panel registry should include coverage target entry.");
  assert(panelSummary.localInputPanels === 1, "Panel registry should identify the local coverage input panel.");
}

