import { buildHardGatedDraftPayloadPreview } from "../hardGatedDraftWrite";
import type { EmulatorDraftIoPayload } from "./emulatorDraftIoExecutionTypes";

export function buildEmulatorDraftIoPayloadPreview(): EmulatorDraftIoPayload {
  const payload = buildHardGatedDraftPayloadPreview();

  return {
    draftId: payload.draftId,
    ownerUid: payload.ownerUid,
    ownerEmail: payload.ownerEmail,
    status: payload.status,
    schemaVersion: payload.schemaVersion,
    payloadPreviewOnly: true,
    data: {
      draftId: payload.draftId,
      ownerUid: payload.ownerUid,
      ownerEmail: payload.ownerEmail,
      status: payload.status,
      schemaVersion: payload.schemaVersion,
      placements: payload.placements,
      validationSummary: payload.validationSummary,
      auditMetadata: payload.auditMetadata,
      source: "emulatorDraftIoExecution",
    },
  };
}
