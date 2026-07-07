import type { CoverageTargetCell, CoverageTargetPlan, CoverageTargetStatus } from "./coverageTargetModel";

export interface CoverageTargetValidationIssue {
  field: string;
  severity: "error" | "warning";
  message: string;
}

export interface CoverageTargetValidationResult {
  valid: boolean;
  issues: CoverageTargetValidationIssue[];
}

const TARGET_STATUSES: readonly CoverageTargetStatus[] = [
  "placeholder",
  "draft",
  "owner_review",
  "approved_for_manual_planning",
];

function addIssue(
  issues: CoverageTargetValidationIssue[],
  field: string,
  severity: CoverageTargetValidationIssue["severity"],
  message: string,
): void {
  issues.push({ field, severity, message });
}

function isNonNegativeInteger(value: unknown): value is number {
  return Number.isInteger(value) && Number(value) >= 0;
}

function validateCell(cell: CoverageTargetCell, index: number, issues: CoverageTargetValidationIssue[]): void {
  if (!cell.dateIso || typeof cell.dateIso !== "string") {
    addIssue(issues, `cells.${index}.dateIso`, "error", "Coverage target date is required.");
  }

  if (!["Day", "Night", "Admin"].includes(cell.shiftName)) {
    addIssue(issues, `cells.${index}.shiftName`, "error", "Coverage target shift must be Day, Night, or Admin.");
  }

  if (!isNonNegativeInteger(cell.requiredStaff)) {
    addIssue(issues, `cells.${index}.requiredStaff`, "error", "Required staff must be a non-negative integer.");
  }

  if (!isNonNegativeInteger(cell.optionalStaff)) {
    addIssue(issues, `cells.${index}.optionalStaff`, "error", "Optional staff must be a non-negative integer.");
  }

  if (!TARGET_STATUSES.includes(cell.status)) {
    addIssue(issues, `cells.${index}.status`, "error", "Invalid coverage target status.");
  }

  if (cell.status === "approved_for_manual_planning" && !cell.ownerReviewed) {
    addIssue(
      issues,
      `cells.${index}.ownerReviewed`,
      "error",
      "Approved coverage target cells must be owner-reviewed.",
    );
  }

  if (cell.status === "placeholder" && (cell.requiredStaff > 0 || cell.optionalStaff > 0)) {
    addIssue(issues, `cells.${index}.status`, "warning", "Placeholder cells should not contain staffing targets.");
  }
}

export function validateCoverageTargetPlan(plan: CoverageTargetPlan): CoverageTargetValidationResult {
  const issues: CoverageTargetValidationIssue[] = [];

  if (!plan.id || typeof plan.id !== "string") {
    addIssue(issues, "id", "error", "Coverage target plan ID is required.");
  }

  if (plan.localOnly !== true) {
    addIssue(issues, "localOnly", "error", "Coverage target plan must remain local-only.");
  }

  if (plan.allowUnassignedCoverage !== false) {
    addIssue(issues, "allowUnassignedCoverage", "error", "Unassigned coverage must not be allowed.");
  }

  if (!Array.isArray(plan.cells) || plan.cells.length === 0) {
    addIssue(issues, "cells", "error", "Coverage target plan must include cells.");
  } else {
    const seen = new Set<string>();

    plan.cells.forEach((cell, index) => {
      const key = `${cell.dateIso}:${cell.shiftName}`;
      if (seen.has(key)) {
        addIssue(issues, `cells.${index}`, "error", "Duplicate date/shift coverage target cell.");
      }

      seen.add(key);
      validateCell(cell, index, issues);
    });
  }

  return {
    valid: issues.every((issue) => issue.severity !== "error"),
    issues,
  };
}
