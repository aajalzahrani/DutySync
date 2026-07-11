import { calculateLedgerWeekendFairness } from './schedulingAvailabilityLedger';
import type { DailyCoverageRequirement, EmployeeAvailabilityLedger, EmployeeCapacity, EmployeeScheduleSummary, ManualEdit, ScheduleAssignment, SchedulingIssue, SchedulingReport, SchedulingSettings, SurplusAllocation, WorkforceClassification } from './schedulingBusinessTypes';

function weekendScore(assignments: ScheduleAssignment[], startDate: string, endDate: string, weekendDays: [number, number], excludedDates: string[] = []): number {
  const worked = new Set(assignments.map((item) => item.date));
  const excluded = new Set(excludedDates);
  let score = 0;
  const start = Date.parse(`${startDate}T00:00:00Z`); const end = Date.parse(`${endDate}T00:00:00Z`);
  for (let time = start; time <= end; time += 86_400_000) {
    const date = new Date(time); if (date.getUTCDay() !== weekendDays[0]) continue;
    const first = date.toISOString().slice(0, 10); const second = new Date(time + 86_400_000).toISOString().slice(0, 10);
    if (excluded.has(first) || excluded.has(second)) continue;
    if (!worked.has(first) && !worked.has(second)) score += 1; else if (!worked.has(first) || !worked.has(second)) score += 0.5;
  }
  return score;
}

export function buildSchedulingReport(input: {
  workforce: WorkforceClassification;
  capacities: EmployeeCapacity[];
  assignments: ScheduleAssignment[];
  preCrossCoverageAssignments?: ScheduleAssignment[];
  requirements: DailyCoverageRequirement[];
  settings: SchedulingSettings;
  issues: SchedulingIssue[];
  manualEdits: ManualEdit[];
  startDate: string;
  endDate: string;
  surplusAllocation: SurplusAllocation;
  rejectedCrossCoverageReasons?: Record<string, number>;
  availabilityLedgers?: Record<string, EmployeeAvailabilityLedger>;
}): SchedulingReport {
  const preCrossCoverageAssignments = input.preCrossCoverageAssignments || input.assignments.filter((item) => !item.isCrossCoverage);
  const coverage = input.requirements.map((requirement) => {
    const assigned = input.assignments.filter((item) => item.date === requirement.date && item.shift === requirement.shift && item.workforceGroup === requirement.workforceGroup && item.unit === requirement.unit).length;
    const assignedBeforeCross = preCrossCoverageAssignments.filter((item) => item.date === requirement.date && item.shift === requirement.shift && item.workforceGroup === requirement.workforceGroup && item.unit === requirement.unit).length;
    return { requirementId: requirement.requirementId, date: requirement.date, shift: requirement.shift, unit: requirement.unit, minimum: requirement.minimum, maximum: requirement.maximum, assigned, shortageBeforeCrossCoverage: Math.max(0, requirement.minimum - assignedBeforeCross), minimumShortage: Math.max(0, requirement.minimum - assigned), maximumOpportunity: Math.max(0, requirement.maximum - assigned), primaryReason: assigned < requirement.minimum ? 'Safe available capacity was insufficient after leave, plans, restrictions, employment dates, and block rules.' : null };
  });
  const employeeSummaries: EmployeeScheduleSummary[] = input.capacities.map((capacity) => {
    const rows = input.assignments.filter((item) => item.employeeId === capacity.employeeId);
    const employee = input.workforce.included.find((item) => item.employeeId === capacity.employeeId);
    const ledger = input.availabilityLedgers?.[capacity.employeeId];
    const fairness = ledger ? calculateLedgerWeekendFairness({ ledger, workedDates: rows.map((item) => item.date), weekendDays: input.settings.weekendDays }) : null;
    const shiftDurationHours = capacity.shiftDurationHours || input.settings.shiftDurationHours;
    return { employeeId: capacity.employeeId, employeeName: capacity.employeeName, workforceGroup: capacity.workforceGroup, homeArea: capacity.workforceGroup, activeStart: capacity.activeStart, activeEnd: capacity.activeEnd, crossCoverageShifts: rows.filter((item) => item.isCrossCoverage).length, exactTargetHours: capacity.exactTargetHours, weeklyTargetSource: capacity.weeklyTargetSource, weeklyTargetSetting: capacity.weeklyTargetSetting, roundedTargetShifts: capacity.roundedTargetShifts, scheduledShifts: rows.length, scheduledHours: rows.length * shiftDurationHours, remainingHours: capacity.exactTargetHours - rows.length * shiftDurationHours, leaveHours: capacity.leaveHours, otherPlanHours: capacity.otherPlanHours, periodExclusionHours: capacity.periodExclusionHours, fullExclusionHours: capacity.fullExclusionHours, plannedLeaveRequestedHours: capacity.plannedLeaveRequestedHours, plannedLeaveAppliedHours: capacity.plannedLeaveAppliedHours, capacityReductionRequestedHours: capacity.capacityReductionRequestedHours, capacityReductionAppliedHours: capacity.capacityReductionAppliedHours, overlapSuppressedHours: capacity.overlapSuppressedHours, weekendScore: fairness?.score ?? weekendScore(rows, capacity.activeStart, capacity.activeEnd, input.settings.weekendDays, employee?.participationExcludedDates), weekendOpportunities: fairness?.opportunities, earnedFullWeekends: fairness?.earnedFullWeekends, earnedHalfWeekends: fairness?.earnedHalfWeekends, neutralWeekends: fairness?.neutralWeekends, shiftMode: rows[0]?.shift || 'Day', codes: [...new Set(rows.map((item) => item.code))], workBlockViolations: input.issues.filter((item) => item.employeeId === capacity.employeeId && item.issueId.startsWith('work-block:')).length, offBlockViolations: input.issues.filter((item) => item.employeeId === capacity.employeeId && item.issueId.startsWith('off-block:')).length, transitionViolations: input.issues.filter((item) => item.employeeId === capacity.employeeId && item.issueId.startsWith('transition:')).length };
  });
  const minimumRequiredShifts = input.requirements.reduce((sum, item) => sum + item.minimum, 0);
  const maximumDesiredShifts = input.requirements.reduce((sum, item) => sum + item.maximum, 0);
  const roundedShifts = input.capacities.reduce((sum, item) => sum + item.roundedTargetShifts, 0);
  const crossAssignments = input.assignments.filter((item) => item.isCrossCoverage);
  const shortageBefore = coverage.reduce((sum, item) => sum + (item.shortageBeforeCrossCoverage || 0), 0);
  const shortageAfter = coverage.reduce((sum, item) => sum + item.minimumShortage, 0);
  const areaBreakdown = Object.fromEntries((['CC', 'GC'] as const).map((area) => [area, {
    employees: input.capacities.filter((item) => item.workforceGroup === area).length,
    assignments: input.assignments.filter((item) => (item.homeArea || item.workforceGroup) === area).length,
    crossCoverageOut: crossAssignments.filter((item) => item.homeArea === area).length,
    crossCoverageIn: crossAssignments.filter((item) => item.assignedArea === area || item.workforceGroup === area).length,
    shortageBefore: coverage.filter((item) => input.requirements.find((requirement) => requirement.requirementId === item.requirementId)?.workforceGroup === area).reduce((sum, item) => sum + (item.shortageBeforeCrossCoverage || 0), 0),
    shortageAfter: coverage.filter((item) => input.requirements.find((requirement) => requirement.requirementId === item.requirementId)?.workforceGroup === area).reduce((sum, item) => sum + item.minimumShortage, 0),
    weekendBelowMinimum: employeeSummaries.filter((item) => {
      if (item.homeArea !== area) return false;
      const capacity = input.capacities.find((candidate) => candidate.employeeId === item.employeeId);
      return item.weekendScore < (capacity?.resolvedSettings?.minimumWeekendScore.value ?? input.settings.minimumWeekendScore);
    }).length,
  }])) as SchedulingReport['areaBreakdown'];
  return {
    workforce: { cc: input.workforce.ccCount, gc: input.workforce.gcCount, excluded: input.workforce.excluded.length, needsReview: input.workforce.needsReview.length },
    capacity: { exactHours: input.capacities.reduce((sum, item) => sum + item.exactTargetHours, 0), roundedShifts, roundingBalanceHours: input.capacities.reduce((sum, item) => sum + item.roundingBalanceHours, 0), periodExclusionHours: input.capacities.reduce((sum, item) => sum + item.periodExclusionHours, 0), fullExclusionHours: input.capacities.reduce((sum, item) => sum + (item.fullExclusionHours || 0), 0), plannedLeaveRequestedHours: input.capacities.reduce((sum, item) => sum + (item.plannedLeaveRequestedHours || 0), 0), plannedLeaveAppliedHours: input.capacities.reduce((sum, item) => sum + (item.plannedLeaveAppliedHours || 0), 0), capacityReductionRequestedHours: input.capacities.reduce((sum, item) => sum + (item.capacityReductionRequestedHours || 0), 0), capacityReductionAppliedHours: input.capacities.reduce((sum, item) => sum + (item.capacityReductionAppliedHours || 0), 0), overlapSuppressedHours: input.capacities.reduce((sum, item) => sum + (item.overlapSuppressedHours || 0), 0) },
    coverage, minimumRequiredShifts, maximumDesiredShifts, initialSurplus: Math.max(0, roundedShifts - minimumRequiredShifts), initialShortage: Math.max(0, minimumRequiredShifts - roundedShifts), surplusAllocation: input.surplusAllocation,
    leaveHours: input.capacities.reduce((sum, item) => sum + item.leaveHours, 0), otherPlanHours: input.capacities.reduce((sum, item) => sum + item.otherPlanHours, 0), assignmentsGenerated: input.assignments.length, employeeSummaries, issues: input.issues, manualOverrides: input.manualEdits,
    crossCoverage: { mode: input.settings.crossCoverageMode, shortageBefore, shortageAfter, ccToGcAssignments: crossAssignments.filter((item) => item.crossCoverageDirection === 'CC to GC').length, gcToCcAssignments: crossAssignments.filter((item) => item.crossCoverageDirection === 'GC to CC').length, employeesUsed: new Set(crossAssignments.map((item) => item.employeeId)).size, rejectedCandidateReasons: input.rejectedCrossCoverageReasons || {} },
    areaBreakdown,
  };
}
