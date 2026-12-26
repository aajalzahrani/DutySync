import type { ShiftEvent } from './eventTypes';
import { normalizeEventStatus, normalizeEventType } from './eventTypes';
import {
  canCompleteEventFollowUp,
  canOperationCloseEvent,
  canTakeEventAction,
  isActionableEvent,
} from './eventWorkflow';

export const EVENT_BULK_LIMIT = 25;
export type EventBulkAction = 'approve' | 'reject' | 'complete_follow_up' | 'close_early_late' | 'operation_close';

export const EVENT_BULK_LABELS: Record<EventBulkAction, string> = {
  approve: 'Approve',
  reject: 'Reject',
  complete_follow_up: 'Complete follow-up',
  close_early_late: 'Close Early/Late',
  operation_close: 'Close',
};

// UI eligibility is advisory. Every selected item is checked again, inside
// its own authenticated server transaction, against live scope and revision.
export function eventBulkActionsForItem(
  item: ShiftEvent,
  role: string,
  employeeId: string,
  managedIds: string[],
): EventBulkAction[] {
  if (!item.id || !canTakeEventAction(item, role, employeeId, managedIds)) return [];
  if (isActionableEvent(item, role)) return ['approve', 'reject'];
  if (canOperationCloseEvent(item, role)) return ['operation_close'];
  if (canCompleteEventFollowUp(item, role)) {
    const type = normalizeEventType(item.eventType);
    const status = normalizeEventStatus(item.status);
    return ['early_leave', 'late_coming'].includes(type)
      && status === 'schedule_updated_pending_line_manager_closure'
      ? ['close_early_late'] : ['complete_follow_up'];
  }
  return [];
}

export function eventBulkActionIntersection(
  items: ShiftEvent[],
  role: string,
  employeeId: string,
  managedIds: string[],
): EventBulkAction[] {
  if (items.length < 1 || items.length > EVENT_BULK_LIMIT) return [];
  const choices = eventBulkActionsForItem(items[0], role, employeeId, managedIds);
  return choices.filter((action) => items.every((item) =>
    eventBulkActionsForItem(item, role, employeeId, managedIds).includes(action)));
}

// A known conflict, a denied action or a future due date won't become safe
// just because the same batch is sent again. Retry is reserved for uncertain
// transient outcomes; the batch identity must stay unchanged on retry.
export function shouldOfferEventBulkRetry(results: ReadonlyArray<{ok: boolean; reason?: string}>) {
  const finalReasons = new Set(['stale_revision', 'not_allowed', 'scope_denied', 'not_ready', 'not_found']);
  return results.some((row) => !row.ok && !finalReasons.has(String(row.reason || '')));
}

export function eventBulkRequestItems(items: ShiftEvent[]) {
  return items.map((item) => ({
    eventId: item.id,
    expectedStatus: String(item.status || '').trim(),
    expectedRevision: Math.max(1, Number(item.operationalRevision) || 1),
  }));
}
