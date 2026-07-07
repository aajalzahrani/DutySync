import { buildHardGatedDraftPayloadPreview } from "../hardGatedDraftWrite";
import { EMULATOR_DRAFT_COLLECTION_NAME } from "./emulatorDraftCollectionPaths";
import type { EmulatorDraftAdapterRequest } from "./emulatorDraftAdapterTypes";

export function buildEmulatorDraftCreateRequestPreview(): EmulatorDraftAdapterRequest {
  const payload = buildHardGatedDraftPayloadPreview();

  return {
    operation: "create",
    draftId: payload.draftId,
    ownerUid: payload.ownerUid,
    status: payload.status,
    collectionName: EMULATOR_DRAFT_COLLECTION_NAME,
    payloadPreviewOnly: true,
  };
}

export function buildEmulatorDraftReadRequestPreview(): EmulatorDraftAdapterRequest {
  const create = buildEmulatorDraftCreateRequestPreview();

  return {
    ...create,
    operation: "read",
  };
}

export function buildEmulatorDraftListRequestPreview(): EmulatorDraftAdapterRequest {
  const create = buildEmulatorDraftCreateRequestPreview();

  return {
    ...create,
    operation: "list",
  };
}

export function buildEmulatorDraftVersionRequestPreview(): EmulatorDraftAdapterRequest {
  const create = buildEmulatorDraftCreateRequestPreview();

  return {
    ...create,
    operation: "version",
  };
}
