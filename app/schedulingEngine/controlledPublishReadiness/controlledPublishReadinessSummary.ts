import { summarizePublishPreparation } from "../publishPreparationReadiness";
import { buildControlledPublishCommandPreview } from "./controlledPublishCommandPreview";
import { buildControlledPublishRollbackAuditReadiness } from "./controlledPublishRollbackAuditReadiness";
import { assertControlledPublishRuntimeGuardClosed, buildControlledPublishRuntimeGuard } from "./controlledPublishRuntimeGuard";

export interface ControlledPublishReadinessSummary {
  localOnly: true;
  dryRunOnly: true;
  readyForCodexReview: boolean;
  readyForRealPublish: false;
  readyForWorkspaceMutation: false;
  readyForFirebaseWrite: false;
  readyForAssignments: false;
  summaryLines: readonly string[];
  blockedLines: readonly string[];
}

export function summarizeControlledPublishReadiness(): ControlledPublishReadinessSummary {
  const prep = summarizePublishPreparation();
  const guard = buildControlledPublishRuntimeGuard();
  const command = buildControlledPublishCommandPreview();
  const rollbackAudit = buildControlledPublishRollbackAuditReadiness();

  assertControlledPublishRuntimeGuardClosed();

  return {
    localOnly: true,
    dryRunOnly: true,
    readyForCodexReview:
      prep.readyForCodexReview &&
      guard.guardClosed &&
      !command.executable &&
      !command.attempted &&
      !command.published &&
      rollbackAudit.rollbackRequired &&
      rollbackAudit.auditRequired,
    readyForRealPublish: false,
    readyForWorkspaceMutation: false,
    readyForFirebaseWrite: false,
    readyForAssignments: false,
    summaryLines: [
      `Publish preparation review ready: ${prep.readyForCodexReview ? "yes" : "no"}`,
      `Command executable: ${command.executable}`,
      `Command attempted: ${command.attempted}`,
      `Published: ${command.published}`,
      `Rollback required: ${rollbackAudit.rollbackRequired}`,
      `Audit required: ${rollbackAudit.auditRequired}`,
      "Controlled publish is readiness-only.",
      "No publish execution or workspace mutation exists.",
    ],
    blockedLines: [
      ...guard.guardLines,
      ...rollbackAudit.readinessLines,
    ],
  };
}
