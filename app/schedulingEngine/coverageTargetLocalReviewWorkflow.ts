import {
  createCoverageTargetEntrySession,
  summarizeCoverageTargetEntrySession,
  type CoverageTargetEntrySession,
} from "./coverageTargetEntrySession";
import { applyCoverageTargetPresetToDraft } from "./coverageTargetPresetApplication";
import type { CoverageTargetPresetId } from "./coverageTargetPresetModel";
import { buildCoverageTargetValidationUxModel } from "./coverageTargetValidationUxModel";

export type CoverageTargetLocalReviewStage =
  | "not_started"
  | "preset_applied"
  | "local_validation_ready"
  | "local_review_needed"
  | "blocked_from_production";

export interface CoverageTargetLocalReviewWorkflow {
  localOnly: true;
  stage: CoverageTargetLocalReviewStage;
  presetId?: CoverageTargetPresetId;
  canApplyPreset: true;
  canEditLocally: true;
  canMarkLocalReviewNeeded: true;
  canSave: false;
  canApprove: false;
  canAssign: false;
  canPublish: false;
  canWriteFirebase: false;
  workflowLines: readonly string[];
}

export function buildCoverageTargetLocalReviewWorkflow(
  session: CoverageTargetEntrySession = createCoverageTargetEntrySession(),
  presetId?: CoverageTargetPresetId,
): CoverageTargetLocalReviewWorkflow {
  const draft = presetId
    ? applyCoverageTargetPresetToDraft(session.draft, presetId).draft
    : session.draft;
  const summary = summarizeCoverageTargetEntrySession({ ...session, draft });
  const validationUx = buildCoverageTargetValidationUxModel(draft);

  const stage: CoverageTargetLocalReviewStage =
    summary.requiredStaffTotal + summary.optionalStaffTotal === 0
      ? "not_started"
      : validationUx.tone === "blocked"
        ? "blocked_from_production"
        : presetId
          ? "preset_applied"
          : "local_validation_ready";

  return {
    localOnly: true,
    stage,
    presetId,
    canApplyPreset: true,
    canEditLocally: true,
    canMarkLocalReviewNeeded: true,
    canSave: false,
    canApprove: false,
    canAssign: false,
    canPublish: false,
    canWriteFirebase: false,
    workflowLines: [
      `Stage: ${stage}`,
      "Preset application is local-only.",
      "Validation messages are local-only.",
      "Local review status does not approve the draft.",
      "Save, approve, assign, publish, and Firebase write paths are disabled.",
    ],
  };
}
