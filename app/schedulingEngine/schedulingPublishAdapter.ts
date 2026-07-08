import type { SchedulingPublishReadinessResult } from './schedulingPublishReadinessGate';

export interface SchedulingPublishPayload {
  draftId: string;
  draftVersion: number;
  approvalToken: string;
  targetPath: string;
  readiness: SchedulingPublishReadinessResult;
  rollbackSnapshotId?: string;
  auditRecord: {
    approvedBy: string;
    approvedAt: string;
    runId: string;
    affectedDateRange: { startDate: string; endDate: string };
  };
}

export interface SchedulingPublishResult {
  dryRun: boolean;
  published: boolean;
  draftId: string;
  targetPath: string;
  auditRecordId: string;
  rollbackSnapshotId: string;
}

export interface SchedulingPublishAdapter {
  readonly mode: 'dry_run' | 'firebase_disabled';
  validateTarget(targetPath: string): boolean;
  buildAuditRecord(payload: SchedulingPublishPayload): { id: string; payload: SchedulingPublishPayload };
  publishDraft(payload: SchedulingPublishPayload): Promise<SchedulingPublishResult>;
  rollbackPublish(result: SchedulingPublishResult): Promise<{ rolledBack: boolean; rollbackSnapshotId: string }>;
}

export function assertSchedulingPublishPayloadCanRun(payload: SchedulingPublishPayload): void {
  if (!payload.readiness.canPublish) {
    throw new Error(`Scheduling publish is blocked: ${payload.readiness.blockers.join('; ') || 'publish readiness failed'}`);
  }

  if (!payload.approvalToken || payload.approvalToken.length < 8) {
    throw new Error('Explicit owner approval token is required.');
  }

  if (!payload.rollbackSnapshotId) {
    throw new Error('Rollback snapshot is required before publish.');
  }

  if (!payload.targetPath || payload.targetPath === 'employeeRosters' || payload.targetPath.includes('/live/unknown')) {
    throw new Error('Verified non-ambiguous target path is required.');
  }
}
