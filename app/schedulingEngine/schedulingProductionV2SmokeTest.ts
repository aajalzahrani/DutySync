import { buildRecommendedCodeCatalog, validateCodeCatalog } from './production/schedulingCodeCatalog';
import { calculateEmployeeCapacities, exactPeriodWeeks } from './production/schedulingCapacity';
import { buildDailyCoverageRequirements, validateCoverageAdjustments } from './production/schedulingCoverage';
import { evaluateAssignmentExceptions, normalizeSchedulingExceptions } from './production/schedulingExceptions';
import { generateProductionSchedule, resolvePeriodShiftMode } from './production/schedulingGenerationEngine';
import { calculateLeaveImpact, normalizePlannedBookings } from './production/schedulingLeave';
import { applyManualAssignmentEdit, undoManualAssignmentEdit } from './production/schedulingManualEdits';
import { calculateOtherPlanHours, normalizeOtherPlans, planBlocksAssignment } from './production/schedulingPlans';
import { parsePreviousScheduleRows } from './production/schedulingPreviousContext';
import { schedulingInputSignature } from './production/schedulingDraftSnapshot';
import { RECOMMENDED_SCHEDULING_SETTINGS, effectiveWeeklyTarget } from './production/schedulingSettings';
import { validateProductionSchedule } from './production/schedulingValidation';
import { classifySchedulingWorkforce } from './production/schedulingWorkforce';
import type { AuditActor, CoverageAdjustment, CoverageRange, EmployeeCapacity, PreviousScheduleContext, WorkforceEmployee } from './production/schedulingBusinessTypes';

function assert(condition: unknown, message: string): void {
  if (!condition) throw new Error(`Scheduling production v2 smoke test failed: ${message}`);
}
function employee(employeeId: string, group: 'CC' | 'GC' = 'CC'): WorkforceEmployee {
  return { employeeId, employeeName: `Staff ${employeeId}`, workforceGroup: group, sourceWorkingArea: group, classificationReason: 'Test Working Area', religionGroup: 'Muslim', defaultShift: 'Day', scheduleType: '12H', targetHoursOverride: null, included: true, reviewStatus: 'ready', profile: null };
}

const actor: AuditActor = { employeeId: '000001', email: null, fullName: 'Owner', role: 'owner' };

export function runSchedulingProductionV2SmokeTest(): void {
  const settings = { ...RECOMMENDED_SCHEDULING_SETTINGS, weeklyTargetHours: 24, muslimWeeklyTargetHours: 24, nonMuslimWeeklyTargetHours: 24, targetWeekendScore: 1, minimumWeekendScore: 0 };
  const workforce = classifySchedulingWorkforce({
    directory: [
      { id: '1', employeeId: '001306', employeeName: 'CC Staff', workingArea: '(CC)', religionGroup: 'Muslim', active: true },
      { id: '2', employeeId: '007838', employeeName: 'GC Staff', workingArea: '(GC)', religionGroup: 'Non-Muslim', active: true },
      { id: '3', employeeId: '009999', employeeName: 'Review Staff', workingArea: '(Education)', religionGroup: 'Unknown', active: true },
    ],
    profiles: { '001306': { homeGroup: 'GC_SHIFTS' } },
    settings,
  });
  assert(workforce.ccCount === 1 && workforce.gcCount === 1, 'Working Area must classify CC and GC independent of profile homeGroup.');
  assert(workforce.needsReview[0]?.employeeId === '009999', 'non-CC/GC employee must need review.');
  assert(workforce.included[0]?.employeeId === '001306', 'leading-zero employee ID must remain a string.');

  assert(exactPeriodWeeks('2026-07-01', '2026-08-11') === 6, 'six complete weeks must calculate exactly.');
  assert(exactPeriodWeeks('2026-07-01', '2026-07-10') === 10 / 7, 'partial period must use exact calendar fraction.');
  const target = effectiveWeeklyTarget({ settings: { ...settings, ramadanActive: true, ramadanWeeklyTargetHours: 36 }, employeeId: '001306', workforceGroup: 'CC', religionGroup: 'Muslim' });
  assert(target.value === 36 && target.source === 'Period override', 'Ramadan override must identify its source.');
  const nonMuslim = effectiveWeeklyTarget({ settings: { ...settings, muslimWeeklyTargetHours: 40, nonMuslimWeeklyTargetHours: 48 }, employeeId: '007838', workforceGroup: 'GC', religionGroup: 'Non-Muslim' });
  assert(nonMuslim.value === 48, 'Non-Muslim target must resolve separately.');

  const bookings = normalizePlannedBookings([
    { id: 'b1', employeeId: '001306', status: 'Confirmed', segments: [{ vacationType: 'Annual', from: '2026-07-01', to: '2026-07-09' }] },
    { id: 'b2', employeeId: '001306', status: 'Confirmed', segments: [{ vacationType: 'Annual', from: '2026-07-08', to: '2026-07-09' }] },
  ], '2026-07-01', '2026-07-14');
  const leave = calculateLeaveImpact({ bookings, employeeId: '001306', periodStart: '2026-07-01', periodEnd: '2026-07-14', weeklyTargetHours: 48, plannedWorkingDays: 5, shiftDurationHours: 12 });
  assert(leave.completeWeeks === 1 && leave.partialDays === 2, 'nine consecutive leave dates must be one full week plus two days.');
  assert(leave.deductedHours === 67.2, 'partial leave must use weekly hours divided by planned working days without duplicate deduction.');

  const plans = normalizeOtherPlans([{ id: 'p1', recordKind: 'otherPlan', employeeId: '001306', active: true, title: 'Course', reason: 'Course', segments: [
    { segmentId: 's1', startDate: '2026-07-01', endDate: '2026-07-03', shift: 'Both', effectType: 'FULL_EXCLUSION', active: true },
    { segmentId: 's2', startDate: '2026-07-10', endDate: '2026-07-10', shift: 'Night', effectType: 'SHIFT_RESTRICTION', active: true },
    { segmentId: 's3', startDate: '2026-07-12', endDate: '2026-07-12', shift: 'Both', effectType: 'CAPACITY_REDUCTION', deductedHours: 6, active: true },
  ] }], '2026-07-01', '2026-07-14');
  assert(calculateOtherPlanHours({ plans, employeeId: '001306', periodStart: '2026-07-01', periodEnd: '2026-07-14', dailyTargetHours: 9.6, shiftDurationHours: 12 }) === 34.8, 'full exclusion and explicit reduction must combine once.');
  assert(Boolean(planBlocksAssignment({ plans, employeeId: '001306', date: '2026-07-10', shift: 'Night', code: 'N1', unit: 'AICU' })), 'shift restriction must block matching assignment.');
  assert(!planBlocksAssignment({ plans, employeeId: '001306', date: '2026-07-10', shift: 'Day', code: 'D1', unit: 'AICU' }), 'shift restriction must not block the other shift.');

  const exceptions = normalizeSchedulingExceptions([{ id: 'e1', employeeId: '001306', code: 'D1', reason: 'Cannot AICU', active: true }], [{ id: 'c1', codeIds: ['D1'], allowedEmployeeIds: ['007838'], restriction: 'allow_only', reason: 'Selected staff only', active: true }]);
  const exceptionResult = evaluateAssignmentExceptions({ exceptions, employeeId: '001306', workforceGroup: 'CC', date: '2026-07-04', shift: 'Day', code: 'D1', unit: 'AICU' });
  assert(exceptionResult.blocked && exceptionResult.reason === 'Cannot AICU', 'explicit employee prohibition must win.');

  const previous = parsePreviousScheduleRows({ rows: [{ 'Employee ID': 1306, '2026-06-28': 'D1', '2026-06-29': 'D1', '2026-06-30': 'OFF' }, { 'Employee ID': '999999', '2026-06-30': 'N1' }], workforceEmployeeIds: ['001306'], sourceLabel: 'Previous.xlsx' });
  assert(previous.employees['001306']?.lastShift === null && previous.employees['001306']?.trailingOffDays === 1, 'previous schedule must preserve trailing Off context and match leading-zero IDs.');
  assert(previous.unresolvedEmployeeIds.includes('999999'), 'unmatched previous employee must be reported.');

  const catalog = buildRecommendedCodeCatalog();
  assert(catalog.length === 73 && validateCodeCatalog(catalog).length === 0, 'accepted catalog must contain all 73 CC/GC codes.');
  const ranges: CoverageRange[] = [{ coverageId: 'CC:AICU', workforceGroup: 'CC', unit: 'AICU', dayMinimum: 1, dayMaximum: 2, nightMinimum: 0, nightMaximum: 0 }];
  const adjustment: CoverageAdjustment = { adjustmentId: 'a1', startDate: '2026-07-03', endDate: '2026-07-03', workforceGroup: 'CC', unit: 'AICU', shift: 'Day', adjustedMinimum: 2, adjustedMaximum: 2, reason: 'Event', notes: null, active: true, createdBy: null, createdAt: null, updatedBy: null, updatedAt: null };
  const requirements = buildDailyCoverageRequirements({ startDate: '2026-07-01', endDate: '2026-07-07', ranges, adjustments: [adjustment] });
  assert(requirements.find((item) => item.date === '2026-07-03' && item.shift === 'Day')?.minimum === 2, 'temporary adjustment must override matching day minimum.');
  assert(validateCoverageAdjustments([adjustment, { ...adjustment, adjustmentId: 'a2' }]).some((item) => item.severity === 'blocker'), 'ambiguous overlapping adjustments must block.');

  const employees = [employee('001306'), employee('007838'), employee('000111'), employee('000222')];
  const capacityResult = calculateEmployeeCapacities({ employees, settings, bookings: [], otherPlans: [], startDate: '2026-07-01', endDate: '2026-07-07' });
  assert(capacityResult.capacities.every((item) => item.exactTargetHours === 24 && item.roundedTargetShifts === 2), 'weekly capacity must produce exact hours and rounded shifts.');
  const fractional = calculateEmployeeCapacities({ employees: [employee('001306')], settings: { ...settings, weeklyTargetHours: 27, muslimWeeklyTargetHours: 27 }, bookings: [], otherPlans: [], startDate: '2026-07-01', endDate: '2026-07-07' }).capacities[0];
  assert(fractional.exactTargetShifts === 2.25 && fractional.roundedTargetShifts === 3 && fractional.roundingBalanceHours === 9, 'fractional target must round upward and preserve hour balance.');

  const previousContext: PreviousScheduleContext = { source: 'excel', sourceLabel: 'Previous', employees: {}, unresolvedEmployeeIds: [], connectedAt: '2026-07-01T00:00:00Z' };
  assert(resolvePeriodShiftMode({ ...employee('001306'), defaultShift: null }, { ...previousContext, employees: { '001306': { employeeId: '001306', lastShift: 'Night', lastCode: 'N1', trailingWorkDays: 2, trailingOffDays: 3, consecutiveDayPeriods: 0, consecutiveNightPeriods: 2, previousWeekendScore: 2, expectedNextShift: 'Day' } } }, settings, 'seed') === 'Day', 'two-period default must rotate Night to Day.');
  const generatedA = generateProductionSchedule({ startDate: '2026-07-01', endDate: '2026-07-07', seed: 'stable-seed', settings, employees, capacities: capacityResult.capacities, requirements, catalog, leaveImpacts: capacityResult.leaveImpacts, otherPlans: [], exceptions: [], previousSchedule: previousContext, lockedAssignments: [] });
  const generatedB = generateProductionSchedule({ startDate: '2026-07-01', endDate: '2026-07-07', seed: 'stable-seed', settings, employees, capacities: capacityResult.capacities, requirements, catalog, leaveImpacts: capacityResult.leaveImpacts, otherPlans: [], exceptions: [], previousSchedule: previousContext, lockedAssignments: [] });
  assert(JSON.stringify(generatedA.assignments) === JSON.stringify(generatedB.assignments), 'same seed and inputs must generate identical assignments.');
  const byEmployee = new Map<string, string[]>(); generatedA.assignments.forEach((item) => byEmployee.set(item.employeeId, [...(byEmployee.get(item.employeeId) || []), item.date]));
  assert([...byEmployee.values()].every((dates) => dates.length === 2 && Math.abs(Date.parse(dates[1]) - Date.parse(dates[0])) === 86_400_000), 'automatic assignments must form two-shift blocks without singleton blocks.');
  assert(new Set(generatedA.assignments.map((item) => `${item.employeeId}:${item.date}`)).size === generatedA.assignments.length, 'employee cannot be assigned twice on one date.');
  assert(generatedA.assignments.every((item) => item.code.startsWith('D') && item.unit === 'AICU'), 'Day code and Unit must come from accepted catalog.');

  const validation = validateProductionSchedule({ assignments: generatedA.assignments, employees, requirements, leaveImpacts: capacityResult.leaveImpacts, otherPlans: [], exceptions: [], settings, catalog, previousSchedule: previousContext, startDate: '2026-07-01', endDate: '2026-07-07' });
  assert(!validation.some((item) => item.issueId.startsWith('work-block:') && item.severity === 'blocker'), 'generated schedule must satisfy automatic work-block rules.');

  const first = generatedA.assignments[0];
  let missingReasonBlocked = false;
  try { applyManualAssignmentEdit({ assignments: generatedA.assignments, assignmentId: first.assignmentId, patch: { locked: true }, reason: '', actor }); } catch { missingReasonBlocked = true; }
  assert(missingReasonBlocked, 'manual override reason must be required.');
  const edit = applyManualAssignmentEdit({ assignments: generatedA.assignments, assignmentId: first.assignmentId, patch: { locked: true }, reason: 'Operational requirement', actor });
  assert(edit.assignments.find((item) => item.assignmentId === first.assignmentId)?.locked, 'manual assignment must support locking.');
  assert(JSON.stringify(undoManualAssignmentEdit(edit.assignments, edit.edit)) === JSON.stringify(generatedA.assignments), 'Undo must restore the prior assignment.');

  const signatureA = schedulingInputSignature({ employeeId: '001306', target: 24 });
  const signatureB = schedulingInputSignature({ target: 24, employeeId: '001306' });
  assert(signatureA === signatureB, 'input signature must be order-independent and reproducible.');
  assert(typeof (fractional as EmployeeCapacity).employeeId === 'string', 'capacity employeeId must remain a string.');
}
