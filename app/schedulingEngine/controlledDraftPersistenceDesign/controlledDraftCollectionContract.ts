export const CONTROLLED_DRAFT_COLLECTION_PREVIEW = "schedulingV1_manualPlanningDrafts" as const;

export interface ControlledDraftCollectionContract {
  localOnly: true;
  designOnly: true;
  collectionNamePreview: typeof CONTROLLED_DRAFT_COLLECTION_PREVIEW;
  runtimeCollectionAccessEnabled: false;
  firebaseReadEnabled: false;
  firebaseWriteEnabled: false;
  firebaseDeleteEnabled: false;
  notes: readonly string[];
}

export function buildControlledDraftCollectionContract(): ControlledDraftCollectionContract {
  return {
    localOnly: true,
    designOnly: true,
    collectionNamePreview: CONTROLLED_DRAFT_COLLECTION_PREVIEW,
    runtimeCollectionAccessEnabled: false,
    firebaseReadEnabled: false,
    firebaseWriteEnabled: false,
    firebaseDeleteEnabled: false,
    notes: [
      "Collection name is a design preview only.",
      "No Firebase SDK is imported here.",
      "No runtime read, write, delete, or listener path is enabled.",
      "The existing schedulingV1_employees collection remains forbidden.",
    ],
  };
}
