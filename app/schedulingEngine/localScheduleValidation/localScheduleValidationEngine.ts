import { buildCoverageGapValidationIssues } from "./coverageGapValidation";
import { buildDuplicatePlacementValidationIssues } from "./duplicatePlacementValidation";
import { buildEligibilityValidationIssues } from "./eligibilityValidation";
import type { LocalScheduleValidationIssue, LocalScheduleValidationResult } from "./localScheduleValidationTypes";

export function validateLocalSchedulePreview(): LocalScheduleValidationResult {
  const issues: LocalScheduleValidationIssue[] = [
    ...buildCoverageGapValidationIssues(),
    ...buildDuplicatePlacementValidationIssues(),
    ...buildEligibilityValidationIssues(),
    {
      id: "preview-only-validation",
      code: "preview_only",
      severity: "info",
      title: "Preview only",
      message: "Validation is local and dry-run only. It cannot create assignments.",
    },
    {
      id: "persistence-disabled-validation",
      code: "persistence_disabled",
      severity: "info",
      title: "Persistence disabled",
      message: "Validated board cannot be saved to Firebase in this phase.",
    },
    {
      id: "publish-disabled-validation",
      code: "publish_disabled",
      severity: "info",
      title: "Publish disabled",
      message: "Validated board cannot be published in this phase.",
    },
  ];

  const blockedCount = issues.filter((issue) => issue.severity === "blocked").length;
  const warningCount = issues.filter((issue) => issue.severity === "warning").length;
  const infoCount = issues.filter((issue) => issue.severity === "info").length;

  return {
    localOnly: true,
    dryRunOnly: true,
    validForLocalReview: blockedCount === 0,
    validForPersistence: false,
    validForAssignments: false,
    validForPublish: false,
    issueCount: issues.length,
    blockedCount,
    warningCount,
    infoCount,
    issues,
  };
}
