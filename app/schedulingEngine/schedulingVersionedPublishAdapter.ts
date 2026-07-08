import type { SchedulingPublishReadinessResult } from "./schedulingPublishReadinessGate";
import {
  assertSchedulingPublishPathApproved,
  getSchedulingActivePeriodPath,
  getSchedulingRollbackSnapshotPath,
  getSchedulingVersionPath,
} from "./schedulingFirestorePathDesign";
import { buildSchedulingVersionedPublishDesign } from "./schedulingVersionedPublishDesign";

export interface SchedulingVersionedPublishPayload {
  draftId: string;
  periodId?: string;
  versionId: string;
  publishId: string;
  rollbackSnapshotId: string;
  typedConfirmation: string;
  approvedBy?: string;
  approvedAt?: string;
  schedulePayload?: unknown;
  rollbackPayload?: unknown;
  auditPayload?: unknown;
  readiness: SchedulingPublishReadinessResult;
}

export interface SchedulingVersionedPublishResult {
  dryRun: boolean;
  published: boolean;
  activePointerUpdated: boolean;
  versionId: string;
  publishId: string;
  rollbackSnapshotId: string;
  errors: readonly string[];
  plannedWriteOrder: readonly string[];
  auditId?: string;
  periodId?: string;
}

export interface SchedulingVersionedPublishStore {
  setDocument(path: string, value: unknown): Promise<void>;
  updateDocument(path: string, value: unknown): Promise<void>;
}

function validatePublishPayload(payload: SchedulingVersionedPublishPayload): string[] {
  const errors: string[] = [];

  if (!payload.readiness.canPublish) errors.push(...payload.readiness.blockers);
  if (payload.typedConfirmation !== "ISSUE SCHEDULE") errors.push('Typed confirmation must be "ISSUE SCHEDULE".');
  if (!payload.rollbackSnapshotId) errors.push("Rollback snapshot id is required.");
  if (!payload.periodId) errors.push("Period id is required.");
  if (!payload.approvedBy) errors.push("Approved by is required.");

  for (const path of [getSchedulingVersionPath(payload.versionId), getSchedulingRollbackSnapshotPath(payload.rollbackSnapshotId)]) {
    try {
      assertSchedulingPublishPathApproved(path);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
  }

  if (payload.periodId) {
    try {
      assertSchedulingPublishPathApproved(getSchedulingActivePeriodPath(payload.periodId));
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
  }

  return errors;
}

export function buildSchedulingVersionedPublishDryRunResult(payload: SchedulingVersionedPublishPayload): SchedulingVersionedPublishResult {
  const design = buildSchedulingVersionedPublishDesign();
  const errors = validatePublishPayload(payload);

  return {
    dryRun: true,
    published: false,
    activePointerUpdated: false,
    versionId: payload.versionId,
    publishId: payload.publishId,
    rollbackSnapshotId: payload.rollbackSnapshotId,
    errors,
    plannedWriteOrder: design.writeOrder,
    periodId: payload.periodId,
  };
}

export class SchedulingVersionedPublishLiveAdapter {
  constructor(private readonly store: SchedulingVersionedPublishStore) {}

  async publish(payload: SchedulingVersionedPublishPayload): Promise<SchedulingVersionedPublishResult> {
    const design = buildSchedulingVersionedPublishDesign();
    const errors = validatePublishPayload(payload);
    if (errors.length > 0) {
      return {
        dryRun: false,
        published: false,
        activePointerUpdated: false,
        versionId: payload.versionId,
        publishId: payload.publishId,
        rollbackSnapshotId: payload.rollbackSnapshotId,
        errors,
        plannedWriteOrder: design.writeOrder,
        periodId: payload.periodId,
      };
    }

    const periodId = payload.periodId as string;
    const approvedAt = payload.approvedAt ?? new Date().toISOString();
    const auditId = `audit-${payload.publishId}`;
    const rollbackPath = getSchedulingRollbackSnapshotPath(payload.rollbackSnapshotId);
    const versionPath = getSchedulingVersionPath(payload.versionId);
    const publishPath = `schedulingPublishes/${payload.publishId}`;
    const activePointerPath = getSchedulingActivePeriodPath(periodId);

    await this.store.setDocument(rollbackPath, {
      snapshotId: payload.rollbackSnapshotId,
      periodId,
      draftId: payload.draftId,
      versionId: payload.versionId,
      createdBy: payload.approvedBy,
      createdAt: approvedAt,
      snapshot: payload.rollbackPayload ?? null,
    });

    await this.store.setDocument(versionPath, {
      versionId: payload.versionId,
      periodId,
      draftId: payload.draftId,
      publishId: payload.publishId,
      createdBy: payload.approvedBy,
      createdAt: approvedAt,
      status: "published_version",
      schedule: payload.schedulePayload ?? null,
    });

    await this.store.setDocument(publishPath, {
      publishId: payload.publishId,
      auditId,
      action: "schedule_published",
      periodId,
      draftId: payload.draftId,
      versionId: payload.versionId,
      rollbackSnapshotId: payload.rollbackSnapshotId,
      createdBy: payload.approvedBy,
      createdAt: approvedAt,
      audit: payload.auditPayload ?? null,
    });

    await this.store.updateDocument(activePointerPath, {
      periodId,
      activeVersionId: payload.versionId,
      lastPublishId: payload.publishId,
      rollbackSnapshotId: payload.rollbackSnapshotId,
      updatedBy: payload.approvedBy,
      updatedAt: approvedAt,
    });

    return {
      dryRun: false,
      published: true,
      activePointerUpdated: true,
      versionId: payload.versionId,
      publishId: payload.publishId,
      rollbackSnapshotId: payload.rollbackSnapshotId,
      auditId,
      errors: [],
      plannedWriteOrder: design.writeOrder,
      periodId,
    };
  }
}
