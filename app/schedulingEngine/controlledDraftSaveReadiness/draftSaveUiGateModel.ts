import { summarizeControlledDraftSaveReadiness } from "./controlledDraftSaveReadinessSummary";

export interface DraftSaveUiGateModel {
  localOnly: true;
  dryRunOnly: true;
  showRealSaveButton: false;
  showPreviewStatusOnly: true;
  realSaveEnabled: false;
  firebaseWriteEnabled: false;
  assignmentsEnabled: false;
  publishEnabled: false;
  gateLines: readonly string[];
}

export function buildDraftSaveUiGateModel(): DraftSaveUiGateModel {
  const readiness = summarizeControlledDraftSaveReadiness();

  return {
    localOnly: true,
    dryRunOnly: true,
    showRealSaveButton: false,
    showPreviewStatusOnly: true,
    realSaveEnabled: false,
    firebaseWriteEnabled: false,
    assignmentsEnabled: false,
    publishEnabled: false,
    gateLines: [
      `Ready for Codex review: ${readiness.readyForCodexReview ? "yes" : "no"}`,
      "Real Save button is hidden.",
      "Preview status only is shown.",
      "Firebase writes remain disabled.",
      "Assignments and publish remain disabled.",
    ],
  };
}
