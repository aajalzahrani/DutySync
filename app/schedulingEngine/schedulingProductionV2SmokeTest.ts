import { buildRecommendedCodeCatalog, validateCodeCatalog } from './production/schedulingCodeCatalog';
import { calculateEmployeeCapacities, exactPeriodWeeks } from './production/schedulingCapacity';
import { buildDailyCoverageRequirements, validateCoverageAdjustments } from './production/schedulingCoverage';
import { evaluateAssignmentExceptions, normalizeSchedulingExceptions } from './production/schedulingExceptions';
import { generateProductionSchedule, resolvePeriodShiftMode } from './production/schedulingGenerationEngine';
import { calculateLeaveImpact, normalizePlannedBookings } from './production/schedulingLeave';
import { addManualAssignment, applyManualAssignmentEdit, undoManualAssignmentEdit } from './production/schedulingManualEdits';
import { calculateOtherPlanHours, normalizeOtherPlans, planBlocksAssignment } from './production/schedulingPlans';
import { classifyPreviousScheduleToken, parsePreviousScheduleRows, parsePreviousScheduleWorkbook } from './production/schedulingPreviousContext';
import { schedulingInputSignature } from './production/schedulingDraftSnapshot';
import { buildApprovedScheduleExportModel, buildApprovedSchedulePdfHtml } from './production/schedulingApprovedExportModel';
import { assertSchedulingLifecycleTransition, buildSchedulingReviewSnapshotHash, isSchedulingPublicationAlreadyActive } from './production/schedulingReviewLifecycle';
import { RECOMMENDED_SCHEDULING_SETTINGS, effectiveWeeklyTarget } from './production/schedulingSettings';
import { isNonOverridableSchedulingIssue, validateProductionSchedule } from './production/schedulingValidation';
import { classifySchedulingWorkforce } from './production/schedulingWorkforce';
import type { AuditActor, CoverageAdjustment, CoverageRange, EmployeeCapacity, PreviousScheduleContext, WorkforceEmployee } from './production/schedulingBusinessTypes';
import { buildPublishedScheduleCalendarProjection, mergePublishedScheduleCalendar } from './production/schedulingCalendarProjection';
import { chunkSchedulingJsonPayload, joinSchedulingJsonChunks } from './production/schedulingChunking';
import { buildApprovedScheduleWorkbook } from './production/schedulingApprovedWorkbook';
import { buildEmployeeIdMatcher, employeeIdText } from './production/schedulingEmployeeIdentity';
import { buildSchedulingReport } from './production/schedulingReport';

function assert(condition: unknown, message: string): void {
  if (!condition) throw new Error(`Scheduling production v2 smoke test failed: ${message}`);
}
function employee(employeeId: string, group: 'CC' | 'GC' = 'CC'): WorkforceEmployee {
  return { employeeId, employeeName: `Staff ${employeeId}`, workforceGroup: group, homeArea: group, sourceWorkingArea: group, classificationReason: 'Test Home Area', religionGroup: 'Muslim', defaultShift: 'Day', scheduleType: '12H', schedulingCategory: '12-Hour Shift Staff', crossCoverageEligible: 'Yes', allowedCoverageAreas: ['CC', 'GC'], effectiveFirstWorkingDate: '2026-07-01', lastWorkingDate: null, activeStart: '2026-07-01', activeEnd: '2026-08-11', activeCalendarDays: 42, employmentDateSource: 'Respiratory Hiring Date', employmentWarnings: [], targetHoursOverride: null, included: true, reviewStatus: 'ready', profile: null };
}
function directoryEmployee(employeeId: string, active = true) {
  return { id: employeeId, employeeId, employeeName: `Directory ${employeeId}`, workingArea: '(CC);#(GC)', department: 'Respiratory Critical Care Department', section: '', position: '', jobCategory: '', religionGroup: 'Muslim' as const, status: active ? 'Active' : 'Inactive', active, respiratoryHiringDate: '2020-01-01', lastWorkingDate: null as string | null };
}

const actor: AuditActor = { employeeId: '000001', email: null, fullName: 'Owner', role: 'owner' };

export function runSchedulingProductionV2SmokeTest(): void {
  const settings = { ...RECOMMENDED_SCHEDULING_SETTINGS, weeklyTargetHours: 24, muslimWeeklyTargetHours: 24, nonMuslimWeeklyTargetHours: 24, targetWeekendScore: 1, minimumWeekendScore: 0 };
  const workforce = classifySchedulingWorkforce({
    directory: [
      { id: '1', employeeId: '001306', employeeName: 'CC Staff', workingArea: '(CC);#(GC)', department: 'Respiratory Critical Care Department', section: '', position: '', jobCategory: '', religionGroup: 'Muslim', status: 'Active', active: true, respiratoryHiringDate: '2020-01-01', lastWorkingDate: null },
      { id: '2', employeeId: '007838', employeeName: 'GC Staff', workingArea: '(GC);#(CC)', department: 'Respiratory General Care Department', section: '', position: '', jobCategory: '', religionGroup: 'Non-Muslim', status: 'Active', active: true, respiratoryHiringDate: '2020-01-01', lastWorkingDate: null },
      { id: '3', employeeId: '009999', employeeName: 'Review Staff', workingArea: '(Education)', department: 'Respiratory Clinical Education Section', section: '', position: '', jobCategory: '', religionGroup: 'Unknown', status: 'Active', active: true, respiratoryHiringDate: '2020-01-01', lastWorkingDate: null },
    ],
    profiles: {
      '001306': { homeScheduleArea: 'CC', schedulingCategory: '12-Hour Shift Staff', crossCoverageEligible: 'Yes', reviewStatus: 'confirmed' },
      '007838': { homeScheduleArea: 'GC', schedulingCategory: '12-Hour Shift Staff', crossCoverageEligible: 'Yes', reviewStatus: 'confirmed' },
      '009999': { homeScheduleArea: 'Needs Review', schedulingCategory: 'Needs Review', crossCoverageEligible: 'Needs Review', reviewStatus: 'needs_review' },
    },
    settings,
    startDate: '2026-07-01',
    endDate: '2026-08-11',
  });
  assert(workforce.ccCount === 1 && workforce.gcCount === 1, 'Working Area must classify CC and GC independent of profile homeGroup.');
  assert(workforce.needsReview[0]?.employeeId === '009999', 'non-CC/GC employee must need review.');
  assert(workforce.included[0]?.employeeId === '001306', 'leading-zero employee ID must remain a string.');

  const idMatcher = buildEmployeeIdMatcher(['018347', 'ALPHA09']);
  assert(idMatcher('018347').status === 'matched_exact' && idMatcher('018347').canonicalEmployeeId === '018347', 'exact padded ID must match first.');
  assert(idMatcher('18347').status === 'matched_numeric_alias' && idMatcher('18347').canonicalEmployeeId === '018347', 'unpadded numeric ID must resolve to the canonical Directory representation.');
  assert(employeeIdText(18347) === '18347' && employeeIdText(18_347.5) === null, 'numeric Excel IDs must be finite safe integers without rounding.');
  assert(idMatcher('ALPHA09').canonicalEmployeeId === 'ALPHA09' && idMatcher('ALPHA9').status === 'unmatched', 'alphanumeric IDs must not lose meaningful zeros.');
  assert(buildEmployeeIdMatcher(['018347', '0018347'])('18347').status === 'ambiguous', 'numeric aliases shared by two Directory IDs must block automatic matching.');
  const eligibilityDirectory = ['100001', '100002', '100003', '100004', '100005', '100006', '100007', '100008'].map((id, index) => directoryEmployee(id, index !== 7));
  const categories = ['12-Hour Shift Staff', '12-Hour Shift Staff', '9-Hour Staff', 'Trainee / Student', 'Special Role', 'Not Scheduled', 'Needs Review', '12-Hour Shift Staff'] as const;
  const eligibilityProfiles = Object.fromEntries(eligibilityDirectory.map((item, index) => [item.employeeId, { homeScheduleArea: index === 1 ? 'GC' : 'CC', schedulingCategory: categories[index], crossCoverageEligible: 'No', reviewStatus: categories[index] === 'Needs Review' ? 'needs_review' : 'confirmed' }]));
  const eligibilityWorkforce = classifySchedulingWorkforce({ directory: eligibilityDirectory, profiles: eligibilityProfiles, settings, startDate: '2026-07-01', endDate: '2026-07-07' });
  assert(eligibilityWorkforce.ccCount === 1 && eligibilityWorkforce.gcCount === 1, 'only active confirmed 12-hour CC and GC staff may enter v1 generation.');
  assert(['9-Hour Staff', 'Trainee / Student', 'Special Role', 'Not Scheduled'].every((category) => eligibilityWorkforce.excluded.some((item) => item.category === category)), '9-hour, orientee, special-role, and not-scheduled categories must be excluded explicitly.');
  assert(eligibilityWorkforce.exclusionCounts.Inactive === 1 && eligibilityWorkforce.needsReview.some((item) => item.category === 'Needs Review'), 'inactive and Needs Review staff must not enter generation.');
  const dateWindowDirectory = [directoryEmployee('200001'), { ...directoryEmployee('200002'), lastWorkingDate: '2026-07-04' }, { ...directoryEmployee('200003'), respiratoryHiringDate: '2026-08-01' }, { ...directoryEmployee('200004'), lastWorkingDate: '2019-01-01' }];
  const dateWindowProfiles = Object.fromEntries(dateWindowDirectory.map((item, index) => [item.employeeId, { homeScheduleArea: 'CC', schedulingCategory: '12-Hour Shift Staff', crossCoverageEligible: 'No', reviewStatus: 'confirmed', firstWorkingDateOverride: index === 0 ? '2026-07-03' : null }]));
  const dateWindowWorkforce = classifySchedulingWorkforce({ directory: dateWindowDirectory, profiles: dateWindowProfiles, settings, startDate: '2026-07-01', endDate: '2026-07-07' });
  assert(dateWindowWorkforce.included.find((item) => item.employeeId === '200001')?.activeStart === '2026-07-03', 'First Working Date Override must set the inclusive active start.');
  assert(dateWindowWorkforce.included.find((item) => item.employeeId === '200002')?.activeEnd === '2026-07-04', 'Last Working Date must set the inclusive active end.');
  assert(dateWindowWorkforce.excluded.some((item) => item.employeeId === '200003' && item.reason === 'Before First Working Date'), 'employees without period overlap must be excluded.');
  assert(dateWindowWorkforce.needsReview.some((item) => item.employeeId === '200004' && item.reason.includes('before First Working Date')), 'Last Working Date before First Working Date must block scheduling.');

  const participationDirectory = [directoryEmployee('210001'), directoryEmployee('210002'), directoryEmployee('210003'), directoryEmployee('210004')];
  const participationProfiles = Object.fromEntries(participationDirectory.map((item, index) => [item.employeeId, {
    homeScheduleArea: 'CC', schedulingCategory: index === 3 ? '9-Hour Staff' : '12-Hour Shift Staff', crossCoverageEligible: 'Yes', reviewStatus: 'confirmed',
    periodParticipation: index === 0
      ? { status: 'Excluded', reason: 'Training', startDate: null, endDate: null, note: null }
      : index === 1
        ? { status: 'Excluded', reason: 'Temporary Assignment', startDate: '2026-07-03', endDate: '2026-07-05', note: null }
        : { status: 'Included', reason: null, startDate: null, endDate: null, note: null },
  }]));
  const participationWorkforce = classifySchedulingWorkforce({
    directory: participationDirectory,
    profiles: participationProfiles,
    settings,
    startDate: '2026-07-01',
    endDate: '2026-07-07',
    exceptions: [{ exceptionId: 'full-employee-exception', scope: 'employee', employeeId: '210003', codeIds: [], areaIds: [], allowedEmployeeIds: [], allowedWorkforceGroups: [], requiredGender: null, startDate: null, endDate: null, shift: 'Both', restriction: 'prohibit', reason: 'Hard exclusion', details: '', active: true }],
  });
  assert(participationWorkforce.excluded.some((item) => item.employeeId === '210001' && item.reason.startsWith('Period excluded')), 'full-period participation exclusion must remove the employee from workforce and Cross Coverage.');
  const partialParticipant = participationWorkforce.included.find((item) => item.employeeId === '210002');
  assert(JSON.stringify(partialParticipant?.participationExcludedDates) === JSON.stringify(['2026-07-03', '2026-07-04', '2026-07-05']), 'partial period exclusion must retain only the available dates outside its inclusive range.');
  assert(participationWorkforce.excluded.some((item) => item.employeeId === '210003' && item.reason === 'Full-period employee exception'), 'a hard full-period employee exception must exclude automatic generation.');
  assert(participationWorkforce.excluded.some((item) => item.employeeId === '210004' && item.category === '9-Hour Staff'), 'Included participation must not override the 12-hour v1 category rule.');
  const participationCapacity = calculateEmployeeCapacities({ employees: partialParticipant ? [partialParticipant] : [], settings, bookings: [], otherPlans: [], startDate: '2026-07-01', endDate: '2026-07-07' }).capacities[0];
  assert(participationCapacity?.availableCalendarDays === 4 && Math.abs(participationCapacity.periodExclusionHours - (24 * 3 / 7)) < 0.001, 'partial period exclusion must reduce exact target capacity by weekly hours divided by seven for each excluded calendar day.');
  const participationReport = buildSchedulingReport({ workforce: participationWorkforce, capacities: participationCapacity ? [participationCapacity] : [], assignments: [], requirements: [], settings, issues: [], manualEdits: [], startDate: '2026-07-01', endDate: '2026-07-07', surplusAllocation: { plannedLeaveShifts: 0, otherPlanShifts: 0, bufferShifts: 0, confirmed: true } });
  assert(Math.abs((participationReport.capacity.periodExclusionHours || 0) - (24 * 3 / 7)) < 0.001 && Math.abs((participationReport.employeeSummaries[0]?.periodExclusionHours || 0) - (24 * 3 / 7)) < 0.001, 'period exclusion impact must remain visible in aggregate and employee reports.');
  assert(participationReport.employeeSummaries[0]?.weekendScore === 0, 'a weekend inside a participation exclusion must not be credited as a fairness weekend Off.');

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
  const expectedLeaveHours: Record<number, number> = { 5: 48, 6: 57.6, 7: 48, 10: 76.8, 14: 96 };
  Object.entries(expectedLeaveHours).forEach(([days, expected]) => {
    const count = Number(days);
    const end = new Date(Date.parse('2026-07-01T00:00:00Z') + (count - 1) * 86_400_000).toISOString().slice(0, 10);
    const normalized = normalizePlannedBookings([{ id: `leave-${count}`, employeeId: '001306', status: 'Confirmed', segments: [{ startDate: '2026-07-01', endDate: end }] }], '2026-07-01', '2026-07-20');
    const impact = calculateLeaveImpact({ bookings: normalized, employeeId: '001306', periodStart: '2026-07-01', periodEnd: '2026-07-20', weeklyTargetHours: 48, plannedWorkingDays: 5, shiftDurationHours: 12 });
    assert(Math.abs(impact.deductedHours - expected) < 0.001, `${count}-day planned leave must use complete-week and partial-day rules.`);
  });
  const boundaryLeave = calculateLeaveImpact({ bookings: normalizePlannedBookings([{ id: 'boundary', employeeId: '001306', status: 'Confirmed', segments: [{ startDate: '2026-06-28', endDate: '2026-07-02' }] }], '2026-07-01', '2026-07-14'), employeeId: '001306', periodStart: '2026-07-01', periodEnd: '2026-07-14', weeklyTargetHours: 48, plannedWorkingDays: 5, shiftDurationHours: 12 });
  assert(boundaryLeave.partialDays === 2 && boundaryLeave.deductedHours === 19.2, 'leave crossing the schedule boundary must deduct only overlapping days.');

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
  assert(previous.employees['001306']?.lastShift === 'Day' && previous.employees['001306']?.trailingOffDays === 1, 'previous schedule must preserve the final working shift plus trailing Off context and match leading-zero IDs.');
  assert(previous.unresolvedEmployeeIds.includes('999999'), 'unmatched previous employee must be reported.');

  const workbookRows = Array.from({ length: 12 }, () => [] as unknown[]);
  workbookRows[5] = ['Critical Care', 'Day Shift', 'Period 5: June 28 - August 8th, 2026'];
  workbookRows[8] = ['GREGORIAN', 28, 29, 30, 'July', 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 'Aug', 2, 3, 4, 5, 6, 7, 8];
  workbookRows[9] = ['Invented Person (001306)', 'D1', 'D1', 'O', ...Array(38).fill(null), 'SL'];
  const workbookContext = parsePreviousScheduleWorkbook({
    sourceLabel: 'Synthetic CC.xlsx',
    workforceEmployeeIds: ['001306'],
    sheets: [
      { name: 'Supervisors', rows: workbookRows },
      { name: 'Day', rows: workbookRows },
    ],
  });
  assert(workbookContext.sheetSummaries?.find((item) => item.sheetName === 'Supervisors')?.excludedFromCoverage, 'Supervisors sheet must be excluded from normal previous coverage context.');
  assert(workbookContext.sheetSummaries?.find((item) => item.sheetName === 'Day')?.dateColumnCount === 42, 'real-format multi-row Gregorian header must produce 42 dates.');
  assert(workbookContext.employees['001306']?.finalRelevantDate === '2026-08-08', 'real-format workbook dates must span the titled period.');
  assert(workbookContext.employees['001306']?.requiresManualReview, 'an unresolved trailing event must require review instead of becoming Off.');
  const unmatchedWorkbookContext = parsePreviousScheduleWorkbook({ sourceLabel: 'Synthetic unmatched.xlsx', workforceEmployeeIds: ['009999'], sheets: [{ name: 'Day', rows: workbookRows }] });
  assert(unmatchedWorkbookContext.unresolvedRecords?.[0]?.employeeName === 'Invented Person' && unmatchedWorkbookContext.unresolvedRecords[0].activities.length > 0, 'unmatched workbook employees must retain schedulable context for structured Directory linking.');
  assert(classifyPreviousScheduleToken('NS', 'Night').category === 'NIGHT_SPECIAL_ROLE', 'Night special role must be classified as work.');
  const tokenExpectations: Array<[string, string, string | null]> = [
    ['D', 'DAY_WORK', 'Day'], ['D50', 'DAY_WORK', 'Day'], ['DCC', 'DAY_WORK', 'Day'], ['DGC', 'DAY_WORK', 'Day'],
    ['N', 'NIGHT_WORK', 'Night'], ['N50', 'NIGHT_WORK', 'Night'], ['NCC', 'NIGHT_WORK', 'Night'], ['NGC', 'NIGHT_WORK', 'Night'],
    ['O', 'DAY_SPECIAL_ROLE', 'Day'], ['O28', 'DAY_SPECIAL_ROLE', 'Day'], ['O31', 'DAY_SPECIAL_ROLE', 'Day'],
    ['9', 'OTHER_WORK', 'Day'], ['9AD', 'OTHER_WORK', 'Day'], ['9PE', 'OTHER_WORK', 'Day'], ['ED', 'OTHER_WORK', 'Day'],
    ['AMB', 'DAY_SPECIAL_ROLE', 'Day'], ['GRADUATION', 'NON_WORK_EVENT', null], ['UNEXPLAINED', 'UNKNOWN', null],
  ];
  tokenExpectations.forEach(([token, category, shift]) => { const classified = classifyPreviousScheduleToken(token, 'Day'); assert(classified.category === category && classified.shift === shift, `${token} must follow explicit token precedence.`); assert(!classified.countsAsRest, `${token} must never be treated as Off.`); });
  assert(classifyPreviousScheduleToken('OFF', 'Day').category === 'OFF' && classifyPreviousScheduleToken('OFF', 'Day').countsAsRest, 'exact Off token must win before O prefix matching.');
  const graduationContext = parsePreviousScheduleRows({ rows: [{ employeeId: '001306', date: '2026-06-29', code: 'O28' }, { employeeId: '001306', date: '2026-06-30', code: 'GRADUATION' }, { employeeId: '001306', date: '2026-07-01', code: 'O31' }], workforceEmployeeIds: ['001306'], sourceLabel: 'Graduation fixture' });
  assert(graduationContext.employees['001306']?.graduationDate === '2026-06-30' && graduationContext.employees['001306']?.finalRelevantDate === '2026-06-30', 'Graduation must end later previous-context activity without changing Directory dates.');

  const catalog = buildRecommendedCodeCatalog();
  assert(catalog.length === 73 && validateCodeCatalog(catalog).length === 0, 'accepted catalog must contain all 73 CC/GC codes.');
  const ranges: CoverageRange[] = [{ coverageId: 'CC:AICU', workforceGroup: 'CC', unit: 'AICU', dayMinimum: 1, dayMaximum: 2, nightMinimum: 0, nightMaximum: 0 }];
  const adjustment: CoverageAdjustment = { adjustmentId: 'a1', startDate: '2026-07-03', endDate: '2026-07-03', workforceGroup: 'CC', unit: 'AICU', shift: 'Day', adjustedMinimum: 2, adjustedMaximum: 2, reason: 'Event', notes: null, active: true, createdBy: null, createdAt: null, updatedBy: null, updatedAt: null };
  const requirements = buildDailyCoverageRequirements({ startDate: '2026-07-01', endDate: '2026-07-07', ranges, adjustments: [adjustment] });
  assert(requirements.find((item) => item.date === '2026-07-03' && item.shift === 'Day')?.minimum === 2, 'temporary adjustment must override matching day minimum.');
  assert(validateCoverageAdjustments([adjustment, { ...adjustment, adjustmentId: 'a2' }]).some((item) => item.severity === 'blocker'), 'ambiguous overlapping adjustments must block.');

  const employees = [employee('001306'), employee('007838'), employee('000111'), employee('000222')].map((item) => ({ ...item, activeEnd: '2026-07-07', activeCalendarDays: 7 }));
  const capacityResult = calculateEmployeeCapacities({ employees, settings, bookings: [], otherPlans: [], startDate: '2026-07-01', endDate: '2026-07-07' });
  assert(capacityResult.capacities.every((item) => item.exactTargetHours === 24 && item.roundedTargetShifts === 2), 'weekly capacity must produce exact hours and rounded shifts.');
  const fractional = calculateEmployeeCapacities({ employees: [{ ...employee('001306'), activeEnd: '2026-07-07', activeCalendarDays: 7 }], settings: { ...settings, weeklyTargetHours: 27, muslimWeeklyTargetHours: 27 }, bookings: [], otherPlans: [], startDate: '2026-07-01', endDate: '2026-07-07' }).capacities[0];
  assert(fractional.exactTargetShifts === 2.25 && fractional.roundedTargetShifts === 3 && fractional.roundingBalanceHours === 9, 'fractional target must round upward and preserve hour balance.');
  const partialEmployee = { ...employee('001307'), activeStart: '2026-07-04', activeEnd: '2026-07-07', activeCalendarDays: 4, effectiveFirstWorkingDate: '2026-07-04', lastWorkingDate: '2026-07-07' };
  const partialCapacity = calculateEmployeeCapacities({ employees: [partialEmployee], settings, bookings: normalizePlannedBookings([{ id: 'outside-and-inside', employeeId: '001307', status: 'Confirmed', segments: [{ startDate: '2026-07-02', endDate: '2026-07-04' }] }], '2026-07-01', '2026-07-07'), otherPlans: [], startDate: '2026-07-01', endDate: '2026-07-07' }).capacities[0];
  assert(Math.abs(partialCapacity.exactEmploymentWindowHours - (24 * 4 / 7)) < 0.001 && partialCapacity.leaveHours === 4.8, 'employment windows must use weekly hours divided by seven while leave deducts only active overlap using planned work days.');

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

  const crossDates = ['2026-07-01', '2026-07-02'];
  const crossSettings = { ...settings, weeklyTargetHours: 84, muslimWeeklyTargetHours: 84, nonMuslimWeeklyTargetHours: 84 };
  const crossRequirements = (receiving: 'CC' | 'GC') => crossDates.map((date) => ({ requirementId: `${receiving}:${date}`, date, shift: 'Day' as const, workforceGroup: receiving, unit: receiving === 'GC' ? 'Main Hospital' : 'AICU', minimum: 1, maximum: 1, effectiveAdjustmentId: null }));
  const ccCrossEmployee = { ...employee('001500', 'CC'), activeEnd: '2026-07-02', activeCalendarDays: 2 };
  const ccCrossCapacity = calculateEmployeeCapacities({ employees: [ccCrossEmployee], settings: crossSettings, bookings: [], otherPlans: [], startDate: '2026-07-01', endDate: '2026-07-02' });
  const ccToGc = generateProductionSchedule({ startDate: '2026-07-01', endDate: '2026-07-02', seed: 'cc-to-gc', settings: crossSettings, employees: [ccCrossEmployee], capacities: ccCrossCapacity.capacities, requirements: crossRequirements('GC'), catalog, leaveImpacts: ccCrossCapacity.leaveImpacts, otherPlans: [], exceptions: [], previousSchedule: previousContext, lockedAssignments: [] });
  assert(ccToGc.assignments.length === 2 && ccToGc.assignments.every((item) => item.isCrossCoverage && item.crossCoverageDirection === 'CC to GC' && item.homeArea === 'CC' && item.assignedArea === 'GC'), 'eligible CC capacity must fill a two-shift GC minimum block with explicit Cross Coverage metadata.');
  const gcCrossEmployee = { ...employee('001600', 'GC'), activeEnd: '2026-07-02', activeCalendarDays: 2 };
  const gcCrossCapacity = calculateEmployeeCapacities({ employees: [gcCrossEmployee], settings: crossSettings, bookings: [], otherPlans: [], startDate: '2026-07-01', endDate: '2026-07-02' });
  const gcToCc = generateProductionSchedule({ startDate: '2026-07-01', endDate: '2026-07-02', seed: 'gc-to-cc', settings: crossSettings, employees: [gcCrossEmployee], capacities: gcCrossCapacity.capacities, requirements: crossRequirements('CC'), catalog, leaveImpacts: gcCrossCapacity.leaveImpacts, otherPlans: [], exceptions: [], previousSchedule: previousContext, lockedAssignments: [] });
  assert(gcToCc.assignments.length === 2 && gcToCc.assignments.every((item) => item.crossCoverageDirection === 'GC to CC'), 'eligible GC capacity must fill a two-shift CC minimum block.');
  const disabledCross = generateProductionSchedule({ startDate: '2026-07-01', endDate: '2026-07-02', seed: 'disabled-cross', settings: { ...crossSettings, crossCoverageMode: 'Disabled' }, employees: [ccCrossEmployee], capacities: ccCrossCapacity.capacities, requirements: crossRequirements('GC'), catalog, leaveImpacts: ccCrossCapacity.leaveImpacts, otherPlans: [], exceptions: [], previousSchedule: previousContext, lockedAssignments: [] });
  assert(disabledCross.assignments.length === 0, 'Disabled Cross Coverage must leave the opposite-area shortage unresolved.');
  const blockedCrossEmployee = { ...ccCrossEmployee, crossCoverageEligible: 'No' as const };
  const blockedCross = generateProductionSchedule({ startDate: '2026-07-01', endDate: '2026-07-02', seed: 'blocked-cross', settings: crossSettings, employees: [blockedCrossEmployee], capacities: ccCrossCapacity.capacities, requirements: crossRequirements('GC'), catalog, leaveImpacts: ccCrossCapacity.leaveImpacts, otherPlans: [], exceptions: [], previousSchedule: previousContext, lockedAssignments: [] });
  assert(blockedCross.assignments.length === 0, 'Cross Coverage Eligible No must block automatic Cross Coverage.');
  const reviewCross = generateProductionSchedule({ startDate: '2026-07-01', endDate: '2026-07-02', seed: 'review-cross', settings: crossSettings, employees: [{ ...ccCrossEmployee, crossCoverageEligible: 'Needs Review' }], capacities: ccCrossCapacity.capacities, requirements: crossRequirements('GC'), catalog, leaveImpacts: ccCrossCapacity.leaveImpacts, otherPlans: [], exceptions: [], previousSchedule: previousContext, lockedAssignments: [] });
  assert(reviewCross.assignments.length === 0, 'Cross Coverage Eligible Needs Review must block automatic Cross Coverage.');
  const areaRestrictedCross = generateProductionSchedule({ startDate: '2026-07-01', endDate: '2026-07-02', seed: 'area-restricted-cross', settings: crossSettings, employees: [{ ...ccCrossEmployee, allowedCoverageAreas: ['CC'] }], capacities: ccCrossCapacity.capacities, requirements: crossRequirements('GC'), catalog, leaveImpacts: ccCrossCapacity.leaveImpacts, otherPlans: [], exceptions: [], previousSchedule: previousContext, lockedAssignments: [] });
  assert(areaRestrictedCross.assignments.length === 0, 'Working Areas eligibility must block an unapproved receiving area.');
  const crossException = { exceptionId: 'cross-exception', scope: 'employee' as const, employeeId: ccCrossEmployee.employeeId, codeIds: [], areaIds: ['Main Hospital'], allowedEmployeeIds: [], allowedWorkforceGroups: [], requiredGender: null, startDate: '2026-07-01', endDate: '2026-07-02', shift: 'Both' as const, restriction: 'prohibit' as const, reason: 'Invented restriction', details: '', active: true };
  const exceptionBlockedCross = generateProductionSchedule({ startDate: '2026-07-01', endDate: '2026-07-02', seed: 'exception-cross', settings: crossSettings, employees: [ccCrossEmployee], capacities: ccCrossCapacity.capacities, requirements: crossRequirements('GC'), catalog, leaveImpacts: ccCrossCapacity.leaveImpacts, otherPlans: [], exceptions: [crossException], previousSchedule: previousContext, lockedAssignments: [] });
  assert(exceptionBlockedCross.assignments.length === 0, 'employee and receiving-area exceptions must block Cross Coverage.');
  const leaveBlockedCross = generateProductionSchedule({ startDate: '2026-07-01', endDate: '2026-07-02', seed: 'leave-cross', settings: crossSettings, employees: [ccCrossEmployee], capacities: ccCrossCapacity.capacities, requirements: crossRequirements('GC'), catalog, leaveImpacts: [{ employeeId: ccCrossEmployee.employeeId, dates: crossDates, completeWeeks: 0, partialDays: 2, deductedHours: 0, shiftEquivalent: 0, bookingIds: ['invented-leave'] }], otherPlans: [], exceptions: [], previousSchedule: previousContext, lockedAssignments: [] });
  assert(leaveBlockedCross.assignments.length === 0, 'planned leave must block Cross Coverage dates.');
  const participationBlockedEmployee = { ...ccCrossEmployee, participationStatus: 'Excluded' as const, participationExcludedDates: crossDates, participationExclusionReason: 'Training' };
  const participationBlockedCapacity = calculateEmployeeCapacities({ employees: [participationBlockedEmployee], settings: crossSettings, bookings: [], otherPlans: [], startDate: '2026-07-01', endDate: '2026-07-02' });
  const participationBlockedCross = generateProductionSchedule({ startDate: '2026-07-01', endDate: '2026-07-02', seed: 'participation-cross', settings: crossSettings, employees: [participationBlockedEmployee], capacities: participationBlockedCapacity.capacities, requirements: crossRequirements('GC'), catalog, leaveImpacts: participationBlockedCapacity.leaveImpacts, otherPlans: [], exceptions: [], previousSchedule: previousContext, lockedAssignments: [] });
  assert(participationBlockedCross.assignments.length === 0 && participationBlockedCapacity.capacities[0]?.exactTargetHours === 0, 'period exclusion must remove target hours and block Cross Coverage placement.');
  const blockingPlan = { planId: 'invented-plan', employeeId: ccCrossEmployee.employeeId, title: 'Invented plan', reason: 'Acceptance fixture', details: '', active: true, segments: [{ segmentId: 'invented-segment', startDate: '2026-07-01', endDate: '2026-07-02', shift: 'Both' as const, effectType: 'FULL_EXCLUSION' as const, deductedHours: null, deductedShifts: null, affectedCodes: [], affectedAreas: [], notes: null, active: true }], createdBy: null, createdAt: null, updatedBy: null, updatedAt: null };
  const planBlockedCross = generateProductionSchedule({ startDate: '2026-07-01', endDate: '2026-07-02', seed: 'plan-cross', settings: crossSettings, employees: [ccCrossEmployee], capacities: ccCrossCapacity.capacities, requirements: crossRequirements('GC'), catalog, leaveImpacts: ccCrossCapacity.leaveImpacts, otherPlans: [blockingPlan], exceptions: [], previousSchedule: previousContext, lockedAssignments: [] });
  assert(planBlockedCross.assignments.length === 0, 'Other Plan exclusions must block Cross Coverage dates.');
  const laterStartEmployee = { ...ccCrossEmployee, effectiveFirstWorkingDate: '2026-07-02', activeStart: '2026-07-02', activeCalendarDays: 1 };
  const laterStartCapacity = calculateEmployeeCapacities({ employees: [laterStartEmployee], settings: crossSettings, bookings: [], otherPlans: [], startDate: '2026-07-01', endDate: '2026-07-02' });
  const dateBlockedCross = generateProductionSchedule({ startDate: '2026-07-01', endDate: '2026-07-02', seed: 'date-cross', settings: crossSettings, employees: [laterStartEmployee], capacities: laterStartCapacity.capacities, requirements: crossRequirements('GC'), catalog, leaveImpacts: laterStartCapacity.leaveImpacts, otherPlans: [], exceptions: [], previousSchedule: previousContext, lockedAssignments: [] });
  assert(dateBlockedCross.assignments.length === 0, 'First Working Date must block an otherwise isolated Cross Coverage shift.');
  const maximumEmployees = [ccCrossEmployee, { ...ccCrossEmployee, employeeId: '001501', employeeName: 'Staff 001501' }];
  const maximumCapacities = calculateEmployeeCapacities({ employees: maximumEmployees, settings: crossSettings, bookings: [], otherPlans: [], startDate: '2026-07-01', endDate: '2026-07-02' });
  const maximumRequirements = crossDates.map((date) => ({ requirementId: `GC:max:${date}`, date, shift: 'Day' as const, workforceGroup: 'GC' as const, unit: 'Main Hospital', minimum: 1, maximum: 2, effectiveAdjustmentId: null }));
  const minimumOnly = generateProductionSchedule({ startDate: '2026-07-01', endDate: '2026-07-02', seed: 'cross-mode', settings: crossSettings, employees: maximumEmployees, capacities: maximumCapacities.capacities, requirements: maximumRequirements, catalog, leaveImpacts: maximumCapacities.leaveImpacts, otherPlans: [], exceptions: [], previousSchedule: previousContext, lockedAssignments: [] });
  const maximumEnabled = generateProductionSchedule({ startDate: '2026-07-01', endDate: '2026-07-02', seed: 'cross-mode', settings: { ...crossSettings, crossCoverageMode: 'Minimum and Maximum Coverage' }, employees: maximumEmployees, capacities: maximumCapacities.capacities, requirements: maximumRequirements, catalog, leaveImpacts: maximumCapacities.leaveImpacts, otherPlans: [], exceptions: [], previousSchedule: previousContext, lockedAssignments: [] });
  const maximumRepeat = generateProductionSchedule({ startDate: '2026-07-01', endDate: '2026-07-02', seed: 'cross-mode', settings: { ...crossSettings, crossCoverageMode: 'Minimum and Maximum Coverage' }, employees: maximumEmployees, capacities: maximumCapacities.capacities, requirements: maximumRequirements, catalog, leaveImpacts: maximumCapacities.leaveImpacts, otherPlans: [], exceptions: [], previousSchedule: previousContext, lockedAssignments: [] });
  assert(minimumOnly.assignments.length === 2 && maximumEnabled.assignments.length === 4, 'Minimum-only mode must stop at minimum while maximum mode requires explicit enablement.');
  assert(new Set(maximumEnabled.assignments.map((item) => item.employeeId)).size === 2 && JSON.stringify(maximumEnabled.assignments) === JSON.stringify(maximumRepeat.assignments), 'Cross Coverage ranking must distribute repeated capacity deterministically.');
  const donorRequirements = [...crossDates.map((date) => ({ requirementId: `CC:${date}`, date, shift: 'Day' as const, workforceGroup: 'CC' as const, unit: 'AICU', minimum: 1, maximum: 1, effectiveAdjustmentId: null })), ...crossRequirements('GC')];
  const donorProtected = generateProductionSchedule({ startDate: '2026-07-01', endDate: '2026-07-02', seed: 'donor-protection', settings: crossSettings, employees: [ccCrossEmployee], capacities: ccCrossCapacity.capacities, requirements: donorRequirements, catalog, leaveImpacts: ccCrossCapacity.leaveImpacts, otherPlans: [], exceptions: [], previousSchedule: previousContext, lockedAssignments: [] });
  assert(donorProtected.assignments.every((item) => item.assignedArea === 'CC') && donorProtected.assignments.length === 2, 'Cross Coverage must not move a Home Area block that is required at donor minimum.');
  const crossIssues = validateProductionSchedule({ assignments: ccToGc.assignments, employees: [ccCrossEmployee], requirements: crossRequirements('GC'), leaveImpacts: ccCrossCapacity.leaveImpacts, otherPlans: [], exceptions: [], settings: crossSettings, catalog, previousSchedule: previousContext, startDate: '2026-07-01', endDate: '2026-07-02' });
  assert(!crossIssues.some((item) => item.severity === 'blocker'), 'Cross Coverage must preserve duplicate, employment, block, Off, transition, catalog, plan, and exception rules.');
  const participationIssues = validateProductionSchedule({ assignments: [ccToGc.assignments[0]], employees: [participationBlockedEmployee], requirements: crossRequirements('GC'), leaveImpacts: [], otherPlans: [], exceptions: [], settings: crossSettings, catalog, previousSchedule: previousContext, startDate: '2026-07-01', endDate: '2026-07-02' });
  assert(participationIssues.some((item) => item.issueId.startsWith('period-participation:') && item.severity === 'blocker'), 'manual or locked assignment on an excluded participation date must revalidate as a blocker.');
  const duplicateCrossIssues = validateProductionSchedule({ assignments: [...ccToGc.assignments, { ...ccToGc.assignments[0], assignmentId: 'duplicate-cross' }], employees: [ccCrossEmployee], requirements: crossRequirements('GC'), leaveImpacts: ccCrossCapacity.leaveImpacts, otherPlans: [], exceptions: [], settings: crossSettings, catalog, previousSchedule: previousContext, startDate: '2026-07-01', endDate: '2026-07-02' });
  assert(duplicateCrossIssues.some((item) => item.issueId.startsWith('duplicate:') && isNonOverridableSchedulingIssue(item)), 'duplicate employee/date assignments must remain non-overridable hard blockers.');
  const crossReport = buildSchedulingReport({ workforce: { included: [ccCrossEmployee], needsReview: [], excluded: [], ccCount: 1, gcCount: 0, exclusionCounts: {}, startingDuringPeriod: 0, leavingDuringPeriod: 0, crossCoverageEligibleCount: 1 }, capacities: ccCrossCapacity.capacities, assignments: ccToGc.assignments, requirements: crossRequirements('GC'), settings: crossSettings, issues: crossIssues, manualEdits: [], startDate: '2026-07-01', endDate: '2026-07-02', surplusAllocation: { plannedLeaveShifts: 0, otherPlanShifts: 0, bufferShifts: 0, confirmed: true }, rejectedCrossCoverageReasons: ccToGc.crossCoverage.rejectedCandidateReasons });
  assert(crossReport.crossCoverage.shortageBefore === 2 && crossReport.crossCoverage.shortageAfter === 0 && crossReport.crossCoverage.ccToGcAssignments === 2, 'Cross Coverage reporting must separate before and after shortage and direction counts.');
  assert(crossReport.areaBreakdown.CC.employees + crossReport.areaBreakdown.GC.employees === crossReport.workforce.cc + crossReport.workforce.gc && crossReport.areaBreakdown.CC.shortageAfter + crossReport.areaBreakdown.GC.shortageAfter === crossReport.crossCoverage.shortageAfter, 'combined area report arithmetic must reconcile for one run.');

  const first = generatedA.assignments[0];
  let missingReasonBlocked = false;
  try { applyManualAssignmentEdit({ assignments: generatedA.assignments, assignmentId: first.assignmentId, patch: { locked: true }, reason: '', actor }); } catch { missingReasonBlocked = true; }
  assert(missingReasonBlocked, 'manual override reason must be required.');
  const edit = applyManualAssignmentEdit({ assignments: generatedA.assignments, assignmentId: first.assignmentId, patch: { locked: true }, reason: 'Operational requirement', actor });
  assert(edit.assignments.find((item) => item.assignmentId === first.assignmentId)?.locked, 'manual assignment must support locking.');
  assert(JSON.stringify(undoManualAssignmentEdit(edit.assignments, edit.edit)) === JSON.stringify(generatedA.assignments), 'Undo must restore the prior assignment.');
  const addedAssignment = { ...first, assignmentId: 'manual-new', employeeId: '009999', employeeName: 'Invented Manual', date: '2026-07-07', source: 'manual' as const };
  const added = addManualAssignment({ assignments: generatedA.assignments, assignment: addedAssignment, reason: 'Operational coverage need', actor });
  assert(added.assignments.some((item) => item.assignmentId === 'manual-new') && JSON.stringify(undoManualAssignmentEdit(added.assignments, added.edit)) === JSON.stringify(generatedA.assignments), 'manual unfilled-slot placement must support apply and Undo.');

  const signatureA = schedulingInputSignature({ employeeId: '001306', target: 24 });
  const signatureB = schedulingInputSignature({ target: 24, employeeId: '001306' });
  assert(signatureA === signatureB, 'input signature must be order-independent and reproducible.');
  assert(typeof (fractional as EmployeeCapacity).employeeId === 'string', 'capacity employeeId must remain a string.');

  assertSchedulingLifecycleTransition({ from: 'draft', to: 'awaitingOwnerReview', role: 'operation' });
  assertSchedulingLifecycleTransition({ from: 'awaitingOwnerReview', to: 'approvedNotPublished', role: 'owner' });
  let operationApprovalBlocked = false;
  try { assertSchedulingLifecycleTransition({ from: 'awaitingOwnerReview', to: 'approvedNotPublished', role: 'operation' }); } catch { operationApprovalBlocked = true; }
  assert(operationApprovalBlocked, 'Operation must not approve a schedule.');
  let directPublishBlocked = false;
  try { assertSchedulingLifecycleTransition({ from: 'draft', to: 'published', role: 'owner' }); } catch { directPublishBlocked = true; }
  assert(directPublishBlocked, 'Draft must not publish without exact Owner approval.');
  assert(isSchedulingPublicationAlreadyActive({ status: 'published', approvedVersionId: 'version-1', activeVersionId: 'version-1' }), 'repeated publication of the active approved version must be idempotent.');
  assert(buildSchedulingReviewSnapshotHash({ assignments: [{ code: 'D1' }] }) !== buildSchedulingReviewSnapshotHash({ assignments: [{ code: 'D2' }] }), 'post-submission assignment edits must invalidate the exact review snapshot hash.');

  const approvedFixture: any = {
    status: 'approvedNotPublished', approvedVersionId: 'version-1', approvedSnapshotHash: 'hash-1', revisionNumber: 2, approvedBy: 'Owner',
    inputSnapshot: { period: { startDate: '2026-07-01', endDate: '2026-07-03' }, settings: { crossCoverageMode: 'Minimum Coverage Only' } },
    assignments: [
      { employeeId: '001306', employeeName: 'Invented A', workforceGroup: 'CC', homeArea: 'CC', assignedArea: 'CC', isCrossCoverage: false, shift: 'Day', date: '2026-07-01', code: 'D1' },
      { employeeId: '001306', employeeName: 'Invented A', workforceGroup: 'GC', homeArea: 'CC', assignedArea: 'GC', isCrossCoverage: true, crossCoverageDirection: 'CC to GC', shift: 'Day', date: '2026-07-02', code: 'D11' },
      { employeeId: '007838', employeeName: 'Invented B', workforceGroup: 'GC', shift: 'Night', date: '2026-07-01', code: 'N1' },
    ],
    productionReport: { workforce: { cc: 1, gc: 1 }, capacity: { exactHours: 48, roundedShifts: 4, roundingBalanceHours: 0, periodExclusionHours: 12 }, coverage: [], issues: [], crossCoverage: { mode: 'Minimum Coverage Only', shortageBefore: 1, shortageAfter: 0, ccToGcAssignments: 1, gcToCcAssignments: 0 } },
    manualEdits: [],
  };
  const exportModel = buildApprovedScheduleExportModel(approvedFixture, 'full');
  assert(exportModel.scheduleSections.length === 3, 'approved export must contain only relevant non-empty assigned-area schedule sections.');
  assert(exportModel.scheduleSections[0].rows[0].employeeId === '001306', 'Excel/PDF export model must preserve leading-zero IDs as text.');
  assert(exportModel.summaryRows.some((row) => row[1] === 'Approved - Not Published'), 'export must use the immutable approved-not-published status without publishing.');
  assert(exportModel.summaryRows.some((row) => row[0] === 'Period exclusion hours' && row[1] === 12), 'approved export must preserve aggregate period exclusion impact.');
  assert(exportModel.summaryRows.some((row) => row[0] === 'CC to GC assignments' && row[1] === 1) && exportModel.scheduleSections.find((item) => item.title === 'GC Day')?.rows[0].homeArea === 'CC', 'approved export must preserve Cross Coverage direction and Home Area.');
  const pdfHtml = buildApprovedSchedulePdfHtml(exportModel);
  assert(pdfHtml.includes('DutySync Approved Schedule') && pdfHtml.includes('CC Day') && pdfHtml.includes('GC Night'), 'print-ready PDF model must include approval metadata and relevant schedule sections.');
  const approvedWorkbook = buildApprovedScheduleWorkbook(approvedFixture, 'full');
  assert(approvedWorkbook.SheetNames.includes('Approval Summary') && approvedWorkbook.SheetNames.includes('CC Day') && approvedWorkbook.SheetNames.includes('GC Night'), 'print-ready Excel must contain approval and relevant schedule sheets.');
  assert(approvedWorkbook.Sheets['CC Day'].B6?.t === 's' && approvedWorkbook.Sheets['CC Day'].B6?.v === '001306', 'Excel employee IDs must remain text with leading zeros.');
  assert((approvedWorkbook.Sheets['CC Day'] as any)['!pageSetup']?.orientation === 'landscape' && (approvedWorkbook.Sheets['CC Day'] as any)['!freeze']?.ySplit === 5, 'schedule worksheets must be landscape, fit-to-width, and frozen below headers.');

  const publishedVersion = { ...approvedFixture, versionId: 'version-1', status: 'published', inputSnapshot: { ...approvedFixture.inputSnapshot, workforce: { included: [{ employeeId: '001306' }, { employeeId: '007838' }] } } };
  const projection = buildPublishedScheduleCalendarProjection({ requestedEmployeeId: '1306', pointer: { periodId: 'period_2026-07-01_2026-07-03', activeVersionId: 'version-1' }, version: publishedVersion, visibleStartDate: '2026-07-01', visibleEndDate: '2026-07-03' });
  assert(projection.items.length === 3 && projection.items.every((item) => item.employeeId === '001306'), 'employee calendar must return only the uniquely matched signed-in employee, preserving the stored ID.');
  assert(projection.items.some((item) => item.shiftType === 'OFF'), 'active published periods must include employee Off days.');
  assert(projection.items.some((item) => item.isCrossCoverage && item.homeArea === 'CC' && item.assignedArea === 'GC'), 'published employee projection must preserve Cross Coverage without exposing another employee.');
  const notPublishedProjection = buildPublishedScheduleCalendarProjection({ requestedEmployeeId: '001306', pointer: { periodId: 'period_2026-07-01_2026-07-02', activeVersionId: null }, version: publishedVersion, visibleStartDate: '2026-07-01', visibleEndDate: '2026-07-02' });
  assert(notPublishedProjection.items.length === 0, 'approved-not-published schedule must not appear without an active pointer.');
  const mergedCalendar = mergePublishedScheduleCalendar([{ employeeId: '001306', date: '2026-06-30', shiftCode: 'LEGACY-OUTSIDE', shiftType: 'DAY_SHIFT', shiftLabel: 'Legacy outside', rosterType: 'cc' }, { employeeId: '001306', date: '2026-07-01', shiftCode: 'LEGACY-INSIDE', shiftType: 'DAY_SHIFT', shiftLabel: 'Legacy inside', rosterType: 'cc' }], projection);
  assert(mergedCalendar.some((item) => item.shiftCode === 'LEGACY-OUTSIDE') && !mergedCalendar.some((item) => item.shiftCode === 'LEGACY-INSIDE'), 'Scheduling Engine source must replace legacy rows only on active covered dates without duplicates.');
  const missingEmployeeProjection = buildPublishedScheduleCalendarProjection({ requestedEmployeeId: '009999', pointer: { periodId: 'period_2026-07-01_2026-07-03', activeVersionId: 'version-1' }, version: publishedVersion, visibleStartDate: '2026-07-01', visibleEndDate: '2026-07-03' });
  assert(missingEmployeeProjection.items.length === 0 && missingEmployeeProjection.coveredDates.size === 0, 'a missing employee projection must not expose or infer another employee schedule.');
  const largePayload = { assignments: Array.from({ length: 4_200 }, (_, index) => ({ employeeId: `E${String(index % 180).padStart(5, '0')}`, employeeName: `Invented Employee ${index % 180}`, assignmentId: `assignment-${index}`, date: `2026-07-${String((index % 28) + 1).padStart(2, '0')}`, shift: index % 2 ? 'Night' : 'Day', workforceGroup: index % 3 ? 'CC' : 'GC', unit: 'Invented Unit', code: index % 2 ? 'N1' : 'D1', source: 'generated', locked: false })) };
  const chunked = chunkSchedulingJsonPayload(largePayload);
  assert(chunked.chunks.length > 1 && chunked.chunks.every((chunk) => chunk.length <= 180_000), 'production-scale immutable payload must be chunked below the Firestore document boundary.');
  assert(JSON.stringify(joinSchedulingJsonChunks(chunked.chunks)) === JSON.stringify(largePayload), 'chunked approved payload must reconstruct exactly.');
}
