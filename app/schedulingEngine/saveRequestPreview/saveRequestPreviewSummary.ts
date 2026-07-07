import { createNonExecutableSaveRequestCommand } from "./nonExecutableSaveRequestCommand";
import { buildSaveRequestPreviewEnvelope } from "./saveRequestPreviewEnvelope";
import { buildSaveRequestRiskReview } from "./saveRequestRiskReview";

export interface SaveRequestPreviewSummary {
  localOnly: true;
  dryRunOnly: true;
  previewOnly: true;
  readyForSaveRequestReview: boolean;
  readyForRealSave: false;
  readyForFirebaseWrite: false;
  readyForAssignments: false;
  readyForPublish: false;
  summaryLines: readonly string[];
  riskLines: readonly string[];
}

export function summarizeSaveRequestPreview(): SaveRequestPreviewSummary {
  const envelope = buildSaveRequestPreviewEnvelope();
  const command = createNonExecutableSaveRequestCommand();
  const risk = buildSaveRequestRiskReview();

  return {
    localOnly: true,
    dryRunOnly: true,
    previewOnly: true,
    readyForSaveRequestReview: envelope.previewOnly && !command.executable && risk.allRealBehaviorBlocked,
    readyForRealSave: false,
    readyForFirebaseWrite: false,
    readyForAssignments: false,
    readyForPublish: false,
    summaryLines: [
      `Request type: ${envelope.requestType}`,
      `Target collection preview: ${envelope.targetCollectionPreview}`,
      `Request version preview: ${envelope.requestVersionPreview}`,
      `Lifecycle status: ${envelope.payloadPreview.lifecycleStatus}`,
      `Section count: ${envelope.payloadPreview.sectionCount}`,
      `Checklist passed: ${envelope.payloadPreview.checklistPassedCount}`,
      "Save request is preview-only and non-executable.",
    ],
    riskLines: risk.items.map((item) => `${item.label}: blocked`),
  };
}
