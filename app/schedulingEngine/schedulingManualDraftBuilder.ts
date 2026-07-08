import type { SchedulingDemandPlan, SchedulingDemandRequirement } from "./schedulingDemandTypes";
import type {
  SchedulingDraftCandidate,
  SchedulingDraftPreflightResult,
  SchedulingDraftSchedule,
  SchedulingManualDraftAssignment,
} from "./schedulingDraftTypes";

export interface CreateSchedulingDraftScheduleInput {
  id: string;
  demandPlanId: string;
  createdAt: string;
  createdBy: string;
}

export interface SchedulingManualAssignmentInput {
  draft: SchedulingDraftSchedule;
  demandPlan: SchedulingDemandPlan;
  preflight: SchedulingDraftPreflightResult;
  requirementId: string;
  employeeId: string;
  assignedBy: string;
  assignedAt: string;
  note?: string;
}

export interface SchedulingManualAssignmentResult {
  draft: SchedulingDraftSchedule;
  assignment?: SchedulingManualDraftAssignment;
  status: "assigned" | "blocked";
  blockers: string[];
  warnings: string[];
}

export function createSchedulingDraftSchedule(
  input: CreateSchedulingDraftScheduleInput,
): SchedulingDraftSchedule {
  return {
    id: input.id,
    demandPlanId: input.demandPlanId,
    status: "draft",
    assignments: [],
    createdAt: input.createdAt,
    createdBy: input.createdBy,
  };
}

function findRequirement(
  demandPlan: SchedulingDemandPlan,
  requirementId: string,
): SchedulingDemandRequirement | undefined {
  return demandPlan.requirements.find((requirement) => requirement.id === requirementId);
}

function findCandidate(
  preflight: SchedulingDraftPreflightResult,
  requirementId: string,
  employeeId: string,
): SchedulingDraftCandidate | undefined {
  const slot = preflight.slots.find((item) => item.requirement.id === requirementId);
  return slot?.candidates.find((candidate) => candidate.employeeId === employeeId);
}

function countRequirementAssignments(
  draft: SchedulingDraftSchedule,
  requirementId: string,
): number {
  return draft.assignments.filter((assignment) => assignment.requirementId === requirementId).length;
}

function hasSameRequirementAssignment(
  draft: SchedulingDraftSchedule,
  requirementId: string,
  employeeId: string,
): boolean {
  return draft.assignments.some(
    (assignment) => assignment.requirementId === requirementId && assignment.employeeId === employeeId,
  );
}

function hasSameDateShiftAssignment(
  input: SchedulingManualAssignmentInput,
  targetRequirement: SchedulingDemandRequirement,
): boolean {
  return input.draft.assignments.some((assignment) => {
    if (assignment.employeeId !== input.employeeId) return false;
    const assignedRequirement = findRequirement(input.demandPlan, assignment.requirementId);
    if (!assignedRequirement) return false;
    return assignedRequirement.date === targetRequirement.date && assignedRequirement.shift === targetRequirement.shift;
  });
}

export function applySchedulingManualAssignment(
  input: SchedulingManualAssignmentInput,
): SchedulingManualAssignmentResult {
  const blockers: string[] = [];
  const warnings: string[] = [];

  if (input.preflight.status === "blocked") {
    blockers.push("Draft preflight is blocked. Resolve preflight blockers before assigning employees.");
  }

  const requirement = findRequirement(input.demandPlan, input.requirementId);
  if (!requirement) {
    blockers.push(`Requirement ${input.requirementId} was not found in the demand plan.`);
  }

  const candidate = findCandidate(input.preflight, input.requirementId, input.employeeId);
  if (!candidate) {
    blockers.push(`Employee ${input.employeeId} is not in the candidate pool for requirement ${input.requirementId}.`);
  } else if (candidate.status === "blocked") {
    blockers.push(`Employee ${input.employeeId} is blocked for requirement ${input.requirementId}.`);
  } else if (candidate.status === "warning") {
    warnings.push(`Employee ${input.employeeId} has warnings for requirement ${input.requirementId}.`);
  }

  if (requirement) {
    if (hasSameRequirementAssignment(input.draft, input.requirementId, input.employeeId)) {
      blockers.push(`Employee ${input.employeeId} is already assigned to requirement ${input.requirementId}.`);
    }

    if (countRequirementAssignments(input.draft, input.requirementId) >= requirement.requiredCount) {
      blockers.push(`Requirement ${input.requirementId} already has its required coverage.`);
    }

    if (hasSameDateShiftAssignment(input, requirement)) {
      blockers.push(`Employee ${input.employeeId} already has an assignment on ${requirement.date} ${requirement.shift}.`);
    }
  }

  if (blockers.length > 0) {
    return {
      draft: input.draft,
      status: "blocked",
      blockers,
      warnings,
    };
  }

  const assignment: SchedulingManualDraftAssignment = {
    requirementId: input.requirementId,
    employeeId: input.employeeId,
    assignedBy: input.assignedBy,
    assignedAt: input.assignedAt,
    note: input.note,
  };

  return {
    draft: {
      ...input.draft,
      assignments: [...input.draft.assignments, assignment],
    },
    assignment,
    status: "assigned",
    blockers,
    warnings,
  };
}
