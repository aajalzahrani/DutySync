import type { SchedulingPublishReadinessResult } from "./schedulingPublishReadinessGate";
import { buildSchedulingVersionedPublishDesign } from "./schedulingVersionedPublishDesign";

export interface SchedulingVersionedPublishPayload {
  draftId: string;
  versionId: string;
  publishId: string;
  rollbackSnapshotId: string;
  typedConfirmation: string;
  readiness: SchedulingPublishReadinessResult;
}

export interface SchedulingVersionedPublishResult {
  dryRun: true;
  published: false;
  activePointerUpdated: false;
  versionId: string;
  publishId: string;
  rollbackSnapshotId: string;
  errors: readonly string[];
  plannedWriteOrder: readonly string[];
}

export function buildSchedulingVersionedPublishDryRunResult(payload: SchedulingVersionedPublishPayload): SchedulingVersionedPublishResult {
  const design = buildSchedulingVersionedPublishDesign();
  const errors: string[] = [...design.blockers];

  if (!payload.readiness.canPublish) errors.push(...payload.readiness.blockers);
  if (payload.typedConfirmation !== "PUBLISH SCHEDULE") errors.push('Typed confirmation must be "PUBLISH SCHEDULE".');
  if (!payload.rollbackSnapshotId) errors.push("Rollback snapshot id is required.");

  return {
    dryRun: true,
    published: false,
    activePointerUpdated: false,
    versionId: payload.versionId,
    publishId: payload.publishId,
    rollbackSnapshotId: payload.rollbackSnapshotId,
    errors,
    plannedWriteOrder: design.writeOrder,
  };
}
