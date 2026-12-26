import { eventOverlapsRange } from './eventDateRange';
import { dedupeEvents } from './eventFilters';
import { normalizeEmployeeId, type EventDateRange, type ShiftEvent } from './eventTypes';
import type { EventPaginationState } from './eventQueryPagination';
import {
  NOOP_EVENT_OPERATION_RECORDER,
  type EventOperationRecorder,
} from './eventOperationBudget';

export const EVENT_RANGE_CACHE_LIMIT = 5;
export const EVENT_PENDING_CACHE_LIMIT = 1;
export const EVENT_DIRECT_CACHE_LIMIT = 20;

export type EventDatasetCacheEntry = {
  key: string;
  dataset: 'range' | 'pending';
  events: ShiftEvent[];
  pagination: EventPaginationState | null;
  canLoadMore: boolean;
  range?: EventDateRange;
};

type CacheOptions = {
  recorder?: EventOperationRecorder;
  rangeLimit?: number;
  pendingLimit?: number;
  directLimit?: number;
};

function boundedSet<T>(map: Map<string, T>, key: string, value: T, limit: number) {
  map.delete(key);
  map.set(key, value);
  while (map.size > limit) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

function readLru<T>(map: Map<string, T>, key: string) {
  const value = map.get(key);
  if (value === undefined) return undefined;
  map.delete(key);
  map.set(key, value);
  return value;
}

function cloneEntry(entry: EventDatasetCacheEntry): EventDatasetCacheEntry {
  return { ...entry, events: [...entry.events] };
}

export function normalizedEventScopeHash(ids: string[]) {
  return Array.from(new Set(ids.map(normalizeEmployeeId).filter(Boolean))).sort().join(',');
}

export function buildEventDatasetCacheKey(input: {
  role: string;
  userEmployeeId: string;
  managedEmployeeIds?: string[];
  exactEmployeeId?: string;
  dataset: 'range' | 'pending';
  range?: Pick<EventDateRange, 'startDate' | 'endDate'>;
}) {
  const identity = normalizeEmployeeId(input.userEmployeeId) || String(input.userEmployeeId || '').trim();
  const scope = normalizedEventScopeHash(input.managedEmployeeIds || []);
  const period = input.dataset === 'range'
    ? `${input.range?.startDate || ''}:${input.range?.endDate || ''}`
    : 'all-dates';
  const exactId = normalizeEmployeeId(input.exactEmployeeId || '');
  return [input.role, identity, scope, input.dataset, period, exactId ? `employee:${exactId}` : 'all-employees'].join('|');
}

export function eventPaginationFingerprint(pagination: EventPaginationState | null | undefined) {
  if (!pagination) return 'first';
  return `${pagination.pendingLane || 'standard'}|` + Object.entries(pagination.streams)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, stream]) => [
      key,
      stream.exhausted ? 'done' : 'open',
      JSON.stringify(stream.cursor?.values || []),
      stream.buffer.length,
    ].join(':'))
    .join('|');
}

export function createEventSessionCache(options: CacheOptions = {}) {
  const recorder = options.recorder || NOOP_EVENT_OPERATION_RECORDER;
  const rangeLimit = options.rangeLimit || EVENT_RANGE_CACHE_LIMIT;
  const pendingLimit = options.pendingLimit || EVENT_PENDING_CACHE_LIMIT;
  const directLimit = options.directLimit || EVENT_DIRECT_CACHE_LIMIT;
  const ranges = new Map<string, EventDatasetCacheEntry>();
  const pending = new Map<string, EventDatasetCacheEntry>();
  const direct = new Map<string, ShiftEvent>();
  const inFlight = new Map<string, Promise<unknown>>();

  function getDataset(map: Map<string, EventDatasetCacheEntry>, key: string) {
    const value = readLru(map, key);
    if (!value) return null;
    recorder.record('cache_hit');
    return cloneEntry(value);
  }

  function setDataset(
    map: Map<string, EventDatasetCacheEntry>,
    entry: EventDatasetCacheEntry,
    limit: number,
  ) {
    boundedSet(map, entry.key, cloneEntry(entry), limit);
  }

  function patchEntries(eventId: string, patch: Partial<ShiftEvent>) {
    [ranges, pending].forEach((map) => {
      map.forEach((entry, key) => {
        if (!entry.events.some((event) => event.id === eventId)) return;
        map.set(key, {
          ...entry,
          events: entry.events.map((event) => event.id === eventId ? { ...event, ...patch } : event),
        });
      });
    });
    const cachedDirect = direct.get(eventId);
    if (cachedDirect) boundedSet(direct, eventId, { ...cachedDirect, ...patch }, directLimit);
  }

  function setDirectEvent(event: ShiftEvent) {
    if (event.id) boundedSet(direct, event.id, event, directLimit);
  }

  return {
    getRange(key: string) {
      return getDataset(ranges, key);
    },
    setRange(entry: EventDatasetCacheEntry) {
      setDataset(ranges, entry, rangeLimit);
    },
    invalidateRange(key: string) {
      ranges.delete(key);
    },
    getPending(key: string) {
      return getDataset(pending, key);
    },
    setPending(entry: EventDatasetCacheEntry) {
      setDataset(pending, entry, pendingLimit);
    },
    invalidatePending(key: string) {
      pending.delete(key);
    },
    getDirect(eventId: string) {
      const event = readLru(direct, eventId);
      if (event) recorder.record('cache_hit');
      return event || null;
    },
    setDirect(event: ShiftEvent) {
      setDirectEvent(event);
    },
    findEvent(eventId: string) {
      const directEvent = readLru(direct, eventId);
      if (directEvent) {
        recorder.record('cache_hit');
        return directEvent;
      }
      for (const map of [ranges, pending]) {
        for (const entry of map.values()) {
          const event = entry.events.find((row) => row.id === eventId);
          if (event) {
            recorder.record('cache_hit');
            return event;
          }
        }
      }
      return null;
    },
    patchEvent(eventId: string, patch: Partial<ShiftEvent>) {
      patchEntries(eventId, patch);
    },
    addCreatedEvent(event: ShiftEvent, pendingEligible: boolean) {
      ranges.forEach((entry, key) => {
        if (!entry.range || !eventOverlapsRange(event, entry.range)) return;
        ranges.set(key, { ...entry, events: dedupeEvents([event, ...entry.events]) });
      });
      if (pendingEligible) {
        pending.forEach((entry, key) => {
          pending.set(key, { ...entry, events: dedupeEvents([event, ...entry.events]) });
        });
      }
      setDirectEvent(event);
    },
    removePendingEvent(eventId: string) {
      pending.forEach((entry, key) => {
        pending.set(key, { ...entry, events: entry.events.filter((event) => event.id !== eventId) });
      });
    },
    allLoadedEvents() {
      return dedupeEvents([
        ...Array.from(ranges.values()).flatMap((entry) => entry.events),
        ...Array.from(pending.values()).flatMap((entry) => entry.events),
        ...direct.values(),
      ]);
    },
    coalesce<T>(key: string, loader: () => Promise<T>): Promise<T> {
      const existing = inFlight.get(key) as Promise<T> | undefined;
      if (existing) {
        recorder.record('coalescing_hit');
        return existing;
      }
      const promise = loader().finally(() => {
        if (inFlight.get(key) === promise) inFlight.delete(key);
      });
      inFlight.set(key, promise);
      return promise;
    },
    invalidateInFlight() {
      inFlight.clear();
    },
    clear() {
      ranges.clear();
      pending.clear();
      direct.clear();
      inFlight.clear();
    },
    sizes() {
      return { range: ranges.size, pending: pending.size, direct: direct.size, inFlight: inFlight.size };
    },
  };
}
