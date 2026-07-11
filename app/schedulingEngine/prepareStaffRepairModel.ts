import {
  autoFillMissingSchedulingProfile,
  markSchedulingProfileReady,
  schedulingProfileDisplayReligion,
  schedulingProfileCategory,
  setSchedulingProfileHomeGroup,
  setSchedulingProfileReligion,
} from './employeeSchedulingProfileBulkTools';
import type { ReligionGroup, SchedulingHomeGroupValue, EmployeeSchedulingProfile } from './types';

export type PrepareStaffRepairIssueKey =
  | 'syncStaff'
  | 'missingAssignedTeam'
  | 'missingScheduleType'
  | 'unknownReligion'
  | 'needsReview'
  | 'inactiveStaff'
  | 'readyToMarkReady'
  | 'staffReady';

export type PrepareStaffRepairRow = {
  id: string;
  displayName: string;
  displayId: string;
  active: boolean;
  ready: boolean;
  religionGroup: ReligionGroup;
  profile: EmployeeSchedulingProfile;
  participationExcluded?: boolean;
  fullExclusionPlan?: boolean;
};

export type PrepareStaffRepairItem = {
  key: PrepareStaffRepairIssueKey;
  title: string;
  count: number;
  explanation: string;
  recommendedAction: string;
  buttonLabel: 'Fix' | 'Review' | 'Auto-fill' | 'Mark Ready' | 'View' | 'Sync' | 'Continue';
  tone: 'ready' | 'warn' | 'blocked' | 'info';
};

export type BulkPreviewAction = 'religion' | 'homeGroup' | 'markReady' | 'autoFill';
export type BulkPreviewScope = 'visibleFilteredProfiles' | 'allIssueProfiles';

export type BulkPreviewRow = {
  employeeId: string;
  name: string;
  currentValue: string;
  newValue: string;
  skipReason?: string;
};

export type BulkActionPreview = {
  action: BulkPreviewAction;
  actionName: string;
  scope: BulkPreviewScope;
  scopeLabel: string;
  affectedCount: number;
  skippedCount: number;
  sample: BulkPreviewRow[];
  targetEmployeeIds: string[];
};

export function hasSearchOrFilterActive(input: {
  query: string;
  filter: string;
  showOnlyIssues: boolean;
}): boolean {
  return Boolean(input.query.trim() || input.filter !== 'all' || input.showOnlyIssues);
}

function isMissingAssignedTeam(row: PrepareStaffRepairRow) {
  return isRequiredForAutomaticReadiness(row) && row.profile.homeGroup === 'UNASSIGNED';
}

function isMissingScheduleType(row: PrepareStaffRepairRow) {
  return isRequiredForAutomaticReadiness(row) && !row.profile.scheduleType;
}

function isNeedsReview(row: PrepareStaffRepairRow) {
  return isRequiredForAutomaticReadiness(row) && row.profile.reviewStatus !== 'confirmed';
}

function isUnknownReligion(row: PrepareStaffRepairRow) {
  return isRequiredForAutomaticReadiness(row) && row.religionGroup === 'Unknown';
}

function isRequiredForAutomaticReadiness(row: PrepareStaffRepairRow) {
  if (!row.active || row.participationExcluded || row.fullExclusionPlan) return false;
  const category = schedulingProfileCategory(row.profile);
  return category === '12-Hour Shift Staff' || category === 'Needs Review';
}

export function canMarkPrepareStaffRowReady(row: PrepareStaffRepairRow) {
  return Boolean(
    row.active &&
      isRequiredForAutomaticReadiness(row) &&
      row.profile.employeeId &&
      row.displayName &&
      !isMissingAssignedTeam(row) &&
      !isMissingScheduleType(row),
  );
}

export function buildPrepareStaffRepairPlan(rows: PrepareStaffRepairRow[]): PrepareStaffRepairItem[] {
  const total = rows.length;
  const missingAssignedTeam = rows.filter(isMissingAssignedTeam).length;
  const missingScheduleType = rows.filter(isMissingScheduleType).length;
  const unknownReligion = rows.filter(isUnknownReligion).length;
  const needsReview = rows.filter(isNeedsReview).length;
  const inactiveStaff = rows.filter((row) => !row.active).length;
  const readyToMarkReady = rows.filter((row) => row.profile.reviewStatus !== 'confirmed' && canMarkPrepareStaffRowReady(row)).length;
  const requiredRows = rows.filter(isRequiredForAutomaticReadiness);
  const allReady = total > 0 && requiredRows.every((row) => row.ready);

  return [
    {
      key: total === 0 ? 'syncStaff' : 'missingAssignedTeam',
      title: total === 0 ? 'No staff profiles yet' : 'Missing Assigned Team',
      count: total === 0 ? 0 : missingAssignedTeam,
      explanation: total === 0 ? 'Start by syncing staff from Staff Directory.' : 'Every staff member needs an assigned team before scheduling.',
      recommendedAction: total === 0 ? 'Sync active staff into Prepare Staff.' : 'Use Auto-fill or set the assigned team in bulk.',
      buttonLabel: total === 0 ? 'Sync' : 'Fix',
      tone: total === 0 ? 'blocked' : missingAssignedTeam > 0 ? 'blocked' : 'ready',
    },
    {
      key: 'missingScheduleType',
      title: 'Missing Schedule Type',
      count: missingScheduleType,
      explanation: 'Schedule type is needed to apply the correct hours and shift rules.',
      recommendedAction: 'Auto-fill from assigned team or edit the profile.',
      buttonLabel: 'Auto-fill',
      tone: missingScheduleType > 0 ? 'blocked' : 'ready',
    },
    {
      key: 'unknownReligion',
      title: 'Unknown Religion / Ramadan Category',
      count: unknownReligion,
      explanation: 'Needed for Ramadan rules. Unknown stays visible as a warning.',
      recommendedAction: 'Bulk set category or leave Unknown with a warning.',
      buttonLabel: 'Review',
      tone: unknownReligion > 0 ? 'warn' : 'ready',
    },
    {
      key: 'needsReview',
      title: 'Needs Review',
      count: needsReview,
      explanation: 'Profiles need Owner review before demand and draft steps are reliable.',
      recommendedAction: 'Open rows with issues or mark clean profiles ready.',
      buttonLabel: 'Review',
      tone: needsReview > 0 ? 'warn' : 'ready',
    },
    {
      key: 'inactiveStaff',
      title: 'Inactive Staff',
      count: inactiveStaff,
      explanation: 'Inactive records stay visible so they do not silently affect planning.',
      recommendedAction: 'Review inactive records only if they look unexpected.',
      buttonLabel: 'View',
      tone: inactiveStaff > 0 ? 'info' : 'ready',
    },
    {
      key: allReady ? 'staffReady' : 'readyToMarkReady',
      title: allReady ? 'Staff Ready' : 'Ready to Mark Ready',
      count: allReady ? total : readyToMarkReady,
      explanation: allReady ? 'All staff profiles look ready for the next step.' : 'These profiles have required fields and can be marked ready.',
      recommendedAction: allReady ? 'Continue to Rules & Codes.' : 'Preview and confirm before marking ready.',
      buttonLabel: allReady ? 'Continue' : 'Mark Ready',
      tone: allReady ? 'ready' : readyToMarkReady > 0 ? 'info' : 'warn',
    },
  ];
}

export function choosePrepareStaffNextIssue(rows: PrepareStaffRepairRow[]): PrepareStaffRepairIssueKey {
  if (rows.length === 0) return 'syncStaff';
  if (rows.some(isMissingAssignedTeam)) return 'missingAssignedTeam';
  if (rows.some(isMissingScheduleType)) return 'missingScheduleType';
  if (rows.some(isUnknownReligion)) return 'unknownReligion';
  if (rows.some(isNeedsReview)) return 'needsReview';
  if (rows.some((row) => row.profile.reviewStatus !== 'confirmed' && canMarkPrepareStaffRowReady(row))) {
    return 'readyToMarkReady';
  }
  return 'staffReady';
}

function valueForAction(profile: EmployeeSchedulingProfile, action: BulkPreviewAction) {
  if (action === 'religion') return schedulingProfileDisplayReligion(profile);
  if (action === 'homeGroup') return profile.homeGroup || 'UNASSIGNED';
  if (action === 'markReady') return profile.reviewStatus || 'needs_review';
  return `${profile.homeGroup || 'UNASSIGNED'} / ${profile.scheduleType || 'missing'} / ${schedulingProfileDisplayReligion(profile)}`;
}

function applyPreviewTransform(
  row: PrepareStaffRepairRow,
  action: BulkPreviewAction,
  value?: ReligionGroup | SchedulingHomeGroupValue,
) {
  if (action === 'religion') return setSchedulingProfileReligion(row.profile, value as ReligionGroup);
  if (action === 'homeGroup') return setSchedulingProfileHomeGroup(row.profile, value as SchedulingHomeGroupValue);
  if (action === 'markReady') return markSchedulingProfileReady(row.profile);
  return autoFillMissingSchedulingProfile(row.profile);
}

export function buildBulkActionPreview(input: {
  action: BulkPreviewAction;
  value?: ReligionGroup | SchedulingHomeGroupValue;
  visibleRows: PrepareStaffRepairRow[];
  allRows: PrepareStaffRepairRow[];
  filterActive: boolean;
}): BulkActionPreview {
  const scope: BulkPreviewScope = input.filterActive ? 'visibleFilteredProfiles' : 'allIssueProfiles';
  const baseRows = input.filterActive ? input.visibleRows : input.allRows;
  const rows = baseRows.filter((row) => {
    if (input.action === 'religion') {
      return input.value && row.religionGroup !== input.value && (input.filterActive || row.religionGroup === 'Unknown');
    }
    if (input.action === 'homeGroup') {
      return input.value && row.profile.homeGroup !== input.value && (input.filterActive || isMissingAssignedTeam(row));
    }
    if (input.action === 'markReady') return row.profile.reviewStatus !== 'confirmed';
    return isMissingAssignedTeam(row) || isMissingScheduleType(row);
  });

  const previewRows = rows.map<BulkPreviewRow>((row) => {
    const next = applyPreviewTransform(row, input.action, input.value);
    const skipReason = input.action === 'markReady'
      ? !row.active
        ? 'Inactive staff'
        : !canMarkPrepareStaffRowReady(row)
          ? 'Missing assigned team or schedule type'
          : next.reviewStatus !== 'confirmed'
            ? 'Missing assigned team or schedule type'
            : undefined
      : undefined;
    return {
      employeeId: row.profile.employeeId,
      name: row.displayName,
      currentValue: valueForAction(row.profile, input.action),
      newValue: skipReason ? 'Skipped' : valueForAction(next, input.action),
      skipReason,
    };
  });

  const skippedCount = previewRows.filter((row) => row.skipReason).length;
  const affectedRows = previewRows.filter((row) => !row.skipReason);
  const actionName =
    input.action === 'religion'
      ? `Bulk Set Religion: ${input.value}`
      : input.action === 'homeGroup'
        ? `Bulk Set Assigned Team: ${input.value}`
        : input.action === 'markReady'
          ? 'Mark Ready'
          : 'Auto-fill Missing';

  return {
    action: input.action,
    actionName,
    scope,
    scopeLabel: scope === 'visibleFilteredProfiles'
      ? `Applies to visible results: ${rows.length} profiles`
      : `Applies to all profiles with this issue: ${rows.length} profiles`,
    affectedCount: affectedRows.length,
    skippedCount,
    sample: previewRows.slice(0, 5),
    targetEmployeeIds: affectedRows.map((row) => row.employeeId),
  };
}
