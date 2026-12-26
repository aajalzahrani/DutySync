import { auth, cloudFunctions } from './firebaseConfig';
import { httpsCallable } from './viewAs/guardedFunctions';

export type EmployeeAuthorityRecord = {
  documentId: string;
  create: boolean;
  fields: Record<string, unknown>;
};

export const EMPLOYEE_AUTHORITY_RECORD_LIMIT = 250;

export async function upsertEmployeeAuthorityRecords(records: EmployeeAuthorityRecord[]) {
  const callable = httpsCallable(cloudFunctions, 'mutateEmployeeDirectory');
  let updated = 0;
  for (let index = 0; index < records.length; index += EMPLOYEE_AUTHORITY_RECORD_LIMIT) {
    const response = await callable({
      action: 'upsert_records',
      records: records.slice(index, index + EMPLOYEE_AUTHORITY_RECORD_LIMIT),
    });
    updated += Number((response.data as { updated?: number })?.updated || 0);
  }
  return { ok: true, updated };
}

export async function setEmployeeShowcaseAuthority(input: {
  targetDocumentId: string;
  accessExperience: string;
  executiveShowcase: object;
}) {
  const callable = httpsCallable(cloudFunctions, 'mutateEmployeeDirectory');
  const response = await callable({ action: 'set_showcase', ...input });
  return response.data as { ok: boolean; updated: number };
}

export async function releaseEmployeeDeviceBindings(targetDocumentId: string) {
  const callable = httpsCallable(cloudFunctions, 'mutateEmployeeDirectory');
  const response = await callable({ action: 'release_device_bindings', targetDocumentId });
  return response.data as { ok: boolean; released: number };
}

export async function deleteEmployeeAuthorityRecord(employeeId: string) {
  if (!auth.currentUser) throw new Error('Authentication is required.');
  const idToken = await auth.currentUser.getIdToken(true);
  const callable = httpsCallable(cloudFunctions, 'deleteEmployeeAccount');
  const response = await callable({ employeeId, idToken });
  return response.data as { ok: boolean };
}

export type EmployeeAuthorityReadRecord = Record<string, any> & {
  _docId: string;
  employeeDocumentId: string;
  id: string;
  employeeId: string;
  fullName: string;
  email: string;
  role: string;
  isActive: boolean;
  hasAuthUid?: boolean;
};

async function readEmployeeDirectory(action: string, payload: Record<string, unknown> = {}) {
  const callable = httpsCallable(cloudFunctions, 'readEmployeeDirectory');
  const response = await callable({ action, ...payload });
  return (response.data || {}) as any;
}

export async function searchEmployeeAuthorityRecords(query: string) {
  const data = await readEmployeeDirectory('search_records', { query });
  return Array.isArray(data.records) ? data.records as EmployeeAuthorityReadRecord[] : [];
}

export async function lookupEmployeeAuthorityRecords(employeeIds: string[]) {
  if (!employeeIds.length) return [] as EmployeeAuthorityReadRecord[];
  const data = await readEmployeeDirectory('lookup_records', { employeeIds });
  return Array.isArray(data.records) ? data.records as EmployeeAuthorityReadRecord[] : [];
}

export async function resolveEmployeeAuthorityManagerName(employeeId: string) {
  if (!employeeId.trim()) return '';
  const data = await readEmployeeDirectory('resolve_manager_name', { employeeId });
  return String(data.name || '');
}

export async function loadActiveEmployeeAuthorityExportRecords() {
  const data = await readEmployeeDirectory('export_active');
  return Array.isArray(data.records) ? data.records as EmployeeAuthorityReadRecord[] : [];
}

export async function loadViewAsEmployeeDirectory() {
  const data = await readEmployeeDirectory('view_as_directory');
  return Array.isArray(data.records) ? data.records as EmployeeAuthorityReadRecord[] : [];
}


export type ManpowerChairpersonDepartment = 'critical_care' | 'general_care' | 'ambulatory';
export type ManpowerChairperson = { employeeId: string; employeeDocumentId: string; fullName: string };
export type ManpowerChairpersonConfiguration = {
  revision: number;
  assignments: Record<ManpowerChairpersonDepartment, ManpowerChairperson | null>;
};

export async function loadManpowerChairpersons(): Promise<ManpowerChairpersonConfiguration> {
  const data = await readEmployeeDirectory('manpower_chairpersons');
  if (data?.ok !== true || !Number.isSafeInteger(data.revision) || !data.assignments) {
    throw new Error('Could not load department assignments.');
  }
  return {revision:data.revision, assignments:data.assignments};
}

export async function saveManpowerChairperson(input: {
  department: ManpowerChairpersonDepartment;
  targetDocumentId: string;
  expectedRevision: number;
}): Promise<ManpowerChairpersonConfiguration> {
  const callable = httpsCallable(cloudFunctions, 'mutateEmployeeDirectory');
  const response = await callable({action:'set_manpower_chairperson', ...input});
  const data = response.data as any;
  if (data?.ok !== true || !Number.isSafeInteger(data.revision) || !data.assignments) {
    throw new Error('Could not save department assignment.');
  }
  return {revision:data.revision, assignments:data.assignments};
}
