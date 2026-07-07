import { assertDraftPersistenceAdapterDisabled, createDisabledDraftPersistenceAdapter } from "./disabledDraftPersistenceAdapter";
import { buildDraftPersistenceBoundary } from "./draftPersistenceBoundaryModel";
import { buildDraftPersistenceOwnerReviewGate } from "./draftPersistenceOwnerReviewGate";
import { buildDraftVersionBoundaryModel } from "./draftVersionBoundaryModel";

export interface DraftPersistenceBoundaryReadiness {
  localOnly: true;
  dryRunOnly: true;
  readyForBoundaryReview: boolean;
  readyForRealPersistence: false;
  readyForFirebaseWrite: false;
  readyForAssignments: false;
  readyForPublish: false;
  lineCount: number;
  readinessLines: readonly string[];
}

export function buildDraftPersistenceBoundaryReadiness(): DraftPersistenceBoundaryReadiness {
  const boundary = buildDraftPersistenceBoundary();
  const ownerGate = buildDraftPersistenceOwnerReviewGate();
  const version = buildDraftVersionBoundaryModel();
  const adapter = createDisabledDraftPersistenceAdapter();

  assertDraftPersistenceAdapterDisabled(adapter);

  const lines = [
    ...boundary.boundaryLines,
    ...ownerGate.requirementLines,
    ...version.versionLines,
  ];

  return {
    localOnly: true,
    dryRunOnly: true,
    readyForBoundaryReview:
      boundary.status === "dry_run_ready" &&
      ownerGate.ownerReviewRequired &&
      !ownerGate.canSave &&
      !adapter.canWrite,
    readyForRealPersistence: false,
    readyForFirebaseWrite: false,
    readyForAssignments: false,
    readyForPublish: false,
    lineCount: lines.length,
    readinessLines: lines,
  };
}
