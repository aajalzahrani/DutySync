import { buildFirestoreDraftPayloadShapePreview } from "./firestoreDraftPayloadShape";
import { buildControlledDraftWriteGuardDecision } from "./writeGuardDecision";
import type {
  ControlledDraftSaveAdapterInputPreview,
  ControlledDraftSaveAdapterResultPreview,
  ControlledDraftSaveAdapterSkeleton,
} from "./controlledDraftSaveAdapterTypes";

export function createControlledDraftSaveAdapterSkeleton(): ControlledDraftSaveAdapterSkeleton {
  return {
    name: "controlledDraftSaveAdapterSkeleton",
    localOnly: true,
    dryRunOnly: true,
    implementationOnly: true,
    firebaseSdkImported: false,
    canSave: false,
    canRead: false,
    canWrite: false,
    canDelete: false,
    canCreateAssignments: false,
    canPublish: false,
  };
}

export function buildControlledDraftSaveAdapterInputPreview(): ControlledDraftSaveAdapterInputPreview {
  const payload = buildFirestoreDraftPayloadShapePreview();

  return {
    draftId: payload.payload.draftId,
    schemaVersion: payload.payload.schemaVersion,
    payloadPreviewOnly: true,
  };
}

export function previewControlledDraftSaveAttempt(
  input: ControlledDraftSaveAdapterInputPreview = buildControlledDraftSaveAdapterInputPreview(),
): ControlledDraftSaveAdapterResultPreview {
  const guard = buildControlledDraftWriteGuardDecision();

  return {
    localOnly: true,
    dryRunOnly: true,
    attempted: false,
    saved: false,
    firebaseWriteEnabled: false,
    resultCode: "blocked_by_hard_gate",
    message: `Save preview for ${input.draftId} is blocked. ${guard.reasonLines.join(" ")}`,
  };
}

export function assertControlledDraftSaveAdapterSkeletonSafe(): true {
  const adapter = createControlledDraftSaveAdapterSkeleton();

  if (
    adapter.firebaseSdkImported ||
    adapter.canSave ||
    adapter.canRead ||
    adapter.canWrite ||
    adapter.canDelete ||
    adapter.canCreateAssignments ||
    adapter.canPublish
  ) {
    throw new Error("Controlled draft save adapter skeleton must remain non-executable.");
  }

  return true;
}
