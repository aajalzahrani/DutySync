export type EmulatorDraftOperation =
  | "create"
  | "read"
  | "list"
  | "version";

export type EmulatorDraftOperationStatus =
  | "blocked"
  | "emulator_disabled"
  | "missing_firestore"
  | "not_attempted";

export interface EmulatorDraftAdapterRequest {
  operation: EmulatorDraftOperation;
  draftId: string;
  ownerUid: string;
  status: "draft_review";
  collectionName: "schedulingV1_manualPlanningDrafts";
  payloadPreviewOnly: true;
}

export interface EmulatorDraftAdapterResult {
  localOnly: true;
  emulatorOnly: true;
  productionWrite: false;
  productionRead: false;
  attempted: false;
  succeeded: false;
  operation: EmulatorDraftOperation;
  status: EmulatorDraftOperationStatus;
  message: string;
}

export interface EmulatorDraftAdapterDescriptor {
  name: "isolatedEmulatorDraftAdapter";
  firebaseSdkImportIsolated: true;
  adapterEnabled: false;
  emulatorWriteEnabled: false;
  emulatorReadEnabled: false;
  emulatorListEnabled: false;
  productionWriteEnabled: false;
  productionReadEnabled: false;
  assignmentsEnabled: false;
  publishEnabled: false;
}
