import type { ShiftEvent } from './eventTypes';
import { auth, cloudFunctions } from '../firebaseConfig';
import { httpsCallable } from '../viewAs/guardedFunctions';
import { publishCommittedShiftEvent } from './committedShiftEventSignal';
import { currentDashboardProjectionSlots } from '../dashboard/dashboardCoverageService';

export type ShiftEventMutationAction = 'create' | 'amend' | 'decision' | 'follow_up_complete' | 'operation_close' | 'trainer_coverage_preview';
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
  if (code === 'stale_revision') return 'This event has changed. Please refresh.';
  if (code === 'historical_admin_closed') return 'This Event is closed.';
  if (code === 'not_ready') return 'This event is not ready to close.';
  if (code === 'scope_denied') return 'This employee or operational shift is outside your current access scope.';
  if (code === 'no_changes') return 'No Event changes were detected.';
  if (code === 'target_shift_mismatch') return 'The selected shift code belongs to a different Day/Night period.';
  if (code === 'target_code_invalid') return 'Select a shift code from the available operational code list.';
  if (code === 'mutation_too_large') return 'This Event is too long for one atomic save. Split it into smaller Events.';
  if (code === 'selection_not_verified' || code === 'stale_selection') return 'The employee selection has changed. Search and select the employee again.';
  if (code === 'trainee_coverage_required') return 'Choose a preceptor for every affected orientee day before saving.';
  if (code === 'replacement_trainer_unavailable') return 'A selected preceptor is no longer available. Choose another preceptor and try again.';
  if (code === 'trainee_coverage_scope_too_large') return 'Orientee coverage could not be checked for the selected day. Try again.';
  if (code === 'trainee_coverage_roster_missing') return 'The roster is incomplete for this date. Orientee coverage cannot be verified. Please retry after the roster is updated.';
  return fallback || 'The operational Event could not be saved.';
}

function mapCallableError(error: any): ShiftEventOperationalMutationError {
  const details = (error?.details && typeof error.details === 'object' ? error.details : {}) as ShiftEventMutationConflict;
  const mutationCode = String(details?.mutationCode || error?.code || 'mutation_failed');
  // Unknown SDK/backend messages may contain implementation details. Only the
  // explicit mutation-code allowlist above is suitable for end-user copy.
  const message = mutationMessage(mutationCode, 'The Event could not be saved. Please try again.');
  return new ShiftEventOperationalMutationError(message, { ...details, mutationCode, message });
}

async function callMutation(payload: Record<string, any>): Promise<ShiftEventMutationResponse> {
  try {
    const initiatingUser = auth.currentUser;
    const elapsedClock=()=>typeof performance!=='undefined'&&typeof performance.now==='function'?performance.now():Date.now();
    const requestStartedAt=elapsedClock();
    const callable = httpsCallable(cloudFunctions, 'mutateShiftEventOperational');
    const coverageSlots = currentDashboardProjectionSlots();
    const response = await callable(coverageSlots.length ? { ...payload, dashboardCoverageSlots: coverageSlots } : payload);
    const data = response.data as any;
    if (!data?.ok || !data?.eventId || !data?.event) {
      throw new ShiftEventOperationalMutationError('The Event service returned an incomplete response.', {
        mutationCode: 'invalid_response',
        message: 'The Event service returned an incomplete response.',
      });
    }
    const result: ShiftEventMutationResponse = {
      ok: true,
      eventId: String(data.eventId),
      revision: Math.max(1, Number(data.revision) || 1),
      mutationType: String(data.mutationType || payload.action || ''),
      event: data.event as ShiftEvent,
    };
    // Server committed the Event: deliver the authoritative result to any
    // mounted Dashboard before resolving the user-visible save success.
    // A successful write belongs to its initiating session. Never deliver an
    // old account's response into a Dashboard mounted after an account switch.
    if (initiatingUser && auth.currentUser === initiatingUser) publishCommittedShiftEvent({
      eventId: result.eventId,
      revision: result.revision,
      event: data.event as Record<string, unknown>,
      coverageProjection: data.dashboardCoverageProjection,
      coverageProjectionRequestElapsedMs:Math.max(0,elapsedClock()-requestStartedAt),
    });
    return result;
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

export type NewEventVerifiedSelection = Readonly<{ scopeKey:string; epoch:string; identityKey:string; employeeId:string }>;

export function createOperationalShiftEvent(event: Record<string, any>, actingSupervisor = false, actingEmployeeDocumentId = '', selection?: NewEventVerifiedSelection, requireSearchProof = false) {
  return callMutation({ action: 'create', event, actingSupervisor,
    ...(selection ? {newEventSelection:selection} : {}),
    ...(requireSearchProof ? {newEventClientContract:'verified_search_v1'} : {}),
    ...(actingEmployeeDocumentId ? { manpowerActingEmployeeDocumentId: actingEmployeeDocumentId } : {}) });
}

export function amendOperationalShiftEvent(input: {
  eventId: string;
  expectedRevision: number;
  event: Record<string, any>;
  actingEmployeeDocumentId?: string;
}) {
  return callMutation({
    ...(input.actingEmployeeDocumentId ? { manpowerActingEmployeeDocumentId: input.actingEmployeeDocumentId } : {}),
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


export function closeOperationalShiftEvent(input: {
  eventId: string;
  expectedStatus: string;
  expectedRevision: number;
}) {
  return callMutation({
    action: 'operation_close',
    eventId: String(input.eventId || '').trim(),
    expectedStatus: String(input.expectedStatus || '').trim(),
    expectedRevision: Math.max(1, Number(input.expectedRevision) || 1),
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

// Single callable request, independently-authorized server transactions.
// Reuse the SAME batchId for a transport retry, never generate a new one.
export type BulkEventMutationAction = 'approve' | 'reject' | 'complete_follow_up' | 'close_early_late' | 'operation_close';
export type BulkEventMutationItem = Readonly<{
  eventId: string;
  expectedStatus: string;
  expectedRevision: number;
}>;
export type BulkEventMutationResult = Readonly<{
  eventId: string;
  ok: boolean;
  revision?: number;
  replayed?: boolean;
  event?: ShiftEvent;
  reason?: string;
}>;
export type BulkEventMutationResponse = Readonly<{
  ok: true;
  completed: number;
  needsAttention: number;
  results: BulkEventMutationResult[];
}>;

export async function bulkMutateOperationalShiftEvents(input: {
  batchId: string;
  bulkAction: BulkEventMutationAction;
  items: BulkEventMutationItem[];
}): Promise<BulkEventMutationResponse> {
  if (input.items.length < 1 || input.items.length > 25
    || !/^[a-zA-Z0-9_-]{16,96}$/.test(input.batchId)) {
    throw new ShiftEventOperationalMutationError('Choose up to 25 Events.', {
      mutationCode: 'invalid_bulk_request', message: 'Choose up to 25 Events.',
    });
  }
  const initiatingUser = auth.currentUser;
  try {
    const callable = httpsCallable(cloudFunctions, 'mutateShiftEventOperational');
    const response = await callable({action: 'bulk', ...input});
    const data = response.data as any;
    if (!data?.ok || !Array.isArray(data?.results) || data.results.length !== input.items.length) {
      throw new ShiftEventOperationalMutationError('Could not complete this selection. Please retry.', {
        mutationCode: 'invalid_response', message: 'Could not complete this selection. Please retry.',
      });
    }
    const results: BulkEventMutationResult[] = data.results.map((raw: any, index: number) => {
      const eventId = String(raw?.eventId || '');
      if (eventId !== input.items[index].eventId || typeof raw?.ok !== 'boolean'
        || (raw.ok && (!raw.event || !Number.isSafeInteger(raw.revision)))) {
        throw new ShiftEventOperationalMutationError('Could not complete this selection. Please retry.', {
          mutationCode: 'invalid_response', message: 'Could not complete this selection. Please retry.',
        });
      }
      return {
        eventId,
        ok: raw.ok,
        ...(raw.ok ? {
          revision: raw.revision as number,
          event: raw.event as ShiftEvent,
          replayed: raw.replayed === true,
        } : {reason: String(raw.reason || 'needs_attention')}),
      };
    });
    const completed = results.filter((item) => item.ok).length;
    const needsAttention = results.length - completed;
    if (initiatingUser && auth.currentUser === initiatingUser) {
      for (const item of results) {
        if (!item.ok || !item.event) continue;
        publishCommittedShiftEvent({
          eventId: item.eventId,
          revision: item.revision || 1,
          event: item.event as Record<string, unknown>,
        });
      }
    }
    return {ok: true, completed, needsAttention, results};
  } catch (error) {
    if (error instanceof ShiftEventOperationalMutationError) throw error;
    throw mapCallableError(error);
  }
}
