import { collection, doc, documentId, getDoc, getDocs, limit, orderBy, query, serverTimestamp, startAfter } from 'firebase/firestore';

import { db } from './firebaseConfig';
import {
  assertNoUndefinedSchedulingData,
  sanitizeSchedulingFirestoreData,
} from './schedulingFirestoreSerialization';
import {
  normalizeEmployeeDirectoryId,
  searchStaffDirectory,
  staffDisplayId,
  staffDisplayName,
  type StaffDirectoryRecord,
} from './staffDirectoryService';
import {
  createInitialSchedulingProfileFromStaffDirectory,
  type StaffDirectoryRow,
} from './schedulingEngine/staffDirectoryMapper';
import {
  autoFillMissingSchedulingProfile,
  markSchedulingProfileReady,
  mergeStaffDirectorySchedulingProfile,
  schedulingProfileDisplayReligion,
  schedulingProfileCategory,
  schedulingProfileCrossCoverage,
  schedulingProfileHomeArea,
  setSchedulingProfileCategory,
  setSchedulingProfileCrossCoverage,
  setSchedulingProfileHomeGroup,
  setSchedulingProfileReligion,
  clearSchedulingProfileReligionOverride,
  setSchedulingProfilePeriodParticipation,
  suggestSchedulingProfileFromDirectory,
  type SchedulingProfileSuggestions,
  summarizeSchedulingProfiles,
  withNormalizedSchedulingProfileReligion,
  type SchedulingProfileBulkSummary,
} from './schedulingEngine/employeeSchedulingProfileBulkTools';
import {
  validateSchedulingProfile,
  type ProfileValidationResult,
} from './schedulingEngine/profileValidation';
import type {
  EmployeeMasterSnapshot,
  EmployeeSchedulingProfile,
  EmployeeRole,
  CrossCoverageEligibility,
  HomeScheduleArea,
  ReligionGroup,
  ScheduleHomeGroup,
  ScheduleType,
  SchedulingHomeGroupValue,
  SchedulingCategory,
  SchedulingPeriodExclusionReason,
  SchedulingPeriodParticipation,
} from './schedulingEngine/types';
import { collectPaginatedResults, executeSchedulingWriteBatches } from './schedulingEngine/production/schedulingPagination';
import { setDoc, writeBatch } from './viewAs/guardedFirestore';

export type SchedulingProfileEditorBundle = {
  staff: StaffDirectoryRecord;
  employee: EmployeeMasterSnapshot;
  profile: EmployeeSchedulingProfile;
  validation: ProfileValidationResult;
  exists: boolean;
  warnings: string[];
};

export type SchedulingProfileReadinessRow = {
  id: string;
  staff: StaffDirectoryRecord | null;
  profile: EmployeeSchedulingProfile;
  displayName: string;
  displayId: string;
  active: boolean;
  ready: boolean;
  issues: string[];
  religionGroup: ReligionGroup;
  employee: EmployeeMasterSnapshot | null;
  suggestions: SchedulingProfileSuggestions | null;
  participationExcluded: boolean;
  fullExclusionPlan: boolean;
};

export type SchedulingProfileReadinessSnapshot = {
  rows: SchedulingProfileReadinessRow[];
  summary: SchedulingProfileBulkSummary;
  historicalWorkbookOnlyCount: number;
};

export type SchedulingProfileReadinessContext = {
  fullExclusionEmployeeIds?: string[];
  historicalWorkbookOnlyCount?: number;
};

export const SCHEDULING_HOME_GROUP_OPTIONS: SchedulingHomeGroupValue[] = [
  'UNASSIGNED',
  'CC_SHIFTS',
  'GC_SHIFTS',
  'CC_SUPERVISORS',
  'GC_SUPERVISORS',
  'AMBULATORY',
  'RESPIRATORY_EDUCATION',
  'RESPIRATORY_ASSISTANT',
  'ADMIN',
];

export const SCHEDULING_ROLE_OPTIONS: EmployeeRole[] = [
  'Staff',
  'Supervisor',
  'SectionHead',
  'Educator',
  'Quality',
  'Assistant',
  'Ambulatory',
  'Admin',
  'AdminSupport',
  'Operation',
  'Unknown',
];

export const SCHEDULING_TYPE_OPTIONS: ScheduleType[] = ['12H', '9H', '6H', 'mixed'];
export const SCHEDULING_RELIGION_OPTIONS: ReligionGroup[] = ['Muslim', 'Non-Muslim', 'Unknown'];
export const SCHEDULING_HOME_AREA_OPTIONS: HomeScheduleArea[] = ['CC', 'GC', 'None', 'Needs Review'];
export const SCHEDULING_CATEGORY_OPTIONS: SchedulingCategory[] = ['12-Hour Shift Staff', '9-Hour Staff', 'Trainee / Student', 'Special Role', 'Not Scheduled', 'Needs Review'];

export function schedulingCategoryDisplayLabel(value: SchedulingCategory | string): string {
  const category = String(value || '');
  return category === 'Trainee / Student' ? 'Orientee / Student' : category;
}
export const SCHEDULING_CROSS_COVERAGE_OPTIONS: CrossCoverageEligibility[] = ['Yes', 'No', 'Needs Review'];
export const SCHEDULING_PERIOD_EXCLUSION_REASON_OPTIONS: SchedulingPeriodExclusionReason[] = ['External Plan', 'Training', 'Temporary Assignment', 'Not Yet Started', 'Leaving During Period', 'Operational Exclusion', 'Medical or Administrative Exclusion', 'Other'];

function text(value: any): string | undefined {
  const next = String(value ?? '').trim();
  return next ? next : undefined;
}

function staffToSchedulingRow(staff: StaffDirectoryRecord): StaffDirectoryRow {
  const profile = staff.staffProfile || {};

  return {
    Status: profile.status || (staff.staffActive === false ? 'Inactive' : 'Active'),
    'HHC Employee ID': profile.hhcEmployeeId,
    'Employee ID': profile.employeeId || staff.employeeIdRaw || staff.employeeId || staff.id,
    Gender: profile.gender,
    Mobile: profile.mobile,
    Email: profile.email,
    'E mail Display Name': profile.displayName || staff.fullName || staff.employeeName,
    'Respiratory Hiring Date': profile.hiringDate,
    Position: profile.position,
    'Job Category/ Leadership Position': profile.jobCategory || profile.leadershipPosition,
    Department: profile.department,
    Section: profile.section,
    'Line Manager': profile.lineManager1,
    '2nd Level Line Manager': profile.lineManager2,
    'Working Areas': profile.workingAreas,
    Religion: profile.religion,
    'Last Working Date': profile.lastWorkingDate,
  };
}

function profileDocumentIds(staff: StaffDirectoryRecord): string[] {
  return Array.from(new Set([
    text(staff.staffProfile?.employeeId),
    text(staff.employeeIdRaw),
    text(staff.employeeId),
    text(staff.employeeIdNormalized),
    text(staff.id),
  ].filter(Boolean) as string[]));
}

async function readExistingSchedulingProfile(staff: StaffDirectoryRecord) {
  const ids = profileDocumentIds(staff);

  for (const id of ids) {
    const snap = await getDoc(doc(db, 'employeeSchedulingProfiles', id));
    if (snap.exists()) {
      return {
        id,
        profile: snap.data() as EmployeeSchedulingProfile,
      };
    }
  }

  return null;
}

export async function searchStaffForSchedulingProfiles(queryText: string): Promise<StaffDirectoryRecord[]> {
  return searchStaffDirectory(queryText, 25);
}

function fromEmployeeDoc(snap: any): StaffDirectoryRecord | null {
  if (!snap.exists()) return null;
  const data = snap.data() || {};
  if (!data.staffProfile) return null;
  return {
    id: snap.id,
    employeeId: data.employeeId,
    employeeName: data.employeeName,
    fullName: data.fullName,
    employeeIdNormalized: data.employeeIdNormalized || snap.id,
    employeeIdRaw: data.employeeIdRaw || data.staffProfile?.employeeId || data.employeeId,
    staffActive: data.staffActive !== false && data.isActive !== false,
    staffProfile: data.staffProfile || {},
    staffDataSyncedAt: data.staffDataSyncedAt,
    updatedAt: data.updatedAt,
  };
}

async function loadStaffDirectoryForScheduling(): Promise<StaffDirectoryRecord[]> {
  const docs = await collectPaginatedResults(async (cursor: any | null) => {
    const snap = await getDocs(query(collection(db, 'employeeStaffDirectory'), orderBy(documentId()), ...(cursor ? [startAfter(cursor)] : []), limit(400)));
    return snap.docs;
  });
  return docs.flatMap((item) => {
    const record = fromEmployeeDoc(item);
    return record ? [record] : [];
  });
}

function isActiveDirectoryRecord(staff: StaffDirectoryRecord): boolean {
  const sourceStatus = String(staff.staffProfile?.status || '').trim().toLowerCase();
  if (sourceStatus && sourceStatus !== 'active') return false;
  return staff.staffActive !== false;
}

async function loadSchedulingProfilesMap(): Promise<Map<string, EmployeeSchedulingProfile>> {
  const docs = await collectPaginatedResults(async (cursor: any | null) => {
    const snap = await getDocs(query(collection(db, 'employeeSchedulingProfiles'), orderBy(documentId()), ...(cursor ? [startAfter(cursor)] : []), limit(400)));
    return snap.docs;
  });
  const profiles = new Map<string, EmployeeSchedulingProfile>();
  docs.forEach((item) => {
    const profile = item.data() as EmployeeSchedulingProfile;
    const ids = [
      item.id,
      profile.employeeId,
      profile.employeeIdNormalized,
      normalizeEmployeeDirectoryId(profile.employeeId),
    ].filter(Boolean) as string[];
    ids.forEach((id) => profiles.set(id, profile));
  });
  return profiles;
}

function findExistingProfile(
  staff: StaffDirectoryRecord,
  profiles: Map<string, EmployeeSchedulingProfile>,
): EmployeeSchedulingProfile | null {
  const ids = profileDocumentIds(staff);
  for (const id of ids) {
    const exact = profiles.get(id) || profiles.get(normalizeEmployeeDirectoryId(id));
    if (exact) return exact;
  }
  return null;
}

function rowFromProfile(staff: StaffDirectoryRecord | null, profile: EmployeeSchedulingProfile, active = true, employee: EmployeeMasterSnapshot | null = null, fullExclusionPlan = false): SchedulingProfileReadinessRow {
  const normalizedProfile = withNormalizedSchedulingProfileReligion(profile);
  const religionGroup = schedulingProfileDisplayReligion(normalizedProfile);
  const issues: string[] = [];
  if (normalizedProfile.homeGroup === 'UNASSIGNED') issues.push('Missing Assigned Team');
  if (!normalizedProfile.scheduleType) issues.push('Missing Schedule Type');
  if (schedulingProfileCategory(normalizedProfile) === 'Needs Review') issues.push('Missing Scheduling Category');
  if (schedulingProfileHomeArea(normalizedProfile) === 'Needs Review') issues.push('Missing Home Area');
  if (schedulingProfileCrossCoverage(normalizedProfile) === 'Needs Review') issues.push('Cross Coverage Needs Review');
  const identityMatchStatus = String((normalizedProfile as any).identityMatchStatus || '');
  if (identityMatchStatus === 'unmatched') issues.push('Unmatched Employee ID');
  if (identityMatchStatus === 'ambiguous') issues.push('Ambiguous Employee ID');
  if ((normalizedProfile as any).historicalTokenConflict === true) issues.push('Historical Token Conflict');
  const sourceStatus = String(staff?.staffProfile?.status || '').trim().toLowerCase();
  if (staff && sourceStatus && (sourceStatus === 'active') !== (staff.staffActive !== false)) issues.push('Status Conflict');
  if (religionGroup === 'Unknown') issues.push('Unknown Religion / Ramadan Category');
  if (normalizedProfile.reviewStatus !== 'confirmed') issues.push('Needs Review');
  if (!active) issues.push('Inactive');
  const participationExcluded = normalizedProfile.periodParticipation?.status === 'Excluded';
  if (participationExcluded) issues.push('Period Excluded');
  if (fullExclusionPlan) issues.push('Full-Exclusion Plan');
  const crossOnlyReview = schedulingProfileCategory(normalizedProfile) === '12-Hour Shift Staff'
    && schedulingProfileHomeArea(normalizedProfile) !== 'Needs Review'
    && schedulingProfileCrossCoverage(normalizedProfile) === 'Needs Review';
  const blockingIssues = issues.filter((issue) => issue !== 'Unknown Religion / Ramadan Category'
    && issue !== 'Cross Coverage Needs Review'
    && !(crossOnlyReview && issue === 'Needs Review'));

  return {
    id: normalizedProfile.employeeId,
    staff,
    profile: normalizedProfile,
    displayName: staff ? staffDisplayName(staff) : normalizedProfile.employeeId,
    displayId: staff ? staffDisplayId(staff) : normalizedProfile.employeeId,
    active,
    ready: active && !participationExcluded && !fullExclusionPlan && blockingIssues.length === 0,
    issues,
    religionGroup,
    employee,
    suggestions: employee ? suggestSchedulingProfileFromDirectory(employee) : null,
    participationExcluded,
    fullExclusionPlan,
  };
}

function summarizeRows(rows: SchedulingProfileReadinessRow[]): SchedulingProfileBulkSummary {
  const base = summarizeSchedulingProfiles(rows.map((row) => row.profile));
  return {
    ...base,
    ready: rows.filter((row) => row.ready).length,
    needsReview: rows.filter((row) => row.active && !row.ready && !row.participationExcluded).length,
    inactive: rows.filter((row) => !row.active).length,
    periodExcluded: rows.filter((row) => row.participationExcluded).length,
    fullExclusionPlan: rows.filter((row) => row.fullExclusionPlan).length,
  };
}

export function buildSchedulingProfileFirestorePayload(
  profile: EmployeeSchedulingProfile,
  actor: { employeeId?: string | null; email?: string | null },
  extra: Record<string, unknown> = {},
) {
  const documentId = String(profile.employeeId || '').trim();
  const normalizedProfile = withNormalizedSchedulingProfileReligion({
    ...profile,
    employeeId: documentId,
    employeeIdNormalized: profile.employeeIdNormalized || normalizeEmployeeDirectoryId(documentId),
    createdFrom: profile.createdFrom || 'staffDirectory',
  });
  const payload = sanitizeSchedulingFirestoreData({
    ...normalizedProfile,
    ...extra,
    updatedAt: serverTimestamp(),
    updatedBy: actor.employeeId || actor.email || null,
  });
  assertNoUndefinedSchedulingData(payload, `employeeSchedulingProfiles/${documentId}`);
  return payload;
}

export type SchedulingProfileBulkWriteResult = {
  totalRequested: number;
  totalSucceeded: number;
  totalFailed: number;
  failedEmployeeIds: string[];
  completedBatchCount: number;
  failedBatchCount: number;
};

async function saveSchedulingProfilesBulk(
  profiles: EmployeeSchedulingProfile[],
  actor: { employeeId?: string | null; email?: string | null },
): Promise<SchedulingProfileBulkWriteResult> {
  const valid = profiles.filter((profile) => Boolean(profile.employeeId.trim())).sort((a, b) => a.employeeId.localeCompare(b.employeeId));
  const executed = await executeSchedulingWriteBatches({
    items: valid,
    key: (profile) => profile.employeeId,
    commit: async (group) => {
      const batch = writeBatch(db);
      group.forEach((profile) => {
        const documentId = profile.employeeId.trim();
        batch.set(doc(db, 'employeeSchedulingProfiles', documentId), buildSchedulingProfileFirestorePayload(profile, actor, { lastSchedulingAction: 'bulk_profile_update' }), { merge: true });
      });
      await batch.commit();
    },
  });
  return { ...executed, failedEmployeeIds: executed.failedKeys };
}

export async function loadSchedulingProfileReadinessSnapshot(context: SchedulingProfileReadinessContext = {}): Promise<SchedulingProfileReadinessSnapshot> {
  const [staffRows, profiles] = await Promise.all([
    loadStaffDirectoryForScheduling(),
    loadSchedulingProfilesMap(),
  ]);

  const seenProfileIds = new Set<string>();
  const fullExclusionIds = new Set((context.fullExclusionEmployeeIds || []).flatMap((id) => [String(id).trim(), normalizeEmployeeDirectoryId(id)]));
  const directoryRows = staffRows
    .map((staff) => {
      const row = staffToSchedulingRow(staff);
      const initial = createInitialSchedulingProfileFromStaffDirectory(row, findExistingProfile(staff, profiles));
      const profile = mergeStaffDirectorySchedulingProfile(row, initial.profile);
      seenProfileIds.add(profile.employeeId);
      seenProfileIds.add(normalizeEmployeeDirectoryId(profile.employeeId));
      return rowFromProfile(staff, profile, isActiveDirectoryRecord(staff), initial.employee, fullExclusionIds.has(profile.employeeId) || fullExclusionIds.has(normalizeEmployeeDirectoryId(profile.employeeId)));
    });

  const inactiveRows: SchedulingProfileReadinessRow[] = [];
  const inactiveProfiles = new Map<string, EmployeeSchedulingProfile>();
  profiles.forEach((profile) => {
    const key = profile.employeeId || profile.employeeIdNormalized || '';
    const normalized = normalizeEmployeeDirectoryId(key);
    if (!key || seenProfileIds.has(key) || seenProfileIds.has(normalized)) return;
    inactiveProfiles.set(key, profile);
  });
  inactiveProfiles.forEach((profile) => inactiveRows.push(rowFromProfile(null, profile, false)));

  const rows = [...directoryRows, ...inactiveRows]
    .sort((a, b) => a.displayName.localeCompare(b.displayName));

  return {
    rows,
    summary: summarizeRows(rows),
    historicalWorkbookOnlyCount: Math.max(0, Number(context.historicalWorkbookOnlyCount) || 0),
  };
}

export async function syncSchedulingProfilesFromStaffDirectory(
  actor: { employeeId?: string | null; email?: string | null },
): Promise<{ written: number; writeResult: SchedulingProfileBulkWriteResult; snapshot: SchedulingProfileReadinessSnapshot }> {
  const staffRows = await loadStaffDirectoryForScheduling();
  const profiles = await loadSchedulingProfilesMap();
  const merged = staffRows.map((staff) => {
    const row = staffToSchedulingRow(staff);
    return mergeStaffDirectorySchedulingProfile(row, findExistingProfile(staff, profiles));
  });
  const writeResult = await saveSchedulingProfilesBulk(merged, actor);
  const snapshot = await loadSchedulingProfileReadinessSnapshot();
  return { written: writeResult.totalSucceeded, writeResult, snapshot };
}

export async function autoFillMissingSchedulingProfiles(
  profileIds: string[],
  actor: { employeeId?: string | null; email?: string | null },
): Promise<SchedulingProfileBulkWriteResult> {
  const snapshot = await loadSchedulingProfileReadinessSnapshot();
  const targets = new Set(profileIds);
  const updates = snapshot.rows
    .filter((row) => targets.has(row.profile.employeeId))
    .map((row) => autoFillMissingSchedulingProfile(row.profile));
  return saveSchedulingProfilesBulk(updates, actor);
}

export async function bulkSetSchedulingProfileReligion(
  profileIds: string[],
  religion: ReligionGroup,
  actor: { employeeId?: string | null; email?: string | null; role?: string | null },
  reason: string,
): Promise<SchedulingProfileBulkWriteResult> {
  if (String(actor.role || '').toLowerCase() !== 'owner') throw new Error('Only an Owner can create a Religion / Ramadan override.');
  if (!String(reason || '').trim()) throw new Error('A reason is required for a Religion / Ramadan override.');
  const snapshot = await loadSchedulingProfileReadinessSnapshot();
  const targets = new Set(profileIds);
  const actorId = actor.employeeId || actor.email || null;
  return saveSchedulingProfilesBulk(
    snapshot.rows.filter((row) => targets.has(row.profile.employeeId)).map((row) => setSchedulingProfileReligion(row.profile, religion, reason, actorId)),
    actor,
  );
}

export async function bulkClearSchedulingProfileReligionOverride(
  profileIds: string[],
  actor: { employeeId?: string | null; email?: string | null; role?: string | null },
): Promise<SchedulingProfileBulkWriteResult> {
  if (String(actor.role || '').toLowerCase() !== 'owner') throw new Error('Only an Owner can remove a Religion / Ramadan override.');
  const snapshot = await loadSchedulingProfileReadinessSnapshot();
  const targets = new Set(profileIds);
  return saveSchedulingProfilesBulk(
    snapshot.rows.filter((row) => targets.has(row.profile.employeeId)).map((row) => clearSchedulingProfileReligionOverride(row.profile)),
    actor,
  );
}

export async function bulkSetSchedulingProfileHomeGroup(
  profileIds: string[],
  homeGroup: SchedulingHomeGroupValue,
  actor: { employeeId?: string | null; email?: string | null },
): Promise<SchedulingProfileBulkWriteResult> {
  const snapshot = await loadSchedulingProfileReadinessSnapshot();
  const targets = new Set(profileIds);
  return saveSchedulingProfilesBulk(
    snapshot.rows.filter((row) => targets.has(row.profile.employeeId)).map((row) => setSchedulingProfileHomeGroup(row.profile, homeGroup)),
    actor,
  );
}

export async function bulkSetSchedulingProfileCategory(
  profileIds: string[],
  category: SchedulingCategory,
  actor: { employeeId?: string | null; email?: string | null },
): Promise<SchedulingProfileBulkWriteResult> {
  const snapshot = await loadSchedulingProfileReadinessSnapshot();
  const targets = new Set(profileIds);
  return saveSchedulingProfilesBulk(snapshot.rows.filter((row) => targets.has(row.profile.employeeId)).map((row) => setSchedulingProfileCategory(row.profile, category)), actor);
}

export async function bulkSetSchedulingProfileCrossCoverage(
  profileIds: string[],
  eligibility: CrossCoverageEligibility,
  actor: { employeeId?: string | null; email?: string | null },
): Promise<SchedulingProfileBulkWriteResult> {
  const snapshot = await loadSchedulingProfileReadinessSnapshot();
  const targets = new Set(profileIds);
  return saveSchedulingProfilesBulk(snapshot.rows.filter((row) => targets.has(row.profile.employeeId)).map((row) => setSchedulingProfileCrossCoverage(row.profile, eligibility)), actor);
}

export async function bulkConfirmSuggestedSchedulingProfileHomeArea(
  profileIds: string[],
  homeArea: 'CC' | 'GC',
  actor: { employeeId?: string | null; email?: string | null },
): Promise<SchedulingProfileBulkWriteResult> {
  const snapshot = await loadSchedulingProfileReadinessSnapshot();
  const targets = new Set(profileIds);
  const homeGroup: SchedulingHomeGroupValue = homeArea === 'CC' ? 'CC_SHIFTS' : 'GC_SHIFTS';
  return saveSchedulingProfilesBulk(snapshot.rows
    .filter((row) => targets.has(row.profile.employeeId) && row.suggestions?.homeScheduleArea === homeArea)
    .map((row) => setSchedulingProfileHomeGroup(row.profile, homeGroup)), actor);
}

export async function bulkSetSchedulingProfilePeriodParticipation(
  profileIds: string[],
  participation: SchedulingPeriodParticipation,
  actor: { employeeId?: string | null; email?: string | null },
): Promise<SchedulingProfileBulkWriteResult> {
  if (participation.status === 'Excluded' && !participation.reason) throw new Error('A structured exclusion reason is required.');
  if (participation.status === 'Excluded' && participation.reason === 'Other' && !String(participation.note || '').trim()) throw new Error('Other exclusion requires a note.');
  if (participation.startDate && participation.endDate && participation.endDate < participation.startDate) throw new Error('Exclusion end date must be on or after the start date.');
  const snapshot = await loadSchedulingProfileReadinessSnapshot();
  const targets = new Set(profileIds);
  return saveSchedulingProfilesBulk(snapshot.rows.filter((row) => targets.has(row.profile.employeeId)).map((row) => setSchedulingProfilePeriodParticipation(row.profile, participation)), actor);
}

export async function bulkMarkSchedulingProfilesReady(
  profileIds: string[],
  actor: { employeeId?: string | null; email?: string | null },
): Promise<SchedulingProfileBulkWriteResult> {
  const snapshot = await loadSchedulingProfileReadinessSnapshot();
  const targets = new Set(profileIds);
  const updates = snapshot.rows
    .filter((row) => targets.has(row.profile.employeeId))
    .map((row) => markSchedulingProfileReady(row.profile))
    .filter((profile) => profile.reviewStatus === 'confirmed');
  return saveSchedulingProfilesBulk(updates, actor);
}

export async function loadSchedulingProfileForStaff(staff: StaffDirectoryRecord): Promise<SchedulingProfileEditorBundle> {
  const existing = await readExistingSchedulingProfile(staff);
  const row = staffToSchedulingRow(staff);
  const initial = createInitialSchedulingProfileFromStaffDirectory(row, existing?.profile ?? null);
  const profile = withNormalizedSchedulingProfileReligion(initial.profile);
  const validation = validateSchedulingProfile(profile, initial.employee);

  return {
    staff,
    employee: initial.employee,
    profile,
    validation,
    exists: Boolean(existing),
    warnings: initial.warnings,
  };
}

export async function loadSchedulingProfileByEmployeeId(employeeId: string): Promise<SchedulingProfileEditorBundle | null> {
  const normalized = normalizeEmployeeDirectoryId(employeeId);
  const exact = normalized ? await getDoc(doc(db, 'employeeStaffDirectory', normalized)) : null;

  if (exact?.exists()) {
    const data = exact.data() || {};
    const staff: StaffDirectoryRecord = {
      id: exact.id,
      employeeId: data.employeeId,
      employeeName: data.employeeName,
      fullName: data.fullName,
      employeeIdNormalized: data.employeeIdNormalized || exact.id,
      employeeIdRaw: data.employeeIdRaw || data.staffProfile?.employeeId || data.employeeId,
      staffActive: data.staffActive !== false,
      staffProfile: data.staffProfile || {},
      staffDataSyncedAt: data.staffDataSyncedAt,
      updatedAt: data.updatedAt,
    };
    return loadSchedulingProfileForStaff(staff);
  }

  const results = await searchStaffForSchedulingProfiles(employeeId);
  if (!results[0]) return null;
  return loadSchedulingProfileForStaff(results[0]);
}

export async function saveSchedulingProfileFromEditor(
  profile: EmployeeSchedulingProfile,
  staff: StaffDirectoryRecord,
  actor: { employeeId?: string | null; email?: string | null },
): Promise<void> {
  const documentId = profile.employeeId.trim();
  if (!documentId) {
    throw new Error('Scheduling profile is missing employee ID.');
  }

  await setDoc(doc(db, 'employeeSchedulingProfiles', documentId), {
    ...buildSchedulingProfileFirestorePayload(profile, actor, {
      staffDirectoryEmployeeDocId: staff.id,
      staffDirectoryDisplayName: staffDisplayName(staff),
      staffDirectoryDisplayId: staffDisplayId(staff),
    }),
  }, { merge: true });
}
