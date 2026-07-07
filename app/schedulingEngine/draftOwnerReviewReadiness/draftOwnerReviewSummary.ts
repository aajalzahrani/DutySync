import { summarizeHardGatedDraftWrite } from "../hardGatedDraftWrite";
import { buildDraftReadModelPreview } from "./draftReadModelPreview";
import { buildDraftVersionHistoryPreview } from "./draftVersionHistoryPreview";
import { buildOwnerDraftListPreview } from "./ownerDraftListPreview";
import { buildOwnerReviewActionGate } from "./ownerReviewActionGate";
import type { DraftOwnerReviewPreview } from "./draftOwnerReviewTypes";

export interface DraftOwnerReviewReadinessSummary {
  localOnly: true;
  reviewOnly: true;
  readyForCodexReview: boolean;
  readyForRealFirebaseRead: false;
  readyForRealFirebaseWrite: false;
  readyForApproval: false;
  readyForAssignments: false;
  readyForPublish: false;
  summaryLines: readonly string[];
}

export function buildDraftOwnerReviewPreview(): DraftOwnerReviewPreview {
  const readModel = buildDraftReadModelPreview();
  const gate = buildOwnerReviewActionGate();

  return {
    localOnly: true,
    reviewOnly: true,
    status: readModel.readModelReady ? "review_preview_ready" : "not_loaded",
    canLoadFromFirebase: false,
    canApprove: gate.approveEnabled,
    canReject: gate.rejectEnabled,
    canSave: gate.saveEnabled,
    canPublish: gate.publishEnabled,
    reviewLines: [
      ...readModel.readLines,
      ...gate.gateLines,
    ],
  };
}

export function summarizeDraftOwnerReviewReadiness(): DraftOwnerReviewReadinessSummary {
  const io = summarizeHardGatedDraftWrite();
  const readModel = buildDraftReadModelPreview();
  const list = buildOwnerDraftListPreview();
  const versions = buildDraftVersionHistoryPreview();
  const review = buildDraftOwnerReviewPreview();
  const gate = buildOwnerReviewActionGate();

  return {
    localOnly: true,
    reviewOnly: true,
    readyForCodexReview:
      io.readyForCodexReview &&
      readModel.readModelReady &&
      list.items.length > 0 &&
      versions.items.length > 0 &&
      review.status === "review_preview_ready",
    readyForRealFirebaseRead: false,
    readyForRealFirebaseWrite: false,
    readyForApproval: false,
    readyForAssignments: false,
    readyForPublish: false,
    summaryLines: [
      `IO boundary ready: ${io.readyForCodexReview ? "yes" : "no"}`,
      `Read model ready: ${readModel.readModelReady ? "yes" : "no"}`,
      `Draft list preview items: ${list.items.length}`,
      `Version history preview items: ${versions.items.length}`,
      `Review status: ${review.status}`,
      `Approve enabled: ${gate.approveEnabled}`,
      `Publish enabled: ${gate.publishEnabled}`,
      "No Firebase read/write/list, approval, assignment, or publish exists.",
    ],
  };
}
