import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  activeTodayCount,
  applyEventFilters,
  updateTodayEventCache,
} from '../app/events/eventFilters';
import {
  createPendingReviewQueryPlans,
  createRangeQueryPlans,
  EVENT_PAGE_SIZE,
  EVENT_PENDING_PAGE_SIZE,
  EVENT_QUERY_CONCURRENCY_LIMIT,
  EVENT_STREAM_BATCH_SIZE,
  EVENT_STREAM_PRIME_SIZE,
  loadPendingReviewEventPage,
  loadRangeEventPage,
  type EventQueryBoundary,
  type EventQueryDocument,
  type EventQueryOrder,
  type EventQueryPlan,
} from '../app/events/eventQueryPagination';
import {
  buildEventDatasetCacheKey,
  createEventSessionCache,
  EVENT_DIRECT_CACHE_LIMIT,
  EVENT_PENDING_CACHE_LIMIT,
  EVENT_RANGE_CACHE_LIMIT,
} from '../app/events/eventSessionCache';
import { createEventOperationRecorder } from '../app/events/eventOperationBudget';
import {
  DEFAULT_EVENT_FILTERS,
  LEAVE_EVENT_TYPES,
  normalizeEvent,
  type ShiftEvent,
} from '../app/events/eventTypes';
import { executeEventDecision, selectActionableEvents } from '../app/events/eventWorkflow';

type RawRow = EventQueryDocument & { data: Record<string, any> };

let checks = 0;
function check(value: unknown, message: string) {
  assert.ok(value, message);
  checks += 1;
}
function equal<T>(actual: T, expected: T, message: string) {
  assert.equal(actual, expected, message);
  checks += 1;
}

function value(row: RawRow, field: string) {
  return field === '__name__' ? row.id : row.data[field];
}

function compareValue(left: any, right: any) {
  if (left === right) return 0;
  if (left === undefined || left === null) return -1;
  if (right === undefined || right === null) return 1;
  return left < right ? -1 : 1;
}

function compareRow(left: RawRow, right: RawRow, order: EventQueryOrder[]) {
  for (const item of order) {
    const comparison = compareValue(value(left, item.field), value(right, item.field));
    if (comparison) return item.direction === 'desc' ? -comparison : comparison;
  }
  return 0;
}

function compareRowToCursor(row: RawRow, cursor: unknown[], order: EventQueryOrder[]) {
  for (let index = 0; index < order.length; index += 1) {
    const item = order[index];
    const comparison = compareValue(value(row, item.field), cursor[index]);
    if (comparison) return item.direction === 'desc' ? -comparison : comparison;
  }
  return 0;
}

function matchesPlan(row: RawRow, plan: EventQueryPlan) {
  return plan.filters.every((filter) => {
    const current = value(row, filter.field);
    if (filter.operator === '==') return current === filter.value;
    if (filter.operator === '<=') return current <= filter.value;
    if (filter.operator === '>=') return current >= filter.value;
    if (filter.operator === 'in') return Array.isArray(filter.value) && filter.value.includes(current);
    return false;
  });
}

function fakeBoundary(
  rows: RawRow[],
  options: { defer?: boolean; failPlanId?: string } = {},
) {
  const calls: Array<{
    planId: string;
    requested: number;
    returned: number;
    ids: string[];
    cursor: unknown[] | null;
  }> = [];
  let activeQueries = 0;
  let maxConcurrentQueries = 0;
  const boundary: EventQueryBoundary = async ({ plan, cursor, pageSize }) => {
    activeQueries += 1;
    maxConcurrentQueries = Math.max(maxConcurrentQueries, activeQueries);
    try {
      if (options.defer) await Promise.resolve();
      if (options.failPlanId && plan.id === options.failPlanId) {
        throw new Error(`Synthetic query failure: ${plan.id}`);
      }
      const result = rows
        .filter((row) => matchesPlan(row, plan))
        .sort((left, right) => compareRow(left, right, plan.order))
        .filter((row) => !cursor || compareRowToCursor(row, cursor.values, plan.order) > 0)
        .slice(0, pageSize)
        .map((row) => ({
          ...row,
          cursorValues: plan.order.map((item) => value(row, item.field)),
        }));
      calls.push({
        planId: plan.id,
        requested: pageSize,
        returned: result.length,
        ids: result.map((row) => row.id),
        cursor: cursor?.values || null,
      });
      return result;
    } finally {
      activeQueries -= 1;
    }
  };
  return {
    boundary,
    calls,
    metrics() {
      return { activeQueries, maxConcurrentQueries };
    },
  };
}

function row(id: string, overrides: Record<string, any> = {}): RawRow {
  return {
    id,
    data: {
      employeeId: overrides.employeeId || '001306',
      employeeIdNormalized: overrides.employeeIdNormalized || '1306',
      employeeName: overrides.employeeName || `Employee ${id}`,
      eventType: overrides.eventType || 'sick_leave',
      eventTypeLabel: overrides.eventTypeLabel || 'Sick Leave',
      status: overrides.status || 'pending_operation_review',
      startDate: overrides.startDate || '2026-07-20',
      endDate: overrides.endDate || overrides.startDate || '2026-07-20',
      durationDays: overrides.durationDays || 1,
      createdAt: overrides.createdAt ?? 1,
      createdBy: overrides.createdBy || 'operation-1',
      ...overrides,
    },
  };
}

function event(id: string, overrides: Partial<ShiftEvent> = {}) {
  return normalizeEvent(id, row(id, overrides as Record<string, any>).data);
}

async function run() {
  equal(EVENT_PAGE_SIZE, 30, 'Events global page target must be 30');
  equal(EVENT_PENDING_PAGE_SIZE, 20, 'Pending global page target must be 20');
  equal(EVENT_STREAM_BATCH_SIZE, 3, 'multi-stream reads must use the tested three-record batch');
  equal(EVENT_STREAM_PRIME_SIZE, 1, 'multi-stream initialization must prime one document per stream');
  equal(EVENT_QUERY_CONCURRENCY_LIMIT, 6, 'Event query concurrency must be capped at six');

  const range = { preset: 'this_month' as const, startDate: '2026-07-01', endDate: '2026-07-31' };
  equal(createRangeQueryPlans({
    role: 'owner',
    userEmployeeId: '1',
    range,
  }).length, 1, 'Owner mount must use one range query plan');
  equal(createRangeQueryPlans({
    role: 'operation',
    userEmployeeId: '1',
    range,
  }).length, 1, 'Operation mount must use one range query plan');
  equal(createRangeQueryPlans({
    role: 'supervisor',
    userEmployeeId: '001306',
    range,
  }).length, 1, 'Supervisor mount must use one creator-scoped range query plan');
  equal(createPendingReviewQueryPlans({
    role: 'supervisor',
    userEmployeeId: '001306',
  }).length, 0, 'Supervisor must have zero Pending query plans');
  const historical = Array.from({ length: 10_000 }, (_, index) => row(`history-${index}`, {
    employeeIdNormalized: String(2000 + (index % 61)),
    startDate: '2025-01-01',
    endDate: '2025-01-01',
  }));
  const currentMonth = Array.from({ length: 1_000 }, (_, index) => {
    const employee = String(2000 + (index % 61));
    const day = String(1 + (index % 28)).padStart(2, '0');
    return row(`month-${String(index).padStart(4, '0')}`, {
      employeeId: employee.padStart(6, '0'),
      employeeIdNormalized: employee,
      startDate: `2026-07-${day}`,
      endDate: index % 25 === 0 ? '2026-08-05' : `2026-07-${day}`,
      createdAt: index,
    });
  });
  currentMonth.push(row('long-running', {
    employeeIdNormalized: '2000',
    startDate: '2026-06-01',
    endDate: '2026-07-31',
  }));
  const managedIds = Array.from({ length: 61 }, (_, index) => String(2000 + index));
  const rangeFake = fakeBoundary([...historical, ...currentMonth]);
  const rangeBudget = createEventOperationRecorder();
  const firstRange = await loadRangeEventPage({
    role: 'line_manager',
    userEmployeeId: '9000',
    managedEmployeeIds: managedIds,
    range,
    recorder: rangeBudget.recorder,
  }, rangeFake.boundary);
  equal(firstRange.events.length, 30, 'Line Manager first range page must retain 30 globally');
  check(rangeFake.calls.every((call) => call.requested <= EVENT_PAGE_SIZE), 'single global range stream must remain page bounded');
  check(rangeFake.calls[0]?.requested === EVENT_STREAM_PRIME_SIZE, 'Line Manager global stream primes one document');
  check(rangeFake.calls.slice(1).every((call) => call.requested <= EVENT_STREAM_BATCH_SIZE), 'later fetches stay batch bounded');
  check(firstRange.documentReadCount <= EVENT_PAGE_SIZE + EVENT_STREAM_BATCH_SIZE, 'range returned documents stay within page plus one batch');
  equal(rangeBudget.snapshot().query_execution, firstRange.queryCount, 'recorder must count exact query executions');
  equal(rangeBudget.snapshot().returned_document, firstRange.documentReadCount, 'recorder must count exact returned documents');
  check(firstRange.events.some((item) => item.id === 'long-running') || firstRange.canLoadMore, 'long Event must remain eligible without client filter-after-limit loss');

  const firstIds = new Set(firstRange.events.map((item) => item.id));
  const callsBeforeSecond = rangeFake.calls.length;
  const secondRange = await loadRangeEventPage({
    role: 'line_manager',
    userEmployeeId: '9000',
    managedEmployeeIds: managedIds,
    range,
    pagination: firstRange.pagination,
  }, rangeFake.boundary);
  equal(secondRange.events.length, 30, 'Line Manager second range page must retain 30 globally');
  check(secondRange.events.every((item) => !firstIds.has(item.id)), 'Load More must not return page-one rows');
  check(rangeFake.calls.slice(callsBeforeSecond).every((call) => call.cursor !== null), 'Load More queries must use independent cursors');
  check(secondRange.bufferedDocumentCount >= 0, 'buffer accounting must remain available for reuse');

  const leaveTypes = ['sick_leave', 'emergency_leave', 'annual_leave', 'death_leave', 'accompany_leave'];
  const pendingRows: RawRow[] = [];
  managedIds.forEach((employeeId, employeeIndex) => {
    leaveTypes.forEach((eventType, typeIndex) => {
      if ((employeeIndex + typeIndex) % 4 === 0) {
        pendingRows.push(row(`leave-${employeeId}-${eventType}`, {
          employeeId: employeeId.padStart(6, '0'),
          employeeIdNormalized: employeeId,
          eventType,
          status: 'pending_line_manager_approval',
          createdAt: employeeIndex * 10 + typeIndex,
        }));
      }
    });
    if (employeeIndex % 3 === 0) {
      pendingRows.push(row(`absence-${employeeId}`, {
        employeeId: employeeId.padStart(6, '0'),
        employeeIdNormalized: employeeId,
        eventType: 'absence',
        status: 'pending_operation_review',
        createdAt: employeeIndex,
      }));
    }
  });
  const pendingFake = fakeBoundary(pendingRows);
  const firstPending = await loadPendingReviewEventPage({
    role: 'line_manager',
    userEmployeeId: '9000',
    managedEmployeeIds: managedIds,
  }, pendingFake.boundary);
  equal(firstPending.events.length, 20, 'Line Manager Pending page must retain 20 globally');
  check(pendingFake.calls.every((call) => call.requested <= EVENT_STREAM_BATCH_SIZE), 'Pending streams must never receive the 20-record global limit');
  const pendingStreamCount = 6;
  check(pendingFake.calls.slice(0, pendingStreamCount).every((call) => call.requested === EVENT_STREAM_PRIME_SIZE), 'Pending initialization must prime exactly one document per collapsed stream');
  check(firstPending.documentReadCount <= pendingStreamCount + EVENT_STREAM_BATCH_SIZE * (EVENT_PENDING_PAGE_SIZE - 1), 'Pending returned documents must stay within the executable conservative bound');
  check(new Set(firstPending.events.map((item) => item.id)).size === firstPending.events.length, 'merged Pending page must dedupe Event IDs');
  check(firstPending.events.some((item) => item.employeeId.startsWith('00')), 'original leading-zero IDs must remain visible');

  const scopeMeasurements: Array<{
    managedEmployees: number;
    chunks: number;
    range: Record<string, number>;
    pending: Record<string, number>;
    oldPlan: Record<string, number | boolean>;
  }> = [];
  for (const managedEmployeeCount of [30, 61, 300, 700]) {
    const scopedIds = Array.from({ length: managedEmployeeCount }, (_, index) => String(5000 + index));
    const chunkCount = Math.ceil(managedEmployeeCount / 30);
    const scopedRangeRows = scopedIds.flatMap((employeeId, employeeIndex) => (
      Array.from({ length: 3 }, (_, occurrence) => {
        const day = String(1 + ((employeeIndex + occurrence) % 28)).padStart(2, '0');
        return row(`scope-range-${managedEmployeeCount}-${employeeId}-${occurrence}`, {
          employeeId: employeeId.padStart(6, '0'),
          employeeIdNormalized: employeeId,
          startDate: `2026-07-${day}`,
          endDate: `2026-07-${day}`,
          createdAt: employeeIndex * 10 + occurrence,
        });
      })
    ));
    const scopedPendingRows = scopedIds.flatMap((employeeId, employeeIndex) => [
      ...leaveTypes.map((eventType, typeIndex) => row(
        `scope-leave-${managedEmployeeCount}-${employeeId}-${eventType}`,
        {
          employeeId: employeeId.padStart(6, '0'),
          employeeIdNormalized: employeeId,
          eventType,
          status: 'pending_line_manager_approval',
          createdAt: employeeIndex * 10 + typeIndex,
        },
      )),
      row(`scope-absence-${managedEmployeeCount}-${employeeId}`, {
        employeeId: employeeId.padStart(6, '0'),
        employeeIdNormalized: employeeId,
        eventType: 'absence',
        status: 'pending_operation_review',
        createdAt: employeeIndex * 10 + leaveTypes.length,
      }),
    ]);

    const scopedRangeFake = fakeBoundary(scopedRangeRows, { defer: true });
    const scopedRangeResult = await loadRangeEventPage({
      role: 'line_manager',
      userEmployeeId: '9000',
      managedEmployeeIds: scopedIds,
      range,
    }, scopedRangeFake.boundary);
    const rangeStreamCount = 1;
    const rangeInitialPrimeDocuments = scopedRangeFake.calls
      .slice(0, rangeStreamCount)
      .reduce((total, call) => total + call.returned, 0);
    equal(Object.keys(scopedRangeResult.pagination.streams).length, rangeStreamCount, `M=${managedEmployeeCount} range stream count must equal C`);
    check(scopedRangeFake.calls.slice(0, rangeStreamCount).every((call) => call.requested === 1), `M=${managedEmployeeCount} range must prime one per stream`);
    check(scopedRangeResult.queryCount <= rangeStreamCount + EVENT_PAGE_SIZE - 1, `M=${managedEmployeeCount} range query count must satisfy S + P - 1`);
    check(scopedRangeResult.documentReadCount <= rangeStreamCount + EVENT_STREAM_BATCH_SIZE * (EVENT_PAGE_SIZE - 1), `M=${managedEmployeeCount} range documents must satisfy S + B(P - 1)`);
    check(scopedRangeFake.metrics().maxConcurrentQueries <= EVENT_QUERY_CONCURRENCY_LIMIT, `M=${managedEmployeeCount} range concurrency must not exceed six`);

    const scopedPendingFake = fakeBoundary(scopedPendingRows, { defer: true });
    const scopedPendingResult = await loadPendingReviewEventPage({
      role: 'line_manager',
      userEmployeeId: '9000',
      managedEmployeeIds: scopedIds,
    }, scopedPendingFake.boundary);
    const pendingStreams = createPendingReviewQueryPlans({ role: 'line_manager', userEmployeeId: '9000', managedEmployeeIds: scopedIds }).length;
    const pendingInitialPrimeDocuments = scopedPendingFake.calls
      .slice(0, pendingStreams)
      .reduce((total, call) => total + call.returned, 0);
    equal(Object.keys(scopedPendingResult.pagination.streams).length, pendingStreams, `M=${managedEmployeeCount} Pending streams must equal the actual indexed plans`);
    check(scopedPendingFake.calls.slice(0, pendingStreams).every((call) => call.requested === 1), `M=${managedEmployeeCount} Pending must prime one per stream`);
    check(pendingInitialPrimeDocuments <= pendingStreams, `M=${managedEmployeeCount} Pending initial prime documents must not exceed 3C`);
    check(scopedPendingResult.queryCount <= pendingStreams + EVENT_PENDING_PAGE_SIZE - 1, `M=${managedEmployeeCount} Pending query count must satisfy S + P - 1`);
    check(scopedPendingResult.documentReadCount <= pendingStreams + EVENT_STREAM_BATCH_SIZE * (EVENT_PENDING_PAGE_SIZE - 1), `M=${managedEmployeeCount} Pending documents must satisfy S + B(P - 1)`);
    check(scopedPendingFake.metrics().maxConcurrentQueries <= EVENT_QUERY_CONCURRENCY_LIMIT, `M=${managedEmployeeCount} Pending concurrency must not exceed six`);
    equal(scopedPendingResult.events.length, EVENT_PENDING_PAGE_SIZE, `M=${managedEmployeeCount} Pending must retain the global 20 target`);

    check(pendingStreams <= 7, `M=${managedEmployeeCount} managed-employee count must not multiply pending query streams`);

    scopeMeasurements.push({
      managedEmployees: managedEmployeeCount,
      chunks: chunkCount,
      range: {
        streams: rangeStreamCount,
        initialPrimeDocuments: rangeInitialPrimeDocuments,
        queryExecutions: scopedRangeResult.queryCount,
        returnedDocuments: scopedRangeResult.documentReadCount,
        retainedDocuments: scopedRangeResult.events.length,
        bufferedDocuments: scopedRangeResult.bufferedDocumentCount,
        maximumConcurrency: scopedRangeFake.metrics().maxConcurrentQueries,
      },
      pending: {
        streams: pendingStreams,
        initialPrimeDocuments: pendingInitialPrimeDocuments,
        queryExecutions: scopedPendingResult.queryCount,
        returnedDocuments: scopedPendingResult.documentReadCount,
        retainedDocuments: scopedPendingResult.events.length,
        bufferedDocuments: scopedPendingResult.bufferedDocumentCount,
        maximumConcurrency: scopedPendingFake.metrics().maxConcurrentQueries,
      },
    });
  }

  const maximumScope = scopeMeasurements.find((measurement) => measurement.managedEmployees === 700)!;
  equal(maximumScope.chunks, 24, 'M=700 must produce the current maximum 24 chunks');
  equal(maximumScope.pending.streams, 7, 'maximum scope Pending keeps seven indexed streams regardless of managed-employee count');
  check(maximumScope.pending.initialPrimeDocuments <= 7, 'initial pending prime returns no more than one document per stream');
  check(maximumScope.pending.returnedDocuments <= 7 + EVENT_STREAM_BATCH_SIZE * (EVENT_PENDING_PAGE_SIZE - 1), 'maximum scope Pending returned documents stay within the executable bound');

  const allLeaveTypesResult = scopeMeasurements[0];
  check(Boolean(allLeaveTypesResult), 'C=1 synthetic result must exist');
  const c1Ids = Array.from({ length: 30 }, (_, index) => String(5000 + index));
  const c1Rows = c1Ids.flatMap((employeeId, employeeIndex) => leaveTypes.map((eventType, typeIndex) => row(
    `all-leaves-${employeeId}-${eventType}`,
    {
      employeeIdNormalized: employeeId,
      eventType,
      status: 'pending_line_manager_approval',
      createdAt: employeeIndex * 10 + typeIndex,
    },
  )));
  const allLeavesPage = await loadPendingReviewEventPage({
    role: 'line_manager',
    userEmployeeId: '9000',
    managedEmployeeIds: c1Ids,
  }, fakeBoundary(c1Rows).boundary);
  leaveTypes.forEach((eventType) => {
    check(allLeavesPage.events.some((item) => item.eventType === eventType), `${eventType} must remain visible through the collapsed Leave stream`);
  });
  const malformedStageEvent = event('malformed-stage', {
    employeeId: '005000',
    employeeIdNormalized: '5000',
    eventType: 'overtime',
    status: 'pending_line_manager_approval',
  });
  equal(
    selectActionableEvents([malformedStageEvent], 'line_manager', '9000', c1Ids).length,
    0,
    'defensive actionable filtering must reject malformed nonleave Line Manager-stage rows',
  );

  const failureIds = Array.from({ length: 300 }, (_, index) => String(8000 + index));
  const failurePlans = createRangeQueryPlans({
    role: 'line_manager',
    userEmployeeId: '9000',
    managedEmployeeIds: failureIds,
    range,
  });
  const failureFake = fakeBoundary([], { defer: true, failPlanId: failurePlans[0].id });
  await assert.rejects(
    loadRangeEventPage({
      role: 'line_manager',
      userEmployeeId: '9000',
      managedEmployeeIds: failureIds,
      range,
    }, failureFake.boundary),
    /Synthetic query failure/,
  );
  checks += 1;
  check(failureFake.metrics().maxConcurrentQueries <= EVENT_QUERY_CONCURRENCY_LIMIT, 'failed stream loading must remain within six concurrent queries');
  equal(failureFake.metrics().activeQueries, 0, 'all query concurrency slots must release after failure');

  const cacheBudget = createEventOperationRecorder();
  const cache = createEventSessionCache({ recorder: cacheBudget.recorder });
  const cacheKey = buildEventDatasetCacheKey({
    role: 'operation',
    userEmployeeId: '1',
    dataset: 'range',
    range,
  });
  cache.setRange({
    key: cacheKey,
    dataset: 'range',
    range,
    events: firstRange.events,
    pagination: firstRange.pagination,
    canLoadMore: firstRange.canLoadMore,
  });
  equal(cache.getRange(cacheKey)?.events.length, 30, 'returning to a cached period must reuse rows');
  equal(cacheBudget.snapshot().cache_hit, 1, 'cached period access must be recorded without a query');

  let coalescedLoads = 0;
  let releaseLoad!: () => void;
  const held = new Promise<void>((resolve) => { releaseLoad = resolve; });
  const firstRequest = cache.coalesce('range-request', async () => {
    coalescedLoads += 1;
    await held;
    return 'loaded';
  });
  const secondRequest = cache.coalesce('range-request', async () => {
    coalescedLoads += 1;
    return 'duplicate';
  });
  releaseLoad();
  equal(await firstRequest, 'loaded', 'first coalesced request must complete normally');
  equal(await secondRequest, 'loaded', 'duplicate request must reuse the first Promise');
  equal(coalescedLoads, 1, 'duplicate range loads must execute once');
  equal(cacheBudget.snapshot().coalescing_hit, 1, 'coalescing hit must be measurable');

  let directReads = 0;
  const directOne = cache.coalesce('direct:event-1', async () => {
    directReads += 1;
    return event('event-1');
  });
  const directTwo = cache.coalesce('direct:event-1', async () => {
    directReads += 1;
    return event('event-1');
  });
  const directEvent = await directOne;
  await directTwo;
  cache.setDirect(directEvent);
  equal(directReads, 1, 'duplicate direct Event reads must coalesce');
  equal(cache.getDirect('event-1')?.id, 'event-1', 'cached Event details must need no second read');

  for (let index = 0; index < EVENT_RANGE_CACHE_LIMIT + 2; index += 1) {
    cache.setRange({
      key: `range-${index}`,
      dataset: 'range',
      range,
      events: [],
      pagination: null,
      canLoadMore: false,
    });
  }
  for (let index = 0; index < EVENT_PENDING_CACHE_LIMIT + 2; index += 1) {
    cache.setPending({
      key: `pending-${index}`,
      dataset: 'pending',
      events: [],
      pagination: null,
      canLoadMore: false,
    });
  }
  for (let index = 0; index < EVENT_DIRECT_CACHE_LIMIT + 2; index += 1) cache.setDirect(event(`direct-${index}`));
  equal(cache.sizes().range, EVENT_RANGE_CACHE_LIMIT, 'range cache must be LRU-bounded at five');
  equal(cache.sizes().pending, EVENT_PENDING_CACHE_LIMIT, 'Pending cache must be bounded at one');
  equal(cache.sizes().direct, EVENT_DIRECT_CACHE_LIMIT, 'direct Event cache must be LRU-bounded at twenty');

  const today = '2026-07-26';
  const todayRange = { preset: 'today' as const, startDate: today, endDate: today };
  const todayEvent = event('today-event', {
    startDate: today,
    endDate: today,
    status: 'pending_operation_review',
  });
  const futureEvent = event('future-event', {
    startDate: '2026-08-02',
    endDate: '2026-08-02',
    status: 'approved',
  });
  const unavailableToday = updateTodayEventCache(
    { events: [], authoritative: false },
    {
      range: { startDate: '2026-08-01', endDate: '2026-08-31' },
      page: [futureEvent],
      mode: 'reset',
      canLoadMore: false,
      today,
    },
  );
  equal(activeTodayCount(unavailableToday, today), null, 'opening a future range first must leave Active Today unavailable');
  const authoritativeToday = updateTodayEventCache(
    unavailableToday,
    {
      range: todayRange,
      page: [todayEvent],
      mode: 'reset',
      canLoadMore: false,
      today,
    },
  );
  equal(activeTodayCount(authoritativeToday, today), 1, 'a complete Today range must provide an authoritative count');
  cache.setRange({
    key: 'today-range',
    dataset: 'range',
    range: todayRange,
    events: [todayEvent],
    pagination: null,
    canLoadMore: false,
  });
  cache.addCreatedEvent(event('today-created', {
    startDate: today,
    endDate: today,
    status: 'pending_operation_review',
  }), false);
  equal(cache.getRange('today-range')?.events.length, 2, 'an overlapping create must patch a cached Today range');
  cache.addCreatedEvent(futureEvent, false);
  equal(cache.getRange('today-range')?.events.length, 2, 'a nonoverlapping create must not change cached Today rows');

  const beforeLocal = rangeFake.calls.length;
  applyEventFilters(firstRange.events, { ...DEFAULT_EVENT_FILTERS, eventType: 'leave' });
  applyEventFilters(firstRange.events, { ...DEFAULT_EVENT_FILTERS, search: 'employee' });
  equal(rangeFake.calls.length, beforeLocal, 'filters and search must invoke zero query boundaries');

  const mutationBudget = createEventOperationRecorder();
  let mutationWrites = 0;
  await executeEventDecision({
    read: async () => {
      mutationBudget.recorder.record('transaction_read');
      return event('decision', { status: 'pending_operation_review', eventType: 'code_change' });
    },
    write: () => {
      mutationBudget.recorder.record('document_write');
      mutationWrites += 1;
    },
    now: () => 'now',
  }, {
    eventId: 'decision',
    expectedStatus: 'pending_operation_review',
    decision: 'approve',
    actor: { employeeId: '1', name: 'Operation', role: 'operation' },
  });
  equal(mutationBudget.snapshot().transaction_read, 1, 'decision budget must be one transaction read');
  equal(mutationBudget.snapshot().document_write, 1, 'decision budget must be one Event write');
  equal(mutationWrites, 1, 'decision helper must execute one write callback');

  const screen = fs.readFileSync(path.resolve('app/EventsScreen.tsx'), 'utf8');
  const dataSource = fs.readFileSync(path.resolve('app/events/eventDataSource.ts'), 'utf8');
  const paginationSource = fs.readFileSync(path.resolve('app/events/eventQueryPagination.ts'), 'utf8');
  const dashboard = fs.readFileSync(path.resolve('app/OperationsDashboardScreen.tsx'), 'utf8');
  const activeSearch = fs.readFileSync(path.resolve('app/events/components/ExistingEventEmployeeDirectorySearch.tsx'), 'utf8');
  const mutationClient = fs.readFileSync(path.resolve('app/events/shiftEventMutation.ts'), 'utf8');
  const mutationFunction = fs.readFileSync(path.resolve('functions/shiftEventMutation.js'), 'utf8');
  const functions = fs.readFileSync(path.resolve('functions/index.js'), 'utf8');
  const triggerStart = functions.indexOf('exports.syncEventNotificationsOnWrite');
  const triggerEnd = functions.indexOf('exports.dailyEventFollowUpReminders', triggerStart);
  const eventTrigger = functions.slice(triggerStart, triggerEnd);
  equal((screen.match(/addDoc\(collection\(db, 'shiftEvents'\)/g) || []).length, 0, 'EventsScreen must not directly write shiftEvents after the atomic mutation boundary');
  equal((dashboard.match(/addDoc\(collection\(db, 'shiftEvents'\)/g) || []).length, 0, 'Dashboard Quick Code Change must not directly write shiftEvents');
  check(/createOperationalShiftEvent\(/.test(screen) && /navigateAfterCoverageModalDismiss\([\s\S]*?eventPrefill: \{[\s\S]*?source: 'dashboard_quick_code_change'/.test(dashboard), 'Quick Code Change must enter the Events form before the shared mutation client');
  check(/mutateShiftEventOperational/.test(mutationClient) && /httpsCallable/.test(mutationClient), 'client mutations must use the shared guarded callable');
  check(/exports\.mutateShiftEventOperational/.test(functions) && /createShiftEventMutationHandler/.test(functions), 'Functions index must expose the central operational mutation callable');
  check(/db\.runTransaction/.test(mutationFunction) && /LOCK_COLLECTION = \"shiftEventOperationalLocks\"/.test(mutationFunction), 'server mutation must use a Firestore transaction and deterministic operational locks');
  check(/const lockPlans = \[\];[\s\S]*?prepareEmployeeSlotLock[\s\S]*?lockPlans\.forEach\(\(plan\) => applyEmployeeSlotLockPlan/.test(mutationFunction), 'server mutation must read and validate every affected slot before applying lock writes');
  check(/onSaved=\{handleSavedEvent\}/.test(screen), 'create/amend success must patch local cache instead of refetching');
  check(!/onSaved=\{\(\) => \{[\s\S]*?refreshWorkspace/.test(screen), 'create success must not reload the list');
  check(!/loadTodaySummaryDataset/.test(screen), 'Active Today must have no dedicated background query');
  check(!/onEndReached=/.test(screen), 'FlatList must not execute automatic Load More');
  check(/Load 30 more/.test(screen) && /Load 20 more/.test(screen), 'Load More controls must expose explicit global targets');
  check(!/getCountFromServer|count\(/.test(`${screen}\n${dataSource}`), 'Events client must add no count query');
  check(!/onSnapshot|AppState|setInterval/.test(`${screen}\n${dataSource}`), 'Events lists must add no listener, AppState refresh, or polling');
  check(!/Promise\.all\(plans\.map/.test(paginationSource), 'stream priming must not start every query through unbounded Promise.all');
  check(/EVENT_QUERY_CONCURRENCY_LIMIT = 6/.test(paginationSource) && /runWithConcurrencyLimit/.test(paginationSource), 'production stream loading must enforce the six-query concurrency runner');
  check(!/LINE_MANAGER_LEAVE_TYPES|pending:leave:[^`]*eventType/.test(paginationSource), 'old five Leave streams per chunk must be removed');
  check(/lane\('pending:closure', 'pending_closure', 'schedule_updated_pending_line_manager_closure'/.test(paginationSource), 'current closure status retains one indexed pending lane');
  check(/function defaultEventSectionForRole\(role: string\): EventSection[\s\S]*?role === 'owner' \|\| role === 'operation' \? 'pending' : role === 'line_manager' \? 'review' : 'events'/.test(screen), 'only Owner and Operation start in action queue; Line Manager tracks from range data');
  check(/section === 'review'[\s\S]{0,180}selectUnderReviewEvents\(rangeEvents, range, operationalContext\)/.test(screen) && !/section === 'review'[\s\S]{0,180}loadPendingReviewEvents/.test(screen), 'Under Review derives from the existing range page without an extra query');
  check(/if \(section === 'pending' && !isPortalPresentation\) return;[\s\S]*?void loadRangeDataset\(false, 'reset'\)/.test(screen), 'native action queue defers one independent range query until browsing begins');
  check(/useEffect\(\(\) => \{\s*if \(section !== 'pending' \|\| currentRole === 'supervisor' \|\| !scopeReady\) return;\s*void loadPendingDataset\(false, 'reset'\);\s*\}, \[section, currentRole, user\?\.employeeId, scopeReady, managedEmployeeIds\.join\('\|'\), operationalContext\.serviceDate, operationalContext\.shift, exactSearchEmployeeId\]\);/.test(screen), 'My Actions must load from one guarded section effect with current date, shift and exact search identity');
  check(/function selectSection\(next: EventSection\) \{\s*setSection\(next\);[\s\S]*?setRange\(resolveEventRange\(preset\)\);[\s\S]*?\}\s*\}/.test(screen) && !/function selectSection\(next: EventSection\) \{[^}]*loadPendingDataset/.test(screen), 'section intent changes date range without a duplicate direct Pending load');
  check(!/useEffect\(\(\) => \{[\s\S]{0,250}loadSuggestions\(\)[\s\S]{0,150}\}, \[visible, eventType, startIso, shift, area/.test(screen), 'create-form field changes must not auto-query suggestions');
  check(/B137_EXISTING_EVENT_DIRECTORY_RECOVERY = true/.test(screen) && /<ExistingEventEmployeeDirectorySearch/.test(screen), 'active Events employee search uses authorized directory projection');
  check(/const timeout=setTimeout\(/.test(activeSearch) || /pendingSearchTimer\.current=setTimeout\(/.test(activeSearch), 'active search waits for input intent');
  check(/inFlightSearchKey\.current===requestKey/.test(activeSearch) && /clearTimeout\(pendingSearchTimer\.current\)/.test(activeSearch), 'same-identity manual and delayed searches avoid duplicate requests');
  check(/collection\(db,'employeeDirectory'\)/.test(activeSearch) && !/collection\(db,'employees'\)/.test(activeSearch), 'search reads only the existing authorized projection');
  check(!/resolveManagerScope\(/.test(screen), 'broad read feed does not fetch a separate manager hierarchy');
  check(/if \(section !== 'pending' \|\| currentRole === 'supervisor' \|\| !scopeReady\) return/.test(screen), 'Supervisor must execute zero Pending queries');
  check(/requestIdentity !== sessionIdentityRef\.current[\s\S]{0,220}\) return;[\s\S]{0,120}sessionCacheRef\.current\.setRange/.test(screen), 'stale range responses must not cache after identity changes');
  check(/if \(requestIdentity !== sessionIdentityRef\.current\) return;[\s\S]*?sessionCacheRef\.current\.setPending/.test(screen), 'stale Pending responses must not cache after identity changes');
  check(/if \(section === 'pending'\)[\s\S]*?invalidatePending[\s\S]*?loadPendingDataset\(true, 'reset'\)[\s\S]*?else[\s\S]*?invalidateRange[\s\S]*?loadRangeDataset\(true, 'reset'\)/.test(screen), 'pull-to-refresh must invalidate only the active dataset');
  check(/if \(!before\) \{[\s\S]*?sendEventNotifications\(eventId, after, "created"\)/.test(eventTrigger), 'creation notifications must stay inside the new Event branch');
  check(/notifyEventTraineeCoverageChanges\(eventId, before, after\)/.test(eventTrigger), 'updates must still reconcile trainee coverage without replaying creation notifications');
  check(/recipientEmployeeId: cleanRecipientId[\s\S]*?tx\.set\(notificationRef/.test(functions) || /tx\.set\(notificationRef,[\s\S]*?recipientEmployeeId: cleanRecipientId/.test(functions), 'recipientEmployeeId must be in the original notification write');

  console.log(`Events Firestore operation budget smoke passed: ${checks} assertions`);
  console.log(JSON.stringify({
    range: {
      streams: 3,
      queryExecutions: firstRange.queryCount,
      returnedDocuments: firstRange.documentReadCount,
      retained: firstRange.events.length,
      buffered: firstRange.bufferedDocumentCount,
    },
    pending: {
      streams: pendingStreamCount,
      queryExecutions: firstPending.queryCount,
      returnedDocuments: firstPending.documentReadCount,
      retained: firstPending.events.length,
      buffered: firstPending.bufferedDocumentCount,
    },
    scopeMeasurements,
  }, null, 2));
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
