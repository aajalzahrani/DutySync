import { buildCoverageTargetEntryPanelModel } from "./coverageTargetEntryPanelModel";
import { buildCoverageTargetEntryUiSafetyReport } from "./coverageTargetEntryUiSafety";
import { summarizeSchedulingPreviewPanelRegistry } from "./schedulingPreviewPanelRegistry";

export interface CoverageTargetEntrySectionModel {
  title: string;
  subtitle: string;
  localOnly: true;
  hasLocalInputs: true;
  canSave: false;
  canApprove: false;
  canAssign: false;
  canPublish: false;
  canWriteFirebase: false;
  safeForLocalPreview: boolean;
  panelCount: number;
  localInputPanels: number;
  statusLines: readonly string[];
  safetyLines: readonly string[];
  nextStepLines: readonly string[];
}

export function buildCoverageTargetEntrySectionModel(): CoverageTargetEntrySectionModel {
  const panel = buildCoverageTargetEntryPanelModel();
  const safety = buildCoverageTargetEntryUiSafetyReport();
  const registry = summarizeSchedulingPreviewPanelRegistry();

  return {
    title: "Coverage Target Entry",
    subtitle: "Local-only owner target entry shell. Inputs update memory state only.",
    localOnly: true,
    hasLocalInputs: true,
    canSave: false,
    canApprove: false,
    canAssign: false,
    canPublish: false,
    canWriteFirebase: false,
    safeForLocalPreview: panel.contractSafe && safety.safeForLocalPreview,
    panelCount: registry.total,
    localInputPanels: registry.localInputPanels,
    statusLines: [
      `Panel status: ${panel.status}`,
      `Ready for local editing: ${panel.readyForLocalEditing ? "Yes" : "No"}`,
      "Ready for owner approval: No",
      "Ready for manual planning: No",
      "Ready for Firebase write: No",
      "Ready for assignments: No",
    ],
    safetyLines: [
      "TextInput values remain local React state.",
      "No save or Firebase write exists.",
      "No owner approval action exists.",
      "No assignment or assignment draft exists.",
      "No workspace mutation exists.",
      "No publish action exists.",
    ],
    nextStepLines: [
      "Continue splitting the preview screen into focused sections.",
      "Keep local-only behavior until owner approves persistence design.",
      "Do not add Firebase writes in the next sprint.",
    ],
  };
}
