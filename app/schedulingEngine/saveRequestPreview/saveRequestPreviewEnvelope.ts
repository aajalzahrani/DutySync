import { summarizeLocalDraftLifecycle } from "../localDraftLifecycle";
import { summarizeLocalDraftReviewPackage } from "../localDraftReviewPackage";
import type { SaveRequestPreviewEnvelope } from "./saveRequestPreviewTypes";

export function buildSaveRequestPreviewEnvelope(): SaveRequestPreviewEnvelope {
  const lifecycle = summarizeLocalDraftLifecycle();
  const review = summarizeLocalDraftReviewPackage();

  return {
    id: "save-request-preview-envelope-001",
    requestType: "manualPlanningDraftSavePreview",
    localOnly: true,
    dryRunOnly: true,
    previewOnly: true,
    targetCollectionPreview: "schedulingV1_manualPlanningDrafts",
    requestVersionPreview: 1,
    realSaveEnabled: false,
    firebaseWriteEnabled: false,
    assignmentCreationEnabled: false,
    publishEnabled: false,
    payloadPreview: {
      lifecycleStatus: lifecycle.status,
      sectionCount: review.sectionCount,
      checklistPassedCount: review.checklistPassedCount,
      generatedAtPreviewIso: "2026-01-01T00:00:00.000Z",
    },
  };
}
