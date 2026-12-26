import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  EVENT_PAGE_SIZE,
  EVENT_PENDING_PAGE_SIZE,
  createPendingReviewQueryPlans,
  createRangeQueryPlans,
  loadPendingReviewEventPage as loadPendingReviewEvents,
  loadRangeEventPage as loadRangeEvents,
  type EventQueryBoundary,
  type EventQueryDocument,
  type EventQueryOrder,
  type EventQueryPlan,
} from '../app/events/eventQueryPagination';
import { applyEventFilters } from '../app/events/eventFilters';
import { DEFAULT_EVENT_FILTERS, normalizeEvent } from '../app/events/eventTypes';
import { resolveDeepLinkedEvent } from '../app/events/eventWorkflow';

type RawRow = EventQueryDocument & { data: Record<string, any> };

let assertions = 0;
function check(value: unknown, message: string) {
  assert.ok(value, message);
  assertions += 1;
}

function equal<T>(actual: T, expected: T, message: string) {
  assert.equal(actual, expected, message);
  assertions += 1;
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

function fakeBoundary(rows: RawRow[]) {
  const calls: Array<{ planId: string; ids: string[]; cursor: unknown[] | null }> = [];
  const boundary: EventQueryBoundary = async ({ plan, cursor, pageSize }) => {
    const result = rows
      .filter((row) => matchesPlan(row, plan))
      .sort((a, b) => compareRow(a, b, plan.order))
      .filter((row) => !cursor || compareRowToCursor(row, cursor.values, plan.order) > 0)
      .slice(0, pageSize)
      .map((row) => ({
        ...row,
        cursorValues: plan.order.map((item) => value(row, item.field)),
      }));
    calls.push({ planId: plan.id, ids: result.map((row) => row.id), cursor: cursor?.values || null });
    return result;
  };
  return { boundary, calls };
}

function row(id: string, overrides: Record<string, any> = {}): RawRow {
  return {
    id,
    data: {
      employeeId: overrides.employeeId || '100',
      employeeIdNormalized: overrides.employeeIdNormalized || '100',
      employeeName: overrides.employeeName || `Employee ${id}`,
      eventType: overrides.eventType || 'sick_leave',
      eventTypeLabel: overrides.eventTypeLabel || 'Sick Leave',
      status: overrides.status || 'pending_operation_review',
      startDate: overrides.startDate || '2026-07-10',
      endDate: overrides.endDate || overrides.startDate || '2026-07-10',
      durationDays: overrides.durationDays || 1,
      createdAt: overrides.createdAt ?? 1,
      createdBy: overrides.createdBy || 'operation-1',
      ...overrides,
    },
  };
}

async function run() {
  const range = { preset: 'custom' as const, startDate: '2026-07-10', endDate: '2026-07-12' };
  const newerNonoverlap = Array.from({ length: 100 }, (_, index) => row(`new-${index}`, {
    startDate: `2026-07-${String(13 + (index % 10)).padStart(2, '0')}`,
    endDate: `2026-07-${String(13 + (index % 10)).padStart(2, '0')}`,
    createdAt: 1000 + index,
  }));
  const overlapRows = [
    row('long', { startDate: '2026-06-01', endDate: '2026-07-10', durationDays: 40 }),
    row('start-boundary', { startDate: '2026-07-12', endDate: '2026-07-14' }),
    row('end-boundary', { startDate: '2026-07-08', endDate: '2026-07-10' }),
    row('contains-range', { startDate: '2026-07-01', endDate: '2026-07-31' }),
    row('inside-range', { startDate: '2026-07-11', endDate: '2026-07-11' }),
    row('before-range', { startDate: '2026-07-01', endDate: '2026-07-09' }),
  ];
  const overlapFake = fakeBoundary([...newerNonoverlap, ...overlapRows]);
  const overlapResult = await loadRangeEvents({
    role: 'owner',
    userEmployeeId: '1',
    range,
    pageSize: EVENT_PAGE_SIZE,
  }, overlapFake.boundary);
  const overlapIds = new Set(overlapResult.events.map((event) => event.id));
  check(overlapIds.has('long'), 'long-running overlap must survive more than one page of newer nonoverlapping rows');
  check(overlapIds.has('start-boundary'), 'start boundary must overlap');
  check(overlapIds.has('end-boundary'), 'end boundary must overlap');
  check(overlapIds.has('contains-range'), 'Event containing selected range must overlap');
  check(overlapIds.has('inside-range'), 'Event inside selected range must overlap');
  check(!overlapIds.has('before-range'), 'nonoverlapping Event must be excluded');
  equal(overlapResult.documentReadCount, 5, 'server overlap filters must exclude irrelevant rows before the limit');

  const operationPendingRows = [
    ...Array.from({ length: 100 }, (_, index) => row(`absence-${index}`, {
      eventType: 'absence',
      eventTypeLabel: 'Absence',
      status: 'pending_operation_review',
      createdAt: index,
    })),
    row('operation-action', {
      eventType: 'code_change',
      eventTypeLabel: 'Code Change',
      status: 'pending_operation_review',
      createdAt: 1000,
    }),
  ];
  const operationFake = fakeBoundary(operationPendingRows);
  const operationPending = await loadPendingReviewEvents({
    role: 'operation',
    userEmployeeId: '1',
    pageSize: EVENT_PENDING_PAGE_SIZE,
  }, operationFake.boundary);
  equal(operationPending.events.length, EVENT_PENDING_PAGE_SIZE, 'Operation queue first page stays bounded');
  const operationIds = new Set(operationPending.events.map((event) => event.id));
  let operationPage = operationPending;
  for (let page = 1; page < 8 && operationPage.canLoadMore; page += 1) {
    operationPage = await loadPendingReviewEvents({
      role: 'operation', userEmployeeId: '1', pageSize: EVENT_PENDING_PAGE_SIZE,
      pagination: operationPage.pagination,
    }, operationFake.boundary);
    for (const event of operationPage.events) {
      check(!operationIds.has(event.id), 'Operation queue must not duplicate Events across pages');
      operationIds.add(event.id);
    }
  }
  check(operationIds.has('operation-action'), 'Operation actionable row must remain reachable');

  const managerPendingRows = [
    ...Array.from({ length: 100 }, (_, index) => row(`manager-irrelevant-${index}`, {
      employeeId: '001306',
      employeeIdNormalized: '1306',
      eventType: 'code_change',
      status: 'pending_operation_review',
      createdAt: index,
    })),
    row('manager-absence', {
      employeeId: '001306',
      employeeIdNormalized: '1306',
      eventType: 'absence',
      eventTypeLabel: 'Absence',
      status: 'pending_operation_review',
      createdAt: 1000,
    }),
    row('outside-scope', {
      employeeId: '001307',
      employeeIdNormalized: '1307',
      eventType: 'absence',
      status: 'pending_operation_review',
    }),
  ];
  const managerFake = fakeBoundary(managerPendingRows);
  const managerPending = await loadPendingReviewEvents({
    role: 'line_manager',
    userEmployeeId: '9',
    managedEmployeeIds: ['1306'],
    pageSize: EVENT_PENDING_PAGE_SIZE,
  }, managerFake.boundary);
  equal(managerPending.events.length, EVENT_PENDING_PAGE_SIZE, 'broad read scope remains page bounded');
  const managerIds = new Set(managerPending.events.map((event) => event.id));
  let managerPage = managerPending;
  for (let page = 1; page < 8 && managerPage.canLoadMore; page += 1) {
    managerPage = await loadPendingReviewEvents({
      role: 'line_manager', userEmployeeId: '9', managedEmployeeIds: ['1306'],
      pageSize: EVENT_PENDING_PAGE_SIZE, pagination: managerPage.pagination,
    }, managerFake.boundary);
    for (const event of managerPage.events) {
      check(!managerIds.has(event.id), 'manager pages must not duplicate Events');
      managerIds.add(event.id);
    }
  }
  check(managerIds.has('manager-absence'), 'manager Absence remains reachable under current broad read policy');

  const pageRows = Array.from({ length: 65 }, (_, index) => row(`page-${String(index).padStart(3, '0')}`, {
    startDate: '2026-07-10',
    endDate: '2026-07-10',
    createdAt: index,
  }));
  const pageFake = fakeBoundary(pageRows);
  const pageOne = await loadRangeEvents({ role: 'owner', userEmployeeId: '1', range, pageSize: EVENT_PAGE_SIZE }, pageFake.boundary);
  const pageTwo = await loadRangeEvents({
    role: 'owner',
    userEmployeeId: '1',
    range,
    pageSize: EVENT_PAGE_SIZE,
    pagination: pageOne.pagination,
  }, pageFake.boundary);
  const pageThree = await loadRangeEvents({
    role: 'owner',
    userEmployeeId: '1',
    range,
    pageSize: EVENT_PAGE_SIZE,
    pagination: pageTwo.pagination,
  }, pageFake.boundary);
  equal(pageOne.events.length, 30, 'first page must read the 30-record production target');
  equal(pageTwo.events.length, 30, 'second page must read only the next 30 rows');
  equal(pageThree.events.length, 5, 'third page must read only remaining rows');
  equal(new Set([...pageOne.events, ...pageTwo.events, ...pageThree.events].map((event) => event.id)).size, 65, 'pages must append without duplicates');
  check(pageFake.calls[1].ids.every((id) => !pageFake.calls[0].ids.includes(id)), 'page two must not reread page one');
  equal(pageThree.canLoadMore, false, 'pagination must end without a hard total ceiling');

  const chunkIds = Array.from({ length: 31 }, (_, index) => String(2000 + index));
  const rangePlans = createRangeQueryPlans({
    role: 'line_manager',
    userEmployeeId: '9',
    managedEmployeeIds: chunkIds,
    range,
  });
  equal(rangePlans.length, 1, 'Line Manager broad read scope uses one bounded stream');
  const exactPlans = createRangeQueryPlans({ role: 'line_manager', userEmployeeId: '9', managedEmployeeIds: chunkIds, range, exactEmployeeId: '002000' });
  equal(exactPlans.length, 1, 'exact employee lookup uses one stream');
  check(exactPlans[0].filters.some((filter) => filter.field === 'employeeIdNormalized' && filter.value === '2000'), 'exact lookup must normalize employee ID before query');
  check(rangePlans.every((plan) => plan.filters.some((filter) => filter.field === 'endDate' && filter.operator === '>=')), 'range plans must filter endDate before limit');

  const streamRows = [
    ...Array.from({ length: 22 }, (_, index) => row(`stream-a-${String(index).padStart(2, '0')}`, {
      employeeId: '002000',
      employeeIdNormalized: '2000',
    })),
    ...Array.from({ length: 22 }, (_, index) => row(`stream-b-${String(index).padStart(2, '0')}`, {
      employeeId: '002030',
      employeeIdNormalized: '2030',
    })),
  ];
  const streamFake = fakeBoundary(streamRows);
  const streamPageOne = await loadRangeEvents({
    role: 'line_manager',
    userEmployeeId: '9',
    managedEmployeeIds: chunkIds,
    range,
    pageSize: 20,
  }, streamFake.boundary);
  const streamPageTwo = await loadRangeEvents({
    role: 'line_manager',
    userEmployeeId: '9',
    managedEmployeeIds: chunkIds,
    range,
    pageSize: 20,
    pagination: streamPageOne.pagination,
  }, streamFake.boundary);
  const streamPageThree = await loadRangeEvents({
    role: 'line_manager',
    userEmployeeId: '9',
    managedEmployeeIds: chunkIds,
    range,
    pageSize: 20,
    pagination: streamPageTwo.pagination,
  }, streamFake.boundary);
  equal(Object.keys(streamPageOne.pagination.streams).length, 1, 'global read scope retains one cursor');
  equal(streamPageTwo.events.length, 20, 'second page must honor one global page target');
  equal(streamPageThree.events.length, 4, 'third page must append only unread rows');
  check(streamFake.calls.slice(1).every((call) => call.cursor !== null), 'later pages must use the prior cursor');

  const pendingPlans = createPendingReviewQueryPlans({
    role: 'line_manager',
    userEmployeeId: '9',
    managedEmployeeIds: ['1306'],
  });
  equal(pendingPlans.filter((plan) => plan.purpose === 'pending_leave').length, 1, 'all Line Manager Leave types must share one status-stage stream');
  equal(pendingPlans.filter((plan) => plan.purpose === 'pending_absence').length, 1, 'Absence must have an independent exact stream');
  check(
    pendingPlans
      .filter((plan) => plan.purpose === 'pending_leave')
      .every((plan) => plan.filters.some((filter) => filter.field === 'eventType' && filter.operator === 'in')),
    'Leave stream retains indexed type restriction',
  );

  const refresh = await loadRangeEvents({ role: 'owner', userEmployeeId: '1', range, pageSize: EVENT_PAGE_SIZE }, pageFake.boundary);
  equal(refresh.events[0].id, pageOne.events[0].id, 'refresh without pagination must reset to page one');

  const beforeLocal = pageFake.calls.length;
  const normalizedRows = pageOne.events.map((event) => normalizeEvent(event.id, event));
  applyEventFilters(normalizedRows, { ...DEFAULT_EVENT_FILTERS, duration: '1' });
  applyEventFilters(normalizedRows, { ...DEFAULT_EVENT_FILTERS, search: 'employee' });
  equal(pageFake.calls.length, beforeLocal, 'local filters and search must perform zero data-source calls');

  let directReads = 0;
  const deepLink = await resolveDeepLinkedEvent({
    eventId: 'deep-one',
    loadedEvents: [],
    loadOne: async () => {
      directReads += 1;
      return normalizeEvent('deep-one', row('deep-one').data);
    },
    canAccess: () => true,
  });
  equal(deepLink.state, 'opened', 'unloaded deep link must open');
  equal(directReads, 1, 'unloaded deep link must perform at most one direct read');

  const duplicateFake = fakeBoundary([
    row('duplicate', { employeeIdNormalized: '1306', eventType: 'sick_leave', status: 'pending_line_manager_approval' }),
  ]);
  const duplicateResult = await loadPendingReviewEvents({
    role: 'line_manager',
    userEmployeeId: '9',
    managedEmployeeIds: ['1306'],
    pageSize: EVENT_PENDING_PAGE_SIZE,
  }, duplicateFake.boundary);
  equal(duplicateResult.events.filter((event) => event.id === 'duplicate').length, 1, 'merged streams must dedupe by Event ID');
  equal(duplicateResult.events[0].id, 'duplicate', 'merged stream ordering must remain stable');

  const indexConfig = JSON.parse(fs.readFileSync(path.resolve('firestore.indexes.json'), 'utf8').replace(/^\uFEFF/, ''));
  const eventIndexes = indexConfig.indexes
    .filter((index: any) => index.collectionGroup === 'shiftEvents')
    .map((index: any) => index.fields.map((field: any) => `${field.fieldPath}:${field.order}`).join('|'))
    .sort();
  const expectedIndexes = [
    'startDate:DESCENDING|endDate:ASCENDING',
    'createdBy:ASCENDING|startDate:DESCENDING|endDate:ASCENDING',
    'employeeIdNormalized:ASCENDING|startDate:DESCENDING|endDate:ASCENDING',
    'status:ASCENDING|eventType:ASCENDING|createdAt:ASCENDING',
    'employeeIdNormalized:ASCENDING|status:ASCENDING|createdAt:ASCENDING',
    'employeeIdNormalized:ASCENDING|status:ASCENDING|endDate:ASCENDING',
    'employeeIdNormalized:ASCENDING|status:ASCENDING|eventType:ASCENDING|createdAt:ASCENDING',
    'employeeIdNormalized:ASCENDING|status:ASCENDING|eventType:ASCENDING|endDate:ASCENDING',
    'status:ASCENDING|eventType:ASCENDING|endDate:ASCENDING',
    'endDate:ASCENDING|startDate:ASCENDING',
  ].sort();
  assert.deepEqual(eventIndexes, expectedIndexes, 'final shiftEvents indexes must exactly cover production query plans');
  assertions += 1;
  check(eventIndexes.every((index: string) => !index.startsWith('employeeId:')), 'obsolete original-ID indexes must be removed');

  console.log(`Events data-source pagination smoke passed: ${assertions} assertions`);
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
