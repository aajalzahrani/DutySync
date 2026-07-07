import { buildPublishDryRunPayloadPreview } from "./publishDryRunPayloadPreview";

export type PublishWorkspaceMutationBlockerStatus =
  | "blocked"
  | "not_connected";

export interface PublishWorkspaceMutationBlocker {
  dryRunOnly: true;
  status: PublishWorkspaceMutationBlockerStatus;
  mutationBlocked: true;
  publishBlocked: true;
  rollbackRequiredBeforeRealPublish: true;
  auditRequiredBeforeRealPublish: true;
  canMutateWorkspace: false;
  canPublish: false;
  canRollback: false;
  canWriteAuditEvent: false;
  blockerLines: readonly string[];
}

export function buildPublishWorkspaceMutationBlocker(): PublishWorkspaceMutationBlocker {
  const payload = buildPublishDryRunPayloadPreview();

  return {
    dryRunOnly: true,
    status: payload.workspaceMutationEnabled ? "not_connected" : "blocked",
    mutationBlocked: true,
    publishBlocked: true,
    rollbackRequiredBeforeRealPublish: true,
    auditRequiredBeforeRealPublish: true,
    canMutateWorkspace: false,
    canPublish: false,
    canRollback: false,
    canWriteAuditEvent: false,
    blockerLines: [
      "Workspace mutation is blocked.",
      "Publish execution is blocked.",
      "Rollback does not exist in this phase.",
      "Audit event writes do not exist in this phase.",
      "Existing schedule publish behavior is untouched.",
      "Existing sync behavior is untouched.",
    ],
  };
}
