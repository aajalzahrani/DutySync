import { cloudFunctions } from '../firebaseConfig';
import { httpsCallable } from '../viewAs/guardedFunctions';
import type { ActingSupervisorAccess, ActingSupervisorArea, ActingSupervisorShift } from './actingSupervisorAccess';

type ValidateActingSupervisorWriteInput = Readonly<{
  targetDate: string;
  targetShift: ActingSupervisorShift;
  targetArea: ActingSupervisorArea;
  affectedDates?: readonly string[];
  purpose?: 'load_stats' | 'event';
}>;

type ValidateActingSupervisorResponse = Readonly<{
  ok: boolean;
  access?: ActingSupervisorAccess;
  validatedAt?: string;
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
