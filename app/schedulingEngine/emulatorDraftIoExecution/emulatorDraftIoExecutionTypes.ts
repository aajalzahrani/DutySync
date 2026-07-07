export type EmulatorDraftIoOperation = "create" | "read" | "list" | "version";

export interface EmulatorDraftIoPayload {
  draftId: string;
  ownerUid: string;
  ownerEmail: string;
  status: "draft_review";
  schemaVersion: 1;
  payloadPreviewOnly: true;
  data: Record<string, unknown>;
}

export interface EmulatorDraftIoResult {
  emulatorOnly: true;
  productionWrite: false;
  productionRead: false;
  attempted: boolean;
  succeeded: boolean;
  operation: EmulatorDraftIoOperation;
  blocked: boolean;
  documentCount: number;
  message: string;
}

export interface EmulatorDraftIoExecutionPlan {
  localOnly: true;
  emulatorOnly: true;
  productionWrite: false;
  productionRead: false;
  visibleSaveButton: false;
  approval: false;
  assignments: false;
  workspaceMutation: false;
  publish: false;
  operations: readonly EmulatorDraftIoOperation[];
}
