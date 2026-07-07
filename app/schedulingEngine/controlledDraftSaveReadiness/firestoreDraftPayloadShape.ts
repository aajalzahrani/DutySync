import { buildSaveRequestPreviewEnvelope } from "../saveRequestPreview";
import { buildFirestoreDraftContract } from "./firestoreDraftContract";

export interface FirestoreDraftPayloadShapePreview {
  localOnly: true;
  designOnly: true;
  payloadPreviewOnly: true;
  firebaseWriteEnabled: false;
  payload: {
    schemaVersion: 1;
    draftId: string;
    ownerUid: string;
    ownerEmail: string;
    status: "draft_review";
    period: Record<string, unknown>;
    placements: readonly unknown[];
    validationSummary: Record<string, unknown>;
    auditMetadata: Record<string, unknown>;
  };
  payloadLines: readonly string[];
}

export function buildFirestoreDraftPayloadShapePreview(): FirestoreDraftPayloadShapePreview {
  const contract = buildFirestoreDraftContract();
  const saveRequest = buildSaveRequestPreviewEnvelope();

  return {
    localOnly: true,
    designOnly: true,
    payloadPreviewOnly: true,
    firebaseWriteEnabled: false,
    payload: {
      schemaVersion: contract.schemaVersion,
      draftId: "draft-preview-controlled-001",
      ownerUid: "OWNER_UID_REQUIRED_AT_RUNTIME",
      ownerEmail: "OWNER_EMAIL_REQUIRED_AT_RUNTIME",
      status: "draft_review",
      period: {
        source: "local-preview",
      },
      placements: [],
      validationSummary: {
        lifecycleStatus: saveRequest.payloadPreview.lifecycleStatus,
        checklistPassedCount: saveRequest.payloadPreview.checklistPassedCount,
      },
      auditMetadata: {
        source: "controlledDraftSaveReadiness",
        createdAt: "SERVER_TIMESTAMP_REQUIRED_AT_RUNTIME",
        updatedAt: "SERVER_TIMESTAMP_REQUIRED_AT_RUNTIME",
      },
    },
    payloadLines: [
      "Payload shape is preview-only.",
      "ownerUid and ownerEmail are runtime requirements, not read here.",
      "server timestamps are requirements, not generated here.",
      "placements are draft data only, not assignments.",
      "Firebase write is disabled.",
    ],
  };
}
