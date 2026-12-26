import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  bookingSegmentPickerReducer,
  createBookingSegmentId,
  isBookingSegmentPickerActive,
  type BookingSegmentPickerTarget,
} from '../app/bookings/bookingSegmentPickerState';
import {
  buildCalendarMonth,
  calendarDateKey,
  calendarRangeDays,
  createDateRangeCalendarSelection,
  selectDateRangeCalendarDay,
} from '../app/dateRange/dateRangeCalendarCore';

const root = path.resolve(__dirname, '..');
const bookingsSource = fs.readFileSync(path.join(root, 'app', 'BookingsScreen.tsx'), 'utf8');
const calendarSource = fs.readFileSync(path.join(root, 'app', 'components', 'DutySyncDateRangeCalendar.tsx'), 'utf8');
const appAlertSource = fs.readFileSync(path.join(root, 'app', 'AppAlert.tsx'), 'utf8');
let assertions = 0;

function check(condition: unknown, message: string) {
  assert.ok(condition, message);
  assertions += 1;
}

function pickerCount(segmentIds: string[], target: BookingSegmentPickerTarget) {
  let count = target?.kind === 'deadline' ? 1 : 0;
  for (const segmentId of segmentIds) {
    if (isBookingSegmentPickerActive(target, segmentId, 'from')) count += 1;
    if (isBookingSegmentPickerActive(target, segmentId, 'to')) count += 1;
  }
  return count;
}

for (const segmentCount of [1, 2, 3, 6]) {
  const ids = Array.from({ length: segmentCount }, (_, index) => createBookingSegmentId(index + 1));
  let target: BookingSegmentPickerTarget = null;

  for (const segmentId of ids) {
    target = bookingSegmentPickerReducer(target, { type: 'open-segment', segmentId, field: 'from' });
    check(pickerCount(ids, target) === 1, `${segmentCount} segments keep one active From calendar target`);
    target = bookingSegmentPickerReducer(target, { type: 'open-segment', segmentId, field: 'to' });
    check(pickerCount(ids, target) === 1, `${segmentCount} segments keep one active To calendar target`);
  }

  target = bookingSegmentPickerReducer(target, { type: 'open-deadline' });
  check(pickerCount(ids, target) === 1, `${segmentCount} segments replace the range target with the deadline target`);
  target = bookingSegmentPickerReducer(target, { type: 'close' });
  check(pickerCount(ids, target) === 0, `${segmentCount} segments close the active calendar cleanly`);
}

const originalIds = [1, 2, 3, 4].map(createBookingSegmentId);
let target: BookingSegmentPickerTarget = bookingSegmentPickerReducer(null, {
  type: 'open-segment',
  segmentId: originalIds[1],
  field: 'to',
});
target = bookingSegmentPickerReducer(target, { type: 'remove-segment', segmentId: originalIds[1] });
check(target === null, 'removing the active segment closes its calendar target');
check(createBookingSegmentId(5) !== originalIds[1], 're-added segments receive a new stable identity');

const minimumDate = new Date(2026, 7, 10);
let selection = createDateRangeCalendarSelection(null, null, 'start');
selection = selectDateRangeCalendarDay(selection, new Date(2026, 7, 12), minimumDate);
check(calendarDateKey(selection.startDate!) === '2026-08-12', 'first range tap selects From');
check(selection.nextField === 'end', 'first range tap advances to To');
selection = selectDateRangeCalendarDay(selection, new Date(2026, 7, 16), minimumDate);
check(calendarDateKey(selection.endDate!) === '2026-08-16', 'second range tap selects To');
check(calendarRangeDays(selection.startDate, selection.endDate) === 5, 'range day count remains inclusive');

selection = selectDateRangeCalendarDay(selection, new Date(2026, 7, 9), minimumDate);
check(calendarDateKey(selection.startDate!) === '2026-08-12', 'minimum date blocks invalid earlier selection');

let endFirst = createDateRangeCalendarSelection(new Date(2026, 7, 20), new Date(2026, 7, 24), 'end');
endFirst = selectDateRangeCalendarDay(endFirst, new Date(2026, 7, 22));
check(calendarDateKey(endFirst.startDate!) === '2026-08-20', 'editing To preserves From');
check(calendarDateKey(endFirst.endDate!) === '2026-08-22', 'editing To replaces only the end date');

let restart = createDateRangeCalendarSelection(new Date(2026, 7, 20), new Date(2026, 7, 24), 'start');
restart = selectDateRangeCalendarDay(restart, new Date(2026, 7, 26));
check(calendarDateKey(restart.startDate!) === '2026-08-26', 'moving From beyond old To starts a fresh range');
check(restart.endDate === null, 'moving From beyond old To clears the invalid old end');

let sameDay = createDateRangeCalendarSelection(null, null, 'start');
sameDay = selectDateRangeCalendarDay(sameDay, new Date(2026, 7, 18));
sameDay = selectDateRangeCalendarDay(sameDay, new Date(2026, 7, 18));
check(calendarRangeDays(sameDay.startDate, sameDay.endDate) === 1, 'same-day vacation range is supported');

const leapMonth = buildCalendarMonth(new Date(2028, 1, 1));
check(leapMonth.length === 42, 'calendar always renders a stable six-week grid');
check(leapMonth.some((day) => day.key === '2028-02-29'), 'calendar includes leap day');

check(bookingsSource.includes("from './components/DutySyncDateRangeCalendar'"), 'Bookings uses the DutySync React Native calendar');
check(!bookingsSource.includes("from './components/SemanticDateTimePicker'"), 'Bookings no longer imports the native DateTimePicker wrapper');
check(!bookingsSource.includes('<DateTimePicker'), 'Bookings mounts no native DateTimePicker in the vacation confirmation path');
check(bookingsSource.includes('<View key={segment.id} style={s.segmentBox}>'), 'segment rows continue using stable identities');
check(bookingsSource.includes('minimumDate={getSegmentMinimumFromDate(segments, index)}'), 'later segments preserve the non-overlap minimum boundary');
check(bookingsSource.includes("normalizeLeaveTypeName(segment.vacationType) || segment.vacationType"), 'leave type normalization remains in the production payload');
check(bookingsSource.includes("from: segment.fromDate ? isoDate(segment.fromDate) : ''"), 'segment start-date serialization remains unchanged');
check(bookingsSource.includes("to: segment.toDate ? isoDate(segment.toDate) : ''"), 'segment end-date serialization remains unchanged');
check(bookingsSource.includes('validateVacationSegments(prepared)'), 'production segment validation remains in place');
check(calendarSource.includes("mode?: 'range' | 'single'"), 'shared calendar supports range and single-date modes');
check(!calendarSource.includes('DateTimePicker'), 'shared calendar has no native DateTimePicker dependency');
check(!calendarSource.includes('<Modal'), 'shared calendar does not add nested native modal presentation');
check(calendarSource.includes('buildCalendarMonth'), 'calendar rendering is driven by the tested pure calendar core');
check(calendarSource.includes('Apply Period'), 'range calendar has an explicit stable apply action');
check(appAlertSource.includes('(Alert as any).alert ='), 'DutySync app alerts are globally routed through AppAlertProvider');
check(appAlertSource.includes('<Modal'), 'DutySync app alerts use a native React Native Modal surface');
check(bookingsSource.includes('pendingConfirmationAlertRef'), 'booking success feedback is queued outside the closing page sheet');
check(bookingsSource.includes('onDismiss={flushPendingConfirmationAlert}'), 'booking success feedback waits for native modal dismissal on iOS');
check(bookingsSource.includes('setTimeout(() => Alert.alert(pending.title, pending.message), 0)'), 'post-dismiss feedback is deferred to the next JS turn after native sheet dismissal');
check(bookingsSource.includes('onDismiss={onDismiss} onRequestClose={requestClose}'), 'new confirmation modal forwards the native dismissal completion event');
check(!/setModalVisible\(false\);\s*Alert\.alert\('Confirmation sent'/.test(bookingsSource), 'successful booking submission never opens a second alert modal during page-sheet dismissal');
check(!/setModalVisible\(false\);\s*Alert\.alert\('Confirmation created'/.test(bookingsSource), 'demo booking submission uses the same safe post-dismiss feedback sequencing');

console.log(`BOOKINGS IOS DATE RANGE CALENDAR SMOKE: PASS (${assertions} assertions)`);
