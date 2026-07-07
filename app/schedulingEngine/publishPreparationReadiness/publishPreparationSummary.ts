import { buildPublishConflictLockReadiness } from "./publishConflictLockReadiness";
import { buildPublishDiffPreview } from "./publishDiffPreviewModel";
import { buildPublishOwnerConfirmationReadiness } from "./publishOwnerConfirmationReadiness";
import { buildPublishValidationPreview } from "./publishValidationPreview";
import type { PublishPreparationReadiness } from "./publishPreparationTypes";

export interface PublishPreparationSummary extends PublishPreparationReadiness {
  readyForCodexReview: boolean;
  diffItemCount: number;
  validationIssueCount: number;
  summaryLines: readonly string[];
  validationLines: readonly string[];
}

export function summarizePublishPreparation(): PublishPreparationSummary {
  const diff = buildPublishDiffPreview();
  const validation = buildPublishValidationPreview();
  const lock = buildPublishConflictLockReadiness();
  const confirmation = buildPublishOwnerConfirmationReadiness();

  return {
    localOnly: true,
    dryRunOnly: true,
    status: "diff_preview_ready",
    readyForDiffReview: diff.items.length > 0,
    readyForRealPublish: false,
    readyForWorkspaceMutation: false,
    readyForAssignments: false,
    firebaseWriteEnabled: false,
    publishExecutionEnabled: false,
    readyForCodexReview:
      diff.localOnly &&
      validation.localOnly &&
      lock.localOnly &&
      confirmation.localOnly &&
      !lock.lockAcquisitionEnabled &&
      !confirmation.publishButtonEnabled,
    diffItemCount: diff.items.length,
    validationIssueCount: validation.issues.length,
    summaryLines: [
      ...diff.summaryLines,
      ...lock.lockLines,
      ...confirmation.confirmationLines,
      "Publish preparation is review-only.",
      "Real publish remains disabled.",
    ],
    validationLines: validation.issues.map((issue) => `${issue.severity.toUpperCase()}: ${issue.message}`),
  };
}
