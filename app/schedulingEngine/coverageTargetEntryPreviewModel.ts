import {
  createLocalCoverageTargetEntryDraft,
  summarizeCoverageTargetDraft,
} from "./coverageTargetDraftModel";
import { reduceCoverageTargetDraft } from "./coverageTargetDraftReducer";
import { buildCoverageTargetEntryAudit } from "./coverageTargetEntryAudit";
import { validateCoverageTargetEntryDraft } from "./coverageTargetEntryValidation";

export interface CoverageTargetEntryPreviewModel {
  title: string;
  subtitle: string;
  localOnly: true;
  validForLocalPreview: boolean;
  validForManualPlanning: false;
  validForFirebaseWrite: false;
  totalCells: number;
  emptyCells: number;
  editingCells: number;
  requiredStaffTotal: number;
  optionalStaffTotal: number;
  changeCount: number;
  sampleLines: readonly string[];
  warningLines: readonly string[];
  safetyLines: readonly string[];
}

export function buildCoverageTargetEntryPreviewModel(): CoverageTargetEntryPreviewModel {
  const initialDraft = createLocalCoverageTargetEntryDraft();
  const editedDraft = reduceCoverageTargetDraft(initialDraft, {
    type: "set_required_staff",
    dateIso: initialDraft.cells[0]?.dateIso || "2026-01-01",
    shiftName: initialDraft.cells[0]?.shiftName || "Day",
    value: 2,
  });
  const reviewDraft = reduceCoverageTargetDraft(editedDraft, {
    type: "mark_all_needs_owner_review",
  });
  const summary = summarizeCoverageTargetDraft(reviewDraft);
  const validation = validateCoverageTargetEntryDraft(reviewDraft);
  const audit = buildCoverageTargetEntryAudit();

  return {
    title: "Owner Coverage Target Entry Foundation",
    subtitle: "Local-only draft model for entering Day/Night/Admin staffing targets. No persistence or planning actions.",
    localOnly: true,
    validForLocalPreview: validation.validForLocalPreview && audit.safeForPreview,
    validForManualPlanning: false,
    validForFirebaseWrite: false,
    totalCells: summary.totalCells,
    emptyCells: summary.emptyCells,
    editingCells: summary.editingCells + summary.needsOwnerReviewCells,
    requiredStaffTotal: summary.requiredStaffTotal,
    optionalStaffTotal: summary.optionalStaffTotal,
    changeCount: summary.changeCount,
    sampleLines: reviewDraft.cells.slice(0, 5).map(
      (cell) => `${cell.dateIso} / ${cell.shiftName} / required ${cell.requiredStaffDraft} / ${cell.status}`,
    ),
    warningLines: validation.issues
      .filter((issue) => issue.severity === "warning")
      .map((issue) => issue.message),
    safetyLines: [
      "Draft is local-only.",
      "No Firebase read or write is available.",
      "No owner approval action is enabled.",
      "No manual planning action is enabled.",
      "No assignment or assignment draft is created.",
      "Existing roster, sync, and publish flows are untouched.",
    ],
  };
}
