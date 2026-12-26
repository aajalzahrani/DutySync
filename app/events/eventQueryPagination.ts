import type { EventDateRange, EventRole, ShiftEvent } from './eventTypes';
import {
  EVENT_TYPE_OPTIONS,
  normalizeEmployeeId,
  normalizeEvent,
} from './eventTypes';
import { dedupeEvents, sortPendingEvents } from './eventFilters';
import { eventOverlapsRange } from './eventDateRange';
import {
  NOOP_EVENT_OPERATION_RECORDER,
  type EventOperationRecorder,
} from './eventOperationBudget';

export const EVENT_PAGE_SIZE = 30;
export const EVENT_PENDING_PAGE_SIZE = 20;
// An indexed first lane surfaces current-workflow Events without scanning
// hundreds of historically sealed pre-cutoff records. Every record not
// matching this fast lane remains discoverable in the legacy fallback.
export const EVENT_PENDING_RECENT_END_DATE = '2026-10-15';
export type PendingQueryLane = 'recent' | 'all';
export const EVENT_STREAM_BATCH_SIZE = 3;
export const EVENT_STREAM_PRIME_SIZE = 1;
export const EVENT_QUERY_CONCURRENCY_LIMIT = 6;

type QueryOperator = '==' | '<=' | '>=' | 'in';
type QueryDirection = 'asc' | 'desc';

export type EventQueryFilter = {
  field: string;
  operator: QueryOperator;
  value: unknown;
};

export type EventQueryOrder = {
  field: string;
  direction: QueryDirection;
};

export type EventQueryPlan = {
  id: string;
  purpose: 'range' | 'pending_operation' | 'pending_leave' | 'pending_absence' | 'pending_closure' | 'pending_followup' | 'pending_operation_close';
  filters: EventQueryFilter[];
  order: EventQueryOrder[];
};

export type EventPageCursor = {
  values: unknown[];
};

export type EventStreamPagination = {
  cursor: EventPageCursor | null;
  exhausted: boolean;
  inFlight: boolean;
  buffer: EventQueryDocument[];
};

export type EventPaginationState = {
  streams: Record<string, EventStreamPagination>;
  pendingLane?: PendingQueryLane;
};

export type EventQueryDocument = {
  id: string;
  data: Record<string, any>;
  cursorValues?: unknown[];
};

export type EventQueryBoundary = (input: {
  plan: EventQueryPlan;
  cursor: EventPageCursor | null;
  pageSize: number;
}) => Promise<EventQueryDocument[]>;

export type EventLoadResult = {
  events: ShiftEvent[];
  canLoadMore: boolean;
  queryCount: number;
  documentReadCount: number;
  bufferedDocumentCount: number;
  streamStats: Record<string, { queryCount: number; returnedDocuments: number; bufferedDocuments: number }>;
  pagination: EventPaginationState;
};

export type ScopedEventLoad = {
  role: EventRole;
  userEmployeeId: string;
  managedEmployeeIds?: string[];
  exactEmployeeId?: string;
  range: EventDateRange;
  pageSize?: number;
  streamBatchSize?: number;
  pagination?: EventPaginationState | null;
  pendingLane?: PendingQueryLane;
  recorder?: EventOperationRecorder;
};

const OWNER_OPERATION_ACTION_TYPES = EVENT_TYPE_OPTIONS
  .map((item) => item.key as string)
  .filter((eventType) => eventType !== 'absence');

// Reject fuzzy input at the planner boundary. Non-ID searches remain local
// to loaded pages until a separately indexed full-text contract exists.
export function normalizeExactEmployeeSearch(value: unknown): string {
  const raw = String(value || '').trim();
  return /^\d{1,20}$/.test(raw) ? normalizeEmployeeId(raw) : '';
}

// A name result is selected from the authorized employeeDirectory, and may
// include an alphanumeric Orientee ID. Free-text search remains separate.
export function normalizeIndexedEmployeeSearchId(value: unknown): string {
  const raw = String(value || '').trim();
  if (/^\d{1,20}$/.test(raw)) return normalizeEmployeeId(raw);
  if (/^(?=.*[A-Za-z])(?=.*\d)[A-Za-z0-9]{2,20}$/.test(raw)) return raw.toUpperCase();
  return '';
}

function rangeOrder(): EventQueryOrder[] {
  return [
    { field: 'startDate', direction: 'desc' },
    { field: 'endDate', direction: 'asc' },
    { field: '__name__', direction: 'asc' },
  ];
}

function pendingOrder(): EventQueryOrder[] {
  return [
    { field: 'createdAt', direction: 'asc' },
    { field: '__name__', direction: 'asc' },
  ];
}

export function createRangeQueryPlans(input: ScopedEventLoad): EventQueryPlan[] {
  const overlapFilters: EventQueryFilter[] = [
    { field: 'startDate', operator: '<=', value: input.range.endDate },
    { field: 'endDate', operator: '>=', value: input.range.startDate },
  ];

  // Global reading remains one bounded stream. Exact ID lookup switches to
  // the existing employeeIdNormalized/startDate/endDate composite index,
  // rather than filtering only the first loaded global page. Read scope does
  // not grant any new mutation/approval authority.
  if (['owner', 'operation', 'line_manager', 'supervisor'].includes(input.role)) {
    const employeeId = normalizeIndexedEmployeeSearchId(input.exactEmployeeId);
    return [{
      id: employeeId ? `range:employee:${employeeId}` : 'range:global',
      purpose: 'range',
      filters: employeeId
        ? [{ field: 'employeeIdNormalized', operator: '==', value: employeeId }, ...overlapFilters]
        : overlapFilters,
      order: rangeOrder(),
    }];
  }

  return [];
}

export function createPendingReviewQueryPlans(input: Omit<ScopedEventLoad, 'range'>): EventQueryPlan[] {
  const exactEmployeeId = normalizeIndexedEmployeeSearchId(input.exactEmployeeId);
  const employeeFilter: EventQueryFilter[] = exactEmployeeId
    ? [{ field: 'employeeIdNormalized', operator: '==', value: exactEmployeeId }] : [];
  if (input.role !== 'owner' && input.role !== 'operation' && input.role !== 'line_manager') return [];
  const allOperationalRoles = input.role === 'operation' || input.role === 'line_manager';
  const plans: EventQueryPlan[] = [];
  function lane(id: string, purpose: EventQueryPlan['purpose'], status: string, types: string[]) {
    plans.push({
      id,
      purpose,
      filters: [
        ...employeeFilter,
        { field: 'status', operator: '==', value: status },
        // Reuses the deployed status/eventType/createdAt and exact-ID composite indexes.
        { field: 'eventType', operator: 'in', value: types },
      ],
      order: pendingOrder(),
    });
  }
  lane('pending:operation', 'pending_operation', 'pending_operation_review', OWNER_OPERATION_ACTION_TYPES);
  if (!allOperationalRoles) return plans;
  lane('pending:absence', 'pending_absence', 'pending_operation_review', ['absence']);
  lane('pending:leave', 'pending_leave', 'pending_line_manager_approval',
    ['sick_leave', 'emergency_leave', 'annual_leave', 'death_leave', 'accompany_leave']);
  lane('pending:followup', 'pending_followup', 'schedule_updated_pending_line_manager_followup',
    ['sick_leave', 'emergency_leave', 'annual_leave', 'death_leave', 'accompany_leave', 'absence']);
  lane('pending:closure', 'pending_closure', 'schedule_updated_pending_line_manager_closure',
    ['early_leave', 'late_coming']);
  for (const status of ['approved_schedule_pending_update', 'schedule_updated_pending_operation_closure']) {
    lane(`pending:operation-close:${status}`, 'pending_operation_close', status, ['overtime', 'time_owing']);
  }
  return plans;
}

/** Indexed fast lane. Does NOT replace the canonical query: night shifts
 * ending on 14 October, linked coverage with a later effective end, and
 * unusual/missing endDate rows must remain reachable via the all lane. */
export function createRecentPendingReviewQueryPlans(input: Omit<ScopedEventLoad, 'range'>): EventQueryPlan[] {
  return createPendingReviewQueryPlans(input).map((plan) => ({
    ...plan,
    id: `recent:${plan.id}`,
    filters: [
      ...plan.filters,
      { field: 'endDate', operator: '>=' as const, value: EVENT_PENDING_RECENT_END_DATE },
    ],
    order: [
      { field: 'endDate', direction: 'asc' as const },
      { field: '__name__', direction: 'asc' as const },
    ],
  }));
}

async function runWithConcurrencyLimit<T>(
  items: T[],
  concurrencyLimit: number,
  worker: (item: T) => Promise<void>,
) {
  if (!items.length) return;
  let nextIndex = 0;
  let failure: unknown = null;
  const workerCount = Math.min(Math.max(1, concurrencyLimit), items.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (nextIndex < items.length && !failure) {
      const index = nextIndex;
      nextIndex += 1;
      try {
        await worker(items[index]);
      } catch (error) {
        if (!failure) failure = error;
      }
    }
  });
  await Promise.all(workers);
  if (failure) throw failure;
}

function valueForCursor(document: EventQueryDocument, field: string) {
  return field === '__name__' ? document.id : document.data[field];
}

function comparableValue(value: any) {
  if (typeof value?.toMillis === 'function') return value.toMillis();
  if (typeof value?.seconds === 'number') return value.seconds * 1000 + Number(value.nanoseconds || 0) / 1_000_000;
  return value;
}

function compareDocuments(left: EventQueryDocument, right: EventQueryDocument, order: EventQueryOrder[]) {
  for (const entry of order) {
    const leftValue = comparableValue(valueForCursor(left, entry.field));
    const rightValue = comparableValue(valueForCursor(right, entry.field));
    if (leftValue === rightValue) continue;
    const comparison = leftValue < rightValue ? -1 : 1;
    return entry.direction === 'desc' ? -comparison : comparison;
  }
  return left.id.localeCompare(right.id);
}

export async function executeEventQueryStreams(
  plans: EventQueryPlan[],
  globalPageSize: number,
  previous: EventPaginationState | null | undefined,
  boundary: EventQueryBoundary,
  options: {
    streamBatchSize?: number;
    primeSize?: number;
    primeEveryStream?: boolean;
    concurrencyLimit?: number;
    recorder?: EventOperationRecorder;
  } = {},
) {
  const recorder = options.recorder || NOOP_EVENT_OPERATION_RECORDER;
  const batchSize = Math.max(1, Math.min(Number(options.streamBatchSize) || EVENT_STREAM_BATCH_SIZE, globalPageSize));
  const primeSize = Math.max(1, Math.min(Number(options.primeSize) || EVENT_STREAM_PRIME_SIZE, batchSize));
  const concurrencyLimit = Math.max(
    1,
    Math.min(Number(options.concurrencyLimit) || EVENT_QUERY_CONCURRENCY_LIMIT, EVENT_QUERY_CONCURRENCY_LIMIT),
  );
  const streams: Record<string, EventStreamPagination> = Object.fromEntries(plans.map((plan) => {
    const prior = previous?.streams?.[plan.id];
    return [plan.id, prior ? {
      cursor: prior.cursor,
      exhausted: prior.exhausted,
      inFlight: false,
      buffer: [...prior.buffer],
    } : {
      cursor: null,
      exhausted: false,
      inFlight: false,
      buffer: [],
    }];
  }));
  const plansById = new Map(plans.map((plan) => [plan.id, plan]));
  const pageDocuments: EventQueryDocument[] = [];
  let queryCount = 0;
  let documentReadCount = 0;
  const streamStats: Record<string, { queryCount: number; returnedDocuments: number; bufferedDocuments: number }> =
    Object.fromEntries(plans.map((plan) => [plan.id, {
      queryCount: 0,
      returnedDocuments: 0,
      bufferedDocuments: streams[plan.id].buffer.length,
    }]));

  async function refill(plan: EventQueryPlan, requested: number) {
    const stream = streams[plan.id];
    if (stream.exhausted || stream.inFlight || stream.buffer.length) return;
    stream.inFlight = true;
    let documents: EventQueryDocument[];
    try {
      documents = await boundary({
        plan,
        cursor: stream.cursor,
        pageSize: requested,
      });
    } finally {
      stream.inFlight = false;
    }
    queryCount += 1;
    documentReadCount += documents.length;
    recorder.record('query_execution');
    recorder.record('returned_document', documents.length);
    streamStats[plan.id].queryCount += 1;
    streamStats[plan.id].returnedDocuments += documents.length;

    const last = documents[documents.length - 1];
    const cursorValues = last
      ? (last.cursorValues || plan.order.map((entry) => valueForCursor(last, entry.field)))
      : stream.cursor?.values;
    stream.cursor = cursorValues?.length ? { values: cursorValues } : stream.cursor;
    stream.exhausted = documents.length < requested;
    stream.buffer.push(...documents);
    streamStats[plan.id].bufferedDocuments = stream.buffer.length;
  }

  const initialRequestSize = plans.length === 1 && !options.primeEveryStream
    ? globalPageSize
    : primeSize;
  await runWithConcurrencyLimit(
    plans,
    concurrencyLimit,
    (plan) => refill(plan, initialRequestSize),
  );

  const emittedIds = new Set<string>();
  while (pageDocuments.length < globalPageSize) {
    const candidates = plans
      .map((plan) => ({ plan, document: streams[plan.id].buffer[0] }))
      .filter((candidate): candidate is { plan: EventQueryPlan; document: EventQueryDocument } => Boolean(candidate.document));

    if (!candidates.length) {
      const refillable = plans.filter((plan) => !streams[plan.id].exhausted && !streams[plan.id].buffer.length);
      if (!refillable.length) break;
      await runWithConcurrencyLimit(
        refillable,
        concurrencyLimit,
        (plan) => refill(plan, batchSize),
      );
      continue;
    }

    candidates.sort((left, right) => compareDocuments(left.document, right.document, left.plan.order));
    const selected = candidates[0];
    streams[selected.plan.id].buffer.shift();
    streamStats[selected.plan.id].bufferedDocuments = streams[selected.plan.id].buffer.length;
    if (!emittedIds.has(selected.document.id)) {
      emittedIds.add(selected.document.id);
      pageDocuments.push(selected.document);
    }
    if (
      pageDocuments.length < globalPageSize
      && !streams[selected.plan.id].buffer.length
      && !streams[selected.plan.id].exhausted
    ) {
      await refill(selected.plan, batchSize);
    }
  }

  return {
    documents: pageDocuments,
    pagination: { streams } as EventPaginationState,
    canLoadMore: Object.values(streams).some((stream) => stream.buffer.length > 0 || !stream.exhausted),
    queryCount,
    documentReadCount,
    bufferedDocumentCount: Object.values(streams).reduce((total, stream) => total + stream.buffer.length, 0),
    streamStats,
  };
}

function normalizedPageSize(value: number | undefined, fallback: number) {
  const pageSize = Number(value) || fallback;
  return Math.max(20, Math.min(pageSize, 100));
}

export async function loadRangeEventPage(
  input: ScopedEventLoad,
  boundary: EventQueryBoundary,
): Promise<EventLoadResult> {
  const plans = createRangeQueryPlans(input);
  const loaded = await executeEventQueryStreams(
    plans,
    normalizedPageSize(input.pageSize, EVENT_PAGE_SIZE),
    input.pagination,
    boundary,
    {
      streamBatchSize: input.streamBatchSize,
      primeEveryStream: input.role === 'line_manager',
      recorder: input.recorder,
    },
  );
  const events = dedupeEvents(loaded.documents
    .map((eventDoc) => normalizeEvent(eventDoc.id, eventDoc.data))
    .filter((event) => eventOverlapsRange(event, input.range)));

  return {
    events,
    canLoadMore: loaded.canLoadMore,
    queryCount: loaded.queryCount,
    documentReadCount: loaded.documentReadCount,
    bufferedDocumentCount: loaded.bufferedDocumentCount,
    streamStats: loaded.streamStats,
    pagination: loaded.pagination,
  };
}

export async function loadPendingReviewEventPage(
  input: Omit<ScopedEventLoad, 'range'>,
  boundary: EventQueryBoundary,
): Promise<EventLoadResult> {
  const plans = input.pendingLane === 'recent'
    ? createRecentPendingReviewQueryPlans(input) : createPendingReviewQueryPlans(input);
  const loaded = await executeEventQueryStreams(
    plans,
    normalizedPageSize(input.pageSize, EVENT_PENDING_PAGE_SIZE),
    input.pagination,
    boundary,
    {
      streamBatchSize: input.streamBatchSize,
      primeEveryStream: input.role === 'line_manager',
      recorder: input.recorder,
    },
  );
  const events = sortPendingEvents(dedupeEvents(
    loaded.documents.map((eventDoc) => normalizeEvent(eventDoc.id, eventDoc.data))
  ));

  return {
    events,
    canLoadMore: loaded.canLoadMore,
    queryCount: loaded.queryCount,
    documentReadCount: loaded.documentReadCount,
    bufferedDocumentCount: loaded.bufferedDocumentCount,
    streamStats: loaded.streamStats,
    pagination: loaded.pagination,
  };
}
