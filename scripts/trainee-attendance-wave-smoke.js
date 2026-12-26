#!/usr/bin/env node
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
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
const {
  classifyScheduleCode,
  isOrienteeCode,
  resolveOrienteeTrainerTarget,
} = require('../functions/shared/domain/scheduleCodes');

const ROOT = path.resolve(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(ROOT, name), 'utf8');
const attendanceSource = read('functions/traineeAttendance.js');
const rules = read('firestore.rules');
const indexSource = read('functions/index.js');
const scannerSource = read('app/TraineeAttendanceQrScannerScreen.tsx');
const displaySource = read('app/TraineeAttendanceQrDisplayScreen.tsx');
const serviceSource = read('app/traineeAttendance/traineeAttendanceService.ts');
const typesSource = read('app/traineeAttendance/traineeAttendanceTypes.ts');
const traineeScreenSource = read('app/TraineeAttendanceScreen.tsx');
const matchingSource = read('functions/orienteeMatching.js');
const scheduleCodeSource = read('functions/shared/domain/scheduleCodes.js');
const repositorySource = read('app/educationOperations/educationTrainerRepository.ts');
const educatorHubSource = read('functions/educatorHub.js');
const educationSource = read('functions/educationalActivities.js').replace(/\r\n/g, '\n');
const educationClientSource = read('app/educationalActivities/educationalActivityService.ts').replace(/\r\n/g, '\n');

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
function assertNoOnSnapshotCall(source) { assert(!/\bonSnapshot\s*\(/.test(source)); }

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

check('eligible trainer can open check-in QR', () => { includes(attendanceSource, 'You do not currently control an orientee attendance session'); includes(attendanceSource, 'issue_qr_bundle'); });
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
check('replaced or stale trainer is denied', () => includes(attendanceSource, 'This code was issued by a preceptor who is no longer assigned to you'));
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
check('normal checkout before allowed window is denied', () => assert.throws(() => attendanceStateAllows('check_out', { status: 'CHECKED_IN' }, base, earlyNow, TestHttpsError), /Leaving early requires preceptor approval/));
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
check('trainer change between Early Leave issue and confirm is denied', () => { includes(attendanceSource, 'Preceptor assignment changed. Scan a new code'); includes(attendanceSource, 'assertAuthoritySnapshot(relationship, assignmentSnapshot, eventCoverageSnapshot)'); includes(attendanceSource, 'Preceptor coverage changed. Scan a new code'); });
check('Trainer B can issue replacement Early Leave approval', () => { assert.strictEqual(reassigned.status, 'manual'); assert.strictEqual(reassigned.trainerEmployeeId, 'b100'); });
check('unavailable explicit trainer fails closed', () => assert.strictEqual(unavailableB.status, 'TRAINER_REASSIGNMENT_REQUIRED'));
check('attendance does not synthesize a replacement trainer', () => { assert.strictEqual(unavailableB.trainer, null); assert.strictEqual(unavailableB.trainerEmployeeId, ''); });
check('direct unauthorized assignment write is denied', () => { includes(rules, 'match /orienteeManualAssignments/{assignmentId}'); includes(rules, 'allow write: if false;'); includes(repositorySource, "httpsCallable(cloudFunctions, 'traineeAttendanceApi')"); assert(!repositorySource.includes('setDoc(assignmentRef'));; });
check('direct attendance Firestore mutation is denied', () => { includes(rules, 'match /traineeAttendance/{document=**}'); includes(rules, 'match /traineeAttendanceSecrets/{document=**}'); });
check('Educational Activities QR contract remains unchanged', () => {
  const sha256Text = (value) => crypto.createHash('sha256').update(String(value || '').replace(/\r\n/g, '\n'), 'utf8').digest('hex').toUpperCase();
  const fileHash = (name) => sha256Text(['app/EducationalActivityQrDisplayScreen.tsx', 'app/EducationalActivityQrScannerScreen.tsx'].includes(name)
    ? require('./helpers/premium-dark-legacy-presentation.cjs').restoreReviewedPresentationText(name, read(name)) : read(name));
  const sliceHash = (source, startMarker, endMarker) => {
    const start = source.indexOf(startMarker);
    const end = source.indexOf(endMarker, start + startMarker.length);
    assert(start >= 0, `Missing QR contract start marker: ${startMarker}`);
    assert(end > start, `Missing QR contract end marker: ${endMarker}`);
    return sha256Text(source.slice(start, end));
  };

  const unchangedQrFiles = {
    'app/EducationalActivityQrDisplayScreen.tsx': 'A9B4B8A75282325FBC0D4179350A2D0D97D95C61A241212E2037DBDACD403054',
    'app/EducationalActivityQrScannerScreen.tsx': 'A9598B5A9044163A56FA4F3FD50DC99598256E809BA470A141D9FC44CC9E7864',
    'app/educationalActivities/EducationalQrCode.tsx': '29C71D67DB27F062C28803904424B3B4CA9D051DE940BA8869D4CBA550E4AF62',
    'app/educationalActivities/educationalAttendanceQr.ts': 'DC7FC93054DE0D5D12CBEFFFDBCFB2F7C748952A9FD1AB479A9E87A663C69A3D',
    'app/educationalActivities/educationalQrEncoder.ts': '9B667FA4A54BC513AC58017118AAFF8ECEF975C94650CFCE53F3C9D87CF12B2A',
    'functions/educationalActivityV2.js': '3D03159A5E08C20C17016DA9C56E5EAAFECCF92D8E0BB6C18448A6FDE289B0E5',
  };
  for (const [name, expectedHash] of Object.entries(unchangedQrFiles)) {
    assert.strictEqual(fileHash(name), expectedHash, `${name} QR source changed`);
  }

  assert.strictEqual(
    sliceHash(educationClientSource, 'export async function getEducationalSessionQr(sessionId: string, user?: any) {', 'export async function updateEducationalManualAttendance('),
    'D51222CE1645A3E6017C1664E1722AF7B632F2A18F55EA05CC9D6871C286E338',
    'Education client QR service contract changed',
  );

  const backendQrSlices = [
    ['function parseEducationalQrPayload(payload) {', 'function qrCheckInEligibility({', '51DF4A7EEC1E7339010A19FB14B0BCBCBD2F39476C1555B790987FB62A9E9894'],
    ['function qrCheckInEligibility({', 'function deterministicId(...parts) {', '0C961BB019B3A747C5833964758AC15CD96234ED9430767CBEBF01C6D81C9B6B'],
    ['function qrAccessAllowed(activityStatus, sessionStatus) {', 'function requestDecisionHistory(data = {}) {', '603AD0F92FC4324E94CD8A204ABB88E02E18270114ACD1C28430C24230965F7B'],
    ['  async function ensureQrSecret(session, actor, regenerate = false) {', '  async function writeNotification({', '31CC55A85DF230CCA890E8D348FB4F212AD78E22E957FB313450169EDF356094'],
    ['  const getEducationalSessionQr = onEducationalCall(async (data, context) => {', '  const updateEducationalManualAttendance = onEducationalCall(async (data, context) => {', 'B4E852A77A3A2E8E07E5EDC129ED0B6283F7C028BC7A7FBF4BD8A2474EF3014A'],
  ];
  for (const [startMarker, endMarker, expectedHash] of backendQrSlices) {
    assert.strictEqual(sliceHash(educationSource, startMarker, endMarker), expectedHash, `Education backend QR contract changed at ${startMarker}`);
  }
});
check('existing Educator Hub matching behavior is preserved', () => { assert.strictEqual(base.status, 'matched'); includes(educatorHubSource, 'buildDutyContextForTrainee'); });
check('existing Events Wave 3 authority is not used as attendance state', () => { assert(!attendanceSource.includes('shiftEventMutation')); includes(attendanceSource, 'immutableProjection: true'); includes(educatorHubSource, 'Attendance-linked Early Leave is managed from Orientee Attendance'); });
check('separate DSTA1 namespace is used', () => { assert.strictEqual(QR_NAMESPACE, 'DSTA1'); assert.strictEqual(QR_BUNDLE_SIZE, 6); assert(!attendanceSource.includes('EAQR')); });
check('all Attendance QR tokens remain exactly 15 seconds with zero overlap', () => {
  assert.strictEqual(QR_TOKEN_MS, 15000);
  assert.strictEqual(QR_TOKEN_OVERLAP_MS, 0);
});
check('QR bundle rotates locally without Firestore rotation writes', () => { includes(displaySource, 'setInterval'); includes(displaySource, 'bundle.tokens.find'); assertNoOnSnapshotCall(displaySource); });
check('preview and confirm revalidate authenticated trainee identity', () => { includes(attendanceSource, 'Attendance confirmation is available to orientees only'); includes(attendanceSource, 'confirmation belongs to another account'); });
check('exact trainer actor identity is audited', () => { includes(attendanceSource, 'effectiveTrainerAuthUid'); includes(attendanceSource, 'approvedByAuthUid: clean(existing?.earlyLeaveDecisionByAuthUid, 200) || effectiveTrainerAuthUid'); });
check('manual reassignment is revision guarded and audited', () => { includes(attendanceSource, 'expectedRevision'); includes(attendanceSource, 'orienteeManualAssignmentAudits'); includes(attendanceSource, 'systemSignals'); });
check('attendance writes are revision guarded and audited', () => { includes(attendanceSource, 'traineeAttendanceAudits'); includes(attendanceSource, 'revision,'); includes(attendanceSource, 'lastClientRequestId'); });
check('normal checkout cannot bypass Early Leave', () => includes(attendanceSource, 'Normal check-out opens when the shift ends. Leaving early requires preceptor approval.'));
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
  includes(attendanceSource, 'Orientee Attendance Auto Checkout notification error:');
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
  assertNoOnSnapshotCall(attendanceSource);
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

const nineCoverageDocs = [
  {
    id: `${dateKey}_ambulatory`,
    date: dateKey,
    rosterType: 'ambulatory',
    coverageStaff: [
      { employeeId: 'T9OL', employeeName: 'Trainee 9OL', shiftCode: '9OL', rosterType: 'ambulatory', sourceRosterType: 'ambulatory', shift: 'admin', date: dateKey },
      { employeeId: 'T9OR', employeeName: 'Trainee 9OR', shiftCode: '9OR', rosterType: 'ambulatory', sourceRosterType: 'ambulatory', shift: 'admin', date: dateKey },
      { employeeId: 'T9OS', employeeName: 'Trainee 9OS', shiftCode: '9OS', rosterType: 'ambulatory', sourceRosterType: 'ambulatory', shift: 'admin', date: dateKey },
      { employeeId: 'T9OH', employeeName: 'Trainee 9OH', shiftCode: '9OH', rosterType: 'ambulatory', sourceRosterType: 'ambulatory', shift: 'admin', date: dateKey },
      { employeeId: 'P9', employeeName: 'Ambulatory 9P', shiftCode: '9P', rosterType: 'ambulatory', sourceRosterType: 'ambulatory', shift: 'admin', date: dateKey },
      { employeeId: 'DA9', employeeName: 'Ambulatory 9DA', shiftCode: '9DA', rosterType: 'ambulatory', sourceRosterType: 'ambulatory', shift: 'admin', date: dateKey },
    ],
  },
  {
    id: `${dateKey}_cc`,
    date: dateKey,
    rosterType: 'cc',
    coverageStaff: [
      { employeeId: 'WRONG9P', employeeName: 'CC 9P', shiftCode: '9P', rosterType: 'cc', sourceRosterType: 'cc', shift: 'admin', date: dateKey },
    ],
  },
];
const nineRelationships = resolveRelationships({ coverageDocs: nineCoverageDocs, manualAssignments: [], locks: [], dateKey, canonicalEmployeeId });
const nineByCode = new Map(nineRelationships.map((item) => [String(item.entry?.shiftCode || item.entry?.orienteeCode || '').toUpperCase(), item]));

check('9OL 9OR 9OS and 9OH prefixes are canonical 9-hour Ambulatory trainee codes without changing other 9-duty codes', () => {
  for (const code of ['9OL', '9OL2', '9OR', '9ORX', '9OS', '9OS1', '9OH', '9OH7']) {
    assert.strictEqual(isOrienteeCode(code), true, code);
    const classified = classifyScheduleCode(code, { rosterType: 'ambulatory' });
    assert.strictEqual(classified.isOrientee, true, code);
    assert.strictEqual(classified.shift, 'day', code);
    assert.strictEqual(classified.durationHours, 9, code);
    assert.strictEqual(classified.area, 'ambulatory', code);
  }
  assert.strictEqual(isOrienteeCode('9P'), false);
  assert.strictEqual(isOrienteeCode('9DA'), false);
  assert.strictEqual(isOrienteeCode('9O'), false);
  assert.strictEqual(classifyScheduleCode('9O', { rosterType: 'ambulatory' }).classification, 'nine_duty');
});
check('9OL targets the unique Ambulatory 9P and never a same-code trainer from another roster', () => {
  const target = resolveOrienteeTrainerTarget({ orienteeCode: '9OL22', sourceRosterType: 'ambulatory' });
  assert.strictEqual(target.derivedTargetTrainerCode, '9P');
  assert.strictEqual(target.targetArea, 'ambulatory');
  assert.strictEqual(target.targetShift, 'day');
  assert.strictEqual(target.targetDurationHours, 9);
  const relationship = nineByCode.get('9OL');
  assert(relationship);
  assert.strictEqual(relationship.trainerEmployeeId, 'p9');
  assert.strictEqual(relationship.status, 'matched');
});
check('9OR targets the unique Ambulatory 9DA', () => {
  const target = resolveOrienteeTrainerTarget({ orienteeCode: '9OR', sourceRosterType: 'ambulatory' });
  assert.strictEqual(target.derivedTargetTrainerCode, '9DA');
  const relationship = nineByCode.get('9OR');
  assert(relationship);
  assert.strictEqual(relationship.trainerEmployeeId, 'da9');
  assert.strictEqual(relationship.status, 'matched');
});
check('legacy 9O rows already stored in coverageStaff are promoted into the trainee population without a data backfill', () => {
  assert.strictEqual(nineRelationships.length, 4);
  for (const code of ['9OL', '9OR', '9OS', '9OH']) assert(nineByCode.has(code));
  includes(matchingSource, 'legacyCoverageOrientees');
  includes(educatorHubSource, "coverageArray(coverage, ['coverageStaff'])");
  includes(educatorHubSource, 'if (isOrienteeCode(member?.orienteeCode || coverageMemberCode(member))) return;');
});
check('9OS and 9OH are standalone trainees with no synthesized trainer and 07:00-16:00 attendance windows', () => {
  for (const code of ['9OS', '9OH']) {
    const relationship = nineByCode.get(code);
    assert(relationship);
    assert.strictEqual(relationship.selfAttendanceAllowed, true);
    assert.strictEqual(relationship.status, 'SELF_ATTENDANCE');
    assert.strictEqual(relationship.trainer, null);
    assert.strictEqual(relationship.trainerEmployeeId, '');
    assert.strictEqual(relationship.context.targetArea, 'ambulatory');
    assert.strictEqual(relationship.context.targetShift, 'day');
    const nineTimes = scheduleTimes(relationship);
    assert.strictEqual(nineTimes.startTime, '07:00');
    assert.strictEqual(nineTimes.endTime, '16:00');
  }
  includes(scheduleCodeSource, 'targetResolutionType: "self_attendance"');
});
check('direct attendance remains authenticated to the trainee while QR mode preserves standalone 9OS or 9OH self attendance', () => {
  includes(attendanceSource, 'if (action === "self_attendance") return handleSelfAttendance(payload, currentActor);');
  includes(attendanceSource, 'ownTraineeRelationship(authority, currentActor, sessionId)');
  includes(attendanceSource, 'resolveAttendanceVerificationMethod(relationship, action, verificationSettings, verificationSecret)');
  includes(attendanceSource, 'isIndependentSelfAttendanceRelationship(relationship)');
  includes(attendanceSource, 'ATTENDANCE_VERIFICATION_DEFAULT_MODE = "DIRECT"');
  includes(attendanceSource, 'QR verification is required for this ${action === "check_in" ? "check-in" : "check-out"}.');
});
check('self check-in keeps fail-closed Auto Checkout scheduling before its attendance transaction', () => {
  const start = attendanceSource.indexOf('async function handleSelfAttendance');
  const scheduleAt = attendanceSource.indexOf('await scheduleAutoCheckoutTask({ sessionId: relationship.sessionId, dueAtMs });', start);
  const transactionAt = attendanceSource.indexOf('const result = await db.runTransaction(async (transaction) => {', start);
  assert(start >= 0 && scheduleAt > start && transactionAt > scheduleAt);
  includes(attendanceSource, 'checkInMethod: isIndependentSelfAttendanceRelationship(relationship) ? "self_attendance" : "direct_attendance"');
  includes(attendanceSource, 'checkoutMethod: isIndependentSelfAttendanceRelationship(relationship) ? "self_attendance" : "direct_attendance"');
  includes(attendanceSource, 'authorityMode: isIndependentSelfAttendanceRelationship(relationship) ? "self_attendance" : "direct_attendance"');
});
check('self attendance preserves authoritative windows lateness justification audit and Auto Checkout lifecycle', () => {
  includes(attendanceSource, 'attendanceStateAllows(action, existing, relationship, lifecycleAtMs, HttpsError)');
  includes(attendanceSource, 'capturedLateness.isLate && !lateJustification');
  includes(attendanceSource, 'Justification is required for a late check-in.');
  includes(attendanceSource, 'writeCheckInAttemptAudit(checkInAttempt)');
  includes(attendanceSource, 'autoCheckoutDueAtMs: times.endMs + NORMAL_CHECKOUT_WINDOW_MINUTES * 60 * 1000');
  assert.strictEqual(attendanceStateAllows('check_in', null, nineByCode.get('9OS'), scheduleTimes(nineByCode.get('9OS')).startMs - 30 * 60000, TestHttpsError), undefined);
  assert.strictEqual(attendanceStateAllows('check_out', { status: 'CHECKED_IN' }, nineByCode.get('9OS'), scheduleTimes(nineByCode.get('9OS')).endMs, TestHttpsError), undefined);
});
check('self-attendance trainees cannot be manually assigned a trainer and do not gain trainer Early Leave controls', () => {
  includes(attendanceSource, 'This independent orientee duty does not use a preceptor assignment.');
  includes(traineeScreenSource, 'const earlyLeaveOpen = !independentRotation');
  includes(traineeScreenSource, "{!independentRotation && !terminal && beforeShiftEnd && requestStatus === 'PENDING'");
  includes(traineeScreenSource, "{!independentRotation && !terminal && beforeShiftEnd && requestStatus === 'APPROVED_WAITING_SCAN'");
});
check('self-attendance client uses direct premium controls with no QR mutation path', () => {
  includes(typesSource, 'selfAttendanceAllowed: boolean;');
  includes(serviceSource, "'self_attendance', input");
  includes(traineeScreenSource, 'INDEPENDENT ROTATION');
  includes(traineeScreenSource, 'Self attendance');
  includes(traineeScreenSource, 'no QR scan needed');
  includes(traineeScreenSource, 'onSelfCheckIn(session)');
  includes(traineeScreenSource, 'onSelfCheckOut(session)');
  includes(traineeScreenSource, 'LATE CHECK-IN');
});
check('9O trainee support adds no listener polling native dependency or Function export', () => {
  assertNoOnSnapshotCall(matchingSource);
  assertNoOnSnapshotCall(traineeScreenSource);
  assert(!traineeScreenSource.includes('expo-location'));
  assert(!indexSource.includes('selfAttendanceApi'));
});

console.log(`\nTrainee Attendance Wave: ${passes.length} PASS, 0 FAIL`);
