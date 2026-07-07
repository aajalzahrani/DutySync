import type { CoverageTargetDraft } from "./coverageTargetDraftModel";

export interface CoverageTargetEntryValidationIssue {
  field: string;
  severity: "error" | "warning";
  message: string;
}

export interface CoverageTargetEntryValidationResult {
  validForLocalPreview: boolean;
  validForManualPlanning: false;
  validForFirebaseWrite: false;
  issues: CoverageTargetEntryValidationIssue[];
}

function addIssue(
  issues: CoverageTargetEntryValidationIssue[],
  field: string,
  severity: CoverageTargetEntryValidationIssue["severity"],
  message: string,
): void {
  issues.push({ field, severity, message });
}

export function validateCoverageTargetEntryDraft(
  draft: CoverageTargetDraft,
): CoverageTargetEntryValidationResult {
  const issues: CoverageTargetEntryValidationIssue[] = [];

  if (!draft.localOnly) {
    addIssue(issues, "localOnly", "error", "Coverage target draft must remain local-only.");
  }

  if (draft.firebasePersistenceEnabled) {
    addIssue(issues, "firebasePersistenceEnabled", "error", "Firebase persistence must remain disabled.");
  }

  if (draft.ownerApprovalActionEnabled) {
    addIssue(issues, "ownerApprovalActionEnabled", "error", "Owner approval action must remain disabled.");
  }

  if (draft.assignmentCreationEnabled) {
    addIssue(issues, "assignmentCreationEnabled", "error", "Assignment creation must remain disabled.");
  }

  if (!draft.cells.length) {
    addIssue(issues, "cells", "error", "Coverage target draft must include cells.");
  }

  draft.cells.forEach((cell, index) => {
    if (!["Day", "Night", "Admin"].includes(cell.shiftName)) {
      addIssue(issues, `cells.${index}.shiftName`, "error", "Coverage target entry supports Day, Night, and Admin only.");
    }

    if (!Number.isInteger(cell.requiredStaffDraft) || cell.requiredStaffDraft < 0) {
      addIssue(issues, `cells.${index}.requiredStaffDraft`, "error", "Required staff draft must be a non-negative integer.");
    }

    if (!Number.isInteger(cell.optionalStaffDraft) || cell.optionalStaffDraft < 0) {
      addIssue(issues, `cells.${index}.optionalStaffDraft`, "error", "Optional staff draft must be a non-negative integer.");
    }

    if (cell.ownerReviewed) {
      addIssue(issues, `cells.${index}.ownerReviewed`, "error", "Owner review cannot be marked by this local-only foundation.");
    }
  });

  const hasAnyTargets = draft.cells.some(
    (cell) => cell.requiredStaffDraft > 0 || cell.optionalStaffDraft > 0,
  );

  if (!hasAnyTargets) {
    addIssue(issues, "cells", "warning", "No local coverage targets have been entered yet.");
  }

  return {
    validForLocalPreview: issues.every((issue) => issue.severity !== "error"),
    validForManualPlanning: false,
    validForFirebaseWrite: false,
    issues,
  };
}
