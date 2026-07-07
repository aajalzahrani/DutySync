export interface SaveRequestPreviewEnvelope {
  id: string;
  requestType: "manualPlanningDraftSavePreview";
  localOnly: true;
  dryRunOnly: true;
  previewOnly: true;
  targetCollectionPreview: "schedulingV1_manualPlanningDrafts";
  requestVersionPreview: number;
  realSaveEnabled: false;
  firebaseWriteEnabled: false;
  assignmentCreationEnabled: false;
  publishEnabled: false;
  payloadPreview: {
    lifecycleStatus: string;
    sectionCount: number;
    checklistPassedCount: number;
    generatedAtPreviewIso: string;
  };
}

export interface NonExecutableSaveRequestCommand {
  commandName: "nonExecutableSaveRequestPreview";
  localOnly: true;
  dryRunOnly: true;
  executable: false;
  canWriteFirebase: false;
  canCreateAssignments: false;
  canPublish: false;
  reason: string;
}
