import { createHardGatedDraftWriteAdapter, previewHardGatedDraftRead, previewHardGatedDraftWrite } from "./hardGatedDraftWriteAdapter";
import { getHardGatedDraftWriteFlagState } from "./hardGatedDraftWriteFlags";
import { buildHardGatedDraftWriteRequestPreview } from "./hardGatedDraftPayloadBuilder";
import { assertHardGatedDraftRuntimeGuardClosed, buildHardGatedDraftRuntimeGuardDecision } from "./hardGatedDraftRuntimeGuard";
import { buildHardGatedDraftRollbackAuditPlan } from "./hardGatedDraftRollbackAuditPlan";

export interface HardGatedDraftWriteSummary {
  localOnly: true;
  dryRunOnly: true;
  readyForCodexReview: boolean;
  readyForRealFirebaseWrite: false;
  readyForRealFirebaseRead: false;
  readyForAssignments: false;
  readyForPublish: false;
  summaryLines: readonly string[];
}

export function summarizeHardGatedDraftWrite(): HardGatedDraftWriteSummary {
  const flags = getHardGatedDraftWriteFlagState();
  const guard = buildHardGatedDraftRuntimeGuardDecision();
  const adapter = createHardGatedDraftWriteAdapter();
  const request = buildHardGatedDraftWriteRequestPreview();
  const write = previewHardGatedDraftWrite(request);
  const read = previewHardGatedDraftRead();
  const rollback = buildHardGatedDraftRollbackAuditPlan();

  assertHardGatedDraftRuntimeGuardClosed();

  return {
    localOnly: true,
    dryRunOnly: true,
    readyForCodexReview:
      flags.localOnly &&
      guard.localOnly &&
      adapter.localOnly &&
      request.collectionName === "schedulingV1_manualPlanningDrafts" &&
      !write.attempted &&
      !write.saved &&
      !read.attempted &&
      !read.loaded,
    readyForRealFirebaseWrite: false,
    readyForRealFirebaseRead: false,
    readyForAssignments: false,
    readyForPublish: false,
    summaryLines: [
      `Gate enabled: ${flags.enabled}`,
      `Collection: ${request.collectionName}`,
      `Adapter: ${adapter.name}`,
      `Write attempted: ${write.attempted}`,
      `Write saved: ${write.saved}`,
      `Read attempted: ${read.attempted}`,
      `Read loaded: ${read.loaded}`,
      `Rollback execution: ${rollback.rollbackExecutionEnabled}`,
      `Audit write: ${rollback.auditWriteEnabled}`,
      "No Firebase SDK import, emulator write, production write, production read, assignments, or publish exists.",
    ],
  };
}
