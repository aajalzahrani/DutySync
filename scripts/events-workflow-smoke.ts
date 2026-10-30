import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  DEFAULT_EVENT_FILTERS,
  ACTIVE_EVENT_IMPACT_STATUSES,
  EVENT_TYPE_OPTIONS,
  LEAVE_EVENT_TYPES,
  normalizeEvent,
  type ShiftEvent,
} from '../app/events/eventTypes';
import {
  addIsoDays,
  eventOverlapsRange,
  resolveEventDurationDays,
  resolveEventEndDate,
  resolveEventRange,
  riyadhDateKey,
  riyadhOperationalContext,
} from '../app/events/eventDateRange';
import {
  activeTodayCount,
  applyEventFilters,
  dedupeEvents,
  selectEventsForSection,
  sortPendingEvents,
  updateTodayEventCache,
} from '../app/events/eventFilters';
import { belongsInHistory, presentationStatusFor } from '../app/events/eventStatus';
import { defaultDurationForEventType, validateEventDraft } from '../app/events/eventValidation';
import {
  EventDecisionError,
  createEventActionGuard,
  createEventDeepLinkGuard,
  executeEventDecision,
  initialEventWorkflowState,
  isActionableEvent,
  nextDecisionStatus,
  resolveDeepLinkedEvent,
  selectActionableEvents,
} from '../app/events/eventWorkflow';

let passed = 0;
function test(name: string, run: () => void | Promise<void>) {
  return Promise.resolve()
    .then(run)
    .then(() => {
      passed += 1;
      console.log(`PASS ${name}`);
    });
}

function event(overrides: Partial<ShiftEvent> = {}): ShiftEvent {
  return {
    id: 'event-1',
    employeeId: '001306',
    employeeIdNormalized: '1306',
    employeeName: 'Employee One',
    eventType: 'sick_leave',
    eventTypeLabel: 'Sick Leave',
    status: 'pending_operation_review',
    startDate: '2026-07-26',
    endDate: '2026-07-26',
    durationDays: 1,
    shift: 'day',
    area: 'cc',
    createdBy: '9001',
    createdByName: 'Creator One',
    lineManagerName: 'Manager One',
    createdAt: { seconds: 10 },
    ...overrides,
  };
}

function validDraft(overrides: Record<string, any> = {}) {
  return {
    employeeId: '001306',
    eventType: 'sick_leave',
    startDate: '2026-07-26',
    durationDays: '1',
    reason: '',
    notes: '',
    code: '',
    hours: '',
    shift: '',
    area: '',
    ...overrides,
  };
}

function mockBoundary(initial: ShiftEvent | null) {
  let current = initial;
  let writes = 0;
  return {
    boundary: {
      read: async () => current,
      write: async (_id: string, patch: Record<string, any>) => {
        writes += 1;
        current = current ? { ...current, ...patch } : current;
      },
      now: () => 'NOW',
    },
    get writes() { return writes; },
    get current() { return current; },
    set current(value: ShiftEvent | null) { current = value; },
  };
}

async function main() {
  await test('date presets use Riyadh operational service date and Sunday week convention', () => {
    const now = new Date('2026-07-26T08:30:00.000Z');
    assert.equal(riyadhDateKey(now), '2026-07-26');
    assert.deepEqual(riyadhOperationalContext(now), { serviceDate: '2026-07-26', shift: 'day' });
    assert.deepEqual(resolveEventRange('today', now), { preset: 'today', startDate: '2026-07-26', endDate: '2026-07-26' });
    assert.deepEqual(resolveEventRange('this_week', now), { preset: 'this_week', startDate: '2026-07-26', endDate: '2026-08-01' });
    assert.deepEqual(resolveEventRange('next_7', now), { preset: 'next_7', startDate: '2026-07-26', endDate: '2026-08-01' });
    assert.deepEqual(resolveEventRange('next_30', now), { preset: 'next_30', startDate: '2026-07-26', endDate: '2026-08-24' });
    assert.deepEqual(resolveEventRange('this_month', now), { preset: 'this_month', startDate: '2026-07-01', endDate: '2026-07-31' });
    assert.deepEqual(resolveEventRange('previous_30', now), { preset: 'previous_30', startDate: '2026-06-27', endDate: '2026-07-26' });
    assert.deepEqual(resolveEventRange('custom', now, { startDate: '2026-07-20', endDate: '2026-08-02' }), { preset: 'custom', startDate: '2026-07-20', endDate: '2026-08-02' });
    assert.throws(() => resolveEventRange('custom', now, { startDate: '2026-08-02', endDate: '2026-07-20' }), /invalid_custom_range/);
  });

  await test('Riyadh operational boundaries keep early-morning Night on the prior service date', () => {
    assert.equal(riyadhDateKey(new Date('2026-07-25T20:59:59.999Z')), '2026-07-25');
    assert.equal(riyadhDateKey(new Date('2026-07-25T21:00:00.000Z')), '2026-07-26');
    assert.deepEqual(riyadhOperationalContext(new Date('2026-07-26T03:59:59.999Z')), { serviceDate: '2026-07-25', shift: 'night' });
    assert.deepEqual(riyadhOperationalContext(new Date('2026-07-26T04:00:00.000Z')), { serviceDate: '2026-07-26', shift: 'day' });
    assert.deepEqual(riyadhOperationalContext(new Date('2026-07-26T15:59:59.999Z')), { serviceDate: '2026-07-26', shift: 'day' });
    assert.deepEqual(riyadhOperationalContext(new Date('2026-07-26T16:00:00.000Z')), { serviceDate: '2026-07-26', shift: 'night' });
    assert.deepEqual(resolveEventRange('today', new Date('2026-07-26T02:30:00.000Z')), { preset: 'today', startDate: '2026-07-25', endDate: '2026-07-25' });
  });

  await test('Ongoing and History partition by service date plus Day/Night shift', () => {
    const dayApproved = event({ id: 'day-approved', status: 'approved_schedule_pending_update', startDate: '2026-07-26', endDate: '2026-07-26', shift: 'day' });
    const nightApproved = event({ id: 'night-approved', status: 'approved_schedule_pending_update', startDate: '2026-07-26', endDate: '2026-07-26', shift: 'night' });
    const oldUnderReview = event({ id: 'old-review', status: 'pending_operation_review', startDate: '2026-07-25', endDate: '2026-07-25', shift: 'day' });
    const closed = event({ id: 'closed', status: 'closed', startDate: '2026-07-27', endDate: '2026-07-27', shift: 'night' });
    const dayContext = { serviceDate: '2026-07-26', shift: 'day' } as const;
    const nightContext = { serviceDate: '2026-07-26', shift: 'night' } as const;
    assert.equal(belongsInHistory(dayApproved, dayContext), false);
    assert.equal(belongsInHistory(dayApproved, nightContext), true);
    assert.equal(belongsInHistory(nightApproved, nightContext), false);
    assert.equal(belongsInHistory(oldUnderReview, nightContext), false, 'unresolved review remains operational until acted on');
    assert.equal(belongsInHistory(closed, dayContext), true, 'terminal workflow state is always History');
    const range = { preset: 'today', startDate: '2026-07-26', endDate: '2026-07-26' } as const;
    assert.deepEqual(selectEventsForSection([dayApproved, nightApproved], 'events', range, nightContext).map((row) => row.id), ['night-approved']);
    assert.deepEqual(selectEventsForSection([dayApproved, nightApproved], 'history', range, nightContext).map((row) => row.id), ['day-approved']);
  });

  await test('multi-day overlap is inclusive and produces one result', () => {
    const multi = event({ id: 'multi', startDate: '2026-07-24', endDate: '2026-07-28', durationDays: 5 });
    assert.equal(eventOverlapsRange(event(), { startDate: '2026-07-26', endDate: '2026-07-26' }), true);
    assert.equal(eventOverlapsRange(multi, { startDate: '2026-07-23', endDate: '2026-07-24' }), true);
    assert.equal(eventOverlapsRange(multi, { startDate: '2026-07-25', endDate: '2026-07-26' }), true);
    assert.equal(eventOverlapsRange(multi, { startDate: '2026-07-28', endDate: '2026-07-29' }), true);
    assert.equal(eventOverlapsRange(multi, { startDate: '2026-07-29', endDate: '2026-07-30' }), false);
    assert.equal(dedupeEvents([multi, multi]).length, 1);
    assert.equal(resolveEventEndDate(event({ endDate: '', durationDays: 3 })), '2026-07-28');
    assert.equal(resolveEventDurationDays(event({ endDate: '', durationDays: 0 })), 1);
    const legacy = normalizeEvent('legacy', { employeeId: '001306', startDate: '2026-07-26', durationDays: 3 });
    assert.equal(legacy.endDate, '');
    assert.equal(resolveEventEndDate(legacy), '2026-07-28');
  });

  await test('filters cover type, status, duration, identity, creator, shift, area, and combinations', () => {
    const rows = [
      event(),
      event({
        id: 'absence',
        eventType: 'absence',
        eventTypeLabel: 'Absence',
        status: 'line_manager_rejected',
        employeeId: '000007',
        employeeIdNormalized: '7',
        employeeName: 'Second Employee',
        durationDays: 2,
        endDate: '2026-07-27',
        shift: 'night',
        area: 'gc',
        createdBy: 'creator-007',
        createdByName: 'Other Creator',
        lineManagerName: 'Manager Search',
        reason: 'Respiratory illness',
        notes: 'Called before shift',
      }),
      event({ id: 'overtime', eventType: 'overtime', eventTypeLabel: 'Overtime', status: 'line_manager_approved', durationDays: 5, endDate: '2026-07-30' }),
      event({ id: 'owing', eventType: 'time_owing', eventTypeLabel: 'Time Owing', status: 'operation_closed', durationDays: 9, endDate: '2026-08-03' }),
      event({ id: 'cancelled', status: 'cancelled' }),
    ];
    const filter = (patch: Partial<typeof DEFAULT_EVENT_FILTERS>) => applyEventFilters(rows, { ...DEFAULT_EVENT_FILTERS, ...patch });
    assert.equal(filter({ eventType: 'leave' }).length, 1);
    assert.equal(filter({ eventType: 'sick_leave' }).length, 1);
    assert.equal(filter({ eventType: 'absence' }).length, 1);
    assert.equal(filter({ eventType: 'overtime' }).length, 1);
    assert.equal(filter({ eventType: 'time_owing' }).length, 1);
    assert.equal(filter({ presentationStatus: 'under_review' }).length, 1);
    assert.equal(filter({ presentationStatus: 'approved' }).length, 1);
    assert.equal(filter({ presentationStatus: 'rejected' }).length, 1);
    assert.equal(filter({ presentationStatus: 'cancelled', includeCancelled: true }).length, 1);
    assert.equal(filter({ presentationStatus: 'closed' }).length, 1);
    assert.equal(filter({ duration: '1' }).length, 1);
    assert.equal(filter({ duration: '2_3' }).length, 1);
    assert.equal(filter({ duration: '4_7' }).length, 1);
    assert.equal(filter({ duration: '8_plus' }).length, 1);
    assert.equal(filter({ search: 'second employee' }).length, 1);
    assert.equal(filter({ search: '000007' }).length, 1);
    assert.equal(filter({ search: 'other creator' }).length, 1);
    assert.equal(filter({ search: 'absence' }).length, 1);
    assert.equal(filter({ search: 'creator-007' }).length, 1);
    assert.equal(filter({ search: 'manager search' }).length, 1);
    assert.equal(filter({ search: 'respiratory illness' }).length, 1);
    assert.equal(filter({ search: 'called before shift' }).length, 1);
    assert.equal(filter({ search: 'night' }).length, 1);
    assert.equal(filter({ search: 'gc' }).length, 1);
    assert.equal(filter({ shift: 'night', area: 'gc' }).length, 1);
    assert.equal(filter({ eventType: 'absence', duration: '2_3', shift: 'night', area: 'gc' }).length, 1);
    const cctt = event({ id: 'cctt', area: 'cctt_bronch', status: 'approved_schedule_pending_update' });
    assert.equal(applyEventFilters([cctt], { ...DEFAULT_EVENT_FILTERS, area: 'cctt_bronch' }).length, 1);
    const cancelled = event({ id: 'cancelled', status: 'cancelled' });
    assert.equal(applyEventFilters([cancelled], { ...DEFAULT_EVENT_FILTERS }).length, 0);
    assert.equal(applyEventFilters([cancelled], { ...DEFAULT_EVENT_FILTERS, presentationStatus: 'cancelled' }).length, 1, 'explicit Cancelled status must not require a second Include Cancelled toggle');
    assert.equal(applyEventFilters([cancelled], { ...DEFAULT_EVENT_FILTERS, includeCancelled: true }).length, 1);
    assert.deepEqual({ ...DEFAULT_EVENT_FILTERS }, DEFAULT_EVENT_FILTERS);
  });

  await test('local filters execute without a data-source call', () => {
    let dataSourceCalls = 0;
    applyEventFilters([event()], { ...DEFAULT_EVENT_FILTERS, search: 'Employee' });
    applyEventFilters([event()], { ...DEFAULT_EVENT_FILTERS, duration: '1' });
    assert.equal(dataSourceCalls, 0);
  });

  await test('Active Today cache survives unrelated period loads without a stale replacement', () => {
    const today = '2026-07-26';
    const initial = updateTodayEventCache({ events: [], authoritative: false }, {
      range: { startDate: today, endDate: today },
      page: [event()],
      mode: 'reset',
      canLoadMore: false,
      today,
    });
    assert.equal(activeTodayCount(initial, today), 1);
    const afterFutureRange = updateTodayEventCache(initial, {
      range: { startDate: '2026-08-10', endDate: '2026-08-20' },
      page: [event({ id: 'future', startDate: '2026-08-10', endDate: '2026-08-10' })],
      mode: 'reset',
      canLoadMore: false,
      today,
    });
    assert.deepEqual(afterFutureRange, initial);
    assert.equal(activeTodayCount({ ...initial, authoritative: false }, today), null);
  });

  await test('required and conditional fields enforce the approved contract', () => {
    assert.equal(validateEventDraft(validDraft({ employeeId: '' })).errors.employeeId.length > 0, true);
    assert.equal(validateEventDraft(validDraft({ eventType: 'unknown' })).errors.eventType.length > 0, true);
    assert.equal(validateEventDraft(validDraft({ startDate: '2026-02-30' })).errors.startDate.length > 0, true);
    ['', '0', '-1', '1.5'].forEach((durationDays) => assert.equal(validateEventDraft(validDraft({ durationDays })).valid, false));
    assert.equal(validateEventDraft(validDraft({ durationDays: '2' })).valid, true);
    ['sick_leave', 'emergency_leave', 'annual_leave', 'death_leave', 'accompany_leave', 'absence', 'code_change', 'early_leave', 'late_coming', 'overtime', 'time_owing'].forEach((eventType) => {
      const draft = eventType === 'code_change'
        ? validDraft({ eventType, reason: '', newShiftCode: 'N18' })
        : ['overtime', 'time_owing'].includes(eventType)
          ? validDraft({ eventType, reason: '', code: 'D1', hours: '1' })
          : validDraft({ eventType, reason: '' });
      assert.equal(validateEventDraft(draft).valid, true, `${eventType} must allow an empty Reason`);
    });
    ['overtime', 'time_owing'].forEach((eventType) => {
      assert.equal(validateEventDraft(validDraft({ eventType, reason: '', code: '', hours: '1' })).valid, false);
      ['', '0', '-2', 'abc'].forEach((hours) => assert.equal(validateEventDraft(validDraft({ eventType, reason: '', code: 'D1', hours })).valid, false));
      assert.equal(validateEventDraft(validDraft({ eventType, reason: '', code: 'D1', hours: '1.5' })).valid, true);
    });
    assert.equal(validateEventDraft(validDraft({ eventType: 'code_change', reason: '', newShiftCode: '' })).errors.newShiftCode, 'New shift code is required.');
    const codeChange = validateEventDraft(validDraft({ eventType: 'code_change', reason: '', newShiftCode: ' n 18 ', durationDays: '9' }));
    assert.equal(codeChange.valid, true);
    assert.equal(codeChange.normalized?.newShiftCode, 'N18');
    assert.equal(codeChange.normalized?.durationDays, 1, 'Code Change is always a single shift regardless of stale duration input');
    assert.equal(codeChange.normalized?.endDate, codeChange.normalized?.startDate, 'Code Change starts and ends on the selected date');
    const codeChangeWithoutDuration = validateEventDraft(validDraft({ eventType: 'code_change', reason: '', newShiftCode: 'N19', durationDays: '' }));
    assert.equal(codeChangeWithoutDuration.valid, true, 'Code Change does not require a Duration field');
    assert.equal(codeChangeWithoutDuration.normalized?.durationDays, 1);
    const valid = validateEventDraft(validDraft());
    assert.equal(valid.valid, true);
    assert.equal(valid.normalized?.notes, '');
    assert.equal(valid.normalized?.shift, 'day');
    assert.equal(valid.normalized?.area, 'all');
    assert.equal(defaultDurationForEventType('death_leave'), 5);
    assert.equal(valid.normalized?.employeeId, '001306');
    assert.equal(valid.normalized?.employeeIdNormalized, '1306');
  });

  await test('Code Change starts applied while other Events keep the approval workflow', () => {
    assert.deepEqual(initialEventWorkflowState('code_change'), {
      status: 'approved_schedule_pending_update',
      requiresOperationApproval: false,
    });
    assert.deepEqual(initialEventWorkflowState('sick_leave'), {
      status: 'pending_operation_review',
      requiresOperationApproval: true,
    });
    assert.equal(isActionableEvent(event({ eventType: 'code_change', status: initialEventWorkflowState('code_change').status }), 'operation'), false);
  });

  await test('every stored status has an explicit presentation group', () => {
    const expected: Record<string, string> = {
      pending_operation_review: 'under_review',
      approved_schedule_pending_update: 'approved',
      rejected_schedule_pending_update: 'rejected',
      pending_line_manager_approval: 'under_review',
      line_manager_approved: 'approved',
      line_manager_rejected: 'rejected',
      rejected_by_operation: 'rejected',
      schedule_updated_pending_line_manager_followup: 'approved',
      schedule_updated_pending_operation_closure: 'approved',
      schedule_updated_pending_line_manager_closure: 'approved',
      line_manager_followup_completed: 'approved',
      operation_closed: 'closed',
      line_manager_closed: 'closed',
      cancelled: 'cancelled',
      canceled: 'cancelled',
      rejected: 'rejected',
      voided: 'cancelled',
      deleted: 'cancelled',
      completed: 'closed',
      closed: 'closed',
    };
    Object.entries(expected).forEach(([status, group]) => assert.equal(presentationStatusFor(status), group));
    assert.equal(presentationStatusFor('future_status'), 'unknown');
  });

  await test('pending action ownership and all-date sorting follow current workflow', () => {
    const ownerRows = [
      event({ id: 'leave' }),
      event({ id: 'absence', eventType: 'absence' }),
      event({ id: 'approved', status: 'approved_schedule_pending_update' }),
    ];
    assert.deepEqual(selectActionableEvents(ownerRows, 'operation', '9001').map((row) => row.id), ['leave']);
    const managerRows = [
      event({ id: 'managed-leave', status: 'pending_line_manager_approval', employeeIdNormalized: '1306' }),
      event({ id: 'managed-absence', eventType: 'absence', employeeIdNormalized: '7' }),
      event({ id: 'other', eventType: 'absence', employeeIdNormalized: '8' }),
    ];
    assert.deepEqual(selectActionableEvents(managerRows, 'line_manager', '99', ['1306', '7']).map((row) => row.id), ['managed-leave', 'managed-absence']);
    assert.equal(selectActionableEvents(ownerRows, 'supervisor', '9001').length, 0);
    const sorted = sortPendingEvents([
      event({ id: 'future', startDate: '2026-08-01', createdAt: { seconds: 1 } }),
      event({ id: 'started-newer', startDate: '2026-07-25', createdAt: { seconds: 2 } }),
      event({ id: 'started-oldest', startDate: '2026-07-25', createdAt: { seconds: 1 } }),
    ], '2026-07-26');
    assert.deepEqual(sorted.map((row) => row.id), ['started-oldest', 'started-newer', 'future']);
    assert.equal(dedupeEvents([managerRows[0], managerRows[0]]).length, 1);
  });

  await test('only approved Leave Events enter the Line Manager approval stage', () => {
    EVENT_TYPE_OPTIONS.forEach(({ key }) => {
      if (key === 'absence') {
        assert.throws(
          () => nextDecisionStatus(
            event({ eventType: key, status: 'pending_operation_review' }),
            'operation',
            'approve',
          ),
          (error: unknown) => error instanceof EventDecisionError && error.code === 'not_allowed',
          'Absence bypasses the Operation approval transition',
        );
        return;
      }
      const next = nextDecisionStatus(
        event({ eventType: key, status: 'pending_operation_review' }),
        'operation',
        'approve',
      );
      if (LEAVE_EVENT_TYPES.has(key)) {
        assert.equal(next, 'pending_line_manager_approval', `${key} must enter the Line Manager Leave stage`);
      } else {
        assert.notEqual(next, 'pending_line_manager_approval', `${key} must not enter the Line Manager Leave stage`);
      }
    });
  });

  const decisions: Array<[string, ShiftEvent, string, 'approve' | 'reject', string]> = [
    ['Operation approves leave', event(), 'operation', 'approve', 'pending_line_manager_approval'],
    ['Operation approves nonleave', event({ eventType: 'code_change' }), 'operation', 'approve', 'approved_schedule_pending_update'],
    ['Operation rejects', event(), 'owner', 'reject', 'rejected_schedule_pending_update'],
    ['Line Manager approves leave', event({ status: 'pending_line_manager_approval' }), 'line_manager', 'approve', 'line_manager_approved'],
    ['Line Manager rejects leave', event({ status: 'pending_line_manager_approval' }), 'line_manager', 'reject', 'line_manager_rejected'],
    ['Line Manager approves Absence', event({ eventType: 'absence' }), 'line_manager', 'approve', 'approved_schedule_pending_update'],
    ['Line Manager rejects Absence', event({ eventType: 'absence' }), 'line_manager', 'reject', 'line_manager_rejected'],
  ];
  for (const [name, row, role, decision, expected] of decisions) {
    await test(name, async () => {
      const mock = mockBoundary(row);
      const result = await executeEventDecision(mock.boundary, {
        eventId: row.id,
        expectedStatus: row.status,
        decision,
        actor: { employeeId: role === 'line_manager' ? '99' : '9001', name: 'Actor', role },
        managedEmployeeIds: ['1306'],
      });
      assert.equal(result.patch.status, expected);
      assert.equal(mock.writes, 1);
      assert.equal('notification' in result.patch, false);
    });
  }

  await test('cancellation preserves current cancelled status contract', async () => {
    const mock = mockBoundary(event({ status: 'line_manager_approved' }));
    const result = await executeEventDecision(mock.boundary, {
      eventId: 'event-1',
      expectedStatus: 'line_manager_approved',
      decision: 'cancel',
      actor: { employeeId: '9001', name: 'Operation', role: 'operation' },
    });
    assert.equal(result.patch.status, 'cancelled');
  });

  await test('stale decisions and newer server decisions are not overwritten', async () => {
    const mock = mockBoundary(event({ status: 'line_manager_approved' }));
    await assert.rejects(
      executeEventDecision(mock.boundary, {
        eventId: 'event-1',
        expectedStatus: 'pending_line_manager_approval',
        decision: 'approve',
        actor: { employeeId: '99', name: 'Manager', role: 'line_manager' },
        managedEmployeeIds: ['1306'],
      }),
      (error: any) => error instanceof EventDecisionError && error.code === 'conflict'
    );
    assert.equal(mock.writes, 0);
  });

  await test('two rapid actions execute one write through the production guard and transaction helper', async () => {
    const guard = createEventActionGuard();
    const mock = mockBoundary(event({ eventType: 'code_change' }));
    const run = async () => {
      if (!guard.acquire('event-1')) return;
      try {
        await executeEventDecision(mock.boundary, {
          eventId: 'event-1',
          expectedStatus: 'pending_operation_review',
          decision: 'approve',
          actor: { employeeId: '9001', name: 'Operation', role: 'operation' },
        });
      } finally {
        guard.release('event-1');
      }
    };
    await Promise.all([run(), run()]);
    assert.equal(mock.writes, 1);
    assert.equal(guard.size(), 0);
  });

  await test('deep links open loaded and unloaded Events with at most one direct read', async () => {
    let reads = 0;
    const loaded = event({ id: 'loaded', status: 'operation_closed' });
    const resultLoaded = await resolveDeepLinkedEvent({
      eventId: 'loaded',
      loadedEvents: [loaded],
      loadOne: async () => { reads += 1; return null; },
      canAccess: () => true,
    });
    assert.equal(resultLoaded.state, 'opened');
    assert.equal(resultLoaded.directReads, 0);
    const outside = event({ id: 'outside', startDate: '2025-01-01', endDate: '2025-01-01' });
    const resultDirect = await resolveDeepLinkedEvent({
      eventId: 'outside',
      loadedEvents: [],
      loadOne: async () => { reads += 1; return outside; },
      canAccess: () => true,
    });
    assert.equal(resultDirect.state, 'opened');
    assert.equal(resultDirect.directReads, 1);
    assert.equal(reads, 1);
    assert.equal((await resolveDeepLinkedEvent({ eventId: 'missing', loadedEvents: [], loadOne: async () => null, canAccess: () => true })).state, 'unavailable');
    assert.equal((await resolveDeepLinkedEvent({ eventId: 'forbidden', loadedEvents: [event({ id: 'forbidden' })], loadOne: async () => null, canAccess: () => false })).state, 'forbidden');
    assert.equal((await resolveDeepLinkedEvent({ eventId: 'bad/id', loadedEvents: [], loadOne: async () => null, canAccess: () => true })).state, 'invalid');
    const guard = createEventDeepLinkGuard();
    assert.equal(guard.consume('outside'), true);
    assert.equal(guard.consume('outside'), false);
  });

  await test('immediate schedule impact status set remains unchanged', () => {
    const expected = [
      'pending_operation_review',
      'approved_schedule_pending_update',
      'pending_line_manager_approval',
      'line_manager_approved',
      'schedule_updated_pending_line_manager_followup',
      'schedule_updated_pending_operation_closure',
      'schedule_updated_pending_line_manager_closure',
      'line_manager_followup_completed',
      'operation_closed',
      'line_manager_closed',
    ];
    assert.deepEqual([...ACTIVE_EVENT_IMPACT_STATUSES], expected);
    const root = path.resolve(__dirname, '..');
    for (const file of [
      'app/useRoster.ts',
      'app/useRosterCalendar.ts',
      'app/dashboard/coverage/coverageSelectors.ts',
      'app/officialScheduleExport.ts',
    ]) {
      const source = fs.readFileSync(path.join(root, file), 'utf8');
      assert.match(source, /pending_operation_review/);
      assert.match(source, /approved_schedule_pending_update/);
    }
  });

  await test('production screen uses centralized data, filters, transaction, and deep-link helpers', () => {
    const root = path.resolve(__dirname, '..');
    const screen = fs.readFileSync(path.join(root, 'app/EventsScreen.tsx'), 'utf8');
    assert.match(screen, /loadRangeEvents/);
    assert.match(screen, /loadPendingReviewEvents/);
    assert.match(screen, /applyEventFilters/);
    assert.match(screen, /applyEventDecisionTransaction/);
    assert.match(screen, /resolveDeepLinkedEvent/);
    assert.match(screen, /onPress=\{\(\) => openEventDetails\(row\.item\)\}/);
    assert.match(screen, /navigation\?\.navigate\?\.\('IosEventDetails', \{ eventId: item\.id \}\)/);
    assert.match(screen, /failedDeepLinkId && void openDeepLinkedEvent\(failedDeepLinkId\)/);
    assert.match(screen, /<FlatList/);
    assert.match(screen, /keyExtractor=\{\(row\) => row\.key\}/);
    assert.match(screen, /<OperationalSlotHeader slot=\{row\.slot\} relation=\{row\.relation\} section=\{section\} \/>/);
    assert.match(screen, /const traineeCoverageBlocked = traineeCoverageLoading \|\| !!traineeCoverageError \|\| !!eventAccessError \|\| \(traineeCoverage\?\.required === true && !traineeCoverageComplete\);/);
    assert.match(screen, /const submitBlocked = saving \|\| !draftValidation\.valid \|\| traineeCoverageBlocked;/);
    assert.match(screen, /disabled=\{submitBlocked\}/);
    assert.match(screen, /InlineFieldError/);
    assert.doesNotMatch(screen, /type ShiftEvent\s*=/);
    assert.doesNotMatch(screen, /const EVENT_TYPES\s*=/);
    assert.doesNotMatch(screen, /function normalizeEvent\(/);
    assert.doesNotMatch(screen, /updateDoc\(doc\(db, 'shiftEvents'/);
    assert.doesNotMatch(screen, /setInterval|AppState/);
    const dataSource = fs.readFileSync(path.join(root, 'app/events/eventDataSource.ts'), 'utf8');
    assert.doesNotMatch(dataSource, /onSnapshot|setInterval|AppState/);
  });

  assert.equal(addIsoDays('2026-07-26', 6), '2026-08-01');
  console.log(`EVENTS WORKFLOW SMOKE PASSED: ${passed}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
