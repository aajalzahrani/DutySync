import type { EventDateRange, EventFilters, ShiftEvent } from './eventTypes';
import { ACTIVE_EVENT_IMPACT_STATUSES, LEAVE_EVENT_TYPES, normalizeEmployeeId, normalizeEventType } from './eventTypes';
import { eventOverlapsRange, resolveEventDurationDays, resolveEventEndDate, riyadhDateKey } from './eventDateRange';
import { belongsInHistory, presentationStatusFor } from './eventStatus';

const EVENT_SEARCH_TEXT_CACHE = new WeakMap<object, string>();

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
    const presentation = presentationStatusFor(event.status);
    if (!filters.includeCancelled && presentation === 'cancelled') return false;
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

export function sortOperationalEvents(rows: ShiftEvent[], range: EventDateRange, today = riyadhDateKey()) {
  return [...rows].sort((a, b) => {
    const aToday = eventOverlapsRange(a, { startDate: today, endDate: today }) ? 0 : 1;
    const bToday = eventOverlapsRange(b, { startDate: today, endDate: today }) ? 0 : 1;
    if (aToday !== bToday) return aToday - bToday;
    const aUpcoming = a.startDate > today ? 0 : 1;
    const bUpcoming = b.startDate > today ? 0 : 1;
    if (aUpcoming !== bUpcoming) return aUpcoming - bUpcoming;
    if (aUpcoming === 0 && a.startDate !== b.startDate) return a.startDate.localeCompare(b.startDate);
    if (aUpcoming === 1) {
      const endComparison = resolveEventEndDate(b).localeCompare(resolveEventEndDate(a));
      if (endComparison) return endComparison;
    }
    const created = sortableEventTime(b.createdAt) - sortableEventTime(a.createdAt);
    return created || a.id.localeCompare(b.id);
  });
}

export function sortPendingEvents(rows: ShiftEvent[], today = riyadhDateKey()) {
  return [...rows].sort((a, b) => {
    const aStarted = a.startDate <= today ? 0 : 1;
    const bStarted = b.startDate <= today ? 0 : 1;
    if (aStarted !== bStarted) return aStarted - bStarted;
    const created = sortableEventTime(a.createdAt) - sortableEventTime(b.createdAt);
    if (created) return created;
    if (a.startDate !== b.startDate) return a.startDate.localeCompare(b.startDate);
    return a.id.localeCompare(b.id);
  });
}

export function sortHistoryEvents(rows: ShiftEvent[]) {
  return [...rows].sort((a, b) => {
    const resolved = sortableEventTime(b.updatedAt) - sortableEventTime(a.updatedAt);
    if (resolved) return resolved;
    const endDate = resolveEventEndDate(b).localeCompare(resolveEventEndDate(a));
    if (endDate) return endDate;
    const created = sortableEventTime(b.createdAt) - sortableEventTime(a.createdAt);
    return created || a.id.localeCompare(b.id);
  });
}

export function selectEventsForSection(rows: ShiftEvent[], section: 'events' | 'history', range: EventDateRange, today = riyadhDateKey()) {
  return dedupeEvents(rows).filter((event) => {
    if (!eventOverlapsRange(event, range)) return false;
    return section === 'history' ? belongsInHistory(event, today) : !belongsInHistory(event, today);
  });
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
  },
): TodayEventCache {
  const today = input.today || riyadhDateKey();
  if (input.range.startDate > today || input.range.endDate < today) return current;
  const page = input.page.filter((event) => eventOverlapsRange(event, { startDate: today, endDate: today }));
  return {
    events: input.mode === 'more' ? dedupeEvents([...current.events, ...page]) : dedupeEvents(page),
    authoritative: !input.canLoadMore,
  };
}

export function activeTodayCount(cache: TodayEventCache, today = riyadhDateKey()) {
  if (!cache.authoritative) return null;
  return selectEventsForSection(cache.events, 'events', { preset: 'today', startDate: today, endDate: today }, today)
    .filter((event) => ACTIVE_EVENT_IMPACT_STATUSES.has(String(event.status || '').trim().toLowerCase()))
    .length;
}
