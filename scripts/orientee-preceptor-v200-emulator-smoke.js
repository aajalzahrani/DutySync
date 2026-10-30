#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Firestore Emulator is required.');
const projectId = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || '';
if (!projectId.startsWith('demo-')) throw new Error('A demo-* Firebase project is required.');

const root = path.resolve(__dirname, '..');
const admin = require(path.join(root, 'functions/node_modules/firebase-admin'));
const { createTraineeAttendanceHandler } = require(path.join(root, 'functions/traineeAttendance'));
const { createEducatorHubHandler } = require(path.join(root, 'functions/educatorHub'));
const app = admin.initializeApp({ projectId }, `orientee-v200-${Date.now()}`);
const db = admin.firestore(app);
const date = '2026-10-08';
const coverageRef = db.collection('rosterDailyCoverage').doc(`${date}_ambulatory`);
const policyRef = db.collection('systemSettings').doc('traineeAttendanceVerification');
const manualRef = db.collection('orienteeManualAssignments').doc(`${date}_fixture`);
const directoryRef = db.collection('orienteeDirectory').doc('A_FIXTURE_001');
const trainee = {
  employeeId: 'A_FIXTURE_001', employeeIdNormalized: 'A_FIXTURE_001',
  employeeName: 'Synthetic Orientee', orienteeCode: '9OL', shiftCode: '9OL',
  sourceRosterType: 'ambulatory', rosterType: 'ambulatory', sourceShift: 'day', shift: 'day',
};
const traineeV2 = {
  employeeId: 'A_FIXTURE_002', employeeIdNormalized: 'A_FIXTURE_002',
  employeeName: 'Synthetic Orientee V2', orienteeCode: '9OL', shiftCode: '9OL',
  sourceRosterType: 'ambulatory', rosterType: 'ambulatory', sourceShift: 'day', shift: 'day',
};
const preceptor = (id) => ({
  employeeId: id, employeeIdNormalized: id, employeeName: `Synthetic ${id}`,
  shiftCode: '9P', rosterType: 'ambulatory', sourceShift: 'day', shift: 'day',
});
const actors = {
  orientee: { employeeId: trainee.employeeId, employeeIdNormalized: trainee.employeeId, role: 'orientee', effectivePersonType: 'orientee', fullName: trainee.employeeName },
  manager: { employeeId: '7838', employeeIdNormalized: '7838', role: 'operation', fullName: 'Synthetic Manager' },
};
class TestHttpsError extends Error {
  constructor(code, message, details) {
    super(message);
    this.code = code;
    this.details = details;
  }
}
let nowMs = Date.parse(`${date}T07:10:00+03:00`);
const handler = createTraineeAttendanceHandler({
  admin,
  db,
  HttpsError: TestHttpsError,
  resolveAuthenticatedEmployee: async (context) => {
    const uid = context?.auth?.uid;
    if (!actors[uid]) throw new Error('Unknown synthetic actor');
    return { id: actors[uid].employeeId, callerUid: uid, data: actors[uid] };
  },
  normalizeRole: (value) => String(value || '').trim().toLowerCase(),
  canonicalEmployeeId: (value) => String(value || '').trim(),
  evaluateEmployeeAccess: () => ({ allowed: true }),
  todayIsoRiyadh: () => date,
  scheduleAutoCheckoutTask: async () => {},
  now: () => nowMs,
});
const hubHandler = createEducatorHubHandler({
  admin,
  db,
  HttpsError: TestHttpsError,
  canonicalEmployeeId: (value) => String(value || '').trim(),
  normalizeRole: (value) => String(value || '').trim().toLowerCase(),
  evaluateEmployeeAccess: () => ({ allowed: true }),
  todayIsoRiyadh: () => date,
  isEducation9DCode: (value) => /^9D\d*$/i.test(String(value || '')),
  createNotification: async () => ({ created: true }),
  scheduleDailyProgressTimeoutTask: async () => {},
});
const context = (uid) => ({ auth: { uid } });
let passed = 0;
async function check(name, action) {
  await action();
  passed += 1;
  console.log(`PASS ${String(passed).padStart(2, '0')} ${name}`);
}
async function expectCode(action, code, detailsCode) {
  await assert.rejects(action, (error) => {
    assert.equal(error.code, code);
    assert.equal(error.details?.code, detailsCode);
    return true;
  });
}
async function setMode(mode, operation, requestId) {
  return handler({ action: 'attendance_verification_mode_set', mode, operation, clientRequestId: requestId }, context('manager'));
}
async function home() {
  return handler({ action: 'trainee_home', dateKey: date }, context('orientee'));
}
async function self(sessionId, clientRequestId, lateJustification = '') {
  return handler({ action: 'self_attendance', attendanceAction: 'check_in', dateKey: date, sessionId, clientRequestId, lateJustification }, context('orientee'));
}

async function main() {
  await coverageRef.set({ date, rosterType: 'ambulatory', orienteeStaff: [trainee, traineeV2], coverageStaff: [preceptor('PFT_FIXTURE_001')] });
  await policyRef.set({ contractVersion: 2, checkInMode: 'DIRECT', checkOutMode: 'DIRECT', revision: 1 });
  const initial = await home();
  const sessionId = initial.session.sessionId;
  await check('9OL fixture resolves a unique day-shift 9P preceptor', async () => {
    assert.ok(sessionId);
    assert.equal(initial.session.trainerEmployeeId, 'PFT_FIXTURE_001');
  });
  await check('QR policy returns a structured error and writes no attendance', async () => {
    const updated = await setMode('QR', 'check_in', 'policy-qr');
    assert.equal(updated.settings.checkInMode, 'QR');
    await expectCode(() => self(sessionId, 'qr-attempt'), 'failed-precondition', 'attendance_qr_required');
    assert.equal((await db.collection('traineeAttendance').doc(sessionId).get()).exists, false);
  });
  await check('Random policy preserves independent Check Out mode', async () => {
    const updated = await setMode('RANDOM', 'check_in', 'policy-random');
    assert.equal(updated.settings.checkInMode, 'RANDOM');
    assert.equal(updated.settings.checkOutMode, 'DIRECT');
    const snapshot = await home();
    assert.equal(snapshot.verificationSettings.checkInMode, 'RANDOM');
    assert.equal(snapshot.verificationSettings.checkOutMode, 'DIRECT');
  });
  await check('Direct policy requires a structured late reason', async () => {
    await setMode('DIRECT', 'check_in', 'policy-direct');
    await expectCode(() => self(sessionId, 'late-no-reason'), 'invalid-argument', 'attendance_late_justification_required');
    assert.equal((await db.collection('traineeAttendance').doc(sessionId).get()).exists, false);
  });
  await check('valid late reason checks in once with an auditable synthetic record', async () => {
    const result = await self(sessionId, 'late-with-reason', 'Synthetic delay');
    assert.equal(result.ok, true);
    const record = (await db.collection('traineeAttendance').doc(sessionId).get()).data();
    assert.equal(record.status, 'CHECKED_IN');
    assert.equal(record.lateJustification, 'Synthetic delay');
    assert.equal(record.checkInVerificationMethod, 'DIRECT');
  });
  await check('ambiguous 9P trainers fail closed', async () => {
    await coverageRef.update({ coverageStaff: [preceptor('PFT_FIXTURE_001'), preceptor('PFT_FIXTURE_002')] });
    await assert.rejects(home(), (error) => error.code === 'failed-precondition');
  });
  await check('missing 9P trainer fails closed', async () => {
    await coverageRef.update({ coverageStaff: [] });
    await assert.rejects(home(), (error) => error.code === 'failed-precondition');
  });
  await check('manual reassignment to unavailable trainer fails closed', async () => {
    await coverageRef.update({ coverageStaff: [preceptor('PFT_FIXTURE_001')] });
    await manualRef.set({ date, status: 'active', orienteeEmployeeId: trainee.employeeId, targetArea: 'ambulatory', targetShift: 'day', trainerEmployeeId: 'MISSING_FIXTURE' });
    await assert.rejects(home(), (error) => error.code === 'failed-precondition');
  });
  await manualRef.delete();
  await db.collection('employees').doc(trainee.employeeId).set({
    authUid: 'orientee-hub', employeeId: trainee.employeeId, employeeIdNormalized: trainee.employeeId,
    role: 'orientee', effectivePersonType: 'orientee', fullName: trainee.employeeName,
    orienteeProfileRef: `orienteeDirectory/${trainee.employeeId}`,
  });
  await db.collection('employees').doc('PFT_FIXTURE_001').set({
    authUid: 'preceptor-hub', employeeId: 'PFT_FIXTURE_001', role: 'employee', fullName: 'Synthetic Preceptor',
  });
  await db.collection('employees').doc('OWNER_FIXTURE').set({
    authUid: 'owner-hub', employeeId: 'OWNER_FIXTURE', role: 'owner', fullName: 'Synthetic Owner',
  });
  await db.collection('employees').doc(traineeV2.employeeId).set({
    authUid: 'orientee-v2-hub', employeeId: traineeV2.employeeId, employeeIdNormalized: traineeV2.employeeId,
    role: 'orientee', effectivePersonType: 'orientee', fullName: traineeV2.employeeName,
    orienteeProfileRef: `orienteeDirectory/${traineeV2.employeeId}`,
  });
  await directoryRef.set({
    orienteeId: trainee.employeeId, displayName: trainee.employeeName, orienteeActive: true,
    level: 'Beginner', startDate: '2026-10-01', finishDate: '2026-12-01',
    assignedEducatorEmployeeId: 'OWNER_FIXTURE', assignedEducatorName: 'Synthetic Owner',
  });
  await db.collection('orienteeDirectory').doc(traineeV2.employeeId).set({
    orienteeId: traineeV2.employeeId, displayName: traineeV2.employeeName, orienteeActive: true,
    level: 'Beginner', startDate: '2026-10-01', finishDate: '2026-12-01',
    assignedEducatorEmployeeId: 'OWNER_FIXTURE', assignedEducatorName: 'Synthetic Owner',
  });
  const hub = (uid, action, payload = {}) => hubHandler({ action, ...payload }, context(uid));
  const comment = 'Synthetic clinical reflection with enough detail for the required review validation.';
  let recordId = '';
  await check('9OL opens a real PFT draft with the resolved 9P preceptor', async () => {
    const opened = await hub('orientee-hub', 'daily_progress_open', { dateKey: date });
    recordId = opened.record.id;
    assert.equal(opened.record.status, 'draft');
    assert.equal(opened.context.trainerEmployeeId, 'PFT_FIXTURE_001');
    assert.equal(opened.context.trainerScheduleCode, '9P');
  });
  await check('orientee saves the draft in Firestore Emulator', async () => {
    const saved = await hub('orientee-hub', 'daily_progress_save_draft', {
      recordId, shiftSatisfaction: 4, traineeReflection: comment, statistics: {}, education: {},
    });
    assert.equal(saved.record.status, 'draft');
    assert.equal(saved.record.shiftSatisfaction, 4);
  });
  await check('submission fails closed when the 9P preceptor disappears', async () => {
    await coverageRef.update({ coverageStaff: [] });
    await assert.rejects(hub('orientee-hub', 'daily_progress_submit', { recordId }), (error) => error.code === 'failed-precondition');
    assert.equal((await hub('orientee-hub', 'daily_progress_home', { dateKey: date })).record.status, 'draft');
  });
  await check('restored 9P allows submission to the preceptor queue', async () => {
    await coverageRef.update({ coverageStaff: [preceptor('PFT_FIXTURE_001')] });
    const submitted = await hub('orientee-hub', 'daily_progress_submit', { recordId });
    assert.equal(submitted.record.status, 'pending_trainer');
    assert.equal(submitted.record.trainerEmployeeId, 'PFT_FIXTURE_001');
  });
  await check('preceptor approval advances the same record to Educator review', async () => {
    const approved = await hub('preceptor-hub', 'daily_progress_trainer_decide', {
      recordId, decision: 'approve', preceptorComment: comment, verifiedStatistics: {},
      ratings: { communication: 'average', knowledge: 'average', practical_skills: 'average', professionalism: 'average' },
      criterionComments: {},
    });
    assert.equal(approved.record.status, 'pending_educator');
  });
  await check('Educator approval finalizes the same synthetic record', async () => {
    const approved = await hub('owner-hub', 'daily_progress_educator_decide_v3', {
      directoryId: trainee.employeeId, recordId, decision: 'approve', educatorComment: comment,
      preceptorQuality: { assignmentQuality: 2, statisticsAccuracy: 2, preceptorComments: 2, feedback: '' },
    });
    assert.equal(approved.record.status, 'finalized');
    const reopened = await hub('orientee-hub', 'daily_progress_home', { dateKey: date });
    assert.equal(reopened.record.status, 'finalized');
  });
  let recordIdV2 = '';
  await check('new client completes an independent Preceptor-reviewed submission', async () => {
    const opened = await hub('orientee-v2-hub', 'daily_progress_open', { dateKey: date });
    recordIdV2 = opened.record.id;
    await hub('orientee-v2-hub', 'daily_progress_save_draft', {
      recordId: recordIdV2, shiftSatisfaction: 5, traineeReflection: comment, statistics: {}, education: {},
    });
    await hub('orientee-v2-hub', 'daily_progress_submit', { recordId: recordIdV2 });
    const reviewed = await hub('preceptor-hub', 'daily_progress_trainer_decide', {
      recordId: recordIdV2, decision: 'approve', preceptorComment: comment, verifiedStatistics: {},
      ratings: { communication: 'average', knowledge: 'average', practical_skills: 'average', professionalism: 'average' },
      criterionComments: {},
    });
    assert.equal(reviewed.record.status, 'pending_educator');
  });
  await check('new client final approval fails closed without Preceptor quality', async () => {
    await assert.rejects(hub('owner-hub', 'daily_progress_educator_decide_v3', {
      directoryId: traineeV2.employeeId, recordId: recordIdV2, decision: 'approve', educatorComment: comment,
    }), (error) => error.code === 'invalid-argument');
    const unchanged = await hub('orientee-v2-hub', 'daily_progress_home', { dateKey: date });
    assert.equal(unchanged.record.status, 'pending_educator');
  });
  await check('new client final approval stores one assessed quality review atomically', async () => {
    const approved = await hub('owner-hub', 'daily_progress_educator_decide_v3', {
      directoryId: traineeV2.employeeId, recordId: recordIdV2, decision: 'approve', educatorComment: comment,
      preceptorQuality: {
        assignmentQuality: 2,
        statisticsAccuracy: 1,
        preceptorComments: 2,
        feedback: 'Synthetic improvement feedback.',
      },
    });
    assert.equal(approved.record.status, 'finalized');
    const traineeKey = `t_${crypto.createHash('sha256').update(traineeV2.employeeId, 'utf8').digest('hex').slice(0, 40)}`;
    const stored = (await db.collection('educatorHub').doc('dailyClinicalProgress')
      .collection('trainees').doc(traineeKey).collection('items').doc(recordIdV2).get()).data();
    assert.equal(stored.preceptorQualityReviewState, 'assessed');
    assert.equal(stored.preceptorQualityContractVersion, 3);
    const quality = await db.collection('educatorHub').doc('qualityReports').collection('records').get();
    assert.equal(quality.size, 2);
    assert.equal(quality.docs.filter(doc => doc.data().recordId === recordIdV2)[0].data().ratings.statisticsAccuracy, 1);
  });
  console.log(`Orientee/Preceptor v2.0.0 Firestore Emulator: ${passed}/${passed} PASS`);
}

main().then(() => app.delete(), async (error) => {
  console.error(error);
  await app.delete();
  process.exitCode = 1;
});
