import type { Firestore } from "../isolatedEmulatorDraftAdapter/isolatedFirebaseDraftImports";
import {
  buildClosedEmulatorDraftIoExecutionOverride,
  type EmulatorDraftIoExecutionOverride,
} from "./emulatorDraftIoExecutionFlags";
import { buildEmulatorDraftIoExecutionGuardDecision, assertEmulatorDraftIoNoProductionPaths } from "./emulatorDraftIoExecutionGuard";
import { buildEmulatorDraftIoPayloadPreview } from "./emulatorDraftIoPayloadFactory";
import { draftDocumentRef, draftVersionDocumentRef, getDoc, getDocs, ownerStatusDraftQuery, setDoc } from "./emulatorDraftIoCollection";
import type { EmulatorDraftIoOperation, EmulatorDraftIoResult } from "./emulatorDraftIoExecutionTypes";

function blocked(operation: EmulatorDraftIoOperation, message: string): EmulatorDraftIoResult {
  return {
    emulatorOnly: true,
    productionWrite: false,
    productionRead: false,
    attempted: false,
    succeeded: false,
    operation,
    blocked: true,
    documentCount: 0,
    message,
  };
}

function success(operation: EmulatorDraftIoOperation, documentCount: number, message: string): EmulatorDraftIoResult {
  return {
    emulatorOnly: true,
    productionWrite: false,
    productionRead: false,
    attempted: true,
    succeeded: true,
    operation,
    blocked: false,
    documentCount,
    message,
  };
}

export async function createDraftInEmulatorOnly(
  db: Firestore | null,
  override: EmulatorDraftIoExecutionOverride = buildClosedEmulatorDraftIoExecutionOverride(),
): Promise<EmulatorDraftIoResult> {
  const guard = buildEmulatorDraftIoExecutionGuardDecision(override);
  assertEmulatorDraftIoNoProductionPaths(guard);

  if (!db || !guard.canCreate) {
    return blocked("create", `Emulator create blocked. ${guard.guardLines.join(" ")}`);
  }

  const payload = buildEmulatorDraftIoPayloadPreview();
  await setDoc(draftDocumentRef(db, payload.draftId), payload.data);

  return success("create", 1, `Created emulator draft ${payload.draftId}.`);
}

export async function readDraftFromEmulatorOnly(
  db: Firestore | null,
  override: EmulatorDraftIoExecutionOverride = buildClosedEmulatorDraftIoExecutionOverride(),
): Promise<EmulatorDraftIoResult> {
  const guard = buildEmulatorDraftIoExecutionGuardDecision(override);
  assertEmulatorDraftIoNoProductionPaths(guard);

  if (!db || !guard.canRead) {
    return blocked("read", `Emulator read blocked. ${guard.guardLines.join(" ")}`);
  }

  const payload = buildEmulatorDraftIoPayloadPreview();
  const snapshot = await getDoc(draftDocumentRef(db, payload.draftId));

  return success("read", snapshot.exists() ? 1 : 0, `Read emulator draft ${payload.draftId}.`);
}

export async function listDraftsFromEmulatorOnly(
  db: Firestore | null,
  override: EmulatorDraftIoExecutionOverride = buildClosedEmulatorDraftIoExecutionOverride(),
): Promise<EmulatorDraftIoResult> {
  const guard = buildEmulatorDraftIoExecutionGuardDecision(override);
  assertEmulatorDraftIoNoProductionPaths(guard);

  if (!db || !guard.canList) {
    return blocked("list", `Emulator list blocked. ${guard.guardLines.join(" ")}`);
  }

  const payload = buildEmulatorDraftIoPayloadPreview();
  const snapshot = await getDocs(ownerStatusDraftQuery(db, payload.ownerUid, payload.status));

  return success("list", snapshot.size, `Listed emulator drafts for owner ${payload.ownerUid}.`);
}

export async function createDraftVersionInEmulatorOnly(
  db: Firestore | null,
  override: EmulatorDraftIoExecutionOverride = buildClosedEmulatorDraftIoExecutionOverride(),
): Promise<EmulatorDraftIoResult> {
  const guard = buildEmulatorDraftIoExecutionGuardDecision(override);
  assertEmulatorDraftIoNoProductionPaths(guard);

  if (!db || !guard.canVersion) {
    return blocked("version", `Emulator version blocked. ${guard.guardLines.join(" ")}`);
  }

  const payload = buildEmulatorDraftIoPayloadPreview();
  const versionId = "v1";
  await setDoc(draftVersionDocumentRef(db, payload.draftId, versionId), {
    ...payload.data,
    parentDraftId: payload.draftId,
    version: 1,
    source: "emulatorDraftIoExecution.version",
  });

  return success("version", 1, `Created emulator draft version ${versionId}.`);
}

