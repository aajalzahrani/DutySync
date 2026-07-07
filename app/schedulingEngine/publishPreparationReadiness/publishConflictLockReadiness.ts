export interface PublishConflictLockReadiness {
  localOnly: true;
  designOnly: true;
  conflictLockRequired: true;
  lockAcquisitionEnabled: false;
  lockReleaseEnabled: false;
  firebaseWriteEnabled: false;
  workspaceMutationEnabled: false;
  lockLines: readonly string[];
}

export function buildPublishConflictLockReadiness(): PublishConflictLockReadiness {
  return {
    localOnly: true,
    designOnly: true,
    conflictLockRequired: true,
    lockAcquisitionEnabled: false,
    lockReleaseEnabled: false,
    firebaseWriteEnabled: false,
    workspaceMutationEnabled: false,
    lockLines: [
      "Future publish must acquire a conflict lock before mutation.",
      "No lock is acquired in this phase.",
      "No Firebase write is enabled.",
      "No workspace mutation is enabled.",
      "Lock release must be reviewed with rollback.",
    ],
  };
}
