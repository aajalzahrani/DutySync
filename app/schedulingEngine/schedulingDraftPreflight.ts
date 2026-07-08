import type { AvailabilityRangeEvaluationResult } from "./availabilityRangeEvaluator";
import type { SchedulingExceptionRule } from "./schedulingExceptions";
import type { SchedulingDemandPlan } from "./schedulingDemandTypes";
import type { SchedulingFeasibilityAnalyzerResult } from "./schedulingAnalyzerTypes";
import { buildSchedulingDraftSlot } from "./schedulingCandidatePool";
import type {
  SchedulingDraftEmployeeProfile,
  SchedulingDraftPreflightResult,
  SchedulingDraftSlot,
} from "./schedulingDraftTypes";

export interface BuildSchedulingDraftPreflightInput {
  analyzer: SchedulingFeasibilityAnalyzerResult;
  demandPlan: SchedulingDemandPlan;
  employees: readonly SchedulingDraftEmployeeProfile[];
  availabilityRange: AvailabilityRangeEvaluationResult;
  exceptionRules: readonly SchedulingExceptionRule[];
}

function slotWarning(slot: SchedulingDraftSlot): string | undefined {
  if (slot.status === "no_candidates") {
    return `Requirement ${slot.requirement.id} has no usable candidates.`;
  }

  if (slot.status === "short_on_candidates") {
    return `Requirement ${slot.requirement.id} has fewer usable candidates than minimum coverage.`;
  }

  if (slot.warningCandidates.length > 0) {
    return `Requirement ${slot.requirement.id} has candidates with warnings.`;
  }

  return undefined;
}

export function buildSchedulingDraftPreflight(
  input: BuildSchedulingDraftPreflightInput,
): SchedulingDraftPreflightResult {
  const slots = input.demandPlan.requirements.map((requirement) =>
    buildSchedulingDraftSlot({
      requirement,
      employees: input.employees,
      availabilityRange: input.availabilityRange,
      exceptionRules: input.exceptionRules,
    }),
  );

  const blockedSlots = slots.filter((slot) => slot.status === "no_candidates").length;
  const shortSlots = slots.filter((slot) => slot.status === "short_on_candidates").length;
  const readySlots = slots.filter((slot) => slot.status === "covered_by_candidates").length;
  const warnings = slots.map(slotWarning).filter((message): message is string => Boolean(message));
  const blockers = input.analyzer.blockingIssues.map((issue) => issue.message);

  if (!input.analyzer.canGenerateDraft) {
    return {
      status: "blocked",
      slots,
      totalSlots: slots.length,
      readySlots,
      shortSlots,
      blockedSlots,
      warnings,
      blockers,
    };
  }

  if (blockedSlots > 0 || shortSlots > 0) {
    return {
      status: "blocked",
      slots,
      totalSlots: slots.length,
      readySlots,
      shortSlots,
      blockedSlots,
      warnings,
      blockers: [...blockers, "One or more demand requirements do not have enough usable candidates."],
    };
  }

  return {
    status: "ready_for_manual_draft",
    slots,
    totalSlots: slots.length,
    readySlots,
    shortSlots,
    blockedSlots,
    warnings,
    blockers,
  };
}
