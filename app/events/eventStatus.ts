import type { PresentationStatus, ShiftEvent } from './eventTypes';
import { normalizeEventStatus, normalizeEventType } from './eventTypes';
import { resolveEventEndDate, riyadhOperationalContext, type EventsOperationalContext } from './eventDateRange';

export const UNDER_REVIEW_STATUSES = new Set([
  'pending_operation_review',
  'pending_line_manager_approval',
]);
export const APPROVED_STATUSES = new Set([
  'approved_schedule_pending_update',
  'line_manager_approved',
  'schedule_updated_pending_line_manager_followup',
  'schedule_updated_pending_operation_closure',
  'schedule_updated_pending_line_manager_closure',
]);
export const REJECTED_STATUSES = new Set(['rejected_schedule_pending_update', 'rejected_by_operation', 'line_manager_rejected', 'rejected']);
export const CANCELLED_STATUSES = new Set(['cancelled', 'canceled', 'voided', 'deleted']);
export const CLOSED_STATUSES = new Set(['operation_closed', 'line_manager_closed', 'line_manager_followup_completed', 'completed', 'closed']);

export function presentationStatusFor(value: any): PresentationStatus {
  const status = normalizeEventStatus(value);
  if (UNDER_REVIEW_STATUSES.has(status)) return 'under_review';
  if (APPROVED_STATUSES.has(status)) return 'approved';
  if (REJECTED_STATUSES.has(status)) return 'rejected';
  if (CANCELLED_STATUSES.has(status)) return 'cancelled';
  if (CLOSED_STATUSES.has(status)) return 'closed';
  return 'unknown';
}

export function presentationStatusLabel(value: any) {
  const group = presentationStatusFor(value);
  if (group === 'under_review') return 'Under Review';
  if (group === 'approved') return 'Approved';
  if (group === 'rejected') return 'Rejected';
  if (group === 'cancelled') return 'Cancelled';
  if (group === 'closed') return 'Closed';
  const raw = String(value || '').trim();
  if (!raw) return 'Status unavailable';
  return 'Status unavailable';
}

export function eventWorkflowStatusLabel(value: any, actionRequired = false) {
  if (actionRequired) return 'Needs action';

  const status = normalizeEventStatus(value);
  const labels: Record<string, string> = {
    pending_operation_review: 'Needs review',
    pending_line_manager_approval: 'Needs review',
    approved_schedule_pending_update: 'Active',
    line_manager_approved: 'Active',
    rejected_schedule_pending_update: 'Rejected',
    rejected_by_operation: 'Rejected by Operation',
    line_manager_rejected: 'Rejected by Line Manager',
    schedule_updated_pending_line_manager_followup: 'Follow-up needed',
    schedule_updated_pending_operation_closure: 'Active',
    schedule_updated_pending_line_manager_closure: 'Ready to close',
    line_manager_followup_completed: 'Closed',
    operation_closed: 'Closed',
    line_manager_closed: 'Closed',
    completed: 'Closed',
    closed: 'Closed',
    cancelled: 'Cancelled',
    canceled: 'Cancelled',
  };

  return labels[status] || presentationStatusLabel(value);
}

export function eventWorkflowStatusLabelForType(eventType: unknown, value: any, actionRequired = false) {
  if (actionRequired) return 'Needs action';
  const type = String(eventType || '').trim().toLowerCase();
  const status = normalizeEventStatus(value);
  if (type === 'code_change' && status === 'approved_schedule_pending_update') return 'Active';
  if (type === 'absence' && status === 'pending_operation_review') return 'Needs review';
  return eventWorkflowStatusLabel(value, false);
}

export function eventWorkflowStatusLabelForEvent(
  event: Pick<ShiftEvent, 'eventType' | 'status' | 'startDate' | 'endDate' | 'durationDays' | 'shift' | 'coverageEndAt' | 'source' | 'coverageLinkMode' | 'lastAutomatedAction' | 'administrativeClosureState'>,
  actionRequired = false,
) {
  if (event.administrativeClosureState === 'closed') return 'Closed';
  if (event.administrativeClosureState === 'review_required') return 'Review needed';
  const type = String(event.eventType || '').trim().toLowerCase();
  const status = normalizeEventStatus(event.status);
  if (status === 'schedule_updated_pending_line_manager_followup') return 'Follow-up needed';
  if ((type === 'overtime' || type === 'time_owing') && isOperationCloseReady(event)) return 'Ready to close';
  if ((type === 'early_leave' || type === 'late_coming') && status === 'approved_schedule_pending_update') return 'Active';
  if ((type === 'early_leave' || type === 'late_coming') && status === 'schedule_updated_pending_line_manager_closure') return 'Ready to close';
  if (type === 'code_change' && status === 'operation_closed' && String(event.lastAutomatedAction || '').trim() === 'code_change_closed') return 'Closed';
  if (actionRequired) return 'Needs action';
  const linkedCoverage = (type === 'overtime' || type === 'time_owing')
    && String(event.source || '').trim().toLowerCase() === 'time_balance_coverage'
    && String(event.coverageLinkMode || '').trim().toLowerCase() === 'atomic_event';
  if (linkedCoverage && status === 'schedule_updated_pending_operation_closure') return 'Active';
  return eventWorkflowStatusLabelForType(event.eventType, event.status, false);
}


// This is display eligibility only. The mutation server independently checks
// role, current document state/revision, and an authoritative server clock.
export function operationCloseDueAt(event: Pick<ShiftEvent, 'eventType' | 'startDate' | 'endDate' | 'durationDays' | 'shift' | 'source' | 'coverageLinkMode' | 'coverageEndAt'>): number | null {
  if (!['overtime', 'time_owing'].includes(normalizeEventType(event.eventType))) return null;
  if (String(event.source || '').trim().toLowerCase() === 'time_balance_coverage'
    && String(event.coverageLinkMode || '').trim().toLowerCase() === 'atomic_event') {
    const linkedEnd = Date.parse(String(event.coverageEndAt || ''));
    return Number.isFinite(linkedEnd) ? linkedEnd : null;
  }
  const date = resolveEventEndDate(event);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const shift = String(event.shift || '').trim().toLowerCase();
  if (shift !== 'day' && shift !== 'night') return null;
  const midnight = Date.parse(`${date}T00:00:00+03:00`);
  if (!Number.isFinite(midnight)) return null;
  return shift === 'night' ? midnight + 31 * 60 * 60 * 1000 : midnight + 19 * 60 * 60 * 1000;
}

export function isOperationCloseReady(
  event: Pick<ShiftEvent, 'eventType' | 'status' | 'startDate' | 'endDate' | 'durationDays' | 'shift' | 'source' | 'coverageLinkMode' | 'coverageEndAt'>,
  atMs: number = Date.now(),
): boolean {
  const status = normalizeEventStatus(event.status);
  if (!['approved_schedule_pending_update', 'schedule_updated_pending_operation_closure'].includes(status)) return false;
  const due = operationCloseDueAt(event);
  return due !== null && Number.isFinite(atMs) && atMs >= due;
}

export function isTerminalEvent(event: Pick<ShiftEvent, 'status' | 'administrativeClosureState'>) {
  if (event.administrativeClosureState === 'closed') return true;
  const group = presentationStatusFor(event.status);
  return group === 'rejected' || group === 'cancelled' || group === 'closed';
}

export function eventHasStartedByOperationalContext(
  event: Pick<ShiftEvent, 'startDate' | 'shift'>,
  context: EventsOperationalContext = riyadhOperationalContext(),
) {
  if (event.startDate < context.serviceDate) return true;
  if (event.startDate > context.serviceDate) return false;
  const shift = String(event.shift || '').trim().toLowerCase();
  if (shift === 'night') return context.shift === 'night';
  return true;
}

export function eventEndedBeforeOperationalContext(
  event: Pick<ShiftEvent, 'startDate' | 'endDate' | 'durationDays' | 'shift'>,
  context: EventsOperationalContext = riyadhOperationalContext(),
) {
  const endDate = resolveEventEndDate(event);
  if (endDate < context.serviceDate) return true;
  if (endDate > context.serviceDate) return false;
  const shift = String(event.shift || '').trim().toLowerCase();
  return shift === 'day' && context.shift === 'night';
}

export function belongsInHistory(
  event: ShiftEvent,
  context: EventsOperationalContext = riyadhOperationalContext(),
) {
  if (isTerminalEvent(event)) return true;
  // Pending or active events can require a later human action regardless of service date.
  // A past shift is not administrative closure.
  return false;
}
