import { summarizeDraftPersistenceBoundary } from "../draftPersistenceBoundary";
import { summarizeLocalDraftLifecycle } from "../localDraftLifecycle";
import { summarizeSaveRequestPreview } from "../saveRequestPreview";
import type { PersistenceReadinessPreflightCheck } from "./persistenceReadinessPreflightTypes";

export function buildPersistenceReadinessChecks(): readonly PersistenceReadinessPreflightCheck[] {
  const boundary = summarizeDraftPersistenceBoundary();
  const lifecycle = summarizeLocalDraftLifecycle();
  const saveRequest = summarizeSaveRequestPreview();

  return [
    {
      id: "local-draft-ready",
      label: "Local draft lifecycle is reviewable",
      passed: lifecycle.readyForLifecycleReview,
      requiredBeforeRealPersistence: true,
      notes: lifecycle.summaryLines,
    },
    {
      id: "save-request-preview-ready",
      label: "Save request preview is reviewable",
      passed: saveRequest.readyForSaveRequestReview,
      requiredBeforeRealPersistence: true,
      notes: saveRequest.summaryLines,
    },
    {
      id: "persistence-boundary-ready",
      label: "Persistence boundary is ready for review",
      passed: boundary.readyForBoundaryReview,
      requiredBeforeRealPersistence: true,
      notes: boundary.summaryLines,
    },
    {
      id: "real-persistence-blocked",
      label: "Real persistence remains blocked",
      passed: !saveRequest.readyForRealSave && !boundary.readyForRealPersistence,
      requiredBeforeRealPersistence: true,
      notes: ["Expected to stay blocked before a separate Firebase phase."],
    },
    {
      id: "assignments-publish-blocked",
      label: "Assignments and publish remain blocked",
      passed: !saveRequest.readyForAssignments && !saveRequest.readyForPublish,
      requiredBeforeRealPersistence: true,
      notes: ["Assignments and publish are not part of persistence readiness."],
    },
  ];
}
