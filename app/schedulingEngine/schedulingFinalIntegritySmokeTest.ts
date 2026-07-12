import { buildEmployeeAvailabilityLedger, calculateLedgerWeekendFairness, ledgerBlocksAssignment } from './production/schedulingAvailabilityLedger';
import { calculateEmployeeCapacities } from './production/schedulingCapacity';
import { buildPublishedScheduleCalendarProjection, isSchedulingPointerActive } from './production/schedulingCalendarProjection';
import { buildEmployeeProjectionManifest, validateEmployeeProjectionCompleteness } from './production/schedulingProjectionIntegrity';
import { buildSchedulingReport } from './production/schedulingReport';
import { validateProductionSchedule } from './production/schedulingValidation';
import { buildImmutableApprovedExportRecord, buildSchedulingReviewSnapshotHash, findOverlappingActiveSchedulingPointers } from './production/schedulingReviewLifecycle';
import { collectPaginatedResults, executeSchedulingWriteBatches, splitSchedulingWriteBatches } from './production/schedulingPagination';
import { planBlocksAssignment, validateOtherPlan } from './production/schedulingPlans';
import { classifyPreviousContextIssues, previousContextBlocksGeneration } from './production/schedulingPreviousContextIssues';
import { buildPreviousContextFromSyncedRosters } from './production/schedulingSyncedRosterContext';
import { assertGeneratedScheduleIsSafe, isScheduleGenerationSafetyError } from './production/schedulingGenerationSafety';
import { groupSchedulingIssues, reviewCrossCoverageLoad } from './production/schedulingReviewPresentation';
import { effectiveWeeklyTarget, normalizeSchedulingSettings, RECOMMENDED_SCHEDULING_SETTINGS, resolveEmployeeSchedulingSettings, resolveSchedulingSetting } from './production/schedulingSettings';
import { evaluateAssignmentExceptions } from './production/schedulingExceptions';
import { buildApprovedScheduleExportModel, buildApprovedSchedulePdfHtml } from './production/schedulingApprovedExportModel';
import { classifySchedulingWorkforce } from './production/schedulingWorkforce';
import type { OtherPlan, PlannedBooking, PreviousScheduleContext, SchedulingException, WorkforceEmployee } from './production/schedulingBusinessTypes';

function assert(condition: unknown, message: string): void {
  if (!condition) throw new Error(`Final scheduling integrity smoke test failed: ${message}`);
}

function employee(): WorkforceEmployee {
  return { employeeId: '001234', employeeName: 'Fixture Staff', workforceGroup: 'CC', homeArea: 'CC', sourceWorkingArea: 'CC', classificationReason: 'fixture', religionGroup: 'Muslim', defaultShift: 'Day', scheduleType: '12H', schedulingCategory: '12-Hour Shift Staff', crossCoverageEligible: 'Needs Review', allowedCoverageAreas: ['CC'], effectiveFirstWorkingDate: '2026-07-01', lastWorkingDate: null, activeStart: '2026-07-01', activeEnd: '2026-07-14', activeCalendarDays: 14, participationStatus: 'Excluded', participationExcludedDates: ['2026-07-01', '2026-07-02'], participationExclusionReason: 'Training', employmentDateSource: 'Respiratory Hiring Date', employmentWarnings: [], targetHoursOverride: null, included: true, reviewStatus: 'needs_review', profile: null };
}

export async function runSchedulingFinalIntegritySmokeTest(): Promise<void> {
  const settings = { ...RECOMMENDED_SCHEDULING_SETTINGS, weeklyTargetHours: 48, muslimWeeklyTargetHours: 48, nonMuslimWeeklyTargetHours: 48, shiftDurationHours: 12, plannedWorkingDays: 5 };
  const workforce = classifySchedulingWorkforce({ directory: [{ id: 'fixture', employeeId: '001234', employeeName: 'Fixture Staff', workingArea: 'CC', department: 'CC', section: '', position: '', jobCategory: '', religionGroup: 'Muslim', status: 'Active', active: true, respiratoryHiringDate: '2020-01-01', lastWorkingDate: null }], profiles: { '001234': { homeScheduleArea: 'CC', schedulingCategory: '12-Hour Shift Staff', crossCoverageEligible: 'Needs Review', reviewStatus: 'needs_review' } }, settings, startDate: '2026-07-01', endDate: '2026-07-14' });
  assert(workforce.included.some((item) => item.employeeId === '001234'), 'Cross Coverage review must not remove Home workforce.');
  assert(workforce.crossCoverageEligibleCount === 0 && workforce.needsReview.length === 1, 'Cross Coverage review must warn without enabling borrowing.');

  const previous: PreviousScheduleContext = { source: 'excel', sourceLabel: 'fixture', employees: {}, unresolvedEmployeeIds: ['historic'], unresolvedRecords: [{ sourceEmployeeId: 'historic', employeeName: 'Historical fixture', activities: [] }], connectedAt: null };
  const historicalIssues = classifyPreviousContextIssues(previous, ['001234']);
  assert(!previousContextBlocksGeneration(historicalIssues) && historicalIssues[0]?.severity === 'information', 'historical-only identities must be informational.');
  const conflictingIssues = classifyPreviousContextIssues({ ...previous, conflicts: [{ employeeId: '001234', date: '2026-06-30', shifts: ['Day', 'Night'], tokens: ['D1', 'N1'] }] }, ['001234']);
  assert(previousContextBlocksGeneration(conflictingIssues), 'a current employee Day/Night conflict must block.');
  const syncedContext = buildPreviousContextFromSyncedRosters({
    documents: [{ employeeId: '001234', employeeName: 'Fixture Staff', shifts: { '2026-06-30': { code: 'N1', type: 'Night' }, '2026-07-01': { code: 'N1', type: 'Night' } } }],
    uploads: [{ rosterType: 'cc', uploadKey: 'cc_2026_p5', sourceFile: 'CC.xlsx', startDate: '2026-06-28', endDate: '2026-08-08', uploadedAtIso: '2026-07-10T10:00:00.000Z' }],
    workforceEmployeeIds: ['001234'],
    scheduleStartDate: '2026-07-01',
    scheduleEndDate: '2026-08-11',
  });
  assert(syncedContext.source === 'onedrive_sync' && syncedContext.employees['001234']?.finalWorkingDate === '2026-06-30', 'synced OneDrive context must use only dates before the new schedule.');
  assert(syncedContext.overlap?.detected && syncedContext.overlap.excludedOverlappingDates, 'overlapping source dates must be detected and excluded.');
  const overlapIssues = classifyPreviousContextIssues(syncedContext, ['001234']);
  assert(overlapIssues.some((issue) => issue.issueType === 'source_overlap' && issue.severity === 'warning' && !issue.blocksGeneration), 'source overlap must be visible without reusing overlapping dates.');

  const syncedOffContext = buildPreviousContextFromSyncedRosters({
    documents: [{ employeeId: '001234', employeeName: 'Fixture Staff', shifts: {
      '2026-06-24': { code: 'D1', type: 'DAY_SHIFT' },
      '2026-06-25': { code: 'D1', type: 'DAY_SHIFT' },
      '2026-06-26': { code: '', type: 'OFF', label: 'Off Duty' },
      '2026-06-27': { code: '', type: 'OFF', label: 'Off Duty' },
      '2026-06-28': { code: 'D1', type: 'DAY_SHIFT' },
      '2026-06-29': { code: 'D1', type: 'DAY_SHIFT' },
      '2026-06-30': { code: 'D1', type: 'DAY_SHIFT' },
    } }],
    uploads: [{ rosterType: 'cc', uploadKey: 'cc_2026_p5', sourceFile: 'CC.xlsx', startDate: '2026-06-24', endDate: '2026-06-30', uploadedAtIso: '2026-07-10T10:00:00.000Z' }],
    workforceEmployeeIds: ['001234'],
    scheduleStartDate: '2026-07-01',
    scheduleEndDate: '2026-08-11',
  });
  assert(syncedOffContext.employees['001234']?.trailingWorkDays === 3, 'blank synced roster entries classified as OFF must split previous work blocks instead of producing a period-long work run.');
  assert(syncedOffContext.tokenCounts?.OFF === 2, 'synced blank OFF dates must remain visible to previous-context parsing.');

  const boundaryEmployee = { ...employee(), participationStatus: 'Automatic' as const, participationExcludedDates: [], activeStart: '2026-07-01', activeEnd: '2026-07-07', activeCalendarDays: 7 };
  const boundaryAssignments: any[] = ['2026-07-01', '2026-07-02', '2026-07-03', '2026-07-04'].map((date, index) => ({ assignmentId: `boundary-${index}`, date, shift: 'Day', workforceGroup: 'CC', homeArea: 'CC', assignedArea: 'CC', isCrossCoverage: false, crossCoverageDirection: null, crossCoverageReason: null, unit: 'AICU', code: 'D1', employeeId: '001234', employeeName: 'Fixture Staff', source: 'generated', locked: false, overrideReason: null, updatedBy: null, updatedAt: null }));
  const boundaryCatalog: any[] = [{ catalogEntryId: 'cc-1', workforceGroup: 'CC', codeNumber: 1, dayCode: 'D1', nightCode: 'N1', unit: 'AICU', patientAgeGroup: 'Adult', hospital: 'Fixture', active: true, roleType: 'normal_coverage', seasonalStatus: 'all_year', transitionGroup: 'adult', notes: null }];
  const separatedBoundaryIssues = validateProductionSchedule({ assignments: boundaryAssignments, employees: [boundaryEmployee], requirements: [], leaveImpacts: [], otherPlans: [], exceptions: [], settings, catalog: boundaryCatalog, previousSchedule: { source: 'onedrive_sync', sourceLabel: 'fixture', employees: { '001234': { employeeId: '001234', lastShift: 'Day', lastCode: 'D1', trailingWorkDays: 27, trailingOffDays: 0, consecutiveDayPeriods: 1, consecutiveNightPeriods: 0, previousWeekendScore: 0, expectedNextShift: 'Day', finalRelevantDate: '2026-06-20', finalWorkingDate: '2026-06-20', trailingQualifyingRestDays: 0, unresolvedTrailingActivities: [], transitionRestSatisfied: null, requiresManualReview: false, historyConfidence: 'active_schedule', userConfirmedShift: false, historicalCategorySuggestion: null, graduationDate: null } }, unresolvedEmployeeIds: [], connectedAt: null }, startDate: '2026-07-01', endDate: '2026-07-07' });
  assert(!separatedBoundaryIssues.some((issue) => issue.issueId.startsWith('work-block:')), 'a previous work run separated by calendar Off days must not be added to the first new-period work block.');
  const contiguousBoundaryIssues = validateProductionSchedule({ assignments: boundaryAssignments, employees: [boundaryEmployee], requirements: [], leaveImpacts: [], otherPlans: [], exceptions: [], settings, catalog: boundaryCatalog, previousSchedule: { source: 'onedrive_sync', sourceLabel: 'fixture', employees: { '001234': { employeeId: '001234', lastShift: 'Day', lastCode: 'D1', trailingWorkDays: 4, trailingOffDays: 0, consecutiveDayPeriods: 1, consecutiveNightPeriods: 0, previousWeekendScore: 0, expectedNextShift: 'Day', finalRelevantDate: '2026-06-30', finalWorkingDate: '2026-06-30', trailingQualifyingRestDays: 0, unresolvedTrailingActivities: [], transitionRestSatisfied: null, requiresManualReview: false, historyConfidence: 'active_schedule', userConfirmedShift: false, historicalCategorySuggestion: null, graduationDate: null } }, unresolvedEmployeeIds: [], connectedAt: null }, startDate: '2026-07-01', endDate: '2026-07-07' });
  assert(contiguousBoundaryIssues.some((issue) => issue.issueId.startsWith('work-block:') && issue.severity === 'blocker'), 'a truly contiguous previous work block must still protect the 2-4 shift boundary.');

  let safetyError: unknown = null;
  try {
    assertGeneratedScheduleIsSafe([{ issueId: 'work-block:fixture', severity: 'blocker', title: 'Unsafe block', explanation: 'fixture', actionLabel: null, step: 10, date: '2026-07-01', shift: null, unit: null, employeeId: '001234' }]);
  } catch (error) {
    safetyError = error;
  }
  assert(isScheduleGenerationSafetyError(safetyError), 'generation safety gate must reject a generated schedule with any hard violation.');
  const groupedReview = groupSchedulingIssues([
    { issueId: 'work-block:a', severity: 'blocker', title: 'Work A', explanation: '', actionLabel: null, step: 10, date: null, shift: null, unit: null, employeeId: 'a' },
    { issueId: 'work-block:b', severity: 'blocker', title: 'Work B', explanation: '', actionLabel: null, step: 10, date: null, shift: null, unit: null, employeeId: 'b' },
    { issueId: 'weekend:a', severity: 'warning', title: 'Weekend', explanation: '', actionLabel: null, step: 10, date: null, shift: null, unit: null, employeeId: 'a' },
  ]);
  assert(groupedReview.length === 2 && groupedReview[0].key === 'workBlocks' && groupedReview[0].count === 2, 'review presentation must group repeated issues instead of rendering one long technical card list.');
  const crossLoad = reviewCrossCoverageLoad({ workforce: { cc: 80, gc: 40, excluded: 0, needsReview: 0 }, capacity: { exactHours: 0, roundedShifts: 0, roundingBalanceHours: 0 }, coverage: [], minimumRequiredShifts: 0, maximumDesiredShifts: 0, initialSurplus: 0, initialShortage: 0, surplusAllocation: { plannedLeaveShifts: 0, otherPlanShifts: 0, bufferShifts: 0, confirmed: true }, leaveHours: 0, otherPlanHours: 0, assignmentsGenerated: 400, employeeSummaries: [], issues: [], manualOverrides: [], crossCoverage: { mode: 'Minimum Coverage Only', shortageBefore: 100, shortageAfter: 20, ccToGcAssignments: 70, gcToCcAssignments: 10, employeesUsed: 40, rejectedCandidateReasons: {} }, areaBreakdown: { CC: { employees: 80, assignments: 0, crossCoverageOut: 0, crossCoverageIn: 0, shortageBefore: 0, shortageAfter: 0, weekendBelowMinimum: 0 }, GC: { employees: 40, assignments: 0, crossCoverageOut: 0, crossCoverageIn: 0, shortageBefore: 0, shortageAfter: 0, weekendBelowMinimum: 0 } } });
  assert(crossLoad.excessive && crossLoad.message?.includes('80 shifts'), 'high Cross Coverage use must produce a clear operational review warning.');

  const plans: OtherPlan[] = [{ planId: 'fixture-plan', employeeId: '001234', title: 'Fixture Plan', reason: 'Training', details: '', active: true, segments: [
    { segmentId: 'full-a', startDate: '2026-07-02', endDate: '2026-07-04', shift: 'Both', effectType: 'FULL_EXCLUSION', deductedHours: null, deductedShifts: null, affectedCodes: [], affectedAreas: [], notes: null, active: true },
    { segmentId: 'full-b', startDate: '2026-07-03', endDate: '2026-07-03', shift: 'Both', effectType: 'FULL_EXCLUSION', deductedHours: null, deductedShifts: null, affectedCodes: [], affectedAreas: [], notes: null, active: true },
    { segmentId: 'reduce', startDate: '2026-07-04', endDate: '2026-07-10', shift: 'Both', effectType: 'CAPACITY_REDUCTION', deductedHours: 100, deductedShifts: null, affectedCodes: [], affectedAreas: [], notes: null, active: true },
    { segmentId: 'code', startDate: '2026-07-11', endDate: '2026-07-14', shift: 'Both', effectType: 'CODE_RESTRICTION', deductedHours: null, deductedShifts: null, affectedCodes: ['D1'], affectedAreas: ['AICU'], notes: null, active: true },
  ], createdBy: null, createdAt: null, updatedBy: null, updatedAt: null }];
  const bookings: PlannedBooking[] = [{ bookingId: 'leave', employeeId: '001234', status: 'Confirmed', leaveType: 'Annual', startDate: '2026-07-03', endDate: '2026-07-09' }];
  const ledger = buildEmployeeAvailabilityLedger({ employee: employee(), bookings, plans, startDate: '2026-07-01', endDate: '2026-07-14', weeklyTargetHours: 48, plannedWorkingDays: 5, shiftDurationHours: 12 });
  assert(ledger.days.find((day) => day.date === '2026-07-02')?.primaryAvailabilityState === 'PERIOD_PARTICIPATION_EXCLUDED', 'period exclusion must own an overlapping date.');
  assert(ledger.days.find((day) => day.date === '2026-07-03')?.primaryAvailabilityState === 'OTHER_PLAN_FULL_EXCLUSION', 'full exclusion must own a date before leave.');
  assert(ledger.days.find((day) => day.date === '2026-07-05')?.primaryAvailabilityState === 'PLANNED_LEAVE', 'leave must own its remaining effective date.');
  assert(ledger.finalExactTargetHours >= 0 && ledger.capacityReductionRequestedHours === 100 && ledger.capacityReductionAppliedHours <= ledger.capacityReductionRequestedHours, 'capacity reduction must report requested/applied and never make target negative.');
  assert(ledger.overlapSuppressedHours > 0 && ledgerBlocksAssignment({ ledger, date: '2026-07-11', shift: 'Day', code: 'D1', unit: 'AICU' }), 'overlaps and code restrictions must remain effective in the canonical ledger.');
  const exactOverlapEmployee = { ...employee(), participationStatus: 'Automatic' as const, participationExcludedDates: [], activeStart: '2026-07-01', activeEnd: '2026-07-07', activeCalendarDays: 7 };
  const exactOverlapPlan: OtherPlan = { ...plans[0], planId: 'exact-overlap', segments: [{ ...plans[0].segments[0], segmentId: 'exact-full', startDate: '2026-07-03', endDate: '2026-07-03' }] };
  const exactOverlapLedger = buildEmployeeAvailabilityLedger({ employee: exactOverlapEmployee, bookings: [{ bookingId: 'exact-leave', employeeId: '001234', status: 'Confirmed', leaveType: 'Annual', startDate: '2026-07-03', endDate: '2026-07-03' }], plans: [exactOverlapPlan], startDate: '2026-07-01', endDate: '2026-07-07', weeklyTargetHours: 48, plannedWorkingDays: 5, shiftDurationHours: 12 });
  assert(Math.abs(exactOverlapLedger.overlapSuppressedHours - 9.6) < 1e-9, 'one leave day suppressed by Full Exclusion must report the planned-leave rate of 9.6 hours, not the employment-day rate.');
  const fairness = calculateLedgerWeekendFairness({ ledger, workedDates: [], weekendDays: [5, 6] });
  assert(fairness.neutralWeekends >= 1 && fairness.opportunities + fairness.neutralWeekends === 2, 'leave/excluded weekends must be neutral rather than credited.');

  const noOpPlan = { ...plans[0], segments: [{ ...plans[0].segments[3], affectedCodes: [], affectedAreas: [] }] };
  assert(validateOtherPlan(noOpPlan, '2026-07-01', '2026-07-14').some((issue) => issue.includes('select at least one code')), 'empty Code Restriction must be rejected.');
  assert(validateOtherPlan(plans[0], '2026-07-01', '2026-07-14').length === 0, 'effective multi-segment plan must validate.');
  const shiftSpecificFullExclusion = { ...plans[0], segments: [{ ...plans[0].segments[0], shift: 'Day' as const }] };
  assert(validateOtherPlan(shiftSpecificFullExclusion, '2026-07-01', '2026-07-14').some((issue) => issue.includes('full calendar day')), 'FULL_EXCLUSION must have one full-day meaning; shift-specific limits use SHIFT_RESTRICTION.');
  assert(planBlocksAssignment({ plans: [shiftSpecificFullExclusion], employeeId: '001234', date: '2026-07-03', shift: 'Night', code: 'N1', unit: 'AICU' })?.includes('full exclusion'), 'legacy shift-specific FULL_EXCLUSION data must still block the complete date consistently.');

  const genderException: SchedulingException = { exceptionId: 'gender', scope: 'code', employeeId: null, codeIds: ['D1'], areaIds: [], allowedEmployeeIds: [], allowedWorkforceGroups: [], requiredGender: 'Female', requiredQualification: 'Q1', startDate: null, endDate: null, shift: 'Both', restriction: 'allow_only', reason: 'Mandatory requirement', details: '', active: true };
  assert(evaluateAssignmentExceptions({ exceptions: [genderException], employeeId: '001234', workforceGroup: 'CC', date: '2026-07-11', shift: 'Day', code: 'D1', unit: 'AICU' }).blocked, 'unknown gender and missing mandatory qualification must not pass.');
  const blanketCodeProhibition: SchedulingException = { ...genderException, exceptionId: 'blanket-code', requiredGender: null, requiredQualification: null, requiredPatientAgeGroup: null, restriction: 'prohibit', reason: 'AICU D1 prohibited' };
  assert(evaluateAssignmentExceptions({ exceptions: [blanketCodeProhibition], employeeId: '001234', workforceGroup: 'CC', date: '2026-07-11', shift: 'Day', code: 'D1', unit: 'AICU' }).blocked, 'a matching blanket Code prohibition must block even when allow lists are empty.');
  const blanketUnitProhibition: SchedulingException = { ...blanketCodeProhibition, exceptionId: 'blanket-unit', codeIds: [], areaIds: ['AICU'], reason: 'AICU prohibited' };
  assert(evaluateAssignmentExceptions({ exceptions: [blanketUnitProhibition], employeeId: '001234', workforceGroup: 'CC', date: '2026-07-11', shift: 'Night', code: 'N9', unit: 'AICU' }).blocked, 'a matching blanket Unit prohibition must block all codes in that Unit.');
  const emptyLegacyCodeProhibition: SchedulingException = { ...blanketCodeProhibition, exceptionId: 'empty-legacy', codeIds: [], areaIds: [] };
  assert(!evaluateAssignmentExceptions({ exceptions: [emptyLegacyCodeProhibition], employeeId: '001234', workforceGroup: 'CC', date: '2026-07-11', shift: 'Night', code: 'N9', unit: 'AICU' }).blocked, 'an invalid legacy code exception with no scope must not become an accidental global prohibition.');

  const hierarchy = normalizeSchedulingSettings({ ...settings, groupOverrides: { CC: { weeklyTargetHours: 44 } }, areaUnitOverrides: { AICU: { weeklyTargetHours: 42 } }, periodOverride: { weeklyTargetHours: 40 }, employeeOverrides: { '001234': { weeklyTargetHours: 36 } } });
  assert(effectiveWeeklyTarget({ settings: hierarchy, employeeId: '001234', workforceGroup: 'CC', religionGroup: 'Muslim', areaUnitKey: 'AICU' }).value === 36, 'employee override must win.');
  assert(effectiveWeeklyTarget({ settings: { ...hierarchy, employeeOverrides: {} }, employeeId: '001234', workforceGroup: 'CC', religionGroup: 'Muslim', areaUnitKey: 'AICU' }).value === 40, 'period override must win after employee.');
  assert(resolveSchedulingSetting({ settings: { ...hierarchy, employeeOverrides: {}, periodOverride: null }, key: 'weeklyTargetHours', workforceGroup: 'CC', areaUnitKey: 'AICU' }).source === 'Area override', 'area override and provenance must resolve before group.');
  assert(resolveSchedulingSetting({ settings: { ...hierarchy, employeeOverrides: {}, periodOverride: null, areaUnitOverrides: {} }, key: 'weeklyTargetHours', workforceGroup: 'CC' }).source === 'Group override', 'group override must resolve before global.');
  assert(resolveSchedulingSetting({ settings: { ...hierarchy, employeeOverrides: {}, periodOverride: null, areaUnitOverrides: {}, groupOverrides: {} }, key: 'weeklyTargetHours' }).source === 'Global default', 'global default must resolve when no override exists.');
  const expiredHierarchy = { ...hierarchy, employeeOverrides: { '001234': { weeklyTargetHours: 36, effectiveEndDate: '2026-06-30' } as any } };
  assert(effectiveWeeklyTarget({ settings: expiredHierarchy, employeeId: '001234', workforceGroup: 'CC', religionGroup: 'Muslim', areaUnitKey: 'AICU', effectiveDate: '2026-07-01' }).source === 'Period override', 'expired employee override must be ignored safely.');
  assert(effectiveWeeklyTarget({ settings: { ...settings, ramadanActive: true, ramadanWeeklyTargetHours: 36 }, employeeId: '001234', workforceGroup: 'CC', religionGroup: 'Muslim' }).value === 36, 'Ramadan Muslim target must resolve.');
  assert(effectiveWeeklyTarget({ settings: { ...settings, ramadanActive: true, ramadanWeeklyTargetHours: 36 }, employeeId: '001234', workforceGroup: 'CC', religionGroup: 'Non-Muslim' }).value === 48, 'Ramadan must preserve configured Non-Muslim target.');
  assert(effectiveWeeklyTarget({ settings: { ...settings, ramadanActive: true, ramadanWeeklyTargetHours: 36 }, employeeId: '001234', workforceGroup: 'CC', religionGroup: 'Unknown' }).sourceId === 'unknown-religion-fallback', 'Unknown religion must use the configured safe fallback without guessing.');
  assert(normalizeSchedulingSettings({ workBlockMinimum: 1, workBlockMaximum: 9, offBlockMinimum: 1, nightToDayRestDays: 1, dayToNightRestDays: 1 }).workBlockMaximum === 4, 'hard scheduling boundaries must not be relaxed.');
  const productionHierarchy = normalizeSchedulingSettings({ ...settings, employeeOverrides: { '001234': { plannedWorkingDays: 4, shiftDurationHours: 8 } }, areaUnitOverrides: { AICU: { workBlockMinimum: 3 } } });
  const productionEmployee = { ...employee(), participationStatus: 'Automatic' as const, participationExcludedDates: [], activeStart: '2026-07-01', activeEnd: '2026-07-07', activeCalendarDays: 7 };
  const productionCapacity = calculateEmployeeCapacities({ employees: [productionEmployee], settings: productionHierarchy, bookings: [{ bookingId: 'hierarchy-leave', employeeId: '001234', status: 'Confirmed', leaveType: 'Annual', startDate: '2026-07-02', endDate: '2026-07-02' }], otherPlans: [], startDate: '2026-07-01', endDate: '2026-07-07' }).capacities[0];
  assert(productionCapacity.plannedWorkingDays === 4 && productionCapacity.shiftDurationHours === 8 && productionCapacity.plannedLeaveRequestedHours === 12 && productionCapacity.roundedTargetShifts === 5, 'production capacity must consume resolved employee planned-day and shift-duration overrides.');
  const unitRules = resolveEmployeeSchedulingSettings({ settings: productionHierarchy, employeeId: '001234', workforceGroup: 'CC', unit: 'AICU', effectiveDate: '2026-07-01' });
  assert(unitRules.workBlockMinimum.value === 3 && unitRules.workBlockMinimum.source === 'Area override', 'Unit-specific work-block settings and provenance must resolve in production.');
  const unitValidation = validateProductionSchedule({ assignments: [
    { assignmentId: 'unit-1', date: '2026-07-01', shift: 'Day', workforceGroup: 'CC', homeArea: 'CC', assignedArea: 'CC', isCrossCoverage: false, crossCoverageDirection: null, crossCoverageReason: null, unit: 'AICU', code: 'D1', employeeId: '001234', employeeName: 'Fixture Staff', source: 'generated', locked: false, overrideReason: null, updatedBy: null, updatedAt: null },
    { assignmentId: 'unit-2', date: '2026-07-02', shift: 'Day', workforceGroup: 'CC', homeArea: 'CC', assignedArea: 'CC', isCrossCoverage: false, crossCoverageDirection: null, crossCoverageReason: null, unit: 'AICU', code: 'D1', employeeId: '001234', employeeName: 'Fixture Staff', source: 'generated', locked: false, overrideReason: null, updatedBy: null, updatedAt: null },
  ], employees: [productionEmployee], requirements: [], leaveImpacts: [], otherPlans: [], exceptions: [], settings: productionHierarchy, catalog: [], previousSchedule: { source: 'none', sourceLabel: null, employees: {}, unresolvedEmployeeIds: [], connectedAt: null }, startDate: '2026-07-01', endDate: '2026-07-07' });
  assert(unitValidation.some((issue) => issue.issueId.startsWith('work-block:') && issue.severity === 'blocker'), 'production validation must enforce the selected Unit override, not only the global rule.');

  const approvedPayload: any = { schemaVersion: 2, assignments: [{ assignmentId: 'immutable', employeeId: '001234', date: '2026-07-11' }], inputSnapshot: { period: { startDate: '2026-07-01', endDate: '2026-07-14' }, otherPlans: plans }, productionReport: { assignmentsGenerated: 1 }, generationSeed: 'fixture', manualEdits: [] };
  const hash = buildSchedulingReviewSnapshotHash(approvedPayload);
  const draftMetadata: any = { draftId: 'draft-fixture', periodId: 'period-fixture', status: 'approvedNotPublished', approvedVersionId: 'version-fixture', approvedSnapshotHash: hash, assignments: [{ assignmentId: 'mutable' }] };
  const version = { ...approvedPayload, versionId: 'version-fixture', draftId: 'draft-fixture', periodId: 'period-fixture', status: 'approvedNotPublished', snapshotHash: hash };
  const immutable = buildImmutableApprovedExportRecord({ draftMetadata, version });
  assert(immutable.assignments[0].assignmentId === 'immutable', 'approved export must use immutable version assignments, not mutable draft assignments.');
  const exportModel = buildApprovedScheduleExportModel(immutable, 'full');
  assert(exportModel.otherPlans.length === plans[0].segments.length && buildApprovedSchedulePdfHtml(exportModel).includes('Other Plans'), 'approved report and PDF must include snapshotted Other Plans.');
  let hashRejected = false;
  try { buildImmutableApprovedExportRecord({ draftMetadata, version: { ...version, snapshotHash: 'wrong' } }); } catch { hashRejected = true; }
  assert(hashRejected, 'approved export hash mismatch must fail closed.');
  const pointer = { periodId: 'period_2026-07-01_2026-07-14', activeVersionId: 'version-fixture', status: 'active' };
  const publishedVersion = { ...version, status: 'published', inputSnapshot: { ...version.inputSnapshot, workforce: { included: [{ employeeId: '001234', workforceGroup: 'CC' }] } }, assignments: [{ assignmentId: 'calendar', employeeId: '001234', employeeName: 'Fixture Staff', date: '2026-07-01', shift: 'Day', workforceGroup: 'CC', unit: 'AICU', code: 'D1' }] };
  assert(isSchedulingPointerActive(pointer, publishedVersion), 'an active pointer must require its exact published version.');
  assert(buildPublishedScheduleCalendarProjection({ requestedEmployeeId: '001234', pointer: { ...pointer, inactive: true }, version: publishedVersion, visibleStartDate: '2026-07-01', visibleEndDate: '2026-07-14' }).items.length === 0, 'an inactive pointer must expose zero Home Calendar dates.');
  assert(buildPublishedScheduleCalendarProjection({ requestedEmployeeId: '001234', pointer: { ...pointer, status: 'superseded' }, version: publishedVersion, visibleStartDate: '2026-07-01', visibleEndDate: '2026-07-14' }).items.length === 0, 'a superseded pointer must expose zero Home Calendar dates.');
  assert(buildPublishedScheduleCalendarProjection({ requestedEmployeeId: '001234', pointer, version: { ...publishedVersion, status: 'rolledBack' }, visibleStartDate: '2026-07-01', visibleEndDate: '2026-07-14' }).items.length === 0, 'a non-published version must expose zero Home Calendar dates.');

  const projectionVersion = { ...publishedVersion, versionId: 'projection-version', projectionStatus: 'ready', inputSnapshot: { ...publishedVersion.inputSnapshot, workforce: { included: [{ employeeId: '001234' }, { employeeId: '005678' }, { employeeId: '009999' }] } }, assignments: [] };
  const projectionManifest = buildEmployeeProjectionManifest(projectionVersion);
  projectionVersion.employeeProjectionCount = projectionManifest.employeeProjectionCount;
  projectionVersion.employeeProjectionManifest = projectionManifest;
  const incompleteProjectionCheck = validateEmployeeProjectionCompleteness({ version: projectionVersion, projectionDocuments: [{ id: '001234', data: { versionId: 'projection-version' } }] });
  assert(!incompleteProjectionCheck.valid && incompleteProjectionCheck.expectedCount === 3 && incompleteProjectionCheck.actualCount === 1, 'rollback must reject a version when only one of three required employee projections exists.');
  const completeProjectionCheck = validateEmployeeProjectionCompleteness({ version: projectionVersion, projectionDocuments: ['001234', '005678', '009999'].map((id) => ({ id, data: { versionId: 'projection-version' } })) });
  assert(completeProjectionCheck.valid, 'rollback projection manifest must accept the exact complete employee projection set.');
  const corruptedProjectionMetadata = validateEmployeeProjectionCompleteness({ version: { ...projectionVersion, employeeProjectionCount: 1, employeeProjectionManifest: null }, projectionDocuments: [{ id: '001234', data: { versionId: 'projection-version' } }] });
  assert(!corruptedProjectionMetadata.valid && corruptedProjectionMetadata.expectedCount === 3, 'rollback must derive required projection completeness from the immutable version and reject corrupted count metadata.');

  const reportEmployee = { ...productionEmployee, employeeId: 'report-employee', employeeName: 'Report Employee' };
  const reportWorkforce: any = { included: [reportEmployee], excluded: [], needsReview: [], ccCount: 1, gcCount: 0, crossCoverageEligibleCount: 1, startingDuringPeriod: 0, leavingDuringPeriod: 0, exclusionCounts: {} };
  const reportCapacity: any = { ...productionCapacity, employeeId: 'report-employee', employeeName: 'Report Employee', workforceGroup: 'CC', roundedTargetShifts: 1, exactTargetHours: 12, roundingBalanceHours: 0 };
  const beforeMove: any = [{ assignmentId: 'moved', employeeId: 'report-employee', employeeName: 'Report Employee', date: '2026-07-01', shift: 'Day', workforceGroup: 'CC', homeArea: 'CC', assignedArea: 'CC', isCrossCoverage: false, unit: 'CCU', code: 'D1', source: 'generated', locked: false }];
  const afterMove: any = [{ ...beforeMove[0], workforceGroup: 'GC', assignedArea: 'GC', isCrossCoverage: true, crossCoverageDirection: 'CC to GC', unit: 'Ward', code: 'D11' }];
  const requirements: any = [
    { requirementId: 'cc', date: '2026-07-01', shift: 'Day', workforceGroup: 'CC', unit: 'CCU', minimum: 1, maximum: 1 },
    { requirementId: 'gc', date: '2026-07-01', shift: 'Day', workforceGroup: 'GC', unit: 'Ward', minimum: 1, maximum: 1 },
  ];
  const movedReport = buildSchedulingReport({ workforce: reportWorkforce, capacities: [reportCapacity], assignments: afterMove, preCrossCoverageAssignments: beforeMove, requirements, settings, issues: [], manualEdits: [], startDate: '2026-07-01', endDate: '2026-07-01', surplusAllocation: { plannedLeaveShifts: 0, otherPlanShifts: 0, bufferShifts: 0, confirmed: true }, availabilityLedgers: {} });
  assert(movedReport.crossCoverage.shortageBefore === 1 && movedReport.crossCoverage.shortageAfter === 1 && movedReport.areaBreakdown.CC.shortageBefore === 0 && movedReport.areaBreakdown.CC.shortageAfter === 1, 'moved Cross Coverage assignments must preserve true before/after shortage arithmetic from the pre-Cross snapshot.');

  const overlap = findOverlappingActiveSchedulingPointers([{ periodId: 'old', activeVersionId: 'old-version', startDate: '2026-07-01', endDate: '2026-07-20', status: 'active' }], '2026-07-10', '2026-07-30', 'new-version');
  assert(overlap.conflicting.length === 1, 'overlapping active publication must be detected.');
  const inactiveOverlap = findOverlappingActiveSchedulingPointers([{ periodId: 'old', activeVersionId: 'old-version', startDate: '2026-07-01', endDate: '2026-07-20', status: 'rolledBack' }], '2026-07-10', '2026-07-30', 'new-version');
  assert(inactiveOverlap.conflicting.length === 0, 'rolled-back or superseded pointers must not be treated as active publication conflicts.');
  const synthetic = Array.from({ length: 1_205 }, (_, index) => index);
  const paged = await collectPaginatedResults<number>(async (cursor) => synthetic.slice(cursor == null ? 0 : cursor + 1, (cursor == null ? 0 : cursor + 1) + 400));
  assert(paged.length === 1_205 && paged[1_204] === 1_204, 'pagination must return more than 1000 records without truncation.');
  const batches = splitSchedulingWriteBatches(synthetic);
  assert(batches.length === 4 && batches.every((batch) => batch.length <= 400), 'bulk profile writes must use bounded atomic batches.');
  let batchAttempt = 0;
  const partial = await executeSchedulingWriteBatches({ items: synthetic.slice(0, 805), key: String, commit: async () => { batchAttempt += 1; if (batchAttempt === 2) throw new Error('fixture failure'); } });
  assert(partial.totalSucceeded === 405 && partial.totalFailed === 400 && partial.failedKeys.length === 400, 'partial batch failure must be reported without claiming full success.');
  const retry = await executeSchedulingWriteBatches({ items: partial.failedKeys, key: String, commit: async () => undefined });
  assert(retry.totalSucceeded === 400 && retry.totalFailed === 0, 'failed batch keys must support deterministic retry.');
}
