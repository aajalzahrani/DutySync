import type { SchedulingDemandPlan, SchedulingDemandShift } from "./schedulingDemandTypes";
import type { SchedulingDraftSchedule } from "./schedulingDraftTypes";

export interface SchedulingEmployeeWorkloadSummary {
  employeeId: string;
  totalAssignments: number;
  uniqueDates: number;
  shiftCounts: Record<SchedulingDemandShift, number>;
}

export interface SchedulingDraftWorkloadSummary {
  draftId: string;
  totalAssignedEmployees: number;
  maxAssignments: number;
  minAssignments: number;
  imbalance: number;
  employees: SchedulingEmployeeWorkloadSummary[];
}

function emptyShiftCounts(): Record<SchedulingDemandShift, number> {
  return {
    day: 0,
    evening: 0,
    night: 0,
    custom: 0,
  };
}

export function summarizeSchedulingDraftWorkload(
  draft: SchedulingDraftSchedule,
  demandPlan: SchedulingDemandPlan,
): SchedulingDraftWorkloadSummary {
  const byEmployee = new Map<string, { dates: Set<string>; shiftCounts: Record<SchedulingDemandShift, number>; total: number }>();

  for (const assignment of draft.assignments) {
    const requirement = demandPlan.requirements.find((item) => item.id === assignment.requirementId);
    if (!requirement) continue;

    const current = byEmployee.get(assignment.employeeId) ?? {
      dates: new Set<string>(),
      shiftCounts: emptyShiftCounts(),
      total: 0,
    };

    current.total += 1;
    current.dates.add(requirement.date);
    current.shiftCounts[requirement.shift] += 1;
    byEmployee.set(assignment.employeeId, current);
  }

  const employees = [...byEmployee.entries()]
    .map(([employeeId, value]) => ({
      employeeId,
      totalAssignments: value.total,
      uniqueDates: value.dates.size,
      shiftCounts: value.shiftCounts,
    }))
    .sort((left, right) => left.employeeId.localeCompare(right.employeeId));

  const assignmentCounts = employees.map((employee) => employee.totalAssignments);
  const maxAssignments = assignmentCounts.length > 0 ? Math.max(...assignmentCounts) : 0;
  const minAssignments = assignmentCounts.length > 0 ? Math.min(...assignmentCounts) : 0;

  return {
    draftId: draft.id,
    totalAssignedEmployees: employees.length,
    maxAssignments,
    minAssignments,
    imbalance: maxAssignments - minAssignments,
    employees,
  };
}
