import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  resolveEventRange,
  riyadhOperationalContext,
  millisecondsUntilNextOperationalBoundary,
} from '../app/events/eventDateRange';
import {
  applyEventFilters,
  eventOperationalSlotForSection,
  selectEventsForSection,
  sortHistoryEvents,
  sortOperationalEvents,
  sortPendingEvents,
} from '../app/events/eventFilters';
import { DEFAULT_EVENT_FILTERS, EVENT_FILTER_AREA_OPTIONS, type ShiftEvent } from '../app/events/eventTypes';

let assertions = 0;
const equal = (actual: unknown, expected: unknown, message: string) => {
  assertions += 1;
  assert.deepEqual(actual, expected, message);
};
const ok = (value: unknown, message: string) => {
  assertions += 1;
  assert.ok(value, message);
};

function event(overrides: Partial<ShiftEvent> = {}): ShiftEvent {
  return {
    id: 'event-1', employeeId: '100', employeeIdNormalized: '100', employeeName: 'Employee',
    eventType: 'sick_leave', eventTypeLabel: 'Sick Leave', status: 'approved_schedule_pending_update',
    startDate: '2026-08-08', endDate: '2026-08-08', durationDays: 1, shift: 'day', area: 'cc',
    ...overrides,
  } as ShiftEvent;
}

const beforeDay = new Date('2026-08-08T03:59:59.000Z'); // 06:59:59 Riyadh
const dayStart = new Date('2026-08-08T04:00:00.000Z');   // 07:00 Riyadh
const beforeNight = new Date('2026-08-08T15:59:59.000Z'); // 18:59:59 Riyadh
const nightStart = new Date('2026-08-08T16:00:00.000Z');   // 19:00 Riyadh

equal(riyadhOperationalContext(beforeDay), { serviceDate: '2026-08-07', shift: 'night' }, '06:59 remains prior service-date Night');
equal(riyadhOperationalContext(dayStart), { serviceDate: '2026-08-08', shift: 'day' }, '07:00 starts current-date Day');
equal(riyadhOperationalContext(beforeNight), { serviceDate: '2026-08-08', shift: 'day' }, '18:59 remains Day');
equal(riyadhOperationalContext(nightStart), { serviceDate: '2026-08-08', shift: 'night' }, '19:00 starts same service-date Night');
equal(resolveEventRange('today', beforeDay), { preset: 'today', startDate: '2026-08-07', endDate: '2026-08-07' }, 'Today uses operational service date before 07:00');
ok(millisecondsUntilNextOperationalBoundary(dayStart) > 0, 'boundary scheduler returns a positive one-shot delay');
ok(millisecondsUntilNextOperationalBoundary(dayStart) <= 12 * 60 * 60 * 1000 + 1000, 'Day boundary schedules only until Night start');

const range = { preset: 'today', startDate: '2026-08-08', endDate: '2026-08-08' } as const;
const day = event({ id: 'day', shift: 'day' });
const night = event({ id: 'night', shift: 'night' });
equal(selectEventsForSection([day, night], 'events', range, { serviceDate: '2026-08-08', shift: 'day' }).map((row) => row.id), ['day', 'night'], 'Day service slot keeps current Day and upcoming Night in Ongoing');
equal(selectEventsForSection([day, night], 'events', range, { serviceDate: '2026-08-08', shift: 'night' }).map((row) => row.id), ['night'], 'Night service slot moves completed Day to History');
equal(selectEventsForSection([day, night], 'history', range, { serviceDate: '2026-08-08', shift: 'night' }).map((row) => row.id), ['day'], 'History receives the completed Day shift at 19:00');

const oldReview = event({ id: 'old-review', status: 'pending_operation_review', startDate: '2026-08-07', endDate: '2026-08-07', shift: 'day' });
equal(selectEventsForSection([oldReview], 'events', range, { serviceDate: '2026-08-08', shift: 'night' }).length, 0, 'range still controls Ongoing rows even when an old review remains operational');
const allDatePending = sortPendingEvents([oldReview, night], { serviceDate: '2026-08-08', shift: 'night' });
equal(allDatePending.map((row) => row.id), ['night', 'old-review'], 'My Actions remains all-date but starts with the current operational slot before earlier unresolved work');


const pendingUpcoming = event({ id: 'pending-upcoming', status: 'pending_operation_review', startDate: '2026-08-09', endDate: '2026-08-09', shift: 'day' });
const pendingCurrent = event({ id: 'pending-current', status: 'pending_operation_review', startDate: '2026-08-08', endDate: '2026-08-08', shift: 'night' });
const pendingTimeline = sortPendingEvents([pendingUpcoming, oldReview, pendingCurrent], { serviceDate: '2026-08-08', shift: 'night' });
equal(pendingTimeline.map((row) => row.id), ['pending-current', 'old-review', 'pending-upcoming'], 'My Actions sorts CURRENT -> earlier UNRESOLVED -> UPCOMING by operational slot');

const nightContext = { serviceDate: '2026-08-08', shift: 'night' } as const;
const nextDay = event({ id: 'next-day', startDate: '2026-08-09', endDate: '2026-08-09', shift: 'day' });
const nextNight = event({ id: 'next-night', startDate: '2026-08-09', endDate: '2026-08-09', shift: 'night' });
const laterDay = event({ id: 'later-day', startDate: '2026-08-10', endDate: '2026-08-10', shift: 'day' });
const nightTimeline = sortOperationalEvents([laterDay, nextNight, nextDay, night], { preset: 'next_30', startDate: '2026-08-08', endDate: '2026-09-06' }, nightContext);
equal(nightTimeline.map((row) => row.id), ['night', 'next-day', 'next-night', 'later-day'], 'Night current slot sorts Night -> next Day -> next Night -> following Day');

const dayTimeline = sortOperationalEvents([nextDay, night, day], { preset: 'next_7', startDate: '2026-08-08', endDate: '2026-08-14' }, { serviceDate: '2026-08-08', shift: 'day' });
equal(dayTimeline.map((row) => row.id), ['day', 'night', 'next-day'], 'Day current slot sorts Day -> same-date Night -> next Day');

const multiDay = event({ id: 'multi-day', startDate: '2026-08-07', endDate: '2026-08-10', durationDays: 4, shift: 'day' });
equal(eventOperationalSlotForSection(multiDay, 'events', nightContext), { serviceDate: '2026-08-09', shift: 'day' }, 'multi-day Ongoing groups under the next applicable operational slot, not its old start date');

const multiNight = event({ id: 'multi-night', startDate: '2026-08-07', endDate: '2026-08-10', durationDays: 4, shift: 'night' });
equal(eventOperationalSlotForSection(multiNight, 'events', { serviceDate: '2026-08-08', shift: 'day' }), { serviceDate: '2026-08-08', shift: 'night' }, 'multi-day Night event groups under same-service-date Night while Day is current');

const overdueReview = event({ id: 'overdue-review', status: 'pending_operation_review', startDate: '2026-08-08', endDate: '2026-08-08', shift: 'day' });
const withOverdue = sortOperationalEvents([nextDay, overdueReview, night], { preset: 'next_7', startDate: '2026-08-08', endDate: '2026-08-14' }, nightContext);
equal(withOverdue.map((row) => row.id), ['night', 'overdue-review', 'next-day'], 'current slot remains first while unresolved earlier work stays visible before upcoming work');

const historyRows = [
  event({ id: 'hist-day-7', startDate: '2026-08-07', endDate: '2026-08-07', shift: 'day', status: 'closed', updatedAt: { seconds: 999999 } as any }),
  event({ id: 'hist-night-7', startDate: '2026-08-07', endDate: '2026-08-07', shift: 'night', status: 'closed', updatedAt: { seconds: 1 } as any }),
  event({ id: 'hist-day-8', startDate: '2026-08-08', endDate: '2026-08-08', shift: 'day', status: 'closed', updatedAt: { seconds: 2 } as any }),
];
equal(sortHistoryEvents(historyRows, nightContext).map((row) => row.id), ['hist-day-8', 'hist-night-7', 'hist-day-7'], 'History sorts by latest operational slot before update timestamp');

const cancelled = event({ id: 'cancelled', status: 'cancelled' });
equal(applyEventFilters([cancelled], { ...DEFAULT_EVENT_FILTERS }).length, 0, 'Cancelled is hidden by default');
equal(applyEventFilters([cancelled], { ...DEFAULT_EVENT_FILTERS, presentationStatus: 'cancelled' }).length, 1, 'explicit Cancelled status shows cancelled Events without a second toggle');
equal(applyEventFilters([cancelled], { ...DEFAULT_EVENT_FILTERS, includeCancelled: true }).length, 1, 'Include Cancelled adds cancelled Events to broad result sets');

ok(EVENT_FILTER_AREA_OPTIONS.some((item) => item.key === 'cctt_bronch'), 'Area filter exposes CCTT + Bronch');
equal(applyEventFilters([event({ area: 'cctt_bronch' })], { ...DEFAULT_EVENT_FILTERS, area: 'cctt_bronch' }).length, 1, 'CCTT + Bronch filter matches D50/N50 Events');

const root = path.resolve(__dirname, '..');
const screen = fs.readFileSync(path.join(root, 'app/EventsScreen.tsx'), 'utf8');
ok(/section === 'pending' \? \([\s\S]*All actionable dates/.test(screen), 'My Actions replaces the period picker with an all-date scope strip');
ok(/selectEventsForSection\(rangeEvents[\s\S]*operationalContext/.test(screen), 'Ongoing and History use the operational partition helper');
ok(!/filters\.presentationStatus !== 'all'\) return true/.test(screen), 'Presentation status cannot bypass the Ongoing/History partition');
ok(!/setInterval|AppState/.test(screen), 'Operational boundary refresh adds no polling loop or AppState listener');
ok(/millisecondsUntilNextOperationalBoundary/.test(screen) && /setTimeout/.test(screen), 'Screen uses one-shot boundary scheduling instead of polling');
ok(/buildOperationalTimelineRows/.test(screen) && /OperationalSlotHeader/.test(screen), 'Ongoing, My Actions, and History render operational-slot timeline groups');
ok(!/section === 'pending'\) return rows\.map/.test(screen), 'My Actions is no longer excluded from operational timeline grouping');
ok(/section !== 'history' && relation === 'earlier'/.test(screen), 'My Actions and Ongoing label earlier actionable work as UNRESOLVED');
ok(/CURRENT/.test(screen) && /UNRESOLVED/.test(screen), 'timeline distinguishes current shift from earlier unresolved work');
ok(/ShiftIdentityChip/.test(screen) && /heroDutyRow/.test(screen), 'current Day/Night identity is visible in workspace chrome');
ok(/useRef<EventsOperationalContext>\(riyadhOperationalContext\(\)\)/.test(screen), 'New Event captures one canonical operational slot for its initial defaults');
ok(/useState\(parseIsoDate\(initialOperationalContextRef\.current\.serviceDate\)\)/.test(screen), 'New Event Start service date defaults to the current operational service date');
ok(/useState<ShiftKey>\(initialOperationalContextRef\.current\.shift\)/.test(screen), 'New Event Shift defaults to the current operational shift');
ok(/const initialContext = riyadhOperationalContext\(\);[\s\S]{0,260}setStartDate\(initialStart\);[\s\S]{0,180}setShift\(initialContext\.shift\)/.test(screen), 'New Event reset refreshes service date and shift from the live operational slot');
ok(/Start service date/.test(screen), 'New Event labels the date explicitly as a service date');

console.log(`Events operational filtering smoke passed: ${assertions} assertions`);
