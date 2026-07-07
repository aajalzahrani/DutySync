import { summarizeManualPlacementSandbox } from "../manualPlacementSandbox";
import { summarizeLocalScheduleValidation } from "../localScheduleValidation";

export interface DraftSaveDryRunPayload {
  id: string;
  localOnly: true;
  dryRunOnly: true;
  payloadPreviewOnly: true;
  targetCollectionPreview: "schedulingV1_manualPlanningDrafts";
  firebaseWriteEnabled: false;
  saveExecutionEnabled: false;
  assignmentCreationEnabled: false;
  publishEnabled: false;
  validationBlockedCount: number;
  validationWarningCount: number;
  previewPlacementCount: number;
  payloadLines: readonly string[];
}

export function buildDraftSaveDryRunPayload(): DraftSaveDryRunPayload {
  const placementSummary = summarizeManualPlacementSandbox();
  const validationSummary = summarizeLocalScheduleValidation();

  return {
    id: "draft-save-dry-run-payload-preview",
    localOnly: true,
    dryRunOnly: true,
    payloadPreviewOnly: true,
    targetCollectionPreview: "schedulingV1_manualPlanningDrafts",
    firebaseWriteEnabled: false,
    saveExecutionEnabled: false,
    assignmentCreationEnabled: false,
    publishEnabled: false,
    validationBlockedCount: validationSummary.blockedCount,
    validationWarningCount: validationSummary.warningCount,
    previewPlacementCount: placementSummary.placementPreviewCount,
    payloadLines: [
      "Payload preview only.",
      "Target collection name is documentation only and not used by runtime writes.",
      `Preview placements: ${placementSummary.placementPreviewCount}`,
      `Validation blocked issues: ${validationSummary.blockedCount}`,
      `Validation warnings: ${validationSummary.warningCount}`,
      "Firebase write execution is disabled.",
      "Assignment creation is disabled.",
      "Publish is disabled.",
    ],
  };
}
