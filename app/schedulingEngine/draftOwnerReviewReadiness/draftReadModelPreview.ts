import { summarizeHardGatedDraftWrite } from "../hardGatedDraftWrite";

export interface DraftReadModelPreview {
  localOnly: true;
  previewOnly: true;
  readModelReady: boolean;
  realFirebaseReadEnabled: false;
  ownerOnlyFilterRequired: true;
  draftStatusFilterRequired: true;
  readLines: readonly string[];
}

export function buildDraftReadModelPreview(): DraftReadModelPreview {
  const io = summarizeHardGatedDraftWrite();

  return {
    localOnly: true,
    previewOnly: true,
    readModelReady: io.readyForCodexReview,
    realFirebaseReadEnabled: false,
    ownerOnlyFilterRequired: true,
    draftStatusFilterRequired: true,
    readLines: [
      "Draft read model is preview-only.",
      "Future reads must filter by owner UID.",
      "Future lists must filter by draft status.",
      "No Firebase read or list exists in this phase.",
    ],
  };
}
