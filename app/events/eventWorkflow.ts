import type {
  EventDecision,
  EventDecisionActor,
  EventDecisionRequest,
  EventRole,
  ShiftEvent,
  StoredEventStatus,
} from './eventTypes';
import {
  LEAVE_EVENT_TYPES,
  normalizeEmployeeId,
  normalizeEventStatus,
  normalizeEventType,
} from './eventTypes';
import { isOperationCloseReady } from './eventStatus';

export class EventDecisionError extends Error {
  code: 'conflict' | 'not_allowed' | 'not_found';

  constructor(code: EventDecisionError['code']) {
    super(code);
    this.code = code;
  }
}

export function isOwnerOrOperation(role: EventRole) {
  return role === 'owner' || role === 'operation';
}

export type InitialEventWorkflowState = Readonly<{
  status: StoredEventStatus;
  requiresOperationApproval: boolean;
}>;

export function initialEventWorkflowState(eventType: unknown): InitialEventWorkflowState {
  if (normalizeEventType(eventType) === 'code_change') {
    return {
      status: 'approved_schedule_pending_update',
      requiresOperationApproval: false,
    };
  }
  return {
    status: 'pending_operation_review',
    requiresOperationApproval: true,
  };
}

export function isActionableEvent(event: ShiftEvent, role: EventRole) {
  if (event.administrativeClosureState) return false;
  const status = normalizeEventStatus(event.status);
  const type = normalizeEventType(event.eventType);
  if (role === 'owner' || role === 'operation') {
    return status === 'pending_operation_review' && type !== 'absence';
  }
  if (role === 'line_manager') {
    return (LEAVE_EVENT_TYPES.has(type) && status === 'pending_line_manager_approval') ||
      (type === 'absence' && status === 'pending_operation_review');
  }
  return false;
}

export function canOperationCloseEvent(event: ShiftEvent, role: EventRole, atMs = Date.now()) {
  if (event.administrativeClosureState) return false;
  return role === 'operation' && isOperationCloseReady(event, atMs);
}

export function canTakeEventAction(event: ShiftEvent, role: EventRole, userEmployeeId: any, managedEmployeeIds: string[] = [], atMs = Date.now()) {
  if (role === 'line_manager' && !canViewEvent(event, role, userEmployeeId, managedEmployeeIds)) return false;
  return isActionableEvent(event, role) || canCompleteEventFollowUp(event, role) || canOperationCloseEvent(event, role, atMs);
}

export function canCancelEvent(event: ShiftEvent, role: EventRole) {
  if (event.administrativeClosureState) return false;
  return isOwnerOrOperation(role) && !['cancelled', 'canceled'].includes(normalizeEventStatus(event.status));
}

export function canAmendEvent(event: ShiftEvent, role: EventRole) {
  if (event.administrativeClosureState) return false;
  const status = normalizeEventStatus(event.status);
  return isOwnerOrOperation(role)
    && !['cancelled', 'canceled', 'rejected_schedule_pending_update', 'line_manager_rejected', 'rejected_by_operation'].includes(status);
}

export function canCompleteEventFollowUp(event: ShiftEvent, role: EventRole) {
  if (event.administrativeClosureState) return false;
  const status = normalizeEventStatus(event.status);
  const type = normalizeEventType(event.eventType);
  if (role !== 'line_manager') return false;
  if (status === 'schedule_updated_pending_line_manager_followup') {
    return LEAVE_EVENT_TYPES.has(type) || type === 'absence';
  }
  return status === 'schedule_updated_pending_line_manager_closure'
    && (type === 'early_leave' || type === 'late_coming');
}

export function nextDecisionStatus(event: ShiftEvent, role: EventRole, decision: EventDecision): StoredEventStatus {
  if (decision === 'cancel') return 'cancelled';
  if (!isActionableEvent(event, role)) throw new EventDecisionError('not_allowed');
  if (decision === 'reject') return role === 'line_manager' ? 'line_manager_rejected' : 'rejected_schedule_pending_update';
  if (role === 'owner') return 'approved_schedule_pending_update';
  if (role === 'line_manager') return normalizeEventType(event.eventType) === 'absence' ? 'approved_schedule_pending_update' : 'line_manager_approved';
  return LEAVE_EVENT_TYPES.has(normalizeEventType(event.eventType)) ? 'pending_line_manager_approval' : 'approved_schedule_pending_update';
}

// Read access for operational Events is intentionally broader than action access.
// Do not reuse this helper to authorize approvals, follow-ups, or writes.
export function canReadEvent(event: ShiftEvent, role: EventRole) {
  return ['owner', 'operation', 'line_manager', 'supervisor'].includes(role);
}

export function canViewEvent(event: ShiftEvent, role: EventRole, userEmployeeId: any, managedEmployeeIds: string[] = []) {
  if (isOwnerOrOperation(role)) return true;
  const userId = normalizeEmployeeId(userEmployeeId);
  const eventEmployeeId = event.employeeIdNormalized || normalizeEmployeeId(event.employeeId);
  if (!userId) return false;
  if (role === 'line_manager') return new Set(managedEmployeeIds.map(normalizeEmployeeId)).has(eventEmployeeId);
  if (role === 'supervisor') return normalizeEmployeeId(event.createdBy) === userId;
  return eventEmployeeId === userId;
}

export function selectActionableEvents(rows: ShiftEvent[], role: EventRole, userEmployeeId: any, managedEmployeeIds: string[] = []) {
  const seen = new Set<string>();
  return rows.filter((event) => {
    const actionable = canTakeEventAction(event, role, userEmployeeId, managedEmployeeIds);
    if (!event.id || seen.has(event.id) || !actionable) return false;
    if (role === 'line_manager' && !canViewEvent(event, role, userEmployeeId, managedEmployeeIds)) return false;
    seen.add(event.id);
    return true;
  });
}

export function createEventActionGuard() {
  const active = new Set<string>();
  return {
    acquire(eventId: string) {
      const clean = String(eventId || '').trim();
      if (!clean || active.has(clean)) return false;
      active.add(clean);
      return true;
    },
    release(eventId: string) {
      active.delete(String(eventId || '').trim());
    },
    has(eventId: string) {
      return active.has(String(eventId || '').trim());
    },
    size() {
      return active.size;
    },
  };
}

export function createEventDeepLinkGuard() {
  const consumed = new Set<string>();
  return {
    consume(eventId: string) {
      const clean = String(eventId || '').trim();
      if (!clean || clean.includes('/') || consumed.has(clean)) return false;
      consumed.add(clean);
      return true;
    },
    has(eventId: string) {
      return consumed.has(String(eventId || '').trim());
    },
  };
}

export async function resolveDeepLinkedEvent(input: {
  eventId: string;
  loadedEvents: ShiftEvent[];
  loadOne: (eventId: string) => Promise<ShiftEvent | null>;
  canAccess: (event: ShiftEvent) => boolean;
}) {
  const eventId = String(input.eventId || '').trim();
  if (!eventId || eventId.includes('/')) return { state: 'invalid' as const, event: null, directReads: 0 };
  const loaded = input.loadedEvents.find((event) => event.id === eventId);
  const event = loaded || await input.loadOne(eventId);
  const directReads = loaded ? 0 : 1;
  if (!event) return { state: 'unavailable' as const, event: null, directReads };
  if (!input.canAccess(event)) return { state: 'forbidden' as const, event: null, directReads };
  return { state: 'opened' as const, event, directReads };
}

export function buildDecisionPatch(event: ShiftEvent, decision: EventDecision, actor: EventDecisionActor, now: any) {
  const status = nextDecisionStatus(event, actor.role, decision);
  const patch: Record<string, any> = {
    status,
    updatedAt: now,
    updatedBy: actor.employeeId,
    updatedByName: actor.name,
  };
  if (status === 'approved_schedule_pending_update' || status === 'pending_line_manager_approval') {
    patch.approvedAt = now;
    patch.approvedBy = actor.employeeId;
    patch.approvedByName = actor.name;
  }
  if (status === 'rejected_schedule_pending_update') {
    patch.rejectedAt = now;
    patch.rejectedBy = actor.employeeId;
    patch.rejectedByName = actor.name;
  }
  if (status === 'line_manager_approved') {
    patch.lineManagerApprovedAt = now;
    patch.lineManagerApprovedBy = actor.employeeId;
    patch.lineManagerApprovedByName = actor.name;
  }
  if (status === 'line_manager_rejected') {
    patch.lineManagerRejectedAt = now;
    patch.lineManagerRejectedBy = actor.employeeId;
    patch.lineManagerRejectedByName = actor.name;
    patch.rejectedAt = now;
    patch.rejectedBy = actor.employeeId;
    patch.rejectedByName = actor.name;
  }
  if (status === 'cancelled') {
    patch.cancelledAt = now;
    patch.cancelledBy = actor.employeeId;
    patch.cancelledByName = actor.name;
  }
  return patch;
}

export type EventDecisionBoundary = {
  read: (eventId: string) => Promise<ShiftEvent | null>;
  write: (eventId: string, patch: Record<string, any>) => void | Promise<void>;
  now: () => any;
};

export async function executeEventDecision(boundary: EventDecisionBoundary, request: EventDecisionRequest) {
  const current = await boundary.read(request.eventId);
  if (!current) throw new EventDecisionError('not_found');
  if (normalizeEventStatus(current.status) !== normalizeEventStatus(request.expectedStatus)) {
    throw new EventDecisionError('conflict');
  }
  if (request.actor.role === 'line_manager' && !canViewEvent(current, request.actor.role, request.actor.employeeId, request.managedEmployeeIds)) {
    throw new EventDecisionError('not_allowed');
  }
  if (request.decision === 'cancel' && !canCancelEvent(current, request.actor.role)) {
    throw new EventDecisionError('not_allowed');
  }
  const patch = buildDecisionPatch(current, request.decision, request.actor, boundary.now());
  await boundary.write(request.eventId, patch);
  return { event: { ...current, ...patch } as ShiftEvent, patch };
}
