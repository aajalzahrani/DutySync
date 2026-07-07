import type { LocalScheduleBoardShiftName } from "../localScheduleBoard";

export type LocalConflictResolutionIssueType =
  | "coverage_gap"
  | "duplicate_same_day"
  | "ineligible_shift"
  | "review_only_boundary";

export type LocalConflictResolutionActionType =
  | "add_preview_suggestion"
  | "remove_preview_placement"
  | "clear_preview_placements"
  | "review_only";

export interface LocalConflictResolutionIssue {
  id: string;
  type: LocalConflictResolutionIssueType;
  severity: "info" | "warning" | "blocked";
  dateIso?: string;
  shiftName?: LocalScheduleBoardShiftName;
  employeeId?: string;
  message: string;
}

export interface LocalConflictResolutionAction {
  id: string;
  type: LocalConflictResolutionActionType;
  title: string;
  dateIso?: string;
  shiftName?: LocalScheduleBoardShiftName;
  employeeId?: string;
  localOnly: true;
  previewOnly: true;
  canCreateAssignment: false;
  canWriteFirebase: false;
  canMutateWorkspace: false;
  canPublish: false;
}

export interface LocalConflictResolutionPreview {
  localOnly: true;
  dryRunOnly: true;
  issueCount: number;
  actionCount: number;
  canApplyToProduction: false;
  canCreateAssignment: false;
  canWriteFirebase: false;
  canPublish: false;
  issues: readonly LocalConflictResolutionIssue[];
  actions: readonly LocalConflictResolutionAction[];
}
