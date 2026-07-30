import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rules = fs.readFileSync(path.resolve(__dirname, '..', 'firestore.rules'), 'utf8');

let assertions = 0;
function check(value: unknown, message: string) {
  assert.ok(value, message);
  assertions += 1;
}

const deniedMatches = [
  'audienceSnapshots/{snapshotId}',
  'reports/{reportId}',
  'reportChunks/{chunkId}',
  'attendanceHistory/{historyId}',
  'completionOperations/{operationId}',
  'endingOperations/{operationId}',
];
for (const matchPath of deniedMatches) {
  const marker = `match /${matchPath}`;
  const start = rules.indexOf(marker);
  check(start >= 0, `${matchPath} has an explicit rule.`);
  const section = rules.slice(start, start + 220);
  check(section.includes('allow read, write: if false;'), `${matchPath} denies direct client access.`);
}
check(rules.includes('match /educationalActivities/{activityId}'), 'Activity parent collection remains explicitly governed.');
check(rules.includes('match /educationalActivitySessions/{sessionId}'), 'Session parent collection remains explicitly governed.');
check(rules.includes('match /educationalActivityBookings/{bookingId}'), 'Booking parent collection remains explicitly governed.');
check(rules.includes('match /educationalActivityAttendanceRequests/{requestId}'), 'Attendance Request parent collection remains explicitly governed.');
check(
  (rules.match(/allow write: if false;/g) || []).length >= 2,
  'Booking and Attendance Request parent mutations remain callable-only.',
);
check(
  (rules.match(/allow read, write: if false;/g) || []).length >= 9,
  'Activity, Session, secrets, and protected subcollections remain callable-only.',
);
check(!rules.includes('allow read, write: if true;'), 'No unconditional read/write rule was introduced.');

console.log(`Educational Activities subcollection rules smoke passed: ${assertions} assertions.`);
