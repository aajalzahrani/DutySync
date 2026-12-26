import { cloudFunctions } from '../firebaseConfig';
import { httpsCallable } from '../viewAs/guardedFunctions';
import type { ActingSupervisorAccess, ActingSupervisorArea, ActingSupervisorShift } from './actingSupervisorAccess';

type ValidateActingSupervisorWriteInput = Readonly<{
  targetDate: string;
  targetShift: ActingSupervisorShift;
  targetArea: ActingSupervisorArea;
  affectedDates?: readonly string[];
  purpose?: 'load_stats' | 'event';
  lookupEmployeeId?: string;
}>;

export type ActingSupervisorEventEmployee = Readonly<{
  employeeId: string;
  employeeName: string;
  employeeEmail?: string;
  lineManagerId?: string;
  lineManagerName?: string;
}>;

type ValidateActingSupervisorResponse = Readonly<{
  ok: boolean;
  access?: ActingSupervisorAccess;
  validatedAt?: string;
  employee?: ActingSupervisorEventEmployee;
}>;

const validateAccessCallable = httpsCallable<ValidateActingSupervisorWriteInput, ValidateActingSupervisorResponse>(
  cloudFunctions,
  'validateActingSupervisorAccess',
);

export async function validateActingSupervisorWrite(input: ValidateActingSupervisorWriteInput) {
  try {
    const response = await validateAccessCallable({
      ...input,
      affectedDates: input.affectedDates ? [...input.affectedDates] : undefined,
    });
    if (!response.data?.ok) throw new Error('ACTING_SUPERVISOR_ACCESS_DENIED');
    return response.data;
  } catch (error) {
    if (error instanceof Error && error.message === 'ACTING_SUPERVISOR_ACCESS_DENIED') throw error;
    const code = String((error as any)?.code || '').toLowerCase();
    if (code.includes('permission-denied') || code.includes('failed-precondition') || code.includes('invalid-argument')) {
      throw new Error('ACTING_SUPERVISOR_ACCESS_DENIED');
    }
    throw error;
  }
}

export async function lookupActingSupervisorEventEmployee(input: {
  employeeId: string;
  targetDate: string;
  targetShift: ActingSupervisorShift;
  targetArea: ActingSupervisorArea;
}): Promise<ActingSupervisorEventEmployee | null> {
  try {
    const response = await validateAccessCallable({
      targetDate: input.targetDate,
      targetShift: input.targetShift,
      targetArea: input.targetArea,
      affectedDates: [input.targetDate],
      purpose: 'event',
      lookupEmployeeId: input.employeeId,
    });
    const employee = response.data?.employee;
    return employee?.employeeId ? employee : null;
  } catch (error) {
    const code = String((error as any)?.code || '').toLowerCase();
    if (code.includes('permission-denied') || code.includes('failed-precondition') || code.includes('invalid-argument')) return null;
    throw error;
  }
}
