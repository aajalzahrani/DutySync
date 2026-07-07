export interface LocalDraftReviewPackageSection {
  id: string;
  title: string;
  localOnly: true;
  readyForReview: boolean;
  lines: readonly string[];
}

export interface LocalDraftReviewPackage {
  id: string;
  localOnly: true;
  dryRunOnly: true;
  reviewOnly: true;
  readyForLocalReview: boolean;
  readyForRealSave: false;
  readyForAssignments: false;
  readyForPublish: false;
  sections: readonly LocalDraftReviewPackageSection[];
}

export interface LocalDraftExportPreview {
  id: string;
  localOnly: true;
  dryRunOnly: true;
  exportPreviewOnly: true;
  realFileExportEnabled: false;
  firebaseWriteEnabled: false;
  assignmentCreationEnabled: false;
  publishEnabled: false;
  jsonPreview: string;
}
