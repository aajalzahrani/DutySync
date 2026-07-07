import type { DraftPersistenceOwnerReviewGate } from "./draftPersistenceBoundaryTypes";

export function buildDraftPersistenceOwnerReviewGate(): DraftPersistenceOwnerReviewGate {
  return {
    localOnly: true,
    dryRunOnly: true,
    ownerReviewRequired: true,
    canApprove: false,
    canSave: false,
    canWriteFirebase: false,
    canCreateAssignments: false,
    canPublish: false,
    requirementLines: [
      "Owner must review the local draft package before any future save design.",
      "Approval action is not implemented in this phase.",
      "Save action is not implemented in this phase.",
      "Firebase writes remain disabled.",
      "Assignments remain disabled.",
      "Publish remains disabled.",
    ],
  };
}
