export type LocalScheduleValidationSeverity = "info" | "warning" | "blocked";

export type LocalScheduleValidationIssueCode =
  | "coverage_gap"
  | "duplicate_same_day"
  | "shift_ineligible"
  | "preview_only"
  | "persistence_disabled"
  | "publish_disabled";

export interface LocalScheduleValidationIssue {
  id: string;
  code: LocalScheduleValidationIssueCode;
  severity: LocalScheduleValidationSeverity;
  title: string;
  message: string;
  dateIso?: string;
  employeeId?: string;
  shiftName?: string;
}

export interface LocalScheduleValidationResult {
  localOnly: true;
  dryRunOnly: true;
  validForLocalReview: boolean;
  validForPersistence: false;
  validForAssignments: false;
  validForPublish: false;
  issueCount: number;
  blockedCount: number;
  warningCount: number;
  infoCount: number;
  issues: readonly LocalScheduleValidationIssue[];
}
