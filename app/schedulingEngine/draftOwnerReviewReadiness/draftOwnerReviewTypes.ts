export type DraftOwnerReviewStatus = "not_loaded" | "review_preview_ready" | "approval_blocked";

export interface DraftOwnerReviewPreview {
  localOnly: true;
  reviewOnly: true;
  status: DraftOwnerReviewStatus;
  canLoadFromFirebase: false;
  canApprove: false;
  canReject: false;
  canSave: false;
  canPublish: false;
  reviewLines: readonly string[];
}
