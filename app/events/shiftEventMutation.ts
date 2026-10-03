import type { ShiftEvent } from './eventTypes';
import { cloudFunctions } from '../firebaseConfig';
import { httpsCallable } from '../viewAs/guardedFunctions';

export type ShiftEventMutationAction = 'create' | 'amend' | 'decision' | 'follow_up_complete' | 'trainer_coverage_preview';
export type ShiftEventMutationDecision = 'approve' | 'reject' | 'cancel';

export type TraineeCoverageCandidate = Readonly<{
  employeeId: string;
  employeeName: string;
  shiftCode: string;
  area: string;
  recommended: boolean;
  sameArea: boolean;
}>;

export type TraineeCoveragePreviewItem = Readonly<{
  itemKey: string;
  date: string;
  orienteeKey: string;
  traineeEmployeeId: string;
  traineeName: string;
  shift: string;
  area: string;
  currentTrainerEmployeeId: string;
  candidates: TraineeCoverageCandidate[];
}>;

export type TraineeCoveragePreviewResponse = Readonly<{
  ok: true;
  required: boolean;
  affectedDays: number;
  traineeCount: number;
  items: TraineeCoveragePreviewItem[];
}>;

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
  if (code === 'trainee_coverage_required') return 'Choose a preceptor for every affected orientee day before saving.';
  if (code === 'replacement_trainer_unavailable') return 'A selected preceptor is no longer available. Choose another preceptor and try again.';
  if (code === 'trainee_coverage_scope_too_large') return 'Orientee coverage could not be checked for the selected day. Try again.';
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

export async function previewOperationalTraineeCoverage(input: {
  event: Record<string, any>;
  excludeEventId?: string;
  actingSupervisor?: boolean;
}): Promise<TraineeCoveragePreviewResponse> {
  try {
    const callable = httpsCallable(cloudFunctions, 'mutateShiftEventOperational');
    const response = await callable({
      action: 'trainer_coverage_preview',
      event: input.event,
      excludeEventId: String(input.excludeEventId || '').trim(),
      actingSupervisor: input.actingSupervisor === true,
    });
    const data = response.data as any;
    if (!data?.ok || !Array.isArray(data?.items)) {
      throw new ShiftEventOperationalMutationError('Orientee coverage could not be checked.', {
        mutationCode: 'invalid_response',
        message: 'Orientee coverage could not be checked.',
      });
    }
    return {
      ok: true,
      required: data.required === true,
      affectedDays: Math.max(0, Number(data.affectedDays) || 0),
      traineeCount: Math.max(0, Number(data.traineeCount) || 0),
      items: data.items.map((item: any) => ({
        itemKey: String(item?.itemKey || '').trim(),
        date: String(item?.date || '').trim(),
        orienteeKey: String(item?.orienteeKey || '').trim(),
        traineeEmployeeId: String(item?.traineeEmployeeId || '').trim(),
        traineeName: String(item?.traineeName || 'Orientee').trim(),
        shift: String(item?.shift || '').trim(),
        area: String(item?.area || '').trim(),
        currentTrainerEmployeeId: String(item?.currentTrainerEmployeeId || '').trim(),
        candidates: Array.isArray(item?.candidates) ? item.candidates.map((candidate: any) => ({
          employeeId: String(candidate?.employeeId || '').trim(),
          employeeName: String(candidate?.employeeName || candidate?.employeeId || 'Preceptor').trim(),
          shiftCode: String(candidate?.shiftCode || '').trim(),
          area: String(candidate?.area || '').trim(),
          recommended: candidate?.recommended === true,
          sameArea: candidate?.sameArea === true,
        })).filter((candidate: TraineeCoverageCandidate) => candidate.employeeId) : [],
      })).filter((item: TraineeCoveragePreviewItem) => item.itemKey && item.date),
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
