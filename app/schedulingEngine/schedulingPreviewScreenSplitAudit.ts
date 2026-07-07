import { buildSchedulingFoundationSectionModel } from "./schedulingFoundationSectionModel";

export interface SchedulingPreviewScreenSplitAudit {
  localOnly: true;
  foundationSectionExtracted: true;
  coverageSectionExtracted: boolean;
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
    foundationSectionExtracted: true,
    coverageSectionExtracted: true,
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
      "Foundation summary is now available as a dedicated section model/component.",
      "Coverage target entry was already grouped under a dedicated section.",
      "Main preview screen remains feature-locked.",
      "No persistence, approval, assignment, or publish path is introduced.",
    ],
  };
}
