import type { PresentationStatus, ShiftEvent } from './eventTypes';
import { normalizeEventStatus } from './eventTypes';
import { eventOverlapsRange, riyadhDateKey } from './eventDateRange';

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
    schedule_updated_pending_line_manager_followup: 'Schedule Updated · Follow-up Pending',
    schedule_updated_pending_operation_closure: 'Schedule Updated · Operation Closure Pending',
    schedule_updated_pending_line_manager_closure: 'Schedule Updated · Line Manager Closure Pending',
    line_manager_followup_completed: 'Follow-up Completed',
    operation_closed: 'Closed by Operation',
    line_manager_closed: 'Closed by Line Manager',
    completed: 'Closed',
    closed: 'Closed',
    cancelled: 'Cancelled',
    canceled: 'Cancelled',
  };

  return labels[status] || presentationStatusLabel(value);
}

export function isTerminalEvent(event: Pick<ShiftEvent, 'status'>) {
  const group = presentationStatusFor(event.status);
  return group === 'rejected' || group === 'cancelled' || group === 'closed';
}

export function belongsInHistory(event: ShiftEvent, today = riyadhDateKey()) {
  if (isTerminalEvent(event)) return true;
  return !eventOverlapsRange(event, { startDate: today, endDate: '9999-12-31' }) && presentationStatusFor(event.status) !== 'under_review';
}
