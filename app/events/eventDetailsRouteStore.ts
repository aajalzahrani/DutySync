import type { EventDecision, ShiftEvent } from './eventTypes';

export type EventDetailsRouteOutcome = 'idle' | 'success' | 'error';

export type EventDetailsRouteSnapshot = {
  event: ShiftEvent;
  canReview: boolean;
  canCancel: boolean;
  canAmend: boolean;
  canCompleteFollowUp: boolean;
  canOperationClose: boolean;
  reviewMode: 'line_manager' | 'operation';
  openedFromNotification: boolean;
  actionInProgress: boolean;
  actionMessage: string;
  actionOutcome: EventDetailsRouteOutcome;
};

type EventDetailsRouteEntry = {
  snapshot: EventDetailsRouteSnapshot;
  runDecision: (event: ShiftEvent, decision: EventDecision) => Promise<boolean>;
  runFollowUp: (event: ShiftEvent) => Promise<boolean>;
  runOperationClose: (event: ShiftEvent) => Promise<boolean>;
  runAmend: (event: ShiftEvent) => void;
};

const entries = new Map<string, EventDetailsRouteEntry>();
const listeners = new Map<string, Set<() => void>>();

function normalizedEventId(eventId: unknown) {
  return String(eventId || '').trim();
}

function notify(eventId: string) {
  listeners.get(eventId)?.forEach((listener) => listener());
}

export function registerEventDetailsRoute(input: {
  event: ShiftEvent;
  canReview: boolean;
  canCancel: boolean;
  canAmend: boolean;
  canCompleteFollowUp: boolean;
  canOperationClose: boolean;
  reviewMode: 'line_manager' | 'operation';
  openedFromNotification: boolean;
  runDecision: (event: ShiftEvent, decision: EventDecision) => Promise<boolean>;
  runFollowUp: (event: ShiftEvent) => Promise<boolean>;
  runOperationClose: (event: ShiftEvent) => Promise<boolean>;
  runAmend: (event: ShiftEvent) => void;
}) {
  const eventId = normalizedEventId(input.event.id);
  if (!eventId) return false;
  for (const existingId of entries.keys()) {
    if (existingId === eventId) continue;
    entries.delete(existingId);
    notify(existingId);
  }
  entries.set(eventId, {
    snapshot: {
      event: input.event,
      canReview: input.canReview,
      canCancel: input.canCancel,
      canAmend: input.canAmend,
      canCompleteFollowUp: input.canCompleteFollowUp,
      canOperationClose: input.canOperationClose,
      reviewMode: input.reviewMode,
      openedFromNotification: input.openedFromNotification,
      actionInProgress: false,
      actionMessage: '',
      actionOutcome: 'idle',
    },
    runDecision: input.runDecision,
    runFollowUp: input.runFollowUp,
    runOperationClose: input.runOperationClose,
    runAmend: input.runAmend,
  });
  notify(eventId);
  return true;
}

export function getEventDetailsRouteSnapshot(eventId: unknown) {
  return entries.get(normalizedEventId(eventId))?.snapshot || null;
}

export function subscribeEventDetailsRoute(eventId: unknown, listener: () => void) {
  const key = normalizedEventId(eventId);
  if (!key) return () => {};
  const current = listeners.get(key) || new Set<() => void>();
  current.add(listener);
  listeners.set(key, current);
  return () => {
    current.delete(listener);
    if (!current.size) listeners.delete(key);
  };
}

export function updateEventDetailsRoute(
  eventId: unknown,
  patch: Partial<EventDetailsRouteSnapshot>,
) {
  const key = normalizedEventId(eventId);
  const entry = entries.get(key);
  if (!entry) return false;
  entry.snapshot = { ...entry.snapshot, ...patch };
  notify(key);
  return true;
}

export async function runEventDetailsRouteDecision(eventId: unknown, decision: EventDecision) {
  const key = normalizedEventId(eventId);
  const entry = entries.get(key);
  if (!entry) return false;
  return entry.runDecision(entry.snapshot.event, decision);
}


export async function runEventDetailsRouteFollowUp(eventId: unknown) {
  const key = normalizedEventId(eventId);
  const entry = entries.get(key);
  if (!entry || !entry.snapshot.canCompleteFollowUp) return false;
  return entry.runFollowUp(entry.snapshot.event);
}

export async function runEventDetailsRouteOperationClose(eventId: unknown) {
  const key = normalizedEventId(eventId);
  const entry = entries.get(key);
  if (!entry || !entry.snapshot.canOperationClose) return false;
  return entry.runOperationClose(entry.snapshot.event);
}

export function runEventDetailsRouteAmend(eventId: unknown) {
  const key = normalizedEventId(eventId);
  const entry = entries.get(key);
  if (!entry || !entry.snapshot.canAmend) return false;
  entry.runAmend(entry.snapshot.event);
  return true;
}

export function clearEventDetailsRoute(eventId: unknown) {
  const key = normalizedEventId(eventId);
  const removed = entries.delete(key);
  if (removed) notify(key);
  return removed;
}
