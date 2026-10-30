import { cloudFunctions } from '../firebaseConfig';
import { httpsCallable } from '../viewAs/guardedFunctions';

export type ActingBookingPeriod = { vacationType: string; from: string; to: string };
export type ProtectedActingBookingResult = { ok: true; action: string; bookingId: string; changed?: boolean; employeeId?: string; employeeName?: string; totalDays?: number; revision?: number };
async function callActingBooking(input: Record<string, unknown>): Promise<ProtectedActingBookingResult> {
  const callable = httpsCallable(cloudFunctions, 'mutateManpowerVacationBooking');
  const response = await callable(input);
  const data = response.data as any;
  if (data?.ok !== true || typeof data?.bookingId !== 'string') throw new Error('Booking unavailable. Please try again.');
  return data as ProtectedActingBookingResult;
}
export function createProtectedActingBooking(input: {
  employeeDocumentId: string;
  segments: ActingBookingPeriod[];
  actingEmployeeDocumentIds: string[];
  officialSystemEntryDeadline: string;
}) {
  return callActingBooking({action:'create', ...input});
}
export function decideProtectedActingBooking(bookingId: string, action: 'confirm' | 'cancel') {
  return callActingBooking({action,bookingId});
}
export function amendProtectedActingBooking(input: {
  bookingId: string; expectedRevision: number; employeeDocumentId: string;
  segments: ActingBookingPeriod[]; actingEmployeeDocumentIds: string[]; officialSystemEntryDeadline: string;
}) {
  return callActingBooking({ action: 'amend', ...input });
}
