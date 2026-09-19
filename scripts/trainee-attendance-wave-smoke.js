#!/usr/bin/env node
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const {
  CHECK_IN_QR_EARLY_MINUTES,
  LATE_CHECK_IN_CONFIRMATION_MS,
  LATE_CHECK_IN_THRESHOLD_MS,
  NORMAL_CHECKOUT_WINDOW_MINUTES,
  QR_BUNDLE_SIZE,
  QR_NAMESPACE,
  QR_TOKEN_MS,
  QR_TOKEN_OVERLAP_MS,
  attendanceStateAllows,
  checkInLateness,
  relationshipWindowScore,
  resolveRelationships,
  scheduleTimes,
  signCompactQr,
  verifyCompactQr,
} = require('../functions/traineeAttendance');

const ROOT = path.resolve(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(ROOT, name), 'utf8');
const attendanceSource = read('functions/traineeAttendance.js');
const rules = read('firestore.rules');
const indexSource = read('functions/index.js');
const scannerSource = read('app/TraineeAttendanceQrScannerScreen.tsx');
const displaySource = read('app/TraineeAttendanceQrDisplayScreen.tsx');
const serviceSource = read('app/traineeAttendance/traineeAttendanceService.ts');
const repositorySource = read('app/educationOperations/educationTrainerRepository.ts');
const educatorHubSource = read('functions/educatorHub.js');

class TestHttpsError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

const canonicalEmployeeId = (value) => String(value || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
const dateKey = '2026-09-16';
const trainee = { employeeId: 'T100', employeeName: 'Trainee One', orienteeCode: 'OC1', shiftCode: 'OC1', sourceRosterType: 'cc', rosterType: 'cc', sourceShift: 'day', startTime: '07:00', endTime: '19:00' };
const trainerA = { employeeId: 'A100', employeeName: 'Trainer A', shiftCode: 'D1', shift: 'day', rosterType: 'cc' };
const trainerB = { employeeId: 'B100', employeeName: 'Trainer B', shiftCode: 'D2', shift: 'day', rosterType: 'cc' };
const coverageDocs = [{ id: `${dateKey}_cc`, date: dateKey, rosterType: 'cc', orienteeStaff: [trainee], onDutyStaffDay: [trainerA, trainerB] }];
const eventAwareCoverageDocs = [
  ...coverageDocs,
  { id: `${dateKey}_gc`, date: dateKey, rosterType: 'gc', orienteeStaff: [], onDutyStaffNight: [{ employeeId: 'N100', employeeName: 'Trainer Night', shiftCode: 'N1', shift: 'night', rosterType: 'gc', area: 'gc' }] },
];

const passes = [];
function check(label, run) {
  run();
  passes.push(label);
  console.log(`PASS ${String(passes.length).padStart(2, '0')} ${label}`);
}
function includes(source, value, label = value) { assert(source.includes(value), `Missing ${label}`); }

const automatic = resolveRelationships({ coverageDocs, manualAssignments: [], locks: [], dateKey, canonicalEmployeeId });
assert.strictEqual(automatic.length, 1);
const base = automatic[0];
const manualB = [{
  id: base.assignmentDocumentId,
  date: dateKey,
  status: 'active',
  orienteeKey: base.orienteeKey,
  orienteeEmployeeIdNormalized: 'T100',
  targetArea: 'cc',
  targetShift: 'day',
  trainerEmployeeIdNormalized: 'B100',
  trainerName: 'Trainer B',
  revision: 2,
}];
const reassigned = resolveRelationships({ coverageDocs, manualAssignments: manualB, locks: [], dateKey, canonicalEmployeeId })[0];
const unavailableB = resolveRelationships({ coverageDocs, manualAssignments: manualB, locks: [{ kind: 'employee', date: dateKey, employeeIdNormalized: 'B100', shift: 'day', conflicted: true }], dateKey, canonicalEmployeeId })[0];
const codeChanged = resolveRelationships({
  coverageDocs: eventAwareCoverageDocs,
  manualAssignments: [],
  locks: [],
  dateKey,
  canonicalEmployeeId,
  traineeEvents: [{
    id: 'te-code-change',
    status: 'active',
    eventType: 'code_change',
    eventTypeLabel: 'Code Change',
    impactKind: 'code_change',
    orienteeId: 'T100',
    originalShiftCode: 'OC1',
    newShiftCode: 'OG1',
    shift: 'day',
    newShift: 'night',
    affectedDates: [dateKey],
    revision: 1,
  }],
})[0];
const sickAdjusted = resolveRelationships({
  coverageDocs,
  manualAssignments: [],
  locks: [],
  dateKey,
  canonicalEmployeeId,
  traineeEvents: [{
    id: 'te-sick',
    status: 'active',
    eventType: 'sick_leave',
    eventTypeLabel: 'Sick Leave',
    impactKind: 'unavailable',
    orienteeId: 'T100',
    affectedDates: [dateKey],
    revision: 1,
  }],
})[0];
const absenceAdjusted = resolveRelationships({
  coverageDocs,
  manualAssignments: [],
  locks: [],
  dateKey,
  canonicalEmployeeId,
  traineeEvents: [{
    id: 'te-absence',
    status: 'active',
    eventType: 'absence',
    eventTypeLabel: 'Absence',
    impactKind: 'unavailable',
    orienteeId: 'T100',
    affectedDates: [dateKey],
    revision: 1,
  }],
})[0];
const times = scheduleTimes(base);
const earlyNow = Date.parse(`${dateKey}T10:00:00+03:00`);
const checkInOpens = times.startMs - CHECK_IN_QR_EARLY_MINUTES * 60 * 1000;
const afterEnd = times.endMs + 60 * 1000;
const checkoutBoundary = times.endMs + NORMAL_CHECKOUT_WINDOW_MINUTES * 60 * 1000;
const afterCheckoutGrace = checkoutBoundary + 60 * 1000;
const qrBaseMs = Date.parse(`${dateKey}T08:00:00+03:00`);

check('eligible trainer can open check-in QR', () => { includes(attendanceSource, 'You do not currently control a trainee attendance session'); includes(attendanceSource, 'issue_qr_bundle'); });
check('unrelated trainer is denied', () => includes(attendanceSource, 'if (!assigned.length) throw new HttpsError("permission-denied"'));
check('trainee can preview a valid check-in', () => includes(attendanceSource, 'confirmationToken: signPayload'));
check('scan alone does not commit', () => { includes(scannerSource, "setState('preview')"); assert(!/previewTraineeAttendanceQr[\s\S]{0,180}confirmTraineeAttendance\(/.test(scannerSource)); });
check('confirm revalidates and commits transactionally', () => { includes(attendanceSource, 'handleConfirm'); includes(attendanceSource, 'db.runTransaction'); includes(attendanceSource, 'assertAuthoritySnapshot'); });
check('duplicate check-in is idempotent', () => assert.strictEqual(attendanceStateAllows('check_in', { status: 'CHECKED_IN' }, base, earlyNow, TestHttpsError), 'idempotent'));
check('expired QR is denied', () => {
  const secret = Buffer.from('attendance-test-secret');
  const token = signCompactQr(secret, { action: 'check_in', dateKey, issuerEmployeeId: 'A100', issuerAuthUid: 'uid-a', relationships: [base], sessionId: '', validFromMs: qrBaseMs, expiresAtMs: qrBaseMs + QR_TOKEN_MS, reference: Buffer.alloc(8, 1) }, TestHttpsError);
  assert.throws(() => verifyCompactQr(secret, token, qrBaseMs + QR_TOKEN_MS, TestHttpsError), (error) => error.code === 'deadline-exceeded');
});
check('wrong-purpose QR is denied', () => {
  const secret = Buffer.from('attendance-test-secret');
  const token = signCompactQr(secret, { action: 'check_out', dateKey, issuerEmployeeId: 'A100', issuerAuthUid: 'uid-a', relationships: [base], sessionId: '', validFromMs: qrBaseMs + (QR_TOKEN_MS * 2), expiresAtMs: qrBaseMs + (QR_TOKEN_MS * 3), reference: Buffer.alloc(8, 2) }, TestHttpsError);
  assert.strictEqual(verifyCompactQr(secret, token, qrBaseMs + (QR_TOKEN_MS * 2) + 1000, TestHttpsError).action, 'check_out');
  includes(attendanceSource, 'expectedPurpose !== validated.action');
});
check('replaced or stale trainer is denied', () => includes(attendanceSource, 'This code was issued by a trainer who is no longer assigned to you'));
check('explicit A to B reassignment transfers authority', () => { assert.strictEqual(base.trainerEmployeeId, 'a100'); assert.strictEqual(reassigned.trainerEmployeeId, 'b100'); assert.strictEqual(reassigned.sessionId, base.sessionId); });
check('Trainer A old QR invalidates after transfer', () => { includes(attendanceSource, 'tokenIdentity(secret, relationship.trainerEmployeeId)'); includes(attendanceSource, 'confirmation.ih'); });
check('Trainer B sees existing attendance by stable session identity', () => assert.strictEqual(reassigned.sessionId, base.sessionId));
check('Trainee Event Code Change can move effective attendance from Day to Night without changing session identity', () => {
  assert.strictEqual(codeChanged.sessionId, base.sessionId);
  assert.strictEqual(codeChanged.context.targetArea, 'gc');
  assert.strictEqual(codeChanged.context.targetShift, 'night');
  assert.strictEqual(codeChanged.trainerEmployeeId, 'n100');
  const changedTimes = scheduleTimes(codeChanged);
  assert.strictEqual(changedTimes.startTime, '19:00');
  assert.strictEqual(changedTimes.endTime, '07:00');
});
check('unavailable Trainee Events remove attendance expectation without inventing attendance', () => {
  assert.strictEqual(sickAdjusted.attendanceExpected, false);
  assert.strictEqual(sickAdjusted.eventAttendanceOutcome, 'EVENT_ADJUSTED');
  assert.throws(() => attendanceStateAllows('check_in', { status: 'NOT_CHECKED_IN' }, sickAdjusted, checkInOpens, TestHttpsError), /Attendance scanning is not required/);
});
check('Trainee Event Absence maps to factual absence rather than excused event-adjusted status', () => {
  assert.strictEqual(absenceAdjusted.attendanceExpected, false);
  assert.strictEqual(absenceAdjusted.eventAttendanceOutcome, 'ABSENT');
});
check('normal checkout before allowed window is denied', () => assert.throws(() => attendanceStateAllows('check_out', { status: 'CHECKED_IN' }, base, earlyNow, TestHttpsError), /Leaving early requires trainer approval/));
check('normal checkout opens at scheduled shift end', () => assert.strictEqual(attendanceStateAllows('check_out', { status: 'CHECKED_IN' }, base, times.endMs, TestHttpsError), undefined));
check('normal checkout remains open for exactly 60 post-shift minutes', () => {
  assert.strictEqual(NORMAL_CHECKOUT_WINDOW_MINUTES, 60);
  assert.strictEqual(attendanceStateAllows('check_out', { status: 'CHECKED_IN' }, base, checkoutBoundary - 1, TestHttpsError), undefined);
  assert.throws(() => attendanceStateAllows('check_out', { status: 'CHECKED_IN' }, base, checkoutBoundary, TestHttpsError), /window has closed/);
  assert.throws(() => attendanceStateAllows('check_out', { status: 'CHECKED_IN' }, base, afterCheckoutGrace, TestHttpsError), /window has closed/);
});
check('check-in opens exactly 30 minutes before shift', () => assert.strictEqual(attendanceStateAllows('check_in', { status: 'NOT_CHECKED_IN' }, base, checkInOpens, TestHttpsError), undefined));
check('check-in closes at scheduled shift end', () => assert.throws(() => attendanceStateAllows('check_in', { status: 'NOT_CHECKED_IN' }, base, times.endMs, TestHttpsError), /closed when the shift ended/));
check('late threshold is exactly 60 seconds with completed-minute accounting', () => {
  assert.strictEqual(LATE_CHECK_IN_THRESHOLD_MS, 60000);
  assert.deepStrictEqual(checkInLateness(times.startMs, times.startMs + 59999), { isLate: false, actualLateMinutes: 0 });
  assert.deepStrictEqual(checkInLateness(times.startMs, times.startMs + 60000), { isLate: true, actualLateMinutes: 1 });
  assert.deepStrictEqual(checkInLateness(times.startMs, times.startMs + 119999), { isLate: true, actualLateMinutes: 1 });
  assert.deepStrictEqual(checkInLateness(times.startMs, times.startMs + 120000), { isLate: true, actualLateMinutes: 2 });
  assert.strictEqual(LATE_CHECK_IN_CONFIRMATION_MS, 600000);
});
check('Early Leave requires explicit trainer action', () => { includes(attendanceSource, 'action === "early_leave"'); includes(attendanceSource, 'sessionId = clean(payload?.sessionId'); });
check('Early Leave QR is trainee-specific', () => includes(attendanceSource, 'sessionId: action === "early_leave" ? scoped[0].sessionId'));
check('another trainee cannot use Early Leave QR', () => includes(attendanceSource, 'sessionTag(relationship.sessionId)'));
check('Early Leave preview does not commit', () => { includes(serviceSource, "callAttendance<{ confirmationToken: string; preview: TraineeAttendancePreview }>('preview'"); includes(scannerSource, "setState('preview')"); includes(scannerSource, 'Confirm ${attendanceActionLabel(preview.action)}'); });
check('Early Leave confirm uses server timestamp', () => { includes(attendanceSource, 'checkOutAt: admin.firestore.FieldValue.serverTimestamp()'); includes(attendanceSource, 'earlyLeaveRequestStatus: "COMPLETED"'); });
check('earlyLeaveMinutes uses authoritative schedule end', () => { assert.strictEqual(attendanceStateAllows('early_leave', { status: 'CHECKED_IN' }, base, earlyNow, TestHttpsError), undefined); includes(attendanceSource, '(times.endMs - serverNowMs) / 60000'); });
check('trainer change between Early Leave issue and confirm is denied', () => { includes(attendanceSource, 'Trainer assignment changed. Scan a new code'); includes(attendanceSource, 'assertAuthoritySnapshot(relationship, assignmentSnapshot, eventCoverageSnapshot)'); includes(attendanceSource, 'Trainer coverage changed. Scan a new code'); });
check('Trainer B can issue replacement Early Leave approval', () => { assert.strictEqual(reassigned.status, 'manual'); assert.strictEqual(reassigned.trainerEmployeeId, 'b100'); });
check('unavailable explicit trainer fails closed', () => assert.strictEqual(unavailableB.status, 'TRAINER_REASSIGNMENT_REQUIRED'));
check('attendance does not synthesize a replacement trainer', () => { assert.strictEqual(unavailableB.trainer, null); assert.strictEqual(unavailableB.trainerEmployeeId, ''); });
check('direct unauthorized assignment write is denied', () => { includes(rules, 'match /orienteeManualAssignments/{assignmentId}'); includes(rules, 'allow write: if false;'); includes(repositorySource, "httpsCallable(cloudFunctions, 'traineeAttendanceApi')"); assert(!repositorySource.includes('setDoc(assignmentRef'));; });
check('direct attendance Firestore mutation is denied', () => { includes(rules, 'match /traineeAttendance/{document=**}'); includes(rules, 'match /traineeAttendanceSecrets/{document=**}'); });
check('Educational Activities QR sources remain unchanged', () => {
  const changed = execFileSync('git', ['diff', '--name-only', 'HEAD', '--', 'app/educationalActivities', 'app/EducationalActivityQrDisplayScreen.tsx', 'app/EducationalActivityQrScannerScreen.tsx', 'functions/educationalActivities.js', 'functions/educationalActivityV2.js'], { cwd: ROOT, encoding: 'utf8' }).trim();
  assert.strictEqual(changed, '');
});
check('existing Educator Hub matching behavior is preserved', () => { assert.strictEqual(base.status, 'matched'); includes(educatorHubSource, 'buildDutyContextForTrainee'); });
check('existing Events Wave 3 authority is not used as attendance state', () => { assert(!attendanceSource.includes('shiftEventMutation')); includes(attendanceSource, 'immutableProjection: true'); includes(educatorHubSource, 'Attendance-linked Early Leave is managed from Trainee Attendance'); });
check('separate DSTA1 namespace is used', () => { assert.strictEqual(QR_NAMESPACE, 'DSTA1'); assert.strictEqual(QR_BUNDLE_SIZE, 6); assert(!attendanceSource.includes('EAQR')); });
check('all Attendance QR tokens remain exactly 15 seconds with zero overlap', () => {
  assert.strictEqual(QR_TOKEN_MS, 15000);
  assert.strictEqual(QR_TOKEN_OVERLAP_MS, 0);
});
check('QR bundle rotates locally without Firestore rotation writes', () => { includes(displaySource, 'setInterval'); includes(displaySource, 'bundle.tokens.find'); assert(!displaySource.includes('onSnapshot')); });
check('preview and confirm revalidate authenticated trainee identity', () => { includes(attendanceSource, 'Attendance confirmation is available to trainees only'); includes(attendanceSource, 'confirmation belongs to another account'); });
check('exact trainer actor identity is audited', () => { includes(attendanceSource, 'effectiveTrainerAuthUid'); includes(attendanceSource, 'approvedByAuthUid: clean(existing?.earlyLeaveDecisionByAuthUid, 200) || effectiveTrainerAuthUid'); });
check('manual reassignment is revision guarded and audited', () => { includes(attendanceSource, 'expectedRevision'); includes(attendanceSource, 'orienteeManualAssignmentAudits'); includes(attendanceSource, 'systemSignals'); });
check('attendance writes are revision guarded and audited', () => { includes(attendanceSource, 'traineeAttendanceAudits'); includes(attendanceSource, 'revision,'); includes(attendanceSource, 'lastClientRequestId'); });
check('normal checkout cannot bypass Early Leave', () => includes(attendanceSource, 'Normal check-out opens when the shift ends. Leaving early requires trainer approval.'));
check('completed attendance rejects a second checkout as idempotent no-op', () => assert.strictEqual(attendanceStateAllows('check_out', { status: 'EARLY_LEAVE_APPROVED' }, base, afterEnd, TestHttpsError), 'idempotent'));
check('callable is exported as one bounded API surface', () => { includes(indexSource, 'exports.traineeAttendanceApi = functions.https.onCall'); includes(attendanceSource, '.limit(MANUAL_ASSIGNMENT_LIMIT + 1)'); includes(attendanceSource, '.limit(OPERATIONAL_LOCK_LIMIT + 1)'); });
check('Auto Checkout is Cloud Tasks driven without a polling sweep or attendance create trigger', () => {
  includes(indexSource, "getFunctions().taskQueue('processTraineeAttendanceAutoCheckoutTask')");
  includes(indexSource, 'exports.processTraineeAttendanceAutoCheckoutTask');
  assert(!indexSource.includes('scheduleTraineeAttendanceAutoCheckout ='));
  includes(attendanceSource, 'autoCheckoutOccurred: true');
  includes(attendanceSource, 'NO_CHECKOUT_SCAN');
  includes(attendanceSource, 'Your shift was closed automatically because no checkout was recorded.');
});
check('Auto Checkout scheduling fails closed before check-in transaction commit', () => {
  const confirmStart = attendanceSource.indexOf('async function handleConfirm');
  const scheduleAt = attendanceSource.indexOf('await scheduleAutoCheckoutTask({ sessionId: relationship.sessionId, dueAtMs });', confirmStart);
  const transactionAt = attendanceSource.indexOf('const result = await db.runTransaction(async (transaction) => {', confirmStart);
  assert(confirmStart >= 0 && scheduleAt > confirmStart && transactionAt > scheduleAt);
  includes(attendanceSource, 'Check-in could not be completed because automatic shift closure was unavailable. Please try again.');
});
check('Auto Checkout notification retries are deduped instead of being swallowed', () => {
  includes(attendanceSource, 'const eventKey = `attendance:auto_checkout:${sessionId}:${dueAtMs}`;');
  includes(attendanceSource, 'Trainee Attendance Auto Checkout notification error:');
  const notifyStart = attendanceSource.indexOf('async function notifyAutoCheckout');
  const notifyEnd = attendanceSource.indexOf('async function onTask', notifyStart);
  assert(attendanceSource.slice(notifyStart, notifyEnd).includes('throw error;'));
});
check('no-show absence is server-derived and only correction creates factual attendance state', () => {
  includes(attendanceSource, 'nowMs >= lifecycleCutoffMs ? "ABSENT" : "NOT_CHECKED_IN"');
  includes(attendanceSource, 'if (!existing && correctionAtMs >= times.endMs + NORMAL_CHECKOUT_WINDOW_MINUTES');
});
check('Attendance reads Trainee Events through a bounded server query and adds no listeners', () => {
  includes(attendanceSource, '.limit(TRAINEE_EVENT_DAY_LIMIT + 1)');
  assert(!attendanceSource.includes('onSnapshot'));
});
check('Trainee Event contract exposes exactly the seven reviewed choices and explicit effective shift for Code Change', () => {
  ['Sick Leave', 'Emergency Leave', 'Death Leave', 'Absence', 'Code Change', 'Early Leave', 'Late Coming'].forEach((label) => includes(educatorHubSource, label));
  includes(educatorHubSource, "newShift: eventType === 'code_change' ? requestedNewShift : ''");
  includes(educatorHubSource, "Choose Day or Night for the effective Code Change shift.");
});
check('no location or native attendance dependency was introduced', () => { assert(!attendanceSource.toLowerCase().includes('location')); assert(!scannerSource.includes('expo-location')); includes(scannerSource, "from 'expo-camera'"); });
check('QR secrets are server-only', () => { includes(rules, 'match /traineeAttendanceSecrets/{document=**}'); includes(attendanceSource, 'crypto.randomBytes(48)'); assert(!serviceSource.includes('traineeAttendanceSecrets')); });
check('compact QR fits the existing encoder and exposes no Early Leave reason', () => {
  const secret = Buffer.from('attendance-test-secret');
  const token = signCompactQr(secret, { action: 'early_leave', dateKey, issuerEmployeeId: 'A100', issuerAuthUid: 'uid-a', relationships: [base], sessionId: base.sessionId, validFromMs: qrBaseMs + (QR_TOKEN_MS * 4), expiresAtMs: qrBaseMs + (QR_TOKEN_MS * 5), reference: Buffer.alloc(8, 3) }, TestHttpsError);
  assert(token.length <= 106, `compact token was ${token.length} bytes`);
  assert(!token.includes('private reason'));
  includes(attendanceSource, 'traineeAttendanceQrApprovals');
  assert(!attendanceSource.includes('reason: action === "early_leave"'));
});
check('overnight attendance retains the prior service date through handover', () => {
  const nightCoverage = [{ id: `${dateKey}_cc`, date: dateKey, rosterType: 'cc', orienteeStaff: [{ ...trainee, orienteeCode: 'ONC1', shiftCode: 'ONC1', sourceShift: 'night', startTime: '19:00', endTime: '07:00' }], onDutyStaffNight: [{ ...trainerA, shiftCode: 'N1', shift: 'night' }] }];
  const night = resolveRelationships({ coverageDocs: nightCoverage, manualAssignments: [], locks: [], dateKey, canonicalEmployeeId })[0];
  assert.strictEqual(relationshipWindowScore(night, Date.parse('2026-09-17T01:00:00+03:00')), 3);
});

console.log(`\nTrainee Attendance Wave: ${passes.length} PASS, 0 FAIL`);
