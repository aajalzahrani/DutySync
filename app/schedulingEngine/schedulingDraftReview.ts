import type { SchedulingDemandPlan } from "./schedulingDemandTypes";
import type {
  SchedulingDraftCandidate,
  SchedulingDraftPreflightResult,
  SchedulingDraftSchedule,
} from "./schedulingDraftTypes";

export interface SchedulingDraftRequirementReview {
  requirementId: string;
  assignedCount: number;
  minimumCount: number;
  requiredCount: number;
  missingMinimumCount: number;
  missingRequiredCount: number;
  assignedEmployeeIds: string[];
  warningEmployeeIds: string[];
  blockedEmployeeIds: string[];
  status: "covered" | "below_required" | "below_minimum";
}

export interface SchedulingDraftReviewSummary {
  draftId: string;
  demandPlanId: string;
  totalRequirements: number;
  totalAssignments: number;
  coveredRequirements: number;
  belowRequiredRequirements: number;
  belowMinimumRequirements: number;
  warningAssignments: number;
  blockedAssignments: number;
  blockers: string[];
  warnings: string[];
  status: "ready_for_review" | "needs_attention" | "blocked";
  requirements: SchedulingDraftRequirementReview[];
}

function findCandidate(
  preflight: SchedulingDraftPreflightResult,
  requirementId: string,
  employeeId: string,
): SchedulingDraftCandidate | undefined {
  const slot = preflight.slots.find((item) => item.requirement.id === requirementId);
  return slot?.candidates.find((candidate) => candidate.employeeId === employeeId);
}

export function summarizeSchedulingDraftReview(
  draft: SchedulingDraftSchedule,
  demandPlan: SchedulingDemandPlan,
  preflight: SchedulingDraftPreflightResult,
): SchedulingDraftReviewSummary {
  const blockers: string[] = [];
  const warnings: string[] = [];
  let warningAssignments = 0;
  let blockedAssignments = 0;

  const requirements: SchedulingDraftRequirementReview[] = demandPlan.requirements.map((requirement) => {
    const assignments = draft.assignments.filter(
      (assignment) => assignment.requirementId === requirement.id,
    );
    const warningEmployeeIds: string[] = [];
    const blockedEmployeeIds: string[] = [];

    for (const assignment of assignments) {
      const candidate = findCandidate(preflight, requirement.id, assignment.employeeId);
      if (!candidate) {
        blockedAssignments += 1;
        blockedEmployeeIds.push(assignment.employeeId);
        blockers.push(`Employee ${assignment.employeeId} is not a candidate for requirement ${requirement.id}.`);
        continue;
      }

      if (candidate.status === "blocked") {
        blockedAssignments += 1;
        blockedEmployeeIds.push(assignment.employeeId);
        blockers.push(`Employee ${assignment.employeeId} is blocked for requirement ${requirement.id}.`);
      } else if (candidate.status === "warning") {
        warningAssignments += 1;
        warningEmployeeIds.push(assignment.employeeId);
        warnings.push(`Employee ${assignment.employeeId} has warnings for requirement ${requirement.id}.`);
      }
    }

    const assignedCount = assignments.length;
    const missingMinimumCount = Math.max(0, requirement.minimumCount - assignedCount);
    const missingRequiredCount = Math.max(0, requirement.requiredCount - assignedCount);
    const status =
      missingMinimumCount > 0
        ? "below_minimum"
        : missingRequiredCount > 0
          ? "below_required"
          : "covered";

    if (missingMinimumCount > 0) {
      blockers.push(`Requirement ${requirement.id} is below minimum coverage.`);
    } else if (missingRequiredCount > 0) {
      warnings.push(`Requirement ${requirement.id} is below required coverage.`);
    }

    return {
      requirementId: requirement.id,
      assignedCount,
      minimumCount: requirement.minimumCount,
      requiredCount: requirement.requiredCount,
      missingMinimumCount,
      missingRequiredCount,
      assignedEmployeeIds: assignments.map((assignment) => assignment.employeeId),
      warningEmployeeIds,
      blockedEmployeeIds,
      status,
    };
  });

  const coveredRequirements = requirements.filter((requirement) => requirement.status === "covered").length;
  const belowRequiredRequirements = requirements.filter((requirement) => requirement.status === "below_required").length;
  const belowMinimumRequirements = requirements.filter((requirement) => requirement.status === "below_minimum").length;

  const status =
    blockers.length > 0 || belowMinimumRequirements > 0 || blockedAssignments > 0
      ? "blocked"
      : warnings.length > 0 || belowRequiredRequirements > 0 || warningAssignments > 0
        ? "needs_attention"
        : "ready_for_review";

  return {
    draftId: draft.id,
    demandPlanId: demandPlan.id,
    totalRequirements: demandPlan.requirements.length,
    totalAssignments: draft.assignments.length,
    coveredRequirements,
    belowRequiredRequirements,
    belowMinimumRequirements,
    warningAssignments,
    blockedAssignments,
    blockers,
    warnings,
    status,
    requirements,
  };
}




