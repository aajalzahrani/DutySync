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

export async function deleteEmployeeAuthorityRecord(employeeId: string) {
  if (!auth.currentUser) throw new Error('Authentication is required.');
  const idToken = await auth.currentUser.getIdToken(true);
  const callable = httpsCallable(cloudFunctions, 'deleteEmployeeAccount');
  const response = await callable({ employeeId, idToken });
  return response.data as { ok: boolean };
}
