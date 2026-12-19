import type { EventDateRange, EventFilters, ShiftEvent } from './eventTypes';
import { ACTIVE_EVENT_IMPACT_STATUSES, LEAVE_EVENT_TYPES, normalizeEmployeeId, normalizeEventType } from './eventTypes';
import {
  addIsoDays,
  eventOverlapsRange,
  isoDateToUtcMs,
  resolveEventDurationDays,
  resolveEventEndDate,
  riyadhOperationalContext,
  type EventsOperationalContext,
} from './eventDateRange';
import {
  belongsInHistory,
  presentationStatusFor,
  isTerminalEvent,
  eventHasStartedByOperationalContext,
  eventEndedBeforeOperationalContext,
} from './eventStatus';

const EVENT_SEARCH_TEXT_CACHE = new WeakMap<object, string>();

type OperationalAnchor = EventsOperationalContext | string | undefined;

function normalizeOperationalAnchor(anchor?: OperationalAnchor): EventsOperationalContext {
  if (typeof anchor === 'string') return { serviceDate: anchor, shift: 'day' };
  return anchor || riyadhOperationalContext();
}

export type EventOperationalSlot = {
  serviceDate: string;
  shift: 'day' | 'night';
};

export type EventTimelineSection = 'events' | 'history';

function normalizeEventShift(value: unknown): EventOperationalSlot['shift'] | null {
  const shift = String(value || '').trim().toLowerCase();
  return shift === 'day' || shift === 'night' ? shift : null;
}

export function operationalSlotOrdinal(slot: EventOperationalSlot) {
  const dateMs = isoDateToUtcMs(slot.serviceDate);
  if (!Number.isFinite(dateMs)) return Number.NaN;
  return Math.floor(dateMs / 86400000) * 2 + (slot.shift === 'night' ? 1 : 0);
}

export function eventOperationalSlotForSection(
  event: ShiftEvent,
  section: EventTimelineSection,
  anchor?: OperationalAnchor,
): EventOperationalSlot | null {
  const shift = normalizeEventShift(event.shift);
  if (!shift) return null;
  const endDate = resolveEventEndDate(event);
  if (!Number.isFinite(isoDateToUtcMs(event.startDate)) || !Number.isFinite(isoDateToUtcMs(endDate))) return null;

  if (section === 'history') return { serviceDate: endDate, shift };

  const context = normalizeOperationalAnchor(anchor);
  let serviceDate = event.startDate > context.serviceDate ? event.startDate : context.serviceDate;
  if (serviceDate === context.serviceDate) {
    const eventShiftIndex = shift === 'night' ? 1 : 0;
    const contextShiftIndex = context.shift === 'night' ? 1 : 0;
    if (eventShiftIndex < contextShiftIndex) serviceDate = addIsoDays(serviceDate, 1);
  }

  if (serviceDate <= endDate) return { serviceDate, shift };

  // Under-review work can remain operational after its scheduled slot has passed.
  // Keep that work visible under its latest real service slot instead of inventing a future date.
  return { serviceDate: endDate, shift };
}

function operationalSlotRelation(slot: EventOperationalSlot, context: EventsOperationalContext) {
  const delta = operationalSlotOrdinal(slot) - operationalSlotOrdinal(context);
  if (delta === 0) return 0;
  if (delta < 0) return 1;
  return 2;
}

export function sortableEventTime(value: any) {
  if (!value) return 0;
  if (typeof value?.toMillis === 'function') return value.toMillis();
  if (typeof value?.toDate === 'function') return value.toDate().getTime();
  if (typeof value?.seconds === 'number') return value.seconds * 1000;
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

export function dedupeEvents(rows: ShiftEvent[]) {
  const seen = new Set<string>();
  return rows.filter((event) => {
    if (!event.id || seen.has(event.id)) return false;
    seen.add(event.id);
    return true;
  });
}

function durationMatches(event: ShiftEvent, key: EventFilters['duration']) {
  const duration = resolveEventDurationDays(event);
  if (key === '1') return duration === 1;
  if (key === '2_3') return duration >= 2 && duration <= 3;
  if (key === '4_7') return duration >= 4 && duration <= 7;
  if (key === '8_plus') return duration >= 8;
  return true;
}

function textMatches(event: ShiftEvent, rawSearch: string) {
  const search = rawSearch.trim().toLowerCase();
  if (!search) return true;
  // Exact-ID searches are indexed by normalized identity. Keep the same
  // match when a user enters leading zeroes (e.g. 000123 vs 123).
  if (/^\d{1,20}$/.test(search)
    && normalizeEmployeeId(search) === (event.employeeIdNormalized || normalizeEmployeeId(event.employeeId))) return true;
  let indexed = EVENT_SEARCH_TEXT_CACHE.get(event);
  if (!indexed) {
    indexed = [
      event.employeeName,
      event.employeeId,
      event.employeeIdNormalized,
      normalizeEmployeeId(event.employeeId),
      event.eventType,
      event.eventTypeLabel,
      event.createdBy,
      event.createdByName,
      event.lineManagerName,
      event.reason,
      event.notes,
      event.shift,
      event.area,
    ].map((value) => String(value || '').toLowerCase()).join('\n');
    EVENT_SEARCH_TEXT_CACHE.set(event, indexed);
  }
  return indexed.includes(search);
}

export function applyEventFilters(rows: ShiftEvent[], filters: EventFilters) {
  return rows.filter((event) => {
    const type = normalizeEventType(event.eventType);
    const presentation = event.administrativeClosureState === 'closed'
      ? 'closed' : presentationStatusFor(event.status);
    const explicitlyFilteringCancelled = filters.presentationStatus === 'cancelled';
    if (!filters.includeCancelled && presentation === 'cancelled' && !explicitlyFilteringCancelled) return false;
    if (filters.eventType === 'leave' && !LEAVE_EVENT_TYPES.has(type)) return false;
    if (filters.eventType !== 'all' && filters.eventType !== 'leave' && type !== filters.eventType) return false;
    if (filters.presentationStatus !== 'all' && presentation !== filters.presentationStatus) return false;
    if (filters.employeeId) {
      const wanted = filters.employeeId.trim().toLowerCase();
      const employeeValues = [event.employeeId, event.employeeIdNormalized, normalizeEmployeeId(event.employeeId)].map((value) => String(value || '').toLowerCase());
      if (!employeeValues.some((value) => value.includes(wanted))) return false;
    }
    if (filters.creator) {
      const wanted = filters.creator.trim().toLowerCase();
      if (![event.createdBy, event.createdByName].some((value) => String(value || '').toLowerCase().includes(wanted))) return false;
    }
    if (filters.shift !== 'all' && String(event.shift || '').toLowerCase() !== filters.shift) return false;
    if (filters.area !== 'all' && String(event.area || '').toLowerCase() !== filters.area) return false;
    if (!durationMatches(event, filters.duration)) return false;
    return textMatches(event, filters.search);
  });
}

export function sortOperationalEvents(rows: ShiftEvent[], _range: EventDateRange, anchor?: OperationalAnchor) {
  const context = normalizeOperationalAnchor(anchor);
  return [...rows].sort((a, b) => {
    const aSlot = eventOperationalSlotForSection(a, 'events', context);
    const bSlot = eventOperationalSlotForSection(b, 'events', context);
    if (aSlot && bSlot) {
      const aRelation = operationalSlotRelation(aSlot, context);
      const bRelation = operationalSlotRelation(bSlot, context);
      if (aRelation !== bRelation) return aRelation - bRelation;

      const aOrdinal = operationalSlotOrdinal(aSlot);
      const bOrdinal = operationalSlotOrdinal(bSlot);
      const slotOrder = aRelation === 1 ? bOrdinal - aOrdinal : aOrdinal - bOrdinal;
      if (slotOrder) return slotOrder;
    } else if (aSlot || bSlot) {
      return aSlot ? -1 : 1;
    }

    const created = sortableEventTime(b.createdAt) - sortableEventTime(a.createdAt);
    return created || a.id.localeCompare(b.id);
  });
}

// An old unresolved action must never lose priority to the current shift.
function needsActionPriority(event: ShiftEvent, context: EventsOperationalContext) {
  if (eventEndedBeforeOperationalContext(event, context)
    || (event.followUpDueDate && event.followUpDueDate < context.serviceDate)) return 0;
  if (['schedule_updated_pending_line_manager_followup',
    'schedule_updated_pending_line_manager_closure',
    'schedule_updated_pending_operation_closure'].includes(String(event.status || '').toLowerCase())) return 1;
  return 2;
}

export function sortPendingEvents(rows: ShiftEvent[], anchor?: OperationalAnchor) {
  const context = normalizeOperationalAnchor(anchor);
  return [...rows].sort((a, b) => {
    const urgency = needsActionPriority(a, context) - needsActionPriority(b, context);
    if (urgency) return urgency;
    const created = sortableEventTime(a.createdAt) - sortableEventTime(b.createdAt);
    if (created) return created;
    const aSlot = eventOperationalSlotForSection(a, 'events', context);
    const bSlot = eventOperationalSlotForSection(b, 'events', context);
    if (aSlot && bSlot) {
      const aOrdinal = operationalSlotOrdinal(aSlot);
      const bOrdinal = operationalSlotOrdinal(bSlot);
      if (aOrdinal !== bOrdinal) return aOrdinal - bOrdinal;
    }
    return a.id.localeCompare(b.id);
  });
}

function eventClosureSortTime(event: ShiftEvent) {
  return Math.max(
    sortableEventTime(event.operationClosedAt),
    sortableEventTime(event.lineManagerClosedAt),
    sortableEventTime(event.followUpCompletedAt),
    sortableEventTime(event.cancelledAt),
    sortableEventTime(event.rejectedAt),
    sortableEventTime(event.updatedAt),
    sortableEventTime(event.createdAt),
  );
}

export function sortHistoryEvents(rows: ShiftEvent[], anchor?: OperationalAnchor) {
  const context = normalizeOperationalAnchor(anchor);
  return [...rows].sort((a, b) => {
    const byClosure = eventClosureSortTime(b) - eventClosureSortTime(a);
    if (byClosure) return byClosure;
    const aSlot = eventOperationalSlotForSection(a, 'history', context);
    const bSlot = eventOperationalSlotForSection(b, 'history', context);
    if (aSlot && bSlot) {
      const slotOrder = operationalSlotOrdinal(bSlot) - operationalSlotOrdinal(aSlot);
      if (slotOrder) return slotOrder;
    }
    return a.id.localeCompare(b.id);
  });
}

export function selectEventsForSection(
  rows: ShiftEvent[],
  section: 'events' | 'upcoming' | 'history',
  range: EventDateRange,
  anchor?: OperationalAnchor,
) {
  const context = normalizeOperationalAnchor(anchor);
  return dedupeEvents(rows).filter((event) => {
    if (!eventOverlapsRange(event, range)) return false;
    if (section === 'history') return belongsInHistory(event, context);
    if (isTerminalEvent(event)) return false;
    const hasStarted = eventHasStartedByOperationalContext(event, context);
    return section === 'upcoming' ? !hasStarted : hasStarted;
  });
}

// Review uses the same authorized range page. It never starts an action-only
// pending query or changes event visibility rules.
export function selectUnderReviewEvents(rows: ShiftEvent[], range: EventDateRange, anchor?: OperationalAnchor) {
  return sortOperationalEvents(
    dedupeEvents(rows).filter(event => eventOverlapsRange(event, range)
      && presentationStatusFor(event.status) === 'under_review'),
    range,
    anchor,
  );
}

export type TodayEventCache = {
  events: ShiftEvent[];
  authoritative: boolean;
};

export function updateTodayEventCache(
  current: TodayEventCache,
  input: {
    range: Pick<EventDateRange, 'startDate' | 'endDate'>;
    page: ShiftEvent[];
    mode: 'reset' | 'more';
    canLoadMore: boolean;
    today?: string;
    operationalContext?: EventsOperationalContext;
  },
): TodayEventCache {
  const serviceDate = input.operationalContext?.serviceDate || input.today || riyadhOperationalContext().serviceDate;
  if (input.range.startDate > serviceDate || input.range.endDate < serviceDate) return current;
  const page = input.page.filter((event) => eventOverlapsRange(event, { startDate: serviceDate, endDate: serviceDate }));
  return {
    events: input.mode === 'more' ? dedupeEvents([...current.events, ...page]) : dedupeEvents(page),
    authoritative: !input.canLoadMore,
  };
}

export function activeTodayCount(cache: TodayEventCache, anchor?: OperationalAnchor) {
  if (!cache.authoritative) return null;
  const context = normalizeOperationalAnchor(anchor);
  return selectEventsForSection(
    cache.events,
    'events',
    { preset: 'today', startDate: context.serviceDate, endDate: context.serviceDate },
    context,
  )
    .filter((event) => ACTIVE_EVENT_IMPACT_STATUSES.has(String(event.status || '').trim().toLowerCase()))
    .length;
}
