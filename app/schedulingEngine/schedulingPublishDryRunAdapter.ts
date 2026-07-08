import {
  assertSchedulingPublishPayloadCanRun,
  type SchedulingPublishAdapter,
  type SchedulingPublishPayload,
  type SchedulingPublishResult,
} from './schedulingPublishAdapter';

export class SchedulingPublishDryRunAdapter implements SchedulingPublishAdapter {
  readonly mode = 'dry_run' as const;

  validateTarget(targetPath: string): boolean {
    return targetPath.trim().length > 0 && !targetPath.includes('unknown');
  }

  buildAuditRecord(payload: SchedulingPublishPayload): { id: string; payload: SchedulingPublishPayload } {
    return {
      id: `audit-${payload.draftId}-v${payload.draftVersion}`,
      payload,
    };
  }

  async publishDraft(payload: SchedulingPublishPayload): Promise<SchedulingPublishResult> {
    assertSchedulingPublishPayloadCanRun(payload);

    if (!this.validateTarget(payload.targetPath)) {
      throw new Error('Dry-run publish target validation failed.');
    }

    return {
      dryRun: true,
      published: false,
      draftId: payload.draftId,
      targetPath: payload.targetPath,
      auditRecordId: this.buildAuditRecord(payload).id,
      rollbackSnapshotId: payload.rollbackSnapshotId ?? '',
    };
  }

  async rollbackPublish(result: SchedulingPublishResult): Promise<{ rolledBack: boolean; rollbackSnapshotId: string }> {
    if (!result.rollbackSnapshotId) {
      throw new Error('Rollback metadata is required.');
    }

    return {
      rolledBack: true,
      rollbackSnapshotId: result.rollbackSnapshotId,
    };
  }
}
