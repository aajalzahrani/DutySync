import type { SchedulingDemandPlan } from "./schedulingDemandTypes";
import type {
  SchedulingDraftCandidate,
  SchedulingDraftPreflightResult,
  SchedulingDraftSchedule,
  SchedulingManualDraftAssignment,
} from "./schedulingDraftTypes";

export type SchedulingDraftConflictSeverity = "warning" | "blocking";

export interface SchedulingDraftConflict {
  severity: SchedulingDraftConflictSeverity;
  type:
    | "duplicate_requirement_assignment"
    | "same_date_shift_assignment"
    | "blocked_candidate_assignment"
    | "missing_candidate_assignment"
    | "warning_candidate_assignment";
  employeeId: string;
  requirementId: string;
  message: string;
}

export interface SchedulingDraftConflictReport {
  draftId: string;
  totalConflicts: number;
  blockingConflicts: number;
  warningConflicts: number;
  canProceedToReview: boolean;
  conflicts: SchedulingDraftConflict[];
}

function findRequirement(demandPlan: SchedulingDemandPlan, requirementId: string) {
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

function assignmentKey(assignment: SchedulingManualDraftAssignment): string {
  return `${assignment.requirementId}::${assignment.employeeId}`;
}

export function detectSchedulingDraftConflicts(
  draft: SchedulingDraftSchedule,
  demandPlan: SchedulingDemandPlan,
  preflight: SchedulingDraftPreflightResult,
): SchedulingDraftConflictReport {
  const conflicts: SchedulingDraftConflict[] = [];
  const seenRequirementAssignments = new Set<string>();

  for (const assignment of draft.assignments) {
    const key = assignmentKey(assignment);
    if (seenRequirementAssignments.has(key)) {
      conflicts.push({
        severity: "blocking",
        type: "duplicate_requirement_assignment",
        employeeId: assignment.employeeId,
        requirementId: assignment.requirementId,
        message: `Employee ${assignment.employeeId} is assigned more than once to requirement ${assignment.requirementId}.`,
      });
    }
    seenRequirementAssignments.add(key);

    const candidate = findCandidate(preflight, assignment.requirementId, assignment.employeeId);
    if (!candidate) {
      conflicts.push({
        severity: "blocking",
        type: "missing_candidate_assignment",
        employeeId: assignment.employeeId,
        requirementId: assignment.requirementId,
        message: `Employee ${assignment.employeeId} is not in the candidate pool for requirement ${assignment.requirementId}.`,
      });
    } else if (candidate.status === "blocked") {
      conflicts.push({
        severity: "blocking",
        type: "blocked_candidate_assignment",
        employeeId: assignment.employeeId,
        requirementId: assignment.requirementId,
        message: `Employee ${assignment.employeeId} is blocked for requirement ${assignment.requirementId}.`,
      });
    } else if (candidate.status === "warning") {
      conflicts.push({
        severity: "warning",
        type: "warning_candidate_assignment",
        employeeId: assignment.employeeId,
        requirementId: assignment.requirementId,
        message: `Employee ${assignment.employeeId} has warnings for requirement ${assignment.requirementId}.`,
      });
    }
  }

  for (let leftIndex = 0; leftIndex < draft.assignments.length; leftIndex += 1) {
    const left = draft.assignments[leftIndex];
    const leftRequirement = findRequirement(demandPlan, left.requirementId);
    if (!leftRequirement) continue;

    for (let rightIndex = leftIndex + 1; rightIndex < draft.assignments.length; rightIndex += 1) {
      const right = draft.assignments[rightIndex];
      if (left.employeeId !== right.employeeId) continue;
      const rightRequirement = findRequirement(demandPlan, right.requirementId);
      if (!rightRequirement) continue;

      if (leftRequirement.date === rightRequirement.date && leftRequirement.shift === rightRequirement.shift) {
        conflicts.push({
          severity: "blocking",
          type: "same_date_shift_assignment",
          employeeId: left.employeeId,
          requirementId: right.requirementId,
          message: `Employee ${left.employeeId} has more than one assignment on ${leftRequirement.date} ${leftRequirement.shift}.`,
        });
      }
    }
  }

  const blockingConflicts = conflicts.filter((conflict) => conflict.severity === "blocking").length;
  const warningConflicts = conflicts.filter((conflict) => conflict.severity === "warning").length;

  return {
    draftId: draft.id,
    totalConflicts: conflicts.length,
    blockingConflicts,
    warningConflicts,
    canProceedToReview: blockingConflicts === 0,
    conflicts,
  };
}
