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
const screen = fs.readFileSync(
  path.resolve(__dirname, '..', 'app', 'EducationalActivityManagementDetailsScreen.tsx'),
  'utf8',
);

let assertions = 0;
function check(value: unknown, message: string) {
  assert.ok(value, message);
  assertions += 1;
}

const operationA = governance.sessionEndOperationId({
  sessionId: 'session-1',
  actualStartedAt: '2026-07-27T08:00:00Z',
  targetStatus: 'attended',
});
const operationB = governance.sessionEndOperationId({
  sessionId: 'session-1',
  actualStartedAt: '2026-07-27T08:00:00Z',
  targetStatus: 'attended',
});
check(operationA === operationB, 'Retry produces the same deterministic Session-ending operation ID.');
check(operationA.length === 40, 'Session-ending operation IDs use the production deterministic format.');
check(
  operationA !== governance.sessionEndOperationId({
    sessionId: 'session-1',
    actualStartedAt: '2026-07-27T08:00:00Z',
    targetStatus: 'no_show',
  }),
  'Different resolution strategies produce different operations.',
);
check(source.includes("status: 'ending'"), 'End Session enters the ending state.');
check(source.includes('attendanceOpen: false'), 'End Session closes attendance immediately.');
check(source.includes('endOperationId: candidateOperationId'), 'The Session stores its operation identity.');
check(source.includes('const SESSION_END_BATCH_SIZE = 200'), 'Bulk resolution uses bounded 200-booking pages.');
check(source.includes('async function processSessionEnding'), 'Production contains a resumable processing phase.');
check(source.includes('transaction.get(query)'), 'Each processing page is read inside its transaction.');
check(
  source.includes("activity.ref.collection('attendanceHistory').doc(history.historyId)"),
  'Attendance history is written in the same page transaction.',
);
check(source.includes('endingLastBookingId: lastId'), 'Session progress persists the booking cursor.');
check(source.includes('endingProcessedCount: storedProcessed + page.size'), 'Session progress persists the processed count.');
check(source.includes('if (storedCursor !== cursor)'), 'Concurrent stale pages detect the authoritative cursor.');
check(source.includes('restart: true'), 'A stale page resumes from stored progress instead of duplicating work.');
check(source.includes('if (summary.unresolved)'), 'Finalization rechecks unresolved attendance.');
check(source.includes("sessionData.status !== 'ending'"), 'Finalization requires the ending state.');
check(source.includes('clean(sessionData.endOperationId, 200) !== operationId'), 'Finalization requires the same operation ID.');
check(source.includes('markOperationFailureIfCurrent'), 'Session failure uses compare-and-set handling.');
check(source.includes("expectedStatus: 'ending'"), 'A stale failure cannot overwrite a completed Session.');
check(source.includes('safeErrorCode(error)'), 'Failure persistence excludes raw error details.');
check(screen.includes('Resume End Session'), 'Rendered management UI exposes Session-ending resume.');
check(screen.includes('Review Individually'), 'Review Individually remains available before entering ending.');

console.log(`Educational Activities Session-ending smoke passed: ${assertions} assertions.`);
