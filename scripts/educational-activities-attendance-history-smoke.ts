import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const governance = require('../functions/educationalActivitiesGovernance.js');
const source = fs.readFileSync(
  path.resolve(__dirname, '..', 'functions', 'educationalActivities.js'),
  'utf8',
);
const historyPayloadSource = source.slice(
  source.indexOf('function attendanceHistoryPayload'),
  source.indexOf('async function applyManualAttendance'),
);

let assertions = 0;
function check(value: unknown, message: string) {
  assert.ok(value, message);
  assertions += 1;
}

const historyA = governance.attendanceHistoryId({
  bookingId: 'booking-1',
  operationId: 'manual-operation-1',
  previousStatus: 'not_recorded',
  nextStatus: 'attended',
});
const historyB = governance.attendanceHistoryId({
  bookingId: 'booking-1',
  operationId: 'manual-operation-1',
  previousStatus: 'not_recorded',
  nextStatus: 'attended',
});
check(historyA === historyB, 'Attendance retry reuses the same deterministic history ID.');
check(
  historyA !== governance.attendanceHistoryId({
    bookingId: 'booking-1',
    operationId: 'manual-operation-2',
    previousStatus: 'not_recorded',
    nextStatus: 'attended',
  }),
  'Distinct operations produce distinct history records.',
);
check(governance.ATTENDANCE_HISTORY_SCHEMA_VERSION === 2, 'Attendance history uses schema version 2.');
check(governance.normalizeAttendanceStatus('excused') === 'excused_legacy', 'Legacy Excused remains a review state.');
check(governance.normalizeAttendanceStatus('excused_legacy') === 'excused_legacy', 'Legacy review state is stable.');
check(governance.normalizeAttendanceStatus('excused') !== 'no_show', 'Legacy Excused is never silently converted to No Show.');
check(source.includes('const resolvedOperationId = clean(operationId, 200) || deterministicOperationId('), 'Manual attendance creates an operation ID.');
check(source.includes("'educational_qr_attendance'"), 'QR attendance creates a deterministic operation ID.');
check(source.includes('attendanceHistoryPayload({'), 'All attendance paths use the shared safe history payload.');
check(source.includes('const historyId = attendanceHistoryId({'), 'All attendance paths use deterministic history IDs.');
check(source.includes('transaction.set(bookingRef, {'), 'Manual attendance updates booking inside a transaction.');
check(source.includes('transaction.set(historyRef, history.data'), 'Manual history is committed atomically with booking state.');
check(source.includes("activity.ref.collection('attendanceHistory').doc(history.historyId)"), 'Bulk history is idempotently written in its page transaction.');
check(source.includes('operationId: resolvedOperationId'), 'History records retain the safe operation ID.');
check(!historyPayloadSource.includes('qrToken'), 'History payload excludes QR tokens.');
check(!historyPayloadSource.includes('authToken'), 'History payload excludes auth tokens.');
check(
  governance.attendanceEvidencePatch({
    status: 'no_show',
    timestamp: 'time',
    actor: 'employeeDoc:manager',
    method: 'manual',
  }).checkedInAt === null,
  'No Show clears stale check-in evidence.',
);

console.log(`Educational Activities attendance-history smoke passed: ${assertions} assertions.`);
