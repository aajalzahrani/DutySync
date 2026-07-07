import { buildLocalDraftReviewPackage } from "../localDraftReviewPackage";
import { createDisabledDraftPersistenceAdapter } from "./disabledDraftPersistenceAdapter";
import type { DraftPersistenceBoundary } from "./draftPersistenceBoundaryTypes";

export function buildDraftPersistenceBoundary(): DraftPersistenceBoundary {
  const reviewPackage = buildLocalDraftReviewPackage();
  const adapter = createDisabledDraftPersistenceAdapter();

  return {
    localOnly: true,
    dryRunOnly: true,
    status: reviewPackage.readyForLocalReview ? "dry_run_ready" : "blocked_until_review",
    realPersistenceEnabled: false,
    firebaseWriteEnabled: false,
    firebaseReadEnabled: false,
    ownerReviewRequired: true,
    ownerApprovalActionEnabled: false,
    assignmentCreationEnabled: false,
    publishEnabled: false,
    boundaryLines: [
      `Review package ready: ${reviewPackage.readyForLocalReview ? "yes" : "no"}`,
      `Adapter: ${adapter.name}`,
      "Real persistence remains disabled.",
      "Firebase reads and writes remain disabled.",
      "Owner approval action remains disabled.",
      "Assignments remain disabled.",
      "Publish remains disabled.",
    ],
  };
}
