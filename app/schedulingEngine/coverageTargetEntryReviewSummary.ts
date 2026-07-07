import {
  createCoverageTargetEntrySession,
  summarizeCoverageTargetEntrySession,
  type CoverageTargetEntrySession,
} from "./coverageTargetEntrySession";
import { applyCoverageTargetEntrySessionAction } from "./coverageTargetEntrySession";
import type { CoverageTargetDraftCell } from "./coverageTargetDraftModel";

export type CoverageTargetEntryReviewStatus =
  | "not_started"
  | "local_draft_started"
  | "needs_owner_review"
  | "blocked_from_production";

export interface CoverageTargetEntryReviewSummary {
  localOnly: true;
  status: CoverageTargetEntryReviewStatus;
  totalCells: number;
  editedCells: number;
  requiredStaffTotal: number;
  optionalStaffTotal: number;
  canProceedToManualPlanning: false;
  canPersistToFirebase: false;
  canCreateAssignments: false;
  canPublish: false;
  reviewLines: readonly string[];
}

function isEditedCell(cell: CoverageTargetDraftCell): boolean {
  return cell.requiredStaffDraft > 0 || cell.optionalStaffDraft > 0 || cell.status !== "empty";
}

export function buildCoverageTargetEntryReviewSummary(
  session: CoverageTargetEntrySession = createCoverageTargetEntrySession(),
): CoverageTargetEntryReviewSummary {
  const summary = summarizeCoverageTargetEntrySession(session);
  const editedCells = session.draft.cells.filter(isEditedCell).length;

  const status: CoverageTargetEntryReviewStatus =
    editedCells === 0
      ? "not_started"
      : session.draft.cells.some((cell) => cell.status === "needs_owner_review")
        ? "needs_owner_review"
        : "local_draft_started";

  const reviewLines = [
    `Local draft status: ${status}`,
    `Edited cells: ${editedCells}`,
    `Required staff total: ${summary.requiredStaffTotal}`,
    `Optional staff total: ${summary.optionalStaffTotal}`,
    "Manual planning remains disabled.",
    "Firebase persistence remains disabled.",
    "Assignments remain disabled.",
  ];

  return {
    localOnly: true,
    status,
    totalCells: summary.totalCells,
    editedCells,
    requiredStaffTotal: summary.requiredStaffTotal,
    optionalStaffTotal: summary.optionalStaffTotal,
    canProceedToManualPlanning: false,
    canPersistToFirebase: false,
    canCreateAssignments: false,
    canPublish: false,
    reviewLines,
  };
}

export function buildSampleCoverageTargetEntryReviewSummary(): CoverageTargetEntryReviewSummary {
  const session = createCoverageTargetEntrySession();
  const first = session.draft.cells[0];

  if (!first) {
    return buildCoverageTargetEntryReviewSummary(session);
  }

  const edited = applyCoverageTargetEntrySessionAction(session, {
    type: "set_required_staff",
    dateIso: first.dateIso,
    shiftName: first.shiftName,
    value: 2,
  });

  const review = applyCoverageTargetEntrySessionAction(edited, {
    type: "mark_all_needs_owner_review",
  });

  return buildCoverageTargetEntryReviewSummary(review);
}
