import { validateLocalSchedulePreview } from "./localScheduleValidationEngine";

export interface LocalScheduleValidationSummary {
  localOnly: true;
  dryRunOnly: true;
  validForLocalReview: boolean;
  validForPersistence: false;
  validForAssignments: false;
  validForPublish: false;
  blockedCount: number;
  warningCount: number;
  infoCount: number;
  summaryLines: readonly string[];
  issueLines: readonly string[];
}

export function summarizeLocalScheduleValidation(): LocalScheduleValidationSummary {
  const result = validateLocalSchedulePreview();

  return {
    localOnly: true,
    dryRunOnly: true,
    validForLocalReview: result.validForLocalReview,
    validForPersistence: false,
    validForAssignments: false,
    validForPublish: false,
    blockedCount: result.blockedCount,
    warningCount: result.warningCount,
    infoCount: result.infoCount,
    summaryLines: [
      `Blocked issues: ${result.blockedCount}`,
      `Warnings: ${result.warningCount}`,
      `Info: ${result.infoCount}`,
      result.validForLocalReview ? "Local review can continue." : "Local review is blocked.",
      "Persistence, assignments, and publish remain disabled.",
    ],
    issueLines: result.issues.slice(0, 12).map(
      (issue) => `${issue.severity.toUpperCase()} / ${issue.code}: ${issue.message}`,
    ),
  };
}
