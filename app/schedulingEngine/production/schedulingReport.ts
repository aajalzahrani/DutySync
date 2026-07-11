import type { DailyCoverageRequirement, EmployeeCapacity, EmployeeScheduleSummary, ManualEdit, ScheduleAssignment, SchedulingIssue, SchedulingReport, SchedulingSettings, SurplusAllocation, WorkforceClassification } from './schedulingBusinessTypes';

function weekendScore(assignments: ScheduleAssignment[], startDate: string, endDate: string, weekendDays: [number, number]): number {
  const worked = new Set(assignments.map((item) => item.date));
  let score = 0;
  const start = Date.parse(`${startDate}T00:00:00Z`); const end = Date.parse(`${endDate}T00:00:00Z`);
  for (let time = start; time <= end; time += 86_400_000) {
    const date = new Date(time); if (date.getUTCDay() !== weekendDays[0]) continue;
    const first = date.toISOString().slice(0, 10); const second = new Date(time + 86_400_000).toISOString().slice(0, 10);
    if (!worked.has(first) && !worked.has(second)) score += 1; else if (!worked.has(first) || !worked.has(second)) score += 0.5;
  }
  return score;
}

export function buildSchedulingReport(input: {
  workforce: WorkforceClassification;
  capacities: EmployeeCapacity[];
  assignments: ScheduleAssignment[];
  requirements: DailyCoverageRequirement[];
  settings: SchedulingSettings;
  issues: SchedulingIssue[];
  manualEdits: ManualEdit[];
  startDate: string;
  endDate: string;
  surplusAllocation: SurplusAllocation;
}): SchedulingReport {
  const coverage = input.requirements.map((requirement) => {
    const assigned = input.assignments.filter((item) => item.date === requirement.date && item.shift === requirement.shift && item.workforceGroup === requirement.workforceGroup && item.unit === requirement.unit).length;
    return { requirementId: requirement.requirementId, date: requirement.date, shift: requirement.shift, unit: requirement.unit, minimum: requirement.minimum, maximum: requirement.maximum, assigned, minimumShortage: Math.max(0, requirement.minimum - assigned), maximumOpportunity: Math.max(0, requirement.maximum - assigned), primaryReason: assigned < requirement.minimum ? 'Safe available capacity was insufficient after leave, plans, restrictions, and block rules.' : null };
  });
  const employeeSummaries: EmployeeScheduleSummary[] = input.capacities.map((capacity) => {
    const rows = input.assignments.filter((item) => item.employeeId === capacity.employeeId);
    return { employeeId: capacity.employeeId, employeeName: capacity.employeeName, workforceGroup: capacity.workforceGroup, exactTargetHours: capacity.exactTargetHours, roundedTargetShifts: capacity.roundedTargetShifts, scheduledShifts: rows.length, scheduledHours: rows.length * input.settings.shiftDurationHours, remainingHours: capacity.exactTargetHours - rows.length * input.settings.shiftDurationHours, leaveHours: capacity.leaveHours, otherPlanHours: capacity.otherPlanHours, weekendScore: weekendScore(rows, input.startDate, input.endDate, input.settings.weekendDays), shiftMode: rows[0]?.shift || 'Day', codes: [...new Set(rows.map((item) => item.code))], workBlockViolations: input.issues.filter((item) => item.employeeId === capacity.employeeId && item.issueId.startsWith('work-block:')).length, offBlockViolations: input.issues.filter((item) => item.employeeId === capacity.employeeId && item.issueId.startsWith('off-block:')).length, transitionViolations: input.issues.filter((item) => item.employeeId === capacity.employeeId && item.issueId.startsWith('transition:')).length };
  });
  const minimumRequiredShifts = input.requirements.reduce((sum, item) => sum + item.minimum, 0);
  const maximumDesiredShifts = input.requirements.reduce((sum, item) => sum + item.maximum, 0);
  const roundedShifts = input.capacities.reduce((sum, item) => sum + item.roundedTargetShifts, 0);
  return {
    workforce: { cc: input.workforce.ccCount, gc: input.workforce.gcCount, excluded: input.workforce.excluded.length, needsReview: input.workforce.needsReview.length },
    capacity: { exactHours: input.capacities.reduce((sum, item) => sum + item.exactTargetHours, 0), roundedShifts, roundingBalanceHours: input.capacities.reduce((sum, item) => sum + item.roundingBalanceHours, 0) },
    coverage, minimumRequiredShifts, maximumDesiredShifts, initialSurplus: Math.max(0, roundedShifts - minimumRequiredShifts), initialShortage: Math.max(0, minimumRequiredShifts - roundedShifts), surplusAllocation: input.surplusAllocation,
    leaveHours: input.capacities.reduce((sum, item) => sum + item.leaveHours, 0), otherPlanHours: input.capacities.reduce((sum, item) => sum + item.otherPlanHours, 0), assignmentsGenerated: input.assignments.length, employeeSummaries, issues: input.issues, manualOverrides: input.manualEdits,
  };
}
