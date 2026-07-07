import { buildLocalDraftReviewPackage } from "../localDraftReviewPackage";

export interface DraftVersionBoundaryModel {
  localOnly: true;
  dryRunOnly: true;
  draftIdPreview: string;
  versionPreview: number;
  sourcePackageId: string;
  realVersionPersistenceEnabled: false;
  firebaseWriteEnabled: false;
  versionLines: readonly string[];
}

export function buildDraftVersionBoundaryModel(): DraftVersionBoundaryModel {
  const reviewPackage = buildLocalDraftReviewPackage();

  return {
    localOnly: true,
    dryRunOnly: true,
    draftIdPreview: "manual-planning-draft-preview-001",
    versionPreview: 1,
    sourcePackageId: reviewPackage.id,
    realVersionPersistenceEnabled: false,
    firebaseWriteEnabled: false,
    versionLines: [
      "Draft ID is preview-only.",
      "Version is preview-only.",
      "No version is persisted.",
      "No Firebase write is enabled.",
    ],
  };
}
