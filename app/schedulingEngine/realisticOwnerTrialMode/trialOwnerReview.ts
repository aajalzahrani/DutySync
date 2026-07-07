import type { RealisticOwnerTrialState, TrialOwnerReview } from "./realisticOwnerTrialModeTypes";

export function buildTrialOwnerReview(state: RealisticOwnerTrialState): TrialOwnerReview {
  const draft = state.loadedDraft ?? state.savedDraft;

  return {
    reviewId: "trial-owner-review-001",
    draftId: draft?.draftId ?? "missing-trial-draft",
    readyForOwnerReview: Boolean(draft),
    canApprove: false,
    canReject: false,
    canPublish: false,
    summaryLines: draft
      ? [
          `Draft ${draft.draftId} is available for owner trial review.`,
          `Placements: ${draft.placements.length}`,
          `Conflicts: ${draft.validation.conflictCount}`,
          `Warnings: ${draft.validation.warningCount}`,
          "Approve/reject/publish actions are disabled in trial mode.",
        ]
      : [
          "No trial draft is available yet.",
          "Save a trial draft first.",
          "Approve/reject/publish actions are disabled.",
        ],
  };
}

export function trialPrepareOwnerReview(state: RealisticOwnerTrialState): RealisticOwnerTrialState {
  const ownerReview = buildTrialOwnerReview(state);

  return {
    ...state,
    step: ownerReview.readyForOwnerReview ? "owner_review_ready" : state.step,
    ownerReview,
    actionLog: [
      ownerReview.readyForOwnerReview
        ? `Prepared owner trial review for ${ownerReview.draftId}.`
        : "Owner review skipped. Save or load a trial draft first.",
      "Approval and publish remain disabled.",
      ...state.actionLog,
    ],
  };
}
