import type { CoverageTargetCell, CoverageTargetPlan } from "./coverageTargetModel";
import { createPlaceholderCoverageTargetPlan } from "./coverageTargetDefaults";
import { buildPlanningPeriod } from "./planningPeriod";

export type CoverageTargetDraftStatus =
  | "empty"
  | "editing"
  | "needs_owner_review"
  | "locally_valid";

export interface CoverageTargetDraftCell {
  dateIso: string;
  shiftName: CoverageTargetCell["shiftName"];
  requiredStaffDraft: number;
  optionalStaffDraft: number;
  ownerReviewed: false;
  status: CoverageTargetDraftStatus;
  notes: string[];
}

export interface CoverageTargetDraft {
  id: string;
  sourcePlanId: string;
  localOnly: true;
  firebasePersistenceEnabled: false;
  ownerApprovalActionEnabled: false;
  assignmentCreationEnabled: false;
  cells: CoverageTargetDraftCell[];
  changeCount: number;
}

function createDraftCellFromTarget(cell: CoverageTargetCell): CoverageTargetDraftCell {
  return {
    dateIso: cell.dateIso,
    shiftName: cell.shiftName,
    requiredStaffDraft: cell.requiredStaff,
    optionalStaffDraft: cell.optionalStaff,
    ownerReviewed: false,
    status: cell.requiredStaff > 0 || cell.optionalStaff > 0 ? "editing" : "empty",
    notes: ["Local draft only. No Firebase write and no assignment creation."],
  };
}

export function createCoverageTargetDraftFromPlan(plan: CoverageTargetPlan): CoverageTargetDraft {
  return {
    id: `${plan.id}-local-draft`,
    sourcePlanId: plan.id,
    localOnly: true,
    firebasePersistenceEnabled: false,
    ownerApprovalActionEnabled: false,
    assignmentCreationEnabled: false,
    cells: plan.cells.map(createDraftCellFromTarget),
    changeCount: 0,
  };
}

export function createLocalCoverageTargetEntryDraft(): CoverageTargetDraft {
  const period = buildPlanningPeriod({
    id: "local-coverage-entry-period",
    label: "Local Coverage Entry Period",
    startDateIso: "2026-01-01",
    endDateIso: "2026-01-07",
  });

  return createCoverageTargetDraftFromPlan(createPlaceholderCoverageTargetPlan(period));
}

export function summarizeCoverageTargetDraft(draft: CoverageTargetDraft): {
  totalCells: number;
  emptyCells: number;
  editingCells: number;
  locallyValidCells: number;
  needsOwnerReviewCells: number;
  requiredStaffTotal: number;
  optionalStaffTotal: number;
  changeCount: number;
} {
  return {
    totalCells: draft.cells.length,
    emptyCells: draft.cells.filter((cell) => cell.status === "empty").length,
    editingCells: draft.cells.filter((cell) => cell.status === "editing").length,
    locallyValidCells: draft.cells.filter((cell) => cell.status === "locally_valid").length,
    needsOwnerReviewCells: draft.cells.filter((cell) => cell.status === "needs_owner_review").length,
    requiredStaffTotal: draft.cells.reduce((sum, cell) => sum + cell.requiredStaffDraft, 0),
    optionalStaffTotal: draft.cells.reduce((sum, cell) => sum + cell.optionalStaffDraft, 0),
    changeCount: draft.changeCount,
  };
}
