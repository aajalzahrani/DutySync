import type { Firestore } from "./isolatedFirebaseDraftImports";
import { buildEmulatorDraftAdapterGuardDecision } from "./emulatorDraftAdapterGuards";
import { buildEmulatorDraftCollectionPathContract } from "./emulatorDraftCollectionPaths";
import {
  buildEmulatorDraftCreateRequestPreview,
  buildEmulatorDraftListRequestPreview,
  buildEmulatorDraftReadRequestPreview,
  buildEmulatorDraftVersionRequestPreview,
} from "./emulatorDraftRequestFactory";
import type {
  EmulatorDraftAdapterDescriptor,
  EmulatorDraftAdapterRequest,
  EmulatorDraftAdapterResult,
  EmulatorDraftOperation,
} from "./emulatorDraftAdapterTypes";

function blockedResult(operation: EmulatorDraftOperation, message: string): EmulatorDraftAdapterResult {
  return {
    localOnly: true,
    emulatorOnly: true,
    productionWrite: false,
    productionRead: false,
    attempted: false,
    succeeded: false,
    operation,
    status: "blocked",
    message,
  };
}

export function describeIsolatedEmulatorDraftAdapter(): EmulatorDraftAdapterDescriptor {
  return {
    name: "isolatedEmulatorDraftAdapter",
    firebaseSdkImportIsolated: true,
    adapterEnabled: false,
    emulatorWriteEnabled: false,
    emulatorReadEnabled: false,
    emulatorListEnabled: false,
    productionWriteEnabled: false,
    productionReadEnabled: false,
    assignmentsEnabled: false,
    publishEnabled: false,
  };
}

export function createDraftEmulatorOnly(
  _db: Firestore | null = null,
  request: EmulatorDraftAdapterRequest = buildEmulatorDraftCreateRequestPreview(),
): EmulatorDraftAdapterResult {
  const guard = buildEmulatorDraftAdapterGuardDecision();
  const paths = buildEmulatorDraftCollectionPathContract();

  if (!guard.canUseEmulatorWrite) {
    return blockedResult(
      "create",
      `Create draft is blocked. Collection=${paths.collectionName}. Request=${request.draftId}. ${guard.guardLines.join(" ")}`,
    );
  }

  return blockedResult("create", "Unreachable: emulator write remains disabled in this phase.");
}

export function readDraftEmulatorOnly(
  _db: Firestore | null = null,
  request: EmulatorDraftAdapterRequest = buildEmulatorDraftReadRequestPreview(),
): EmulatorDraftAdapterResult {
  const guard = buildEmulatorDraftAdapterGuardDecision();

  if (!guard.canUseEmulatorRead) {
    return blockedResult("read", `Read draft is blocked. Request=${request.draftId}. ${guard.guardLines.join(" ")}`);
  }

  return blockedResult("read", "Unreachable: emulator read remains disabled in this phase.");
}

export function listDraftsEmulatorOnly(
  _db: Firestore | null = null,
  request: EmulatorDraftAdapterRequest = buildEmulatorDraftListRequestPreview(),
): EmulatorDraftAdapterResult {
  const guard = buildEmulatorDraftAdapterGuardDecision();

  if (!guard.canUseEmulatorList) {
    return blockedResult("list", `List drafts is blocked. Owner=${request.ownerUid}. Status=${request.status}. ${guard.guardLines.join(" ")}`);
  }

  return blockedResult("list", "Unreachable: emulator list remains disabled in this phase.");
}

export function createDraftVersionEmulatorOnly(
  _db: Firestore | null = null,
  request: EmulatorDraftAdapterRequest = buildEmulatorDraftVersionRequestPreview(),
): EmulatorDraftAdapterResult {
  const guard = buildEmulatorDraftAdapterGuardDecision();

  if (!guard.canUseEmulatorVersioning) {
    return blockedResult("version", `Draft version write is blocked. Request=${request.draftId}. ${guard.guardLines.join(" ")}`);
  }

  return blockedResult("version", "Unreachable: emulator versioning remains disabled in this phase.");
}
