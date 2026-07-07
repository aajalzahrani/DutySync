export type DraftPersistenceBoundaryStatus =
  | "blocked_until_review"
  | "dry_run_ready";

export interface DraftPersistenceBoundary {
  localOnly: true;
  dryRunOnly: true;
  status: DraftPersistenceBoundaryStatus;
  realPersistenceEnabled: false;
  firebaseWriteEnabled: false;
  firebaseReadEnabled: false;
  ownerReviewRequired: true;
  ownerApprovalActionEnabled: false;
  assignmentCreationEnabled: false;
  publishEnabled: false;
  boundaryLines: readonly string[];
}

export interface DraftPersistenceOwnerReviewGate {
  localOnly: true;
  dryRunOnly: true;
  ownerReviewRequired: true;
  canApprove: false;
  canSave: false;
  canWriteFirebase: false;
  canCreateAssignments: false;
  canPublish: false;
  requirementLines: readonly string[];
}
