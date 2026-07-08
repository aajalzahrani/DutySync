import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';

import { db } from './firebaseConfig';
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
  validateSchedulingProfile,
  type ProfileValidationResult,
} from './schedulingEngine/profileValidation';
import type {
  EmployeeMasterSnapshot,
  EmployeeSchedulingProfile,
  EmployeeRole,
  ReligionGroup,
  ScheduleHomeGroup,
  ScheduleType,
  SchedulingHomeGroupValue,
} from './schedulingEngine/types';

export type SchedulingProfileEditorBundle = {
  staff: StaffDirectoryRecord;
  employee: EmployeeMasterSnapshot;
  profile: EmployeeSchedulingProfile;
  validation: ProfileValidationResult;
  exists: boolean;
  warnings: string[];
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

export async function loadSchedulingProfileForStaff(staff: StaffDirectoryRecord): Promise<SchedulingProfileEditorBundle> {
  const existing = await readExistingSchedulingProfile(staff);
  const row = staffToSchedulingRow(staff);
  const initial = createInitialSchedulingProfileFromStaffDirectory(row, existing?.profile ?? null);
  const validation = validateSchedulingProfile(initial.profile, initial.employee);

  return {
    staff,
    employee: initial.employee,
    profile: initial.profile,
    validation,
    exists: Boolean(existing),
    warnings: initial.warnings,
  };
}

export async function loadSchedulingProfileByEmployeeId(employeeId: string): Promise<SchedulingProfileEditorBundle | null> {
  const normalized = normalizeEmployeeDirectoryId(employeeId);
  const exact = normalized ? await getDoc(doc(db, 'employees', normalized)) : null;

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
    ...profile,
    employeeId: documentId,
    employeeIdNormalized: profile.employeeIdNormalized || normalizeEmployeeDirectoryId(documentId),
    staffDirectoryEmployeeDocId: staff.id,
    staffDirectoryDisplayName: staffDisplayName(staff),
    staffDirectoryDisplayId: staffDisplayId(staff),
    updatedAt: serverTimestamp(),
    updatedBy: actor.employeeId || actor.email || null,
    createdFrom: profile.createdFrom || 'staffDirectory',
  }, { merge: true });
}
