import type { SchedulingDemandPlan } from "./schedulingDemandTypes";
import {
  applySchedulingManualAssignment,
  createSchedulingDraftSchedule,
  type SchedulingManualAssignmentResult,
} from "./schedulingManualDraftBuilder";
import type {
  SchedulingDraftCandidate,
  SchedulingDraftPreflightResult,
  SchedulingDraftSchedule,
} from "./schedulingDraftTypes";

export interface SchedulingAutoFillDraftInput {
  draftId: string;
  demandPlan: SchedulingDemandPlan;
  preflight: SchedulingDraftPreflightResult;
  createdAt: string;
  createdBy: string;
  fillMode?: "minimum" | "required";
}

export interface SchedulingAutoFillDraftResult {
  draft: SchedulingDraftSchedule;
  status: "filled" | "partial" | "blocked";
  attemptedRequirements: number;
  assignedCount: number;
  blockedCount: number;
  warningCount: number;
  blockers: string[];
  warnings: string[];
}

function sortCandidates(candidates: readonly SchedulingDraftCandidate[]): SchedulingDraftCandidate[] {
  return [...candidates].sort((left, right) => {
    const leftRank = left.status === "eligible" ? 0 : left.status === "warning" ? 1 : 2;
    const rightRank = right.status === "eligible" ? 0 : right.status === "warning" ? 1 : 2;
    if (leftRank !== rightRank) return leftRank - rightRank;
    return left.employeeId.localeCompare(right.employeeId);
  });
}

function requirementTargetCount(requiredCount: number, minimumCount: number, fillMode: "minimum" | "required"): number {
  return fillMode === "minimum" ? minimumCount : requiredCount;
}

export function autoFillSchedulingDraft(input: SchedulingAutoFillDraftInput): SchedulingAutoFillDraftResult {
  let draft = createSchedulingDraftSchedule({
    id: input.draftId,
    demandPlanId: input.demandPlan.id,
    createdAt: input.createdAt,
    createdBy: input.createdBy,
  });

  const blockers: string[] = [];
  const warnings: string[] = [];
  let assignedCount = 0;
  let blockedCount = 0;
  let warningCount = 0;

  if (input.preflight.status === "blocked") {
    return {
      draft: { ...draft, status: "blocked" },
      status: "blocked",
      attemptedRequirements: 0,
      assignedCount,
      blockedCount: input.preflight.blockedSlots,
      warningCount: input.preflight.warnings.length,
      blockers: [...input.preflight.blockers, "Draft preflight is blocked. Auto-fill was not started."],
      warnings: input.preflight.warnings,
    };
  }

  const fillMode = input.fillMode ?? "required";

  for (const slot of input.preflight.slots) {
    const targetCount = requirementTargetCount(slot.requirement.requiredCount, slot.requirement.minimumCount, fillMode);
    const candidates = sortCandidates([...slot.eligibleCandidates, ...slot.warningCandidates]);

    for (const candidate of candidates) {
      const currentRequirementCount = draft.assignments.filter(
        (assignment) => assignment.requirementId === slot.requirement.id,
      ).length;

      if (currentRequirementCount >= targetCount) {
        break;
      }

      const result: SchedulingManualAssignmentResult = applySchedulingManualAssignment({
        draft,
        demandPlan: input.demandPlan,
        preflight: input.preflight,
        requirementId: slot.requirement.id,
        employeeId: candidate.employeeId,
        assignedBy: input.createdBy,
        assignedAt: input.createdAt,
        note: "Auto-fill local draft v1",
      });

      if (result.status === "assigned") {
        draft = result.draft;
        assignedCount += 1;
        if (result.warnings.length > 0 || candidate.status === "warning") {
          warningCount += 1;
          warnings.push(...result.warnings);
        }
      } else {
        blockedCount += 1;
        blockers.push(...result.blockers);
        warnings.push(...result.warnings);
      }
    }

    const finalRequirementCount = draft.assignments.filter(
      (assignment) => assignment.requirementId === slot.requirement.id,
    ).length;

    if (finalRequirementCount < slot.requirement.minimumCount) {
      blockers.push(`Requirement ${slot.requirement.id} could not reach minimum coverage during auto-fill.`);
    } else if (finalRequirementCount < slot.requirement.requiredCount) {
      warnings.push(`Requirement ${slot.requirement.id} is below required coverage after auto-fill.`);
    }
  }

  const status: SchedulingAutoFillDraftResult["status"] =
    blockers.length > 0 ? "blocked" : warnings.length > 0 ? "partial" : "filled";

  return {
    draft: {
      ...draft,
      status: status === "blocked" ? "blocked" : "review",
    },
    status,
    attemptedRequirements: input.preflight.slots.length,
    assignedCount,
    blockedCount,
    warningCount,
    blockers,
    warnings,
  };
}
