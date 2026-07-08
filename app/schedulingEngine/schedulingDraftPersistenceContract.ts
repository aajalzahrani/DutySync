export type SchedulingDraftPersistenceStatus =
  | "local_only"
  | "ready_to_save"
  | "save_blocked"
  | "saved_draft"
  | "ready_to_publish"
  | "publish_blocked"
  | "published"
  | "rolled_back";

export type SchedulingDraftPersistenceWriteMode = "none" | "draft_only" | "publish";

export interface SchedulingDraftPersistenceSourceHash {
  demandHash: string;
  profileHash: string;
  availabilityHash: string;
  exceptionHash: string;
  periodOverrideHash: string;
}

export interface SchedulingDraftPersistenceAuditStamp {
  ownerId: string;
  ownerName?: string;
  createdAt: string;
  reason: string;
}

export interface SchedulingDraftPersistenceArtifact {
  draftId: string;
  version: number;
  status: SchedulingDraftPersistenceStatus;
  writeMode: SchedulingDraftPersistenceWriteMode;
  sourceHash: SchedulingDraftPersistenceSourceHash;
  audit: SchedulingDraftPersistenceAuditStamp;
  assignmentCount: number;
  requirementCount: number;
  note?: string;
}

export interface SchedulingDraftPersistenceDecision {
  artifact: SchedulingDraftPersistenceArtifact;
  allowedWriteMode: SchedulingDraftPersistenceWriteMode;
  blockedReasons: string[];
  warnings: string[];
  canSaveDraft: boolean;
  canPublish: boolean;
}

export function buildSchedulingDraftPersistenceDecision(
  artifact: SchedulingDraftPersistenceArtifact,
): SchedulingDraftPersistenceDecision {
  const blockedReasons: string[] = [];
  const warnings: string[] = [];

  if (!artifact.audit.ownerId) {
    blockedReasons.push("Owner audit stamp is required before saving a draft.");
  }

  if (artifact.assignmentCount <= 0) {
    blockedReasons.push("Draft has no assignments to save.");
  }

  if (artifact.requirementCount <= 0) {
    blockedReasons.push("Draft has no requirements to validate.");
  }

  if (artifact.writeMode === "publish") {
    warnings.push("Publish write mode must remain disabled until publish preflight is explicitly approved.");
  }

  const canSaveDraft = blockedReasons.length === 0 && artifact.writeMode !== "publish";
  const canPublish = false;

  return {
    artifact,
    allowedWriteMode: canSaveDraft ? "draft_only" : "none",
    blockedReasons,
    warnings,
    canSaveDraft,
    canPublish,
  };
}
