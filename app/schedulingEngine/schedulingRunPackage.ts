import { analyzeSchedulingFeasibility } from "./schedulingFeasibilityAnalyzer";
import { buildSchedulingDraftPreflight } from "./schedulingDraftPreflight";
import { autoFillSchedulingDraft } from "./schedulingAutoFillDraft";
import { summarizeSchedulingDraftReview } from "./schedulingDraftReview";
import { detectSchedulingDraftConflicts } from "./schedulingDraftConflictDetector";
import { summarizeSchedulingDraftWorkload } from "./schedulingDraftWorkloadSummary";
import { buildSchedulingDraftPersistenceDecision } from "./schedulingDraftPersistenceContract";
import { runSchedulingPublishPreflight } from "./schedulingPublishPreflight";
import type {
  BuildSchedulingPreviewRunPackageInput,
  SchedulingPreviewRunPackage,
  SchedulingPreviewRunStatus,
  SchedulingPreviewRunSummary,
} from "./schedulingRunPackageTypes";

function dedupeMessages(messages: readonly string[]): string[] {
  return [...new Set(messages.filter((message) => message.trim().length > 0))];
}

function resolveRunStatus(input: {
  analyzerBlockingIssues: number;
  preflightBlocked: boolean;
  autoFillBlocked: boolean;
  reviewBlocked: boolean;
  blockingConflicts: number;
  warningCount: number;
  belowRequiredRequirements: number;
}): SchedulingPreviewRunStatus {
  if (
    input.analyzerBlockingIssues > 0 ||
    input.preflightBlocked ||
    input.autoFillBlocked ||
    input.reviewBlocked ||
    input.blockingConflicts > 0
  ) {
    return "blocked";
  }

  if (input.warningCount > 0 || input.belowRequiredRequirements > 0) {
    return "needs_attention";
  }

  return "ready_for_owner_review";
}

export function buildSchedulingPreviewRunPackage(
  input: BuildSchedulingPreviewRunPackageInput,
): SchedulingPreviewRunPackage {
  const analyzer = analyzeSchedulingFeasibility({
    demandPlan: input.demandPlan,
    availabilityReadiness: input.availabilityReadiness,
    exceptionReadiness: input.exceptionReadiness,
    periodReadiness: input.periodReadiness,
  });

  const preflight = buildSchedulingDraftPreflight({
    analyzer,
    demandPlan: input.demandPlan,
    employees: input.employees,
    availabilityRange: input.availabilityRange,
    exceptionRules: input.exceptionRules,
  });

  const autoFill = autoFillSchedulingDraft({
    draftId: input.draftId,
    demandPlan: input.demandPlan,
    preflight,
    createdAt: input.createdAt,
    createdBy: input.owner.ownerId,
    fillMode: input.fillMode ?? "required",
  });

  const review = summarizeSchedulingDraftReview(autoFill.draft, input.demandPlan, preflight);
  const conflicts = detectSchedulingDraftConflicts(autoFill.draft, input.demandPlan, preflight);
  const workload = summarizeSchedulingDraftWorkload(autoFill.draft, input.demandPlan);

  const persistence = buildSchedulingDraftPersistenceDecision({
    draftId: input.draftId,
    version: 1,
    status: autoFill.draft.assignments.length > 0 ? "ready_to_save" : "save_blocked",
    writeMode: "draft_only",
    sourceHash: input.sourceHash,
    audit: {
      ownerId: input.owner.ownerId,
      ownerName: input.owner.ownerName,
      createdAt: input.createdAt,
      reason: "Scheduling preview run package local draft readiness.",
    },
    assignmentCount: autoFill.draft.assignments.length,
    requirementCount: input.demandPlan.requirements.length,
    note: "Preview package only. No Firebase write and no publish execution.",
  });

  const publishPreflight = runSchedulingPublishPreflight({
    persistenceDecision: persistence,
    analyzerCanGenerateDraft: analyzer.canGenerateDraft,
    analyzerBlockingIssues: analyzer.blockingIssues.length,
    draftBlockingConflicts: conflicts.blockingConflicts,
    belowMinimumRequirements: review.belowMinimumRequirements,
    belowRequiredRequirements: review.belowRequiredRequirements,
    ownerApproved: input.ownerApproved ?? false,
    rollbackVersionReady: input.rollbackVersionReady ?? false,
  });

  const warnings = dedupeMessages([
    ...analyzer.warningIssues.map((issue) => issue.message),
    ...preflight.warnings,
    ...autoFill.warnings,
    ...review.warnings,
    ...conflicts.conflicts.filter((conflict) => conflict.severity === "warning").map((conflict) => conflict.message),
    ...persistence.warnings,
    ...publishPreflight.warnings,
  ]);

  const blockers = dedupeMessages([
    ...analyzer.blockingIssues.map((issue) => issue.message),
    ...preflight.blockers,
    ...autoFill.blockers,
    ...review.blockers,
    ...conflicts.conflicts.filter((conflict) => conflict.severity === "blocking").map((conflict) => conflict.message),
    ...persistence.blockedReasons,
    ...publishPreflight.blockingReasons,
  ]);

  const status = resolveRunStatus({
    analyzerBlockingIssues: analyzer.blockingIssues.length,
    preflightBlocked: preflight.status === "blocked",
    autoFillBlocked: autoFill.status === "blocked",
    reviewBlocked: review.status === "blocked",
    blockingConflicts: conflicts.blockingConflicts,
    warningCount: warnings.length + analyzer.warningIssues.length + conflicts.warningConflicts + review.warningAssignments,
    belowRequiredRequirements: review.belowRequiredRequirements,
  });

  const summary: SchedulingPreviewRunSummary = {
    runId: input.runId,
    draftId: input.draftId,
    demandPlanId: input.demandPlan.id,
    status,
    totalRequirements: input.demandPlan.requirements.length,
    totalAssignments: autoFill.draft.assignments.length,
    blockingIssueCount: analyzer.blockingIssues.length,
    warningIssueCount: analyzer.warningIssues.length + warnings.length,
    blockingConflictCount: conflicts.blockingConflicts,
    warningConflictCount: conflicts.warningConflicts,
    belowMinimumRequirements: review.belowMinimumRequirements,
    belowRequiredRequirements: review.belowRequiredRequirements,
    canSaveDraft: publishPreflight.canSaveDraft,
    canPublish: false,
  };

  return {
    runId: input.runId,
    createdAt: input.createdAt,
    owner: input.owner,
    status,
    summary,
    analyzer,
    preflight,
    autoFill,
    review,
    conflicts,
    workload,
    persistence,
    publishPreflight,
    blockers,
    warnings,
  };
}
