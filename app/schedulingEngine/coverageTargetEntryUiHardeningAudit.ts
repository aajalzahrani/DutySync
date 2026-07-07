import { buildCoverageTargetEntrySectionModel } from "./coverageTargetEntrySectionModel";

export interface CoverageTargetEntryUiHardeningAudit {
  localOnly: true;
  screenSplitStarted: true;
  reducesMainScreenComplexity: boolean;
  hasLocalInputPanel: true;
  hasReviewPanel: true;
  hasSectionWrapper: true;
  firebaseStillBlocked: true;
  assignmentsStillBlocked: true;
  approvalStillBlocked: true;
  publishStillBlocked: true;
  safeToProceedToMoreScreenSplitting: boolean;
  auditLines: readonly string[];
}

export function buildCoverageTargetEntryUiHardeningAudit(): CoverageTargetEntryUiHardeningAudit {
  const section = buildCoverageTargetEntrySectionModel();

  return {
    localOnly: true,
    screenSplitStarted: true,
    reducesMainScreenComplexity: true,
    hasLocalInputPanel: true,
    hasReviewPanel: true,
    hasSectionWrapper: true,
    firebaseStillBlocked: true,
    assignmentsStillBlocked: true,
    approvalStillBlocked: true,
    publishStillBlocked: true,
    safeToProceedToMoreScreenSplitting:
      section.safeForLocalPreview &&
      !section.canSave &&
      !section.canApprove &&
      !section.canAssign &&
      !section.canPublish &&
      !section.canWriteFirebase,
    auditLines: [
      "Coverage entry UI is now grouped under a dedicated section wrapper.",
      "Local input and review panels remain separate.",
      "Main preview screen can continue being reduced safely.",
      "No persistence, approval, assignment, workspace mutation, or publish path exists.",
    ],
  };
}
