import {
  buildLocalBoardEditorMergedCells,
  createInitialLocalBoardEditorState,
  validateLocalBoardEditorState,
} from "../localBoardEditor";
import type { LocalConflictResolutionIssue } from "./localConflictResolutionTypes";

export function detectLocalBoardConflicts(): readonly LocalConflictResolutionIssue[] {
  const state = createInitialLocalBoardEditorState();
  const cells = buildLocalBoardEditorMergedCells(state);
  const validation = validateLocalBoardEditorState(state);

  const coverageIssues = cells
    .filter((cell) => cell.previewGap > 0)
    .slice(0, 8)
    .map((cell): LocalConflictResolutionIssue => ({
      id: `gap-${cell.id}`,
      type: "coverage_gap",
      severity: "warning",
      dateIso: cell.dateIso,
      shiftName: cell.shiftName === "Night" ? "Night" : cell.shiftName === "Admin" ? "Admin" : "Day",
      message: `${cell.dateIso} ${cell.shiftName} still has preview gap ${cell.previewGap}.`,
    }));

  const validationIssues = validation.issues
    .filter((issue) => issue.severity !== "info")
    .map((issue): LocalConflictResolutionIssue => ({
      id: `validation-${issue.id}`,
      type: issue.message.includes("eligible") ? "ineligible_shift" : "duplicate_same_day",
      severity: issue.severity,
      message: issue.message,
    }));

  return [
    ...coverageIssues,
    ...validationIssues,
    {
      id: "review-only-boundary",
      type: "review_only_boundary",
      severity: "info",
      message: "Conflict resolution is local preview only and cannot change production schedules.",
    },
  ];
}
