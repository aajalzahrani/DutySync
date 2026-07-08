import type { AvailabilityRangeReadinessSummary } from "./availabilityRangeReadiness";
import type { SchedulingDemandPlan, SchedulingDemandSummary } from "./schedulingDemandTypes";
import type { SchedulingDemandValidationResult } from "./schedulingDemandValidator";
import type { SchedulingExceptionReadinessSummary } from "./schedulingExceptionReadiness";
import type { SchedulingPeriodOverrideReadinessSummary } from "./schedulingPeriodOverrideReadiness";

export type SchedulingAnalyzerIssueSeverity = "info" | "warning" | "blocking";

export type SchedulingAnalyzerIssueSource =
  | "demand"
  | "availability"
  | "exceptions"
  | "period_overrides"
  | "profile_readiness";

export interface SchedulingAnalyzerIssue {
  severity: SchedulingAnalyzerIssueSeverity;
  source: SchedulingAnalyzerIssueSource;
  message: string;
  requirementId?: string;
}

export interface SchedulingFeasibilityAnalyzerInput {
  demandPlan: SchedulingDemandPlan;
  availabilityReadiness: AvailabilityRangeReadinessSummary;
  exceptionReadiness: SchedulingExceptionReadinessSummary;
  periodReadiness: SchedulingPeriodOverrideReadinessSummary;
}

export interface SchedulingFeasibilityAnalyzerResult {
  canGenerateDraft: boolean;
  issues: SchedulingAnalyzerIssue[];
  blockingIssues: SchedulingAnalyzerIssue[];
  warningIssues: SchedulingAnalyzerIssue[];
  infoIssues: SchedulingAnalyzerIssue[];
  demandSummary: SchedulingDemandSummary;
  demandValidation: SchedulingDemandValidationResult;
}
