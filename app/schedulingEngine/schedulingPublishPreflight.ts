import type { SchedulingDraftPersistenceDecision } from "./schedulingDraftPersistenceContract";

export interface SchedulingPublishPreflightInput {
  persistenceDecision: SchedulingDraftPersistenceDecision;
  analyzerCanGenerateDraft: boolean;
  analyzerBlockingIssues: number;
  draftBlockingConflicts: number;
  belowMinimumRequirements: number;
  belowRequiredRequirements: number;
  ownerApproved: boolean;
  rollbackVersionReady: boolean;
}

export interface SchedulingPublishPreflightResult {
  canSaveDraft: boolean;
  canPublish: boolean;
  blockingReasons: string[];
  warnings: string[];
  requiredApprovals: string[];
}

export function runSchedulingPublishPreflight(
  input: SchedulingPublishPreflightInput,
): SchedulingPublishPreflightResult {
  const blockingReasons: string[] = [...input.persistenceDecision.blockedReasons];
  const warnings: string[] = [...input.persistenceDecision.warnings];
  const requiredApprovals: string[] = [];

  if (!input.analyzerCanGenerateDraft || input.analyzerBlockingIssues > 0) {
    blockingReasons.push("Analyzer has blocking issues.");
  }

  if (input.draftBlockingConflicts > 0) {
    blockingReasons.push("Draft has blocking conflicts.");
  }

  if (input.belowMinimumRequirements > 0) {
    blockingReasons.push("Draft is below minimum coverage.");
  }

  if (input.belowRequiredRequirements > 0) {
    warnings.push("Draft is below required coverage for some requirements.");
  }

  if (!input.ownerApproved) {
    requiredApprovals.push("Owner final approval is required.");
  }

  if (!input.rollbackVersionReady) {
    blockingReasons.push("Rollback version is not ready.");
  }

  return {
    canSaveDraft: input.persistenceDecision.canSaveDraft && blockingReasons.length === 0,
    canPublish: false,
    blockingReasons,
    warnings,
    requiredApprovals,
  };
}
