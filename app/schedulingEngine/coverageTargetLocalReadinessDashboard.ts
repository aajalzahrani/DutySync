import { createLocalCoverageTargetEntryDraft, summarizeCoverageTargetDraft } from "./coverageTargetDraftModel";
import { applyCoverageTargetPresetToDraft } from "./coverageTargetPresetApplication";
import { buildCoverageTargetLocalReviewWorkflow } from "./coverageTargetLocalReviewWorkflow";
import { listCoverageTargetPresetSummaries } from "./coverageTargetPresetModel";
import { buildCoverageTargetValidationUxModel } from "./coverageTargetValidationUxModel";

export interface CoverageTargetLocalReadinessDashboard {
  title: string;
  subtitle: string;
  localOnly: true;
  presetCount: number;
  samplePresetApplied: string;
  requiredStaffTotal: number;
  optionalStaffTotal: number;
  validationTone: string;
  workflowStage: string;
  canSave: false;
  canApprove: false;
  canAssign: false;
  canPublish: false;
  canWriteFirebase: false;
  presetLines: readonly string[];
  validationLines: readonly string[];
  workflowLines: readonly string[];
  safetyLines: readonly string[];
}

export function buildCoverageTargetLocalReadinessDashboard(): CoverageTargetLocalReadinessDashboard {
  const draft = createLocalCoverageTargetEntryDraft();
  const applied = applyCoverageTargetPresetToDraft(draft, "weekday_balanced");
  const summary = summarizeCoverageTargetDraft(applied.draft);
  const validationUx = buildCoverageTargetValidationUxModel(applied.draft);
  const workflow = buildCoverageTargetLocalReviewWorkflow(undefined, "weekday_balanced");

  return {
    title: "Local Coverage UX Completion",
    subtitle: "Presets, validation UX, local review workflow, and readiness dashboard. Still non-persistent.",
    localOnly: true,
    presetCount: listCoverageTargetPresetSummaries().length,
    samplePresetApplied: "weekday_balanced",
    requiredStaffTotal: summary.requiredStaffTotal,
    optionalStaffTotal: summary.optionalStaffTotal,
    validationTone: validationUx.tone,
    workflowStage: workflow.stage,
    canSave: false,
    canApprove: false,
    canAssign: false,
    canPublish: false,
    canWriteFirebase: false,
    presetLines: listCoverageTargetPresetSummaries(),
    validationLines: validationUx.messages.map((message) => `${message.title}: ${message.body}`),
    workflowLines: workflow.workflowLines,
    safetyLines: [
      "Presets update local draft data only.",
      "Validation UX does not persist data.",
      "Local review workflow does not approve anything.",
      "No Firebase read or write path exists.",
      "No assignment or assignment draft exists.",
      "No workspace mutation exists.",
      "No publish path exists.",
    ],
  };
}
