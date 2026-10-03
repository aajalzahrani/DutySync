#!/usr/bin/env node
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const {
  CONTROL_ATTEMPT_LIMIT,
  classifyCheckInAttemptFailure,
  mergeCheckInAttemptsIntoSessions,
  normalizeCheckInAttemptErrorCode,
} = require('../functions/traineeAttendance');

const ROOT = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const backend = read('functions/traineeAttendance.js');
const control = read('app/TraineeAttendanceControlPanelScreen.tsx');
const types = read('app/traineeAttendance/traineeAttendanceTypes.ts');
const rules = read('firestore.rules');
const indexes = read('firestore.indexes.json');

let count = 0;
function check(label, run) {
  run();
  count += 1;
  console.log(`PASS ${String(count).padStart(2, '0')} ${label}`);
}

const session = (checkInAtMs = 0) => ({ sessionId: 'session-1', checkInAtMs });
const received = (clientRequestId, attemptedAtMs, capturedCheckInAtMs = attemptedAtMs) => ({
  recordType: 'trainee_attendance_attempt',
  action: 'check_in_attempt_received',
  attendanceSessionId: 'session-1',
  clientRequestId,
  attemptedAtMs,
  capturedCheckInAtMs,
});
const failed = (clientRequestId, attemptedAtMs, failureKind, errorCode) => ({
  recordType: 'trainee_attendance_attempt',
  action: 'check_in_attempt_failed',
  attendanceSessionId: 'session-1',
  clientRequestId,
  attemptedAtMs,
  failedAtMs: attemptedAtMs + 10,
  failureKind,
  errorCode,
});

check('no telemetry produces the NONE state', () => {
  const [row] = mergeCheckInAttemptsIntoSessions([session()], []);
  assert.deepStrictEqual(row.checkInAttempt, {
    status: 'NONE', attemptCount: 0, lastAttemptAtMs: 0, lastServerReceivedAtMs: 0, failureKind: '', errorCode: '',
  });
});

check('a validated received event is visible as RECEIVED', () => {
  const [row] = mergeCheckInAttemptsIntoSessions([session()], [received('req-1', 1000, 900)]);
  assert.strictEqual(row.checkInAttempt.status, 'RECEIVED');
  assert.strictEqual(row.checkInAttempt.attemptCount, 1);
  assert.strictEqual(row.checkInAttempt.lastAttemptAtMs, 900);
});

check('a technical failure is classified and surfaced safely', () => {
  const records = [received('req-1', 1000), failed('req-1', 1000, 'technical', 'unavailable')];
  const [row] = mergeCheckInAttemptsIntoSessions([session()], records);
  assert.strictEqual(row.checkInAttempt.status, 'TECHNICAL_FAILURE');
  assert.strictEqual(row.checkInAttempt.errorCode, 'unavailable');
});

check('an aborted attempt requires a retry', () => {
  const classification = classifyCheckInAttemptFailure({ code: 'functions/aborted' });
  assert.deepStrictEqual(classification, { failureKind: 'retry_required', errorCode: 'aborted' });
  const [row] = mergeCheckInAttemptsIntoSessions([session()], [received('req-1', 1000), failed('req-1', 1000, classification.failureKind, classification.errorCode)]);
  assert.strictEqual(row.checkInAttempt.status, 'RETRY_REQUIRED');
});

check('an attendance check-in resolves its captured attempt as COMPLETED', () => {
  const [row] = mergeCheckInAttemptsIntoSessions([session(1100)], [received('req-1', 1000)]);
  assert.strictEqual(row.checkInAttempt.status, 'COMPLETED');
});

check('an older failure followed by a successful retry reports the latest resolved state', () => {
  const records = [received('req-1', 1000), failed('req-1', 1000, 'technical', 'unavailable'), received('req-2', 2000)];
  const [row] = mergeCheckInAttemptsIntoSessions([session(2000)], records);
  assert.strictEqual(row.checkInAttempt.status, 'COMPLETED');
  assert.strictEqual(row.checkInAttempt.attemptCount, 2);
  assert.strictEqual(row.checkInAttempt.lastAttemptAtMs, 2000);
});

check('a delayed failure from an older request cannot replace a newer attempt', () => {
  const delayedFailure = { ...failed('req-1', 1000, 'technical', 'unavailable'), failedAtMs: 3000 };
  const [row] = mergeCheckInAttemptsIntoSessions([session()], [received('req-1', 1000), delayedFailure, received('req-2', 2000)]);
  assert.strictEqual(row.checkInAttempt.status, 'RECEIVED');
  assert.strictEqual(row.checkInAttempt.lastAttemptAtMs, 2000);
});

check('duplicate records for one client request are coalesced', () => {
  const duplicate = received('req-1', 1000);
  const [row] = mergeCheckInAttemptsIntoSessions([session()], [duplicate, { ...duplicate }]);
  assert.strictEqual(row.checkInAttempt.attemptCount, 1);
});

check('unknown backend errors are normalized without exposing messages', () => {
  assert.strictEqual(normalizeCheckInAttemptErrorCode({ code: 'vendor/private-code', message: 'secret detail' }), 'unknown');
  assert.deepStrictEqual(classifyCheckInAttemptFailure({ code: 'vendor/private-code' }), { failureKind: 'technical', errorCode: 'unknown' });
});

check('attempt audit starts only after signed identity trainer time and lateness validation', () => {
  const start = backend.indexOf('async function handleConfirm');
  const end = backend.indexOf('async function handleLatenessDecision', start);
  const source = backend.slice(start, end);
  const telemetry = source.indexOf('if (checkInAttempt) await writeCheckInAttemptAudit(checkInAttempt)');
  for (const marker of [
    'verifySignedPayload',
    'ownRelationship',
    'resolveTrainerAuthUid',
    'capturedCheckInAtMs !== Number(confirmation.nbf || 0)',
    'Justification is required for a late check-in.',
  ]) assert(source.indexOf(marker) >= 0 && source.indexOf(marker) < telemetry, `${marker} must precede attempt telemetry`);
  assert(telemetry < source.indexOf('scheduleAutoCheckoutTask({ sessionId'));
});

check('attempt telemetry is immutable idempotent and best effort', () => {
  const start = backend.indexOf('async function writeCheckInAttemptAudit');
  const end = backend.indexOf('async function notifyAttendance', start);
  const source = backend.slice(start, end);
  assert(source.includes('attendanceAuditId(relationship.sessionId, action, clientRequestId, currentActor.uid)'));
  assert(source.includes('await auditRef(id).create({'));
  assert(source.includes('already-exists'));
  assert(source.includes('console.log("Orientee Attendance attempt telemetry write error:"'));
  for (const forbidden of ['confirmationToken', 'qrAuditReference', 'userAgent', 'ipAddress', 'traineeName', 'effectiveTrainerName']) {
    assert(!source.includes(forbidden), `attempt telemetry must not store ${forbidden}`);
  }
});

check('post-validation check-in failures are recorded and the original error is rethrown', () => {
  const start = backend.indexOf('async function handleConfirm');
  const end = backend.indexOf('async function handleLatenessDecision', start);
  const source = backend.slice(start, end);
  assert(source.includes('action: "check_in_attempt_failed"'));
  assert(source.includes('failure: error'));
  assert(source.includes('throw error;'));
});

check('daily control performs one bounded attempt query without a listener', () => {
  assert.strictEqual(CONTROL_ATTEMPT_LIMIT, 440);
  const start = backend.indexOf('async function reportCheckInAttemptRecords');
  const end = backend.indexOf('async function handleAttendanceReportDay', start);
  const source = backend.slice(start, end);
  assert(source.includes('db.collection("traineeAttendanceAudits")'));
  assert(source.includes('.where("date", "==", dateKey)'));
  assert(source.includes('.limit(CONTROL_ATTEMPT_LIMIT)'));
  assert(!/\bonSnapshot\s*\(/.test(source));
});

check('attempt query failure cannot block the primary attendance report', () => {
  assert(backend.includes('return { available: false, truncated: false, records: [] };'));
  assert(backend.includes('const [records, attemptReport, verificationSettings] = await Promise.all(['));
  assert(backend.includes('attemptMonitorAvailable: attemptReport.available'));
});

check('the rendered card consumes the production report attempt contract', () => {
  assert(types.includes("export type CheckInAttemptStatus = 'NONE' | 'RECEIVED' | 'TECHNICAL_FAILURE' | 'RETRY_REQUIRED' | 'NOT_COMPLETED' | 'COMPLETED'"));
  assert(control.includes("const attempt = row.checkInAttempt || { status: 'NONE', attemptCount: 0, lastAttemptAtMs: 0 };"));
  assert(control.includes('No check-in attempt recorded'));
  assert(control.includes('const attemptPresentation = checkInAttemptPresentation(attempt.status);'));
  assert(!control.includes("attempt && attempt.status !== 'NONE' ? checkInAttemptPresentation"));
  assert(control.includes('Technical check-in issue'));
  assert(control.includes('Check-in completed'));
  assert(control.includes('summary?.attempted'));
  assert(control.includes('summary?.technicalFailures'));
});

check('the change adds no client write listener polling rule or index contract', () => {
  assert(!control.includes('onSnapshot('));
  assert(!control.includes('setInterval('));
  assert(rules.includes('match /traineeAttendance/{document=**}'));
  assert(indexes.length > 0);
});

console.log(`\nTrainee Attendance Attempt Monitor: ${count} PASS, 0 FAIL`);
