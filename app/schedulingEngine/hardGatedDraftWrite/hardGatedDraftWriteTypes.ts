export type HardGatedDraftWriteMode = "disabled" | "emulator_only" | "production_blocked";

export interface HardGatedDraftPayloadPreview {
  draftId: string;
  schemaVersion: 1;
  ownerUid: string;
  ownerEmail: string;
  status: "draft_review";
  placements: readonly unknown[];
  validationSummary: Record<string, unknown>;
  auditMetadata: Record<string, unknown>;
}

export interface HardGatedDraftWriteRequest {
  localOnly: true;
  previewOnly: true;
  mode: HardGatedDraftWriteMode;
  collectionName: "schedulingV1_manualPlanningDrafts";
  payload: HardGatedDraftPayloadPreview;
}

export interface HardGatedDraftWriteResult {
  localOnly: true;
  dryRunOnly: true;
  attempted: false;
  saved: false;
  mode: HardGatedDraftWriteMode;
  blockedBy: "hard_gate_closed" | "emulator_not_enabled" | "production_blocked";
  message: string;
}

export interface HardGatedDraftReadResult {
  localOnly: true;
  dryRunOnly: true;
  attempted: false;
  loaded: false;
  blockedBy: "read_gate_closed";
  message: string;
}
