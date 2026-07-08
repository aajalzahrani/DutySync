import type { AvailabilityRangeEvaluationResult } from "./availabilityRangeEvaluator";
import type { AvailabilityRangeReadinessSummary } from "./availabilityRangeReadiness";
import type { SchedulingAutoFillDraftResult } from "./schedulingAutoFillDraft";
import type { SchedulingDemandPlan } from "./schedulingDemandTypes";
import type { SchedulingDraftConflictReport } from "./schedulingDraftConflictDetector";
import type { SchedulingDraftPersistenceDecision, SchedulingDraftPersistenceSourceHash } from "./schedulingDraftPersistenceContract";
import type { SchedulingDraftPreflightResult, SchedulingDraftEmployeeProfile } from "./schedulingDraftTypes";
import type { SchedulingDraftReviewSummary } from "./schedulingDraftReview";
import type { SchedulingDraftWorkloadSummary } from "./schedulingDraftWorkloadSummary";
import type { SchedulingExceptionReadinessSummary } from "./schedulingExceptionReadiness";
import type { SchedulingExceptionRule } from "./schedulingExceptions";
import type { SchedulingFeasibilityAnalyzerResult } from "./schedulingAnalyzerTypes";
import type { SchedulingPeriodOverrideReadinessSummary } from "./schedulingPeriodOverrideReadiness";
import type { SchedulingPublishPreflightResult } from "./schedulingPublishPreflight";

export type SchedulingPreviewRunStatus = "ready_for_owner_review" | "needs_attention" | "blocked";

export interface SchedulingPreviewRunOwnerStamp {
  ownerId: string;
  ownerName?: string;
}

export interface BuildSchedulingPreviewRunPackageInput {
  runId: string;
  draftId: string;
  createdAt: string;
  owner: SchedulingPreviewRunOwnerStamp;
  demandPlan: SchedulingDemandPlan;
  employees: readonly SchedulingDraftEmployeeProfile[];
  availabilityRange: AvailabilityRangeEvaluationResult;
  availabilityReadiness: AvailabilityRangeReadinessSummary;
  exceptionRules: readonly SchedulingExceptionRule[];
  exceptionReadiness: SchedulingExceptionReadinessSummary;
  periodReadiness: SchedulingPeriodOverrideReadinessSummary;
  sourceHash: SchedulingDraftPersistenceSourceHash;
  fillMode?: "minimum" | "required";
  ownerApproved?: boolean;
  rollbackVersionReady?: boolean;
}

export interface SchedulingPreviewRunSummary {
  runId: string;
  draftId: string;
  demandPlanId: string;
  status: SchedulingPreviewRunStatus;
  totalRequirements: number;
  totalAssignments: number;
  blockingIssueCount: number;
  warningIssueCount: number;
  blockingConflictCount: number;
  warningConflictCount: number;
  belowMinimumRequirements: number;
  belowRequiredRequirements: number;
  canSaveDraft: boolean;
  canPublish: boolean;
}

export interface SchedulingPreviewRunPackage {
  runId: string;
  createdAt: string;
  owner: SchedulingPreviewRunOwnerStamp;
  status: SchedulingPreviewRunStatus;
  summary: SchedulingPreviewRunSummary;
  analyzer: SchedulingFeasibilityAnalyzerResult;
  preflight: SchedulingDraftPreflightResult;
  autoFill: SchedulingAutoFillDraftResult;
  review: SchedulingDraftReviewSummary;
  conflicts: SchedulingDraftConflictReport;
  workload: SchedulingDraftWorkloadSummary;
  persistence: SchedulingDraftPersistenceDecision;
  publishPreflight: SchedulingPublishPreflightResult;
  blockers: string[];
  warnings: string[];
}
