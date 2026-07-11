import { calculateEmployeeCapacities } from '../app/schedulingEngine/production/schedulingCapacity';
import { buildRecommendedCodeCatalog, catalogUnits } from '../app/schedulingEngine/production/schedulingCodeCatalog';
import { buildDailyCoverageRequirements } from '../app/schedulingEngine/production/schedulingCoverage';
import { generateProductionSchedule } from '../app/schedulingEngine/production/schedulingGenerationEngine';
import { buildSchedulingReport } from '../app/schedulingEngine/production/schedulingReport';
import { RECOMMENDED_SCHEDULING_SETTINGS } from '../app/schedulingEngine/production/schedulingSettings';
import { validateProductionSchedule } from '../app/schedulingEngine/production/schedulingValidation';
import type { PreviousScheduleContext, WorkforceEmployee, WorkforceGroup } from '../app/schedulingEngine/production/schedulingBusinessTypes';

function employees(group: WorkforceGroup, count: number): WorkforceEmployee[] {
  return Array.from({ length: count }, (_, index) => ({ employeeId: `${group}${String(index + 1).padStart(4, '0')}`, employeeName: `${group} Invented ${index + 1}`, workforceGroup: group, homeArea: group, sourceWorkingArea: '(CC);#(GC)', classificationReason: 'Anonymized realistic acceptance fixture', religionGroup: index % 3 === 0 ? 'Non-Muslim' : 'Muslim', defaultShift: index % 2 === 0 ? 'Day' : 'Night', scheduleType: '12H', schedulingCategory: '12-Hour Shift Staff', crossCoverageEligible: 'Yes', allowedCoverageAreas: ['CC', 'GC'], effectiveFirstWorkingDate: '2026-06-28', lastWorkingDate: null, activeStart: '2026-06-28', activeEnd: '2026-08-08', activeCalendarDays: 42, employmentDateSource: 'Respiratory Hiring Date', employmentWarnings: [], targetHoursOverride: null, included: true, reviewStatus: 'ready', profile: null }));
}

function previousContext(staff: WorkforceEmployee[]): PreviousScheduleContext {
  return { source: 'active_schedule', sourceLabel: 'Anonymized previous schedule', unresolvedEmployeeIds: [], connectedAt: '2026-06-27T12:00:00Z', employees: Object.fromEntries(staff.map((employee) => [employee.employeeId, { employeeId: employee.employeeId, lastShift: employee.defaultShift, lastCode: employee.defaultShift === 'Night' ? 'N1' : 'D1', trailingWorkDays: 0, trailingOffDays: 2, trailingQualifyingRestDays: 2, consecutiveDayPeriods: employee.defaultShift === 'Day' ? 1 : 0, consecutiveNightPeriods: employee.defaultShift === 'Night' ? 1 : 0, previousWeekendScore: 2.5, expectedNextShift: employee.defaultShift, requiresManualReview: false, historyConfidence: 'active_schedule' }])) };
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
}

function run(label: string, staff: WorkforceEmployee[]) {
  const started = performance.now();
  const settings = { ...RECOMMENDED_SCHEDULING_SETTINGS, targetWeekendScore: 3, minimumWeekendScore: 2.5 };
  const catalog = buildRecommendedCodeCatalog().filter((item) => staff.some((employee) => employee.workforceGroup === item.workforceGroup));
  const ranges = catalogUnits(catalog).map((unit) => {
    const codeCount = catalog.filter((item) => item.workforceGroup === unit.workforceGroup && item.unit === unit.unit).length;
    return { coverageId: `${unit.workforceGroup}:${unit.unit}`, ...unit, dayMinimum: 1, dayMaximum: codeCount, nightMinimum: 1, nightMaximum: codeCount };
  });
  const requirements = buildDailyCoverageRequirements({ startDate: '2026-06-28', endDate: '2026-08-08', ranges, adjustments: [] });
  const capacityStarted = performance.now();
  const capacity = calculateEmployeeCapacities({ employees: staff, settings, bookings: [], otherPlans: [], startDate: '2026-06-28', endDate: '2026-08-08' });
  const capacityMilliseconds = performance.now() - capacityStarted;
  const previous = previousContext(staff);
  const generationStarted = performance.now();
  const generated = generateProductionSchedule({ startDate: '2026-06-28', endDate: '2026-08-08', seed: `acceptance-${label}`, settings, employees: staff, capacities: capacity.capacities, requirements, catalog, leaveImpacts: capacity.leaveImpacts, otherPlans: [], exceptions: [], previousSchedule: previous, lockedAssignments: [] });
  const generationMilliseconds = performance.now() - generationStarted;
  const homeOnlyStarted = performance.now();
  generateProductionSchedule({ startDate: '2026-06-28', endDate: '2026-08-08', seed: `acceptance-${label}`, settings: { ...settings, crossCoverageMode: 'Disabled' }, employees: staff, capacities: capacity.capacities, requirements, catalog, leaveImpacts: capacity.leaveImpacts, otherPlans: [], exceptions: [], previousSchedule: previous, lockedAssignments: [] });
  const homeOnlyMilliseconds = performance.now() - homeOnlyStarted;
  const validationStarted = performance.now();
  const issues = validateProductionSchedule({ assignments: generated.assignments, employees: staff, requirements, leaveImpacts: capacity.leaveImpacts, otherPlans: [], exceptions: [], settings, catalog, previousSchedule: previous, startDate: '2026-06-28', endDate: '2026-08-08' });
  const validationMilliseconds = performance.now() - validationStarted;
  const reportStarted = performance.now();
  const report = buildSchedulingReport({ workforce: { included: staff, needsReview: [], excluded: [], ccCount: staff.filter((item) => item.workforceGroup === 'CC').length, gcCount: staff.filter((item) => item.workforceGroup === 'GC').length, exclusionCounts: {}, startingDuringPeriod: 0, leavingDuringPeriod: 0, crossCoverageEligibleCount: staff.length }, capacities: capacity.capacities, assignments: generated.assignments, preCrossCoverageAssignments: generated.preCrossCoverageAssignments, requirements, settings, issues, manualEdits: [], startDate: '2026-06-28', endDate: '2026-08-08', surplusAllocation: { plannedLeaveShifts: 0, otherPlanShifts: 0, bufferShifts: 0, confirmed: true }, availabilityLedgers: capacity.availabilityLedgers, rejectedCrossCoverageReasons: generated.crossCoverage.rejectedCandidateReasons });
  const reportMilliseconds = performance.now() - reportStarted;
  const weekendScores = report.employeeSummaries.map((item) => item.weekendScore);
  const blockers = issues.filter((item) => item.severity === 'blocker');
  const shortagesByWeek = new Map<number, number>();
  report.coverage.forEach((item) => {
    const week = Math.floor((Date.parse(`${item.date}T00:00:00Z`) - Date.parse('2026-06-28T00:00:00Z')) / (7 * 86_400_000)) + 1;
    shortagesByWeek.set(week, (shortagesByWeek.get(week) || 0) + item.minimumShortage);
  });
  const estimatedImmutablePayloadBytes = Buffer.byteLength(JSON.stringify({ assignments: generated.assignments, workforce: staff, capacities: capacity.capacities, requirements, catalog, report }), 'utf8');
  return { label, employees: staff.length, periodDays: 42, exactTargetHours: capacity.capacities.reduce((sum, item) => sum + item.exactTargetHours, 0), roundedTargetShifts: capacity.capacities.reduce((sum, item) => sum + item.roundedTargetShifts, 0), minimumRequiredShifts: report.minimumRequiredShifts, maximumDesiredShifts: report.maximumDesiredShifts, assignmentsGenerated: generated.assignments.length, estimatedImmutablePayloadBytes, requiresChunkedPersistence: estimatedImmutablePayloadBytes > 900_000, shortageBeforeCrossCoverage: report.crossCoverage.shortageBefore, unfilledMinimumCoverage: report.crossCoverage.shortageAfter, crossCoverageAssignments: report.crossCoverage.ccToGcAssignments + report.crossCoverage.gcToCcAssignments, ccToGcAssignments: report.crossCoverage.ccToGcAssignments, gcToCcAssignments: report.crossCoverage.gcToCcAssignments, combinedReportConsistent: report.areaBreakdown.CC.employees + report.areaBreakdown.GC.employees === report.workforce.cc + report.workforce.gc && report.areaBreakdown.CC.shortageAfter + report.areaBreakdown.GC.shortageAfter === report.crossCoverage.shortageAfter, remainingMaximumOpportunity: report.coverage.reduce((sum, item) => sum + item.maximumOpportunity, 0), hardRuleViolations: blockers.length, singletonBlockViolations: blockers.filter((item) => item.issueId.startsWith('work-block:')).length, offBlockViolations: blockers.filter((item) => item.issueId.startsWith('off-block:')).length, transitionViolations: blockers.filter((item) => item.issueId.startsWith('transition:')).length, duplicateDateViolations: blockers.filter((item) => item.issueId.startsWith('duplicate:')).length, weekendScore: { minimum: Math.min(...weekendScores), maximum: Math.max(...weekendScores), median: median(weekendScores), below2_5: weekendScores.filter((score) => score < 2.5).length, atLeast3: weekendScores.filter((score) => score >= 3).length }, shortagesByWeek: Object.fromEntries(shortagesByWeek), generatorWarnings: generated.warnings.length, performanceMilliseconds: { capacity: Math.round(capacityMilliseconds), generation: Math.round(generationMilliseconds), estimatedCrossCoveragePass: Math.max(0, Math.round(generationMilliseconds - homeOnlyMilliseconds)), validation: Math.round(validationMilliseconds), report: Math.round(reportMilliseconds), total: Math.round(performance.now() - started) } };
}

const cc = employees('CC', 105);
const gc = employees('GC', 68);
const results = [run('CC', cc), run('GC', gc), run('Combined', [...cc, ...gc])];
const accepted = results.every((result) => result.hardRuleViolations === 0 && result.singletonBlockViolations === 0 && result.duplicateDateViolations === 0 && result.combinedReportConsistent);
console.log(JSON.stringify({ accepted, results }, null, 2));
if (!accepted) process.exitCode = 1;
