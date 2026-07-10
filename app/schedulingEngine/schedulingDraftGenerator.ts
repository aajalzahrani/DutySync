import type {
  SchedulingCapacityReport,
  SchedulingCapacitySlotReport,
  SchedulingDraftAssignment,
  SchedulingDraftGenerationResult,
  SchedulingEmployeeInput,
} from "./schedulingCoreTypes";

function assignmentId(slot: SchedulingCapacitySlotReport, employee: SchedulingEmployeeInput, index: number): string {
  return `${slot.slotId}:${employee.employeeId}:${index}`;
}

function isSameDateShift(left: SchedulingDraftAssignment, right: SchedulingCapacitySlotReport): boolean {
  return left.employeeId && left.date === right.date && left.shift === right.shift;
}

function sortCandidates(
  candidates: readonly SchedulingEmployeeInput[],
  assignmentCounts: Record<string, number>,
): SchedulingEmployeeInput[] {
  return [...candidates].sort((left, right) => {
    const countDiff = (assignmentCounts[left.employeeId] || 0) - (assignmentCounts[right.employeeId] || 0);
    if (countDiff !== 0) return countDiff;
    return left.employeeName.localeCompare(right.employeeName) || left.employeeId.localeCompare(right.employeeId);
  });
}

export function generateDeterministicSchedulingDraft(report: SchedulingCapacityReport): SchedulingDraftGenerationResult {
  const assignments: SchedulingDraftAssignment[] = [];
  const targetHourSummary: Record<string, number> = {};
  const assignmentCounts: Record<string, number> = {};
  const warnings: string[] = [];
  const violations = [];
  const unfilledSlots = [];

  for (const slot of report.slots) {
    let assignedCount = 0;
    const candidates = sortCandidates(slot.availableEmployees, assignmentCounts);

    for (const candidate of candidates) {
      if (assignedCount >= slot.requiredCount) break;
      if (assignments.some((assignment) => isSameDateShift(assignment, slot) && assignment.employeeId === candidate.employeeId)) {
        continue;
      }
      const hours = slot.shift === "Night" ? 12 : candidate.scheduleType === "9H" ? 9 : candidate.scheduleType === "6H" ? 6 : 12;
      assignments.push({
        assignmentId: assignmentId(slot, candidate, assignedCount),
        date: slot.date,
        shift: slot.shift,
        area: slot.area,
        code: slot.code,
        employeeId: candidate.employeeId,
        employeeName: candidate.employeeName,
      });
      assignmentCounts[candidate.employeeId] = (assignmentCounts[candidate.employeeId] || 0) + 1;
      targetHourSummary[candidate.employeeId] = (targetHourSummary[candidate.employeeId] || 0) + hours;
      assignedCount += 1;
    }

    if (assignedCount < slot.requiredCount) {
      unfilledSlots.push({
        slotId: slot.slotId,
        date: slot.date,
        shift: slot.shift,
        area: slot.area,
        code: slot.code,
        requiredCount: slot.requiredCount,
        assignedCount,
        missingCount: slot.requiredCount - assignedCount,
        reasons: slot.reasons.length ? slot.reasons : ["Not enough eligible available employees."],
      });
      warnings.push(`${slot.date} ${slot.shift} ${slot.area} ${slot.code} is short by ${slot.requiredCount - assignedCount}.`);
    }
  }

  const counts = Object.values(assignmentCounts);

  return {
    assignments,
    unfilledSlots,
    warnings,
    violations,
    fairnessSummary: {
      assignedEmployees: counts.length,
      maxAssignments: counts.length ? Math.max(...counts) : 0,
      minAssignments: counts.length ? Math.min(...counts) : 0,
    },
    targetHourSummary,
    coverageSummary: {
      totalDemandSlots: report.slots.length,
      totalRequiredCount: report.totalRequiredCount,
      totalAssignments: assignments.length,
      unfilledSlotCount: unfilledSlots.length,
    },
  };
}
