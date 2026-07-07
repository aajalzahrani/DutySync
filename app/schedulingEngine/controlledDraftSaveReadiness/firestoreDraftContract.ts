import { CONTROLLED_DRAFT_COLLECTION_PREVIEW } from "../controlledDraftPersistenceDesign";

export interface FirestoreDraftContractField {
  name: string;
  type: "string" | "number" | "boolean" | "object" | "array";
  required: true;
  notes: readonly string[];
}

export interface FirestoreDraftContract {
  localOnly: true;
  designOnly: true;
  collectionNamePreview: typeof CONTROLLED_DRAFT_COLLECTION_PREVIEW;
  schemaVersion: 1;
  runtimeFirebaseAccessEnabled: false;
  firebaseReadEnabled: false;
  firebaseWriteEnabled: false;
  firebaseDeleteEnabled: false;
  fields: readonly FirestoreDraftContractField[];
}

export function buildFirestoreDraftContract(): FirestoreDraftContract {
  return {
    localOnly: true,
    designOnly: true,
    collectionNamePreview: CONTROLLED_DRAFT_COLLECTION_PREVIEW,
    schemaVersion: 1,
    runtimeFirebaseAccessEnabled: false,
    firebaseReadEnabled: false,
    firebaseWriteEnabled: false,
    firebaseDeleteEnabled: false,
    fields: [
      { name: "schemaVersion", type: "number", required: true, notes: ["Must equal 1 for the first draft schema."] },
      { name: "draftId", type: "string", required: true, notes: ["Must be a controlled draft ID string."] },
      { name: "ownerUid", type: "string", required: true, notes: ["Must match authenticated owner in future rules."] },
      { name: "ownerEmail", type: "string", required: true, notes: ["Owner email snapshot for review/audit."] },
      { name: "status", type: "string", required: true, notes: ["Future allowed value should start as draft_review."] },
      { name: "period", type: "object", required: true, notes: ["Period metadata only."] },
      { name: "placements", type: "array", required: true, notes: ["Future draft placements. Not real assignments."] },
      { name: "validationSummary", type: "object", required: true, notes: ["Local validation summary snapshot."] },
      { name: "auditMetadata", type: "object", required: true, notes: ["Created/updated/source metadata."] },
    ],
  };
}
