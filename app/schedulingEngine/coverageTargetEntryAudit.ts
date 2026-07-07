import { createLocalCoverageTargetEntryDraft } from "./coverageTargetDraftModel";
import { reduceCoverageTargetDraft } from "./coverageTargetDraftReducer";
import { validateCoverageTargetEntryDraft } from "./coverageTargetEntryValidation";

export interface CoverageTargetEntryAudit {
  localOnly: true;
  createsAssignments: false;
  createsAssignmentDrafts: false;
  mutatesWorkspace: false;
  readsFirebase: false;
  writesFirebase: false;
  enablesOwnerApprovalAction: false;
  enablesManualPlanning: false;
  safeForPreview: boolean;
  validationWarnings: number;
  validationErrors: number;
}

export function buildCoverageTargetEntryAudit(): CoverageTargetEntryAudit {
  const initialDraft = createLocalCoverageTargetEntryDraft();
  const editedDraft = reduceCoverageTargetDraft(initialDraft, {
    type: "set_required_staff",
    dateIso: initialDraft.cells[0]?.dateIso || "2026-01-01",
    shiftName: initialDraft.cells[0]?.shiftName || "Day",
    value: 2,
  });
  const validation = validateCoverageTargetEntryDraft(editedDraft);

  return {
    localOnly: true,
    createsAssignments: false,
    createsAssignmentDrafts: false,
    mutatesWorkspace: false,
    readsFirebase: false,
    writesFirebase: false,
    enablesOwnerApprovalAction: false,
    enablesManualPlanning: false,
    safeForPreview: validation.validForLocalPreview && !validation.validForManualPlanning && !validation.validForFirebaseWrite,
    validationWarnings: validation.issues.filter((issue) => issue.severity === "warning").length,
    validationErrors: validation.issues.filter((issue) => issue.severity === "error").length,
  };
}
