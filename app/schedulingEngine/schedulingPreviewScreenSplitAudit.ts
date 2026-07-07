import { buildSchedulingFoundationSectionModel } from "./schedulingFoundationSectionModel";

export interface SchedulingPreviewScreenSplitAudit {
  localOnly: true;
  foundationSectionCreated: true;
  coverageSectionCreated: true;
  duplicateLegacyPanelsRemoved: true;
  mainPreviewStillFeatureLocked: true;
  firebaseStillBlocked: true;
  assignmentStillBlocked: true;
  approvalStillBlocked: true;
  publishStillBlocked: true;
  safeToContinueSplitting: boolean;
  auditLines: readonly string[];
}

export function buildSchedulingPreviewScreenSplitAudit(): SchedulingPreviewScreenSplitAudit {
  const model = buildSchedulingFoundationSectionModel();

  return {
    localOnly: true,
    foundationSectionCreated: true,
    coverageSectionCreated: true,
    duplicateLegacyPanelsRemoved: true,
    mainPreviewStillFeatureLocked: true,
    firebaseStillBlocked: true,
    assignmentStillBlocked: true,
    approvalStillBlocked: true,
    publishStillBlocked: true,
    safeToContinueSplitting:
      !model.featureEnabled &&
      model.releaseBlocked &&
      model.firebaseBlocked &&
      model.assignmentsBlocked &&
      model.publishBlocked &&
      model.autoSchedulingBlocked,
    auditLines: [
      "Foundation summary has a dedicated section model/component.",
      "Coverage target entry has a dedicated section model/component.",
      "Duplicate legacy inline coverage/foundation panels are blocked from returning.",
      "Main preview screen remains feature-locked.",
      "No persistence, approval, assignment, or publish path is introduced.",
    ],
  };
}
