import { buildFirestoreDraftPayloadShapePreview } from "../controlledDraftSaveReadiness";
import type { HardGatedDraftPayloadPreview, HardGatedDraftWriteRequest } from "./hardGatedDraftWriteTypes";

export function buildHardGatedDraftPayloadPreview(): HardGatedDraftPayloadPreview {
  const preview = buildFirestoreDraftPayloadShapePreview();

  return {
    draftId: preview.payload.draftId,
    schemaVersion: preview.payload.schemaVersion,
    ownerUid: preview.payload.ownerUid,
    ownerEmail: preview.payload.ownerEmail,
    status: preview.payload.status,
    placements: preview.payload.placements,
    validationSummary: preview.payload.validationSummary,
    auditMetadata: preview.payload.auditMetadata,
  };
}

export function buildHardGatedDraftWriteRequestPreview(): HardGatedDraftWriteRequest {
  return {
    localOnly: true,
    previewOnly: true,
    mode: "disabled",
    collectionName: "schedulingV1_manualPlanningDrafts",
    payload: buildHardGatedDraftPayloadPreview(),
  };
}
