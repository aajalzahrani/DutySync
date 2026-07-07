import { summarizeDraftOwnerReviewReadiness } from "../draftOwnerReviewReadiness";
import { buildOwnerDraftReadQueryContract } from "./ownerDraftReadQueryContract";
import { buildOwnerDraftVersionReadContract } from "./ownerDraftVersionReadContract";

export interface OwnerDraftReadDesignSummary {
  designOnly: true;
  readyForCodexReview: boolean;
  readyForProductionRead: false;
  readyForApproval: false;
  readyForProductionWrite: false;
  readyForPublish: false;
  summaryLines: readonly string[];
}

export function summarizeOwnerDraftReadDesign(): OwnerDraftReadDesignSummary {
  const ownerReview = summarizeDraftOwnerReviewReadiness();
  const query = buildOwnerDraftReadQueryContract();
  const version = buildOwnerDraftVersionReadContract();

  return {
    designOnly: true,
    readyForCodexReview:
      ownerReview.readyForCodexReview &&
      query.ownerUidFilterRequired &&
      query.statusFilterRequired &&
      version.versionReadRequiredBeforeApproval,
    readyForProductionRead: false,
    readyForApproval: false,
    readyForProductionWrite: false,
    readyForPublish: false,
    summaryLines: [
      `Owner review readiness: ${ownerReview.readyForCodexReview ? "yes" : "no"}`,
      `Collection: ${query.collectionName}`,
      `Owner filter required: ${query.ownerUidFilterRequired}`,
      `Status filter required: ${query.statusFilterRequired}`,
      `Limit required: ${query.limitRequired}`,
      `Version read required before approval: ${version.versionReadRequiredBeforeApproval}`,
      "Production read, approval, write, and publish remain disabled.",
    ],
  };
}
