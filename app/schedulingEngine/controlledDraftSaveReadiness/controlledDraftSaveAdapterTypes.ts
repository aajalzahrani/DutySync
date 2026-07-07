export interface ControlledDraftSaveAdapterInputPreview {
  draftId: string;
  schemaVersion: 1;
  payloadPreviewOnly: true;
}

export interface ControlledDraftSaveAdapterResultPreview {
  localOnly: true;
  dryRunOnly: true;
  attempted: false;
  saved: false;
  firebaseWriteEnabled: false;
  resultCode: "blocked_by_hard_gate";
  message: string;
}

export interface ControlledDraftSaveAdapterSkeleton {
  name: "controlledDraftSaveAdapterSkeleton";
  localOnly: true;
  dryRunOnly: true;
  implementationOnly: true;
  firebaseSdkImported: false;
  canSave: false;
  canRead: false;
  canWrite: false;
  canDelete: false;
  canCreateAssignments: false;
  canPublish: false;
}
