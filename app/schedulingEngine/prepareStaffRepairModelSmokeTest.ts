import {
  buildBulkActionPreview,
  buildPrepareStaffRepairPlan,
  choosePrepareStaffNextIssue,
  type PrepareStaffRepairRow,
} from './prepareStaffRepairModel';
import type { EmployeeSchedulingProfile } from './types';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`Prepare Staff repair model smoke test failed: ${message}`);
  }
}

function profile(overrides: Partial<EmployeeSchedulingProfile> = {}): EmployeeSchedulingProfile {
  return {
    employeeId: overrides.employeeId || '010044',
    employeeIdNormalized: overrides.employeeIdNormalized || '10044',
    homeGroup: overrides.homeGroup || 'UNASSIGNED',
    homeScheduleArea: overrides.homeScheduleArea || (overrides.homeGroup === 'CC_SHIFTS' ? 'CC' : overrides.homeGroup === 'GC_SHIFTS' ? 'GC' : 'Needs Review'),
    schedulingCategory: overrides.schedulingCategory || (overrides.scheduleType === '12H' ? '12-Hour Shift Staff' : 'Needs Review'),
    crossCoverageEligible: overrides.crossCoverageEligible || (overrides.homeGroup === 'CC_SHIFTS' || overrides.homeGroup === 'GC_SHIFTS' ? 'No' : 'Needs Review'),
    firstWorkingDateOverride: null,
    canWorkGroupsSuggested: overrides.canWorkGroupsSuggested || ['CC_SHIFTS'],
    role: overrides.role || 'Staff',
    scheduleType: Object.prototype.hasOwnProperty.call(overrides, 'scheduleType') ? overrides.scheduleType as any : 'mixed',
    defaultShift: null,
    religionGroup: overrides.religionGroup || 'Unknown',
    religion: overrides.religion || overrides.religionGroup || 'Unknown',
    quota: { targetMode: 'default', targetHoursOverride: null, targetShiftsOverride: null },
    eligibility: {
      mode: 'all_except',
      excludedCodes: [],
      includedOnlyCodes: null,
      excludedGroups: [],
      excludedShifts: [],
      preferredCodes: [],
      avoidCodes: [],
    },
    deployment: {
      internalRequirementFirst: false,
      canDeployRemainingToBedside: false,
      canBedside: false,
      canCrossCover: false,
      targetBedsideGroups: [],
      crossCoverPriority: 1,
    },
    shiftPattern: {
      useGroupDefault: true,
      preferredConsecutiveShifts: [3, 4],
      maxConsecutiveShifts: 4,
      minRestDaysAfterBlock: 2,
      avoidSingleShiftBlocks: true,
      weekendFairness: true,
    },
    overrides: { periodOverrides: [], manualRestrictions: [] },
    reviewStatus: overrides.reviewStatus || 'needs_review',
    createdFrom: 'staffDirectory',
    ...overrides,
  };
}

function row(input: Partial<PrepareStaffRepairRow> & { profile: EmployeeSchedulingProfile }): PrepareStaffRepairRow {
  return {
    id: input.profile.employeeId,
    displayName: input.displayName || 'Test Staff',
    displayId: input.displayId || input.profile.employeeId,
    active: input.active ?? true,
    ready: input.ready ?? false,
    religionGroup: input.religionGroup || input.profile.religionGroup || 'Unknown',
    profile: input.profile,
  };
}

export function runPrepareStaffRepairModelSmokeTest(): void {
  const rows = [
    row({ profile: profile({ employeeId: '010044', homeGroup: 'UNASSIGNED', religionGroup: 'Unknown' }) }),
    row({ profile: profile({ employeeId: '007838', homeGroup: 'CC_SHIFTS', scheduleType: '12H', religionGroup: 'Muslim' }) }),
    row({ profile: profile({ employeeId: '007002', homeGroup: 'GC_SHIFTS', scheduleType: undefined as any, religionGroup: 'Non-Muslim' }) }),
    row({ profile: profile({ employeeId: '009999', homeGroup: 'CC_SHIFTS', scheduleType: '12H', religionGroup: 'Unknown' }), active: false }),
  ];

  const plan = buildPrepareStaffRepairPlan(rows);
  assert(plan.find((item) => item.key === 'missingAssignedTeam')?.count === 1, 'Repair plan should count missing assigned team.');
  assert(plan.find((item) => item.key === 'missingScheduleType')?.count === 1, 'Repair plan should count missing schedule type.');
  assert(plan.find((item) => item.key === 'unknownReligion')?.count === 1, 'Repair plan should not require excluded inactive staff to resolve scheduling warnings.');
  assert(plan.find((item) => item.key === 'readyToMarkReady')?.count === 1, 'Repair plan should count ready-to-mark-ready profiles.');
  assert(choosePrepareStaffNextIssue(rows) === 'missingAssignedTeam', 'Continue Staff Repair should choose highest priority issue.');

  const visibleRows = rows.slice(0, 1);
  const religionPreview = buildBulkActionPreview({
    action: 'religion',
    value: 'Muslim',
    visibleRows,
    allRows: rows,
    filterActive: true,
  });
  assert(religionPreview.scope === 'visibleFilteredProfiles', 'Filtered bulk preview should use visible results.');
  assert(religionPreview.affectedCount === 1, 'Bulk Set Religion preview should count visible affected profiles.');
  assert(religionPreview.sample[0]?.currentValue === 'Unknown', 'Bulk preview should show current value.');
  assert(religionPreview.sample[0]?.newValue === 'Muslim', 'Bulk preview should show new value.');
  assert(religionPreview.targetEmployeeIds[0] === '010044', 'Preview should preserve leading-zero employeeId.');

  const hiddenSafePreview = buildBulkActionPreview({
    action: 'homeGroup',
    value: 'GC_SHIFTS',
    visibleRows,
    allRows: rows,
    filterActive: false,
  });
  assert(hiddenSafePreview.scope === 'allIssueProfiles', 'Unfiltered bulk preview should target issue profiles.');
  assert(hiddenSafePreview.affectedCount === 1, 'Unfiltered home group preview should not silently apply to non-issue hidden profiles.');

  const markReadyPreview = buildBulkActionPreview({
    action: 'markReady',
    visibleRows: rows,
    allRows: rows,
    filterActive: true,
  });
  assert(markReadyPreview.skippedCount >= 2, 'Mark Ready preview should skip invalid or inactive profiles.');
  assert(markReadyPreview.targetEmployeeIds.includes('007838'), 'Valid profiles should be included for Mark Ready.');

  const autoFillPreview = buildBulkActionPreview({
    action: 'autoFill',
    visibleRows: rows,
    allRows: rows,
    filterActive: false,
  });
  assert(autoFillPreview.affectedCount > 0, 'Auto-fill preview should identify missing safe fields.');
  assert(autoFillPreview.targetEmployeeIds.every((id) => typeof id === 'string'), 'Preview write targets should stay string IDs.');
}
