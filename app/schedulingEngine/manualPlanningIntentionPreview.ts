import {
  createManualPlanningLocalDraftPreview,
  summarizeManualPlanningLocalDraft,
} from "./manualPlanningLocalDraftModel";

export type ManualPlanningIntentionStatus =
  | "preview_only"
  | "blocked_from_execution";

export interface ManualPlanningIntentionPreview {
  localOnly: true;
  dryRunOnly: true;
  status: ManualPlanningIntentionStatus;
  canSelectEmployee: false;
  canCreateAssignmentDraft: false;
  canCreateAssignment: false;
  canMutateWorkspace: false;
  canWriteFirebase: false;
  canPublish: false;
  intentionLines: readonly string[];
}

export function buildManualPlanningIntentionPreview(): ManualPlanningIntentionPreview {
  const draft = createManualPlanningLocalDraftPreview();
  const summary = summarizeManualPlanningLocalDraft(draft);

  return {
    localOnly: true,
    dryRunOnly: true,
    status: summary.localCoverageGapTotal > 0 ? "preview_only" : "blocked_from_execution",
    canSelectEmployee: false,
    canCreateAssignmentDraft: false,
    canCreateAssignment: false,
    canMutateWorkspace: false,
    canWriteFirebase: false,
    canPublish: false,
    intentionLines: [
      "Manual planning intention is preview-only.",
      `Preview slots: ${summary.slotCount}`,
      `Required staff total: ${summary.requiredStaffTotal}`,
      `Local coverage gap total: ${summary.localCoverageGapTotal}`,
      "No employee can be selected in this phase.",
      "No assignment draft can be created.",
      "No assignment can be created.",
      "No workspace mutation, Firebase write, or publish path exists.",
    ],
  };
}
