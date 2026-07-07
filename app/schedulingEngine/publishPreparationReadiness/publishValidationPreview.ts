import { buildDraftOwnerReviewPreview } from "../draftOwnerReviewReadiness";
import { buildPublishDiffPreview } from "./publishDiffPreviewModel";

export interface PublishValidationPreviewIssue {
  id: string;
  severity: "info" | "blocked";
  message: string;
}

export interface PublishValidationPreview {
  localOnly: true;
  dryRunOnly: true;
  validForPublishReview: boolean;
  validForRealPublish: false;
  workspaceMutationEnabled: false;
  firebaseWriteEnabled: false;
  issues: readonly PublishValidationPreviewIssue[];
}

export function buildPublishValidationPreview(): PublishValidationPreview {
  const diff = buildPublishDiffPreview();
  const ownerReview = buildDraftOwnerReviewPreview();

  const issues: PublishValidationPreviewIssue[] = [
    {
      id: "real-publish-blocked",
      severity: "blocked",
      message: "Real publish is blocked until a separately reviewed execution phase.",
    },
    {
      id: "owner-approval-disabled",
      severity: "blocked",
      message: `Owner approval remains disabled: ${ownerReview.canApprove ? "unexpected" : "expected"}.`,
    },
    {
      id: "diff-preview-only",
      severity: "info",
      message: `Diff preview contains ${diff.items.length} local-only items.`,
    },
  ];

  return {
    localOnly: true,
    dryRunOnly: true,
    validForPublishReview: diff.items.length > 0,
    validForRealPublish: false,
    workspaceMutationEnabled: false,
    firebaseWriteEnabled: false,
    issues,
  };
}
