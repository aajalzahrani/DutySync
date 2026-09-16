import type { PresentationStatus, ShiftEvent } from './eventTypes';
import { normalizeEventStatus } from './eventTypes';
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
  'line_manager_followup_completed',
]);
export const REJECTED_STATUSES = new Set(['rejected_schedule_pending_update', 'rejected_by_operation', 'line_manager_rejected', 'rejected']);
export const CANCELLED_STATUSES = new Set(['cancelled', 'canceled', 'voided', 'deleted']);
export const CLOSED_STATUSES = new Set(['operation_closed', 'line_manager_closed', 'completed', 'closed']);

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
  return raw.replace(/_/g, ' ').replace(/\b\w/g, (character) => character.toUpperCase());
}

export function eventWorkflowStatusLabel(value: any, actionRequired = false) {
  if (actionRequired) return 'Needs Your Review';

  const status = normalizeEventStatus(value);
  const labels: Record<string, string> = {
    pending_operation_review: 'Awaiting Operation Review',
    pending_line_manager_approval: 'Awaiting Line Manager',
    approved_schedule_pending_update: 'Approved · Schedule Pending',
    line_manager_approved: 'Approved by Line Manager',
    rejected_schedule_pending_update: 'Rejected · Schedule Pending',
    rejected_by_operation: 'Rejected by Operation',
    line_manager_rejected: 'Rejected by Line Manager',
    schedule_updated_pending_line_manager_followup: 'Follow-up due',
    schedule_updated_pending_operation_closure: 'Schedule Updated · Operation Closure Pending',
    schedule_updated_pending_line_manager_closure: 'Schedule Updated · Line Manager Closure Pending',
    line_manager_followup_completed: 'Follow-up complete',
    operation_closed: 'Closed by Operation',
    line_manager_closed: 'Closed by Line Manager',
    completed: 'Closed',
    closed: 'Closed',
    cancelled: 'Cancelled',
    canceled: 'Cancelled',
  };

  return labels[status] || presentationStatusLabel(value);
}

export function eventWorkflowStatusLabelForType(eventType: unknown, value: any, actionRequired = false) {
  if (actionRequired) return 'Needs Your Review';
  const type = String(eventType || '').trim().toLowerCase();
  const status = normalizeEventStatus(value);
  if (type === 'code_change' && status === 'approved_schedule_pending_update') return 'Applied · Schedule Pending';
  if (type === 'absence' && status === 'pending_operation_review') return 'Awaiting Line Manager';
  return eventWorkflowStatusLabel(value, false);
}

export function eventWorkflowStatusLabelForEvent(
  event: Pick<ShiftEvent, 'eventType' | 'status' | 'source' | 'coverageLinkMode' | 'lastAutomatedAction'>,
  actionRequired = false,
) {
  const type = String(event.eventType || '').trim().toLowerCase();
  const status = normalizeEventStatus(event.status);
  if (status === 'schedule_updated_pending_line_manager_followup') return 'Follow-up due';
  if ((type === 'early_leave' || type === 'late_coming') && status === 'approved_schedule_pending_update') return 'Approved · Awaiting shift end';
  if ((type === 'early_leave' || type === 'late_coming') && status === 'schedule_updated_pending_line_manager_closure') return 'Ready for Line Manager Closure';
  if (type === 'code_change' && status === 'operation_closed' && String(event.lastAutomatedAction || '').trim() === 'code_change_closed') return 'Completed · DutySync';
  if (actionRequired) return 'Needs Your Review';
  const linkedCoverage = (type === 'overtime' || type === 'time_owing')
    && String(event.source || '').trim().toLowerCase() === 'time_balance_coverage'
    && String(event.coverageLinkMode || '').trim().toLowerCase() === 'atomic_event';
  if (linkedCoverage && status === 'schedule_updated_pending_operation_closure') return 'Scheduled · Event linked';
  return eventWorkflowStatusLabelForType(event.eventType, event.status, false);
}

export function isTerminalEvent(event: Pick<ShiftEvent, 'status'>) {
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
  if (presentationStatusFor(event.status) === 'under_review') return false;
  return eventEndedBeforeOperationalContext(event, context);
}
