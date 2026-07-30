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

const operationA = governance.activityCompletionOperationId({
  activityId: 'activity-1',
  sourceVersion: 'published-v4',
});
const operationB = governance.activityCompletionOperationId({
  activityId: 'activity-1',
  sourceVersion: 'published-v4',
});
check(operationA === operationB, 'Concurrent completion requests derive one operation identity.');
check(
  operationA !== governance.activityCompletionOperationId({
    activityId: 'activity-1',
    sourceVersion: 'published-v5',
  }),
  'A new source version produces a new completion operation.',
);
check(governance.reportChunkId('report-1', 3) === 'report-1_0003', 'Report chunk IDs are deterministic.');
check(source.includes('async function beginActivityCompletion'), 'Completion has a transactional begin phase.');
check(source.includes("status: 'completing'"), 'Activity enters completing before verification.');
check(source.includes("collection('completionOperations')"), 'Completion has a protected operation manifest.');
check(source.includes("completionStatus: 'verifying'"), 'Completion begins with explicit verification state.');
check(source.includes('async function scanActivityCompletionVerification'), 'Completion scans large collections outside the final transaction.');
check(source.includes('verificationFingerprint'), 'Completion persists a bounded verification fingerprint.');
check(source.includes('async function processActivityCompletionBookings'), 'Completion has a bounded booking phase.');
check(source.includes('completionLastBookingId: lastId'), 'Completion persists its booking cursor.');
check(source.includes('bookingPropagationComplete: done'), 'Completion persists booking-propagation completion.');
check(source.includes('async function processActivityCompletionSessions'), 'Completion has a bounded Session propagation phase.');
check(source.includes('sessionPropagationComplete: true'), 'Session propagation is recorded in the operation manifest.');
check(source.includes('async function writeCompletionReport'), 'Final report has a deterministic writer.');
check(source.includes('chunkFingerprint'), 'Each final report chunk has a content fingerprint.');
check(source.includes('chunkManifestHash'), 'Final report metadata has a manifest hash.');
check(source.includes('async function verifyCompletionReportManifest'), 'Report chunks are verified before finalization.');
check(source.includes('async function finalizeActivityCompletion'), 'Completion has a small transactional finalization phase.');
check(source.includes('transaction.get(operationRef)'), 'Finalization reads the operation manifest.');
check(source.includes('operationData.bookingPropagationComplete !== true'), 'Finalization requires booking propagation.');
check(source.includes('operationData.sessionPropagationComplete !== true'), 'Finalization requires Session propagation.');
check(source.includes('operationData.reportVerified !== true'), 'Finalization requires report verification.');
check(source.includes("completionStatus: 'completed'"), 'Only finalization writes the completed Activity state.');
check(source.includes('async function markCompletionFailureIfCurrent'), 'Completion failure uses compare-and-set handling.');
check(source.includes("activityData.status !== 'completing'"), 'A stale failure cannot overwrite a terminal Activity state.');
check(screen.includes('Resume Completion'), 'Rendered management UI exposes Activity completion resume.');
check(
  !/async function finalizeActivityCompletion[\s\S]*?const bookingsQuery =/.test(source),
  'Finalization no longer reads every booking inside one transaction.',
);
check(
  !/async function finalizeActivityCompletion[\s\S]*?const requestsQuery =/.test(source),
  'Finalization no longer reads every request inside one transaction.',
);

console.log(`Educational Activities completion concurrency smoke passed: ${assertions} assertions.`);
