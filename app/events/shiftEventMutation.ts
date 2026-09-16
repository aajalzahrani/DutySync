import type { ShiftEvent } from './eventTypes';
import { cloudFunctions } from '../firebaseConfig';
import { httpsCallable } from '../viewAs/guardedFunctions';

export type ShiftEventMutationAction = 'create' | 'amend' | 'decision' | 'follow_up_complete';
export type ShiftEventMutationDecision = 'approve' | 'reject' | 'cancel';

export type ShiftEventMutationConflict = Readonly<{
  mutationCode: string;
  message: string;
  eventId?: string;
  eventType?: string;
  date?: string;
  shift?: string;
  code?: string;
  group?: string;
  employeeId?: string;
  currentRevision?: number;
  expectedRevision?: number;
}>;

export class ShiftEventOperationalMutationError extends Error {
  mutationCode: string;
  details: ShiftEventMutationConflict;

  constructor(message: string, details: ShiftEventMutationConflict) {
    super(message);
    this.name = 'ShiftEventOperationalMutationError';
    this.mutationCode = String(details?.mutationCode || 'mutation_failed');
    this.details = details;
  }
}

export type ShiftEventMutationResponse = Readonly<{
  ok: true;
  eventId: string;
  revision: number;
  mutationType: string;
  event: ShiftEvent;
}>;

function mutationMessage(code: string, fallback: string) {
  if (code === 'duplicate_event') return 'This employee already has the same active Event on this operational shift.';
  if (code === 'employee_unavailable') return 'This employee already has an active Leave or Absence on the selected operational shift.';
  if (code === 'employee_not_working') return 'Code Change is only available when the employee is working on the selected operational shift.';
  if (code === 'code_change_source_changed') return 'The employee moved after this form was opened. Refresh the Event and continue from the current assignment.';
  if (code === 'code_change_noop') return 'Choose a different assignment. The employee is already on that shift code.';
  if (code === 'code_change_history_locked') return 'This Code Change has a later movement on the same operational shift. Amend the latest movement instead.';
  if (code === 'source_shift_mismatch') return 'The employee is scheduled on a different Day/Night period for this service date.';
  if (code === 'employee_assignment_conflict') return 'This employee already has an active assignment change on the selected operational shift.';
  if (code === 'employee_remove_conflict') return 'This employee already has an active Leave or Absence on the selected operational shift.';
  if (code === 'employee_slot_conflict') return 'More than one active Event already affects this employee and operational shift. Resolve the existing conflict first.';
  if (code === 'code_slot_conflict') return 'That shift code is already occupied on the selected operational shift.';
  if (code === 'coverage_link_conflict') return 'Coverage changed after approval. Reopen it from Time Balance and try again.';
  if (code === 'stale_revision') return 'This Event changed after you opened it. Reopen it before applying another change.';
  if (code === 'scope_denied') return 'This employee or operational shift is outside your current access scope.';
  if (code === 'no_changes') return 'No Event changes were detected.';
  if (code === 'target_shift_mismatch') return 'The selected shift code belongs to a different Day/Night period.';
  if (code === 'target_code_invalid') return 'Select a shift code from the available operational code list.';
  if (code === 'mutation_too_large') return 'This Event is too long for one atomic save. Split it into smaller Events.';
  return fallback || 'The operational Event could not be saved.';
}

function mapCallableError(error: any): ShiftEventOperationalMutationError {
  const details = (error?.details && typeof error.details === 'object' ? error.details : {}) as ShiftEventMutationConflict;
  const mutationCode = String(details?.mutationCode || error?.code || 'mutation_failed');
  const fallback = String(error?.message || 'The operational Event could not be saved.').replace(/^Firebase:\s*/i, '').trim();
  const message = mutationMessage(mutationCode, fallback);
  return new ShiftEventOperationalMutationError(message, { ...details, mutationCode, message });
}

async function callMutation(payload: Record<string, any>): Promise<ShiftEventMutationResponse> {
  try {
    const callable = httpsCallable(cloudFunctions, 'mutateShiftEventOperational');
    const response = await callable(payload);
    const data = response.data as any;
    if (!data?.ok || !data?.eventId || !data?.event) {
      throw new ShiftEventOperationalMutationError('The Event service returned an incomplete response.', {
        mutationCode: 'invalid_response',
        message: 'The Event service returned an incomplete response.',
      });
    }
    return {
      ok: true,
      eventId: String(data.eventId),
      revision: Math.max(1, Number(data.revision) || 1),
      mutationType: String(data.mutationType || payload.action || ''),
      event: data.event as ShiftEvent,
    };
  } catch (error) {
    if (error instanceof ShiftEventOperationalMutationError) throw error;
    throw mapCallableError(error);
  }
}

export function createOperationalShiftEvent(event: Record<string, any>, actingSupervisor = false) {
  return callMutation({ action: 'create', event, actingSupervisor });
}

export function amendOperationalShiftEvent(input: {
  eventId: string;
  expectedRevision: number;
  event: Record<string, any>;
}) {
  return callMutation({
    action: 'amend',
    eventId: String(input.eventId || '').trim(),
    expectedRevision: Math.max(1, Number(input.expectedRevision) || 1),
    event: input.event,
  });
}

export function decideOperationalShiftEvent(input: {
  eventId: string;
  expectedStatus: string;
  expectedRevision?: number;
  decision: ShiftEventMutationDecision;
}) {
  return callMutation({
    action: 'decision',
    eventId: String(input.eventId || '').trim(),
    expectedStatus: String(input.expectedStatus || '').trim(),
    expectedRevision: Math.max(1, Number(input.expectedRevision) || 1),
    decision: input.decision,
  });
}


export function completeOperationalEventFollowUp(input: {
  eventId: string;
  expectedRevision: number;
}) {
  return callMutation({
    action: 'follow_up_complete',
    eventId: String(input.eventId || '').trim(),
    expectedRevision: Math.max(1, Number(input.expectedRevision) || 1),
  });
}
