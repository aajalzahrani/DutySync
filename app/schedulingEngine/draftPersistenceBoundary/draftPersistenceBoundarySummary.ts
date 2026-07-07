import { buildDraftPersistenceBoundary } from "./draftPersistenceBoundaryModel";
import { buildDraftPersistenceBoundaryReadiness } from "./draftPersistenceBoundaryReadiness";
import { buildDraftPersistenceOwnerReviewGate } from "./draftPersistenceOwnerReviewGate";
import { buildDraftVersionBoundaryModel } from "./draftVersionBoundaryModel";

export interface DraftPersistenceBoundarySummary {
  localOnly: true;
  dryRunOnly: true;
  readyForBoundaryReview: boolean;
  readyForRealPersistence: false;
  readyForFirebaseWrite: false;
  readyForAssignments: false;
  readyForPublish: false;
  summaryLines: readonly string[];
}

export function summarizeDraftPersistenceBoundary(): DraftPersistenceBoundarySummary {
  const boundary = buildDraftPersistenceBoundary();
  const readiness = buildDraftPersistenceBoundaryReadiness();
  const ownerGate = buildDraftPersistenceOwnerReviewGate();
  const version = buildDraftVersionBoundaryModel();

  return {
    localOnly: true,
    dryRunOnly: true,
    readyForBoundaryReview: readiness.readyForBoundaryReview,
    readyForRealPersistence: false,
    readyForFirebaseWrite: false,
    readyForAssignments: false,
    readyForPublish: false,
    summaryLines: [
      `Boundary status: ${boundary.status}`,
      `Draft ID preview: ${version.draftIdPreview}`,
      `Version preview: ${version.versionPreview}`,
      `Owner review required: ${ownerGate.ownerReviewRequired ? "yes" : "no"}`,
      `Boundary lines: ${readiness.lineCount}`,
      "Real persistence is not enabled.",
      "Firebase writes are not enabled.",
      "Assignments and publish are not enabled.",
    ],
  };
}
