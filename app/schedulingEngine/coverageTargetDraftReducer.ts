import type { CoverageTargetDraft, CoverageTargetDraftCell } from "./coverageTargetDraftModel";

export type CoverageTargetDraftAction =
  | {
      type: "set_required_staff";
      dateIso: string;
      shiftName: CoverageTargetDraftCell["shiftName"];
      value: number;
    }
  | {
      type: "set_optional_staff";
      dateIso: string;
      shiftName: CoverageTargetDraftCell["shiftName"];
      value: number;
    }
  | {
      type: "mark_all_needs_owner_review";
    }
  | {
      type: "reset_to_empty";
    };

function normalizeStaffValue(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  return Math.floor(value);
}

function deriveCellStatus(cell: CoverageTargetDraftCell): CoverageTargetDraftCell["status"] {
  if (cell.requiredStaffDraft === 0 && cell.optionalStaffDraft === 0) {
    return "empty";
  }

  return "editing";
}

function cellsAreEqual(a: CoverageTargetDraftCell, b: CoverageTargetDraftCell): boolean {
  return (
    a.dateIso === b.dateIso &&
    a.shiftName === b.shiftName &&
    a.requiredStaffDraft === b.requiredStaffDraft &&
    a.optionalStaffDraft === b.optionalStaffDraft &&
    a.ownerReviewed === b.ownerReviewed &&
    a.status === b.status &&
    a.notes.length === b.notes.length &&
    a.notes.every((note, index) => note === b.notes[index])
  );
}

function updateMatchingCell(
  draft: CoverageTargetDraft,
  action: Extract<CoverageTargetDraftAction, { type: "set_required_staff" | "set_optional_staff" }>,
): CoverageTargetDraft {
  let changed = false;

  const cells = draft.cells.map((cell) => {
    if (cell.dateIso !== action.dateIso || cell.shiftName !== action.shiftName) {
      return cell;
    }

    const nextCell: CoverageTargetDraftCell = {
      ...cell,
      requiredStaffDraft:
        action.type === "set_required_staff" ? normalizeStaffValue(action.value) : cell.requiredStaffDraft,
      optionalStaffDraft:
        action.type === "set_optional_staff" ? normalizeStaffValue(action.value) : cell.optionalStaffDraft,
    };

    nextCell.status = deriveCellStatus(nextCell);
    nextCell.notes =
      nextCell.requiredStaffDraft > 0 || nextCell.optionalStaffDraft > 0
        ? ["Edited in local draft only. Owner review is required before real planning."]
        : ["Local draft only. No Firebase write and no assignment creation."];

    if (!cellsAreEqual(cell, nextCell)) {
      changed = true;
      return nextCell;
    }

    return cell;
  });

  if (!changed) {
    return draft;
  }

  return {
    ...draft,
    cells,
    changeCount: draft.changeCount + 1,
  };
}

export function reduceCoverageTargetDraft(
  draft: CoverageTargetDraft,
  action: CoverageTargetDraftAction,
): CoverageTargetDraft {
  if (action.type === "set_required_staff" || action.type === "set_optional_staff") {
    return updateMatchingCell(draft, action);
  }

  if (action.type === "mark_all_needs_owner_review") {
    let changed = false;

    const cells = draft.cells.map((cell) => {
      const shouldNeedReview = cell.requiredStaffDraft > 0 || cell.optionalStaffDraft > 0;
      const nextCell: CoverageTargetDraftCell = {
        ...cell,
        status: shouldNeedReview ? "needs_owner_review" : "empty",
        notes: shouldNeedReview
          ? ["Local targets require owner review before planning."]
          : cell.notes,
      };

      if (!cellsAreEqual(cell, nextCell)) {
        changed = true;
        return nextCell;
      }

      return cell;
    });

    if (!changed) {
      return draft;
    }

    return {
      ...draft,
      cells,
      changeCount: draft.changeCount + 1,
    };
  }

  if (action.type === "reset_to_empty") {
    let changed = false;

    const cells = draft.cells.map((cell) => {
      const nextCell: CoverageTargetDraftCell = {
        ...cell,
        requiredStaffDraft: 0,
        optionalStaffDraft: 0,
        ownerReviewed: false,
        status: "empty",
        notes: ["Reset in local draft only."],
      };

      if (!cellsAreEqual(cell, nextCell)) {
        changed = true;
        return nextCell;
      }

      return cell;
    });

    if (!changed) {
      return draft;
    }

    return {
      ...draft,
      cells,
      changeCount: draft.changeCount + 1,
    };
  }

  return draft;
}
