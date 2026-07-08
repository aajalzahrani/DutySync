import type { AvailabilityRangeEvaluationResult } from "./availabilityRangeEvaluator";
import { evaluateSchedulingExceptions } from "./schedulingExceptionEvaluator";
import type { SchedulingExceptionRule } from "./schedulingExceptions";
import type { SchedulingDemandRequirement } from "./schedulingDemandTypes";
import type {
  SchedulingDraftCandidate,
  SchedulingDraftEmployeeProfile,
  SchedulingDraftSlot,
} from "./schedulingDraftTypes";

export interface BuildSchedulingCandidatePoolInput {
  requirement: SchedulingDemandRequirement;
  employees: readonly SchedulingDraftEmployeeProfile[];
  availabilityRange: AvailabilityRangeEvaluationResult;
  exceptionRules: readonly SchedulingExceptionRule[];
}

function hasRequiredSkills(
  employee: SchedulingDraftEmployeeProfile,
  requirement: SchedulingDemandRequirement,
): boolean {
  const requiredSkills = requirement.skillIds ?? [];
  if (requiredSkills.length === 0) return true;

  const employeeSkills = new Set(employee.skillIds ?? []);
  return requiredSkills.every((skillId) => employeeSkills.has(skillId));
}

function findEmployeeAvailability(
  availabilityRange: AvailabilityRangeEvaluationResult,
  employeeId: string,
  date: string,
) {
  const dateResult = availabilityRange.dates.find((item) => item.date === date);
  return dateResult?.employees.find((employee) => employee.employeeId === employeeId);
}

export function buildSchedulingCandidateForRequirement(
  input: BuildSchedulingCandidatePoolInput,
  employee: SchedulingDraftEmployeeProfile,
): SchedulingDraftCandidate {
  const reasons: string[] = [];
  const availability = findEmployeeAvailability(
    input.availabilityRange,
    employee.employeeId,
    input.requirement.date,
  );

  const matchedHomeGroup = !employee.homeGroup || employee.homeGroup === input.requirement.homeGroup;
  const matchedSkills = hasRequiredSkills(employee, input.requirement);

  if (!matchedHomeGroup) {
    reasons.push("Employee home group does not match demand home group.");
  }

  if (!matchedSkills) {
    reasons.push("Employee is missing one or more required skills.");
  }

  if (availability?.status === "blocked") {
    reasons.push("Employee has a blocking availability rule on this date.");
  } else if (availability?.status === "warning") {
    reasons.push("Employee has an availability warning on this date.");
  }

  const exceptionEvaluation = evaluateSchedulingExceptions({
    employeeId: employee.employeeId,
    date: input.requirement.date,
    codeId: input.requirement.codeId,
    areaId: input.requirement.areaId,
    shiftId: input.requirement.shift,
    rules: input.exceptionRules,
  });

  if (exceptionEvaluation.status === "blocked") {
    reasons.push("Employee has a blocking scheduling exception for this requirement.");
  } else if (exceptionEvaluation.status === "warning") {
    reasons.push("Employee has a scheduling exception warning for this requirement.");
  }

  const blocked =
    !matchedHomeGroup ||
    !matchedSkills ||
    availability?.status === "blocked" ||
    exceptionEvaluation.status === "blocked";

  const warning = availability?.status === "warning" || exceptionEvaluation.status === "warning";

  return {
    employeeId: employee.employeeId,
    displayName: employee.displayName,
    status: blocked ? "blocked" : warning ? "warning" : "eligible",
    reasons,
    matchedHomeGroup,
    matchedSkills,
  };
}

export function buildSchedulingDraftSlot(
  input: BuildSchedulingCandidatePoolInput,
): SchedulingDraftSlot {
  const candidates = input.employees.map((employee) =>
    buildSchedulingCandidateForRequirement(input, employee),
  );

  const eligibleCandidates = candidates.filter((candidate) => candidate.status === "eligible");
  const warningCandidates = candidates.filter((candidate) => candidate.status === "warning");
  const blockedCandidates = candidates.filter((candidate) => candidate.status === "blocked");
  const usableCandidateCount = eligibleCandidates.length + warningCandidates.length;

  const status =
    usableCandidateCount === 0
      ? "no_candidates"
      : usableCandidateCount < input.requirement.minimumCount
        ? "short_on_candidates"
        : "covered_by_candidates";

  return {
    requirement: input.requirement,
    candidates,
    eligibleCandidates,
    warningCandidates,
    blockedCandidates,
    status,
  };
}
