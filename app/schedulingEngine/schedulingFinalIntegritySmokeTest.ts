import { buildEmployeeAvailabilityLedger, calculateLedgerWeekendFairness, ledgerBlocksAssignment } from './production/schedulingAvailabilityLedger';
import { buildImmutableApprovedExportRecord, buildSchedulingReviewSnapshotHash, findOverlappingActiveSchedulingPointers } from './production/schedulingReviewLifecycle';
import { collectPaginatedResults, executeSchedulingWriteBatches, splitSchedulingWriteBatches } from './production/schedulingPagination';
import { validateOtherPlan } from './production/schedulingPlans';
import { classifyPreviousContextIssues, previousContextBlocksGeneration } from './production/schedulingPreviousContextIssues';
import { effectiveWeeklyTarget, normalizeSchedulingSettings, RECOMMENDED_SCHEDULING_SETTINGS, resolveSchedulingSetting } from './production/schedulingSettings';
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
  const fairness = calculateLedgerWeekendFairness({ ledger, workedDates: [], weekendDays: [5, 6] });
  assert(fairness.neutralWeekends >= 1 && fairness.opportunities + fairness.neutralWeekends === 2, 'leave/excluded weekends must be neutral rather than credited.');

  const noOpPlan = { ...plans[0], segments: [{ ...plans[0].segments[3], affectedCodes: [], affectedAreas: [] }] };
  assert(validateOtherPlan(noOpPlan, '2026-07-01', '2026-07-14').some((issue) => issue.includes('select at least one code')), 'empty Code Restriction must be rejected.');
  assert(validateOtherPlan(plans[0], '2026-07-01', '2026-07-14').length === 0, 'effective multi-segment plan must validate.');

  const genderException: SchedulingException = { exceptionId: 'gender', scope: 'code', employeeId: null, codeIds: ['D1'], areaIds: [], allowedEmployeeIds: [], allowedWorkforceGroups: [], requiredGender: 'Female', requiredQualification: 'Q1', startDate: null, endDate: null, shift: 'Both', restriction: 'allow_only', reason: 'Mandatory requirement', details: '', active: true };
  assert(evaluateAssignmentExceptions({ exceptions: [genderException], employeeId: '001234', workforceGroup: 'CC', date: '2026-07-11', shift: 'Day', code: 'D1', unit: 'AICU' }).blocked, 'unknown gender and missing mandatory qualification must not pass.');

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

  const overlap = findOverlappingActiveSchedulingPointers([{ periodId: 'old', activeVersionId: 'old-version', startDate: '2026-07-01', endDate: '2026-07-20', status: 'active' }], '2026-07-10', '2026-07-30', 'new-version');
  assert(overlap.conflicting.length === 1, 'overlapping active publication must be detected.');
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
