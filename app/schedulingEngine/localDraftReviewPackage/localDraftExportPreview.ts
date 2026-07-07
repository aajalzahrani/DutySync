import { buildLocalDraftReviewPackage } from "./localDraftReviewPackageBuilder";
import type { LocalDraftExportPreview } from "./localDraftReviewPackageTypes";

export function buildLocalDraftExportPreview(): LocalDraftExportPreview {
  const reviewPackage = buildLocalDraftReviewPackage();

  const exportShape = {
    exportType: "localDraftReviewPackagePreview",
    packageId: reviewPackage.id,
    localOnly: true,
    dryRunOnly: true,
    reviewOnly: true,
    readyForLocalReview: reviewPackage.readyForLocalReview,
    readyForRealSave: false,
    readyForAssignments: false,
    readyForPublish: false,
    sectionCount: reviewPackage.sections.length,
    sections: reviewPackage.sections.map((section) => ({
      id: section.id,
      title: section.title,
      readyForReview: section.readyForReview,
      lines: section.lines,
    })),
  };

  return {
    id: "local-draft-export-preview",
    localOnly: true,
    dryRunOnly: true,
    exportPreviewOnly: true,
    realFileExportEnabled: false,
    firebaseWriteEnabled: false,
    assignmentCreationEnabled: false,
    publishEnabled: false,
    jsonPreview: JSON.stringify(exportShape, null, 2),
  };
}
