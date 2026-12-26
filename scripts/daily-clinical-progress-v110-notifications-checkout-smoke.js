'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const source = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');
const domain = require('../functions/shared/domain/dailyClinicalProgress');

let pass = 0;
function check(name, run) {
  try {
    run();
    pass += 1;
    console.log(`PASS ${String(pass).padStart(2, '0')} ${name}`);
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
}

const index = source('functions/index.js');
const attendance = source('functions/traineeAttendance.js');
const educatorHub = source('functions/educatorHub.js');
const notificationContract = source('functions/notificationContract.js');
const routing = source('app/notifications/notificationRouting.ts');
const alerts = source('app/notifications/alertPresentation.ts');
const attendanceScreen = source('app/TraineeAttendanceScreen.tsx');
const qrScreen = source('app/TraineeAttendanceQrScannerScreen.tsx');
const progressScreen = source('app/dailyClinicalProgress/DailyClinicalProgressScreen.tsx');
const service = source('app/educatorHub/educatorHubService.ts');

function functionSource(name, nextName) {
  const start = index.indexOf(`function ${name}`);
  const plainEnd = index.indexOf(`function ${nextName}`, start + 1);
  const asyncEnd = index.indexOf(`async function ${nextName}`, start + 1);
  const candidates = [plainEnd, asyncEnd].filter((value) => value >= 0);
  const end = Math.min(...candidates);
  const normalizedEnd = asyncEnd >= 0 && asyncEnd < plainEnd ? asyncEnd : (asyncEnd >= 0 && plainEnd === asyncEnd + 6 ? asyncEnd : end);
  assert(start >= 0 && normalizedEnd > start, `Could not isolate ${name}`);
  return index.slice(start, normalizedEnd);
}

console.log('='.repeat(100));
console.log(' DUTYSYNC DAILY STATISTICS AND EVALUATION v1.2.0 - REMINDERS + EDUCATOR SUMMARY + CHECKOUT GATE SMOKE');
console.log('='.repeat(100));

check('Reminder scheduler runs exactly at 06:00 and 18:00 Riyadh', () => {
  const start = index.indexOf('exports.dailyOrienteeEducationMatchingReminder');
  const end = index.indexOf('exports.dailyPersonnelWorkflowNotifications', start);
  const block = index.slice(start, end);
  assert.match(block, /schedule\("0 6,18 \* \* \*"\)/);
  assert.match(block, /timeZone\("Asia\/Riyadh"\)/);
  assert.match(block, /runDailyClinicalProgressReminderSweep\(scheduledAt\)/);
});

check('06:00 rechecks every unresolved trainee from the previous clinical day', () => {
  assert.match(index, /clinicalDate = hour === 6 \? addDaysIsoDate\(runDate, -1\) : runDate/);
  assert.match(index, /expectedShift = hour === 18 \? 'Day' : ''/);
  assert.match(index, /06:00 rechecks every unresolved trainee/);
});

check('18:00 evaluates the current clinical day Day shift', () => {
  assert.match(index, /slot = hour === 6 \? '06:00' : '18:00'/);
  assert.match(index, /expectedShift && String\(row\?\.shift \|\| ''\)\.trim\(\) !== expectedShift/);
});

check('Legacy Education matching reminder remains 06:00 only', () => {
  const start = index.indexOf('exports.dailyOrienteeEducationMatchingReminder');
  const end = index.indexOf('exports.dailyPersonnelWorkflowNotifications', start);
  const block = index.slice(start, end);
  assert.match(block, /if \(riyadhHour\(scheduledAt\) !== 6\) return null/);
});

check('07:30 Educator summary reuses the existing personnel scheduler without changing personnel reminder times', () => {
  const start = index.indexOf('exports.dailyPersonnelWorkflowNotifications');
  const end = index.indexOf('exports.sendPushOnNotificationCreated', start);
  const block = index.slice(start, end);
  assert.match(block, /schedule\("30 7,8,11,13,14 \* \* \*"\)/);
  assert.match(block, /if \(riyadhHour\(scheduledAt\) === 7\)/);
  assert.match(block, /runDailyClinicalEducatorQueueSummary\(scheduledAt\)/);
  assert.match(block, /return null;/);
  assert.match(block, /runDailyPersonnelNotifications\(\{ db, admin, now: scheduledAt \}\)/);
});

check('07:30 summary uses the authoritative pending Educator counter and sends nothing when zero', () => {
  assert.match(index, /db\.collection\('educatorHub'\)\.doc\('dailyClinicalProgress'\)\.get\(\)/);
  assert.match(index, /pendingEducatorCount/);
  assert.match(index, /if \(!pendingEducator\) return \{ dateKey, pendingEducator: 0, recipients: 0, sent: 0 \}/);
});

check('07:30 recipients are every effective 9D staff member plus 8994 only on a 9-prefixed code', () => {
  assert.match(index, /applyOperationalLocksToDutySnapshot\(buildDutyRosterSnapshot\(coverageDocs\), locks, canonicalEmployeeId\)/);
  assert.match(index, /isEducation9DCode\(code\) \|\| \(employeeId === '8994' && code\.startsWith\('9'\)\)/);
});

check('07:30 recipient rule executes exactly for 9D staff and conditional 8994', () => {
  const body = functionSource('dailyClinicalEducatorSummaryRecipients', 'runDailyClinicalEducatorQueueSummary');
  const snapshot = { staff: [
    { employeeId: '1001', shiftCode: '9D1' },
    { employeeId: '1002', shiftCode: '9P' },
    { employeeId: '8994', shiftCode: '9X' },
    { employeeId: '2000', shiftCode: '9X' },
  ] };
  const fn = Function('applyOperationalLocksToDutySnapshot', 'buildDutyRosterSnapshot', 'canonicalEmployeeId', 'eventRecipientId', 'isEducation9DCode', `${body}; return dailyClinicalEducatorSummaryRecipients;`)(
    (value) => value,
    () => snapshot,
    (value) => String(value || ''),
    (value) => String(value || '').trim(),
    (value) => /^9D\d+$/.test(String(value || '').trim().toUpperCase()),
  );
  assert.deepEqual(fn([snapshot], []).map((item) => item.employeeId).sort(), ['1001', '8994']);
  snapshot.staff[2].shiftCode = 'A';
  assert.deepEqual(fn([snapshot], []).map((item) => item.employeeId).sort(), ['1001']);
});

check('07:30 sends one deterministic Educator-queue notification per recipient', () => {
  assert.match(index, /daily-progress:educator-summary:\$\{dateKey\}:07:30:\$\{recipient\.employeeId\}/);
  assert.match(index, /pendingEducator === 1/);
  assert.match(index, /evaluations are waiting for Educator review/);
  assert.match(index, /dailyClinicalAudience: 'educator'/);
  assert.match(index, /pendingEducatorCount: pendingEducator/);
});

check('Educator summary deep-links to the existing Clinical Progress workspace without an OTA change', () => {
  assert.match(routing, /audience === 'educator'/);
  assert.match(routing, /route: 'EducatorHub'/);
  assert.match(routing, /mode: 'clinicalProgress'/);
});

check('Reminder sweep uses roster truth plus operational locks', () => {
  assert.match(index, /buildDutyRosterSnapshot\(coverageDocs\)/);
  assert.match(index, /applyOperationalLocksToDutySnapshot/);
  assert.match(index, /shiftEventOperationalLocks/);
  assert.match(index, /resolveTargetContext/);
});

check('Reminder candidates are restricted to active trainees', () => {
  assert.match(index, /resolveDailyClinicalReminderDirectory\(employeeId\)/);
  assert.match(index, /directoryData\.orienteeActive === false/);
});

check('Any active Trainee Event on the clinical day suppresses the trainee reminder', () => {
  assert.match(index, /collection\('educatorHub'\)\.doc\('traineeEvents'\)\.collection\('events'\)/);
  assert.match(index, /where\('affectedDates', 'array-contains', dateKey\)/);
  assert.match(index, /status \|\| 'active'/);
  assert.match(index, /dailyClinicalReminderHasEvent\(activeEvents, employeeId, directory\)/);
  assert.match(index, /skippedEvent \+= 1/);
});

check('Event exclusion matches either employee identity or trainee directory identity', () => {
  const body = functionSource('dailyClinicalReminderHasEvent', 'dailyClinicalReminderRequirement');
  const eventRecipientId = (value) => String(value || '').trim().replace(/^0+/, '') || '';
  const fn = Function('eventRecipientId', `${body}; return dailyClinicalReminderHasEvent;`)(eventRecipientId);
  const directory = { id: 'dir-20517', data: () => ({ orienteeId: '20517' }) };
  assert.equal(fn([{ orienteeId: '20517' }], '20517', directory), true);
  assert.equal(fn([{ directoryId: 'DIR-20517' }], '20517', directory), true);
  assert.equal(fn([{ orienteeId: '99999', directoryId: 'other' }], '20517', directory), false);
});

check('Reminder eligibility does not depend on attendance check-in', () => {
  const start = index.indexOf('async function runDailyClinicalProgressReminderSweep');
  const end = index.indexOf('function dailyClinicalEducatorSummaryRecipients', start);
  const block = index.slice(start, end);
  assert.doesNotMatch(block, /attendanceSessions|check_in|checkedIn|checkInAt/);
});

check('Started Draft does NOT suppress reminder', () => {
  assert.equal(domain.isDailyClinicalSubmittedStatus('draft'), false);
});

check('Returned to trainee does NOT suppress reminder', () => {
  assert.equal(domain.isDailyClinicalSubmittedStatus('returned_to_trainee'), false);
});

check('Not started does NOT count as submitted', () => {
  assert.equal(domain.isDailyClinicalSubmittedStatus(''), false);
});

check('Submitted to trainer suppresses reminder and unlocks checkout', () => {
  assert.equal(domain.isDailyClinicalSubmittedStatus('pending_trainer'), true);
});

check('Returned to trainer remains trainee-complete', () => {
  assert.equal(domain.isDailyClinicalSubmittedStatus('returned_to_trainer'), true);
});

check('Submitted directly to Educator suppresses reminder and unlocks checkout', () => {
  assert.equal(domain.isDailyClinicalSubmittedStatus('pending_educator'), true);
});

check('Finalized remains submitted', () => {
  assert.equal(domain.isDailyClinicalSubmittedStatus('finalized'), true);
});

check('Reminder copy explicitly requires completion and submit', () => {
  assert.match(index, /Complete and submit it before check-out/);
  assert.match(index, /Complete and resubmit it before check-out/);
});

check('Reminder notification is deterministic per clinical date, slot and trainee', () => {
  assert.match(index, /daily-progress:reminder:\$\{clinicalDate\}:\$\{slot\}:\$\{employeeId\}/);
  assert.match(index, /createNotificationOnce\(/);
});

check('Daily Clinical Progress has a canonical notification type', () => {
  assert.match(notificationContract, /"daily_clinical_progress"/);
  assert.match(notificationContract, /daily_progress: "daily_clinical_progress"/);
  assert.match(notificationContract, /daily_clinical_progress: \["DailyClinicalProgress", "MyEvaluationDetails", "EducatorHub", "Alerts"\]/);
});

check('Trainer gets a notification immediately after trainee submit', () => {
  assert.match(educatorHub, /daily-progress:\$\{recordId\}:trainer/);
  assert.match(educatorHub, /submitted Daily Statistics and Evaluation for your review/);
  assert.match(educatorHub, /audience: 'trainer'/);
});

check('Notification normalization preserves Daily Clinical routing context', () => {
  assert.match(routing, /recordId: text\(data\?\.recordId \|\| data\?\.data\?\.recordId\)/);
  assert.match(routing, /dateKey: text\(data\?\.dateKey \|\| data\?\.data\?\.dateKey\)/);
  assert.match(routing, /dailyClinicalAudience: text\(data\?\.dailyClinicalAudience \|\| data\?\.data\?\.dailyClinicalAudience \|\| data\?\.audience\)\.toLowerCase\(\)/);
});

check('Trainer notification deep-links to the captured review', () => {
  assert.match(routing, /audience === 'trainer' && recordId/);
  assert.match(routing, /route: 'MyEvaluationDetails'/);
  assert.match(routing, /trainerReviewId: recordId/);
});

check('Trainee reminder deep-links to Daily Clinical Progress date', () => {
  assert.match(routing, /route: 'DailyClinicalProgress'/);
  assert.match(routing, /dateKey/);
  assert.match(alerts, /Daily Statistics & Evaluation/);
});

check('Daily Clinical Progress can open today or the immediately preceding clinical day', () => {
  assert.match(educatorHub, /Daily Statistics and Evaluation can only be opened for today or the immediately preceding clinical day/);
  assert.match(service, /loadDailyClinicalProgressHome\(dateKey = ''\)/);
  assert.match(service, /openDailyClinicalProgress\(dateKey = ''\)/);
  assert.match(progressScreen, /route\?\.params\?\.dateKey/);
});

check('Direct trainee checkout reads Daily Clinical Progress inside the attendance transaction', () => {
  assert.match(attendance, /action === "check_out" \? await dailyClinicalCheckoutGate\(currentActor, relationship\) : null/);
  assert.match(attendance, /dailyProgressGate \? transaction\.get\(dailyProgressGate\.ref\) : null/);
  assert.match(attendance, /assertDailyClinicalCheckoutReady\(dailyProgressSnapshot, dailyProgressGate\)/);
});

check('QR trainee checkout reads Daily Clinical Progress inside the attendance transaction', () => {
  const occurrences = (attendance.match(/assertDailyClinicalCheckoutReady\(dailyProgressSnapshot, dailyProgressGate\)/g) || []).length;
  assert.equal(occurrences, 2);
  assert.match(attendance, /if \(dailyProgressGate\) reads\.push\(transaction\.get\(dailyProgressGate\.ref\)\)/);
});

check('Checkout block is server authoritative and carries clinical date + status', () => {
  assert.match(attendance, /code: "daily_clinical_progress_required"/);
  assert.match(attendance, /dateKey: gate\.dateKey/);
  assert.match(attendance, /status: status \|\| "not_started"/);
  assert.match(attendance, /Complete and submit your Daily Statistics and Evaluation before checking out/);
});

check('Checkout gate uses the attendance clinical day, not device today', () => {
  assert.match(attendance, /dateKey = clean\(relationship\?\.context\?\.date, 20\)/);
  assert.match(attendance, /dailyClinicalProgressRecordId\(directoryId, dateKey\)/);
});

check('Direct checkout block offers premium completion route', () => {
  assert.match(attendanceScreen, /CHECK-OUT REQUIREMENT/);
  assert.match(attendanceScreen, /Complete Daily Statistics and Evaluation/);
  assert.match(attendanceScreen, /navigation\.navigate\('DailyClinicalProgress'/);
});

check('QR checkout block offers the same completion route', () => {
  assert.match(qrScreen, /Statistics and evaluation required/);
  assert.match(qrScreen, /Complete Daily Statistics and Evaluation/);
  assert.match(qrScreen, /navigation\.navigate\('DailyClinicalProgress'/);
});

check('Auto checkout safety closure is not coupled to Daily Clinical Progress', () => {
  const autoStart = attendance.indexOf('function createTraineeAttendanceAutoCheckoutFunctions');
  const autoEnd = attendance.indexOf('function createTraineeAttendanceHandler', autoStart);
  assert(autoStart >= 0 && autoEnd > autoStart, 'Auto checkout function block not found');
  const block = attendance.slice(autoStart, autoEnd);
  assert.doesNotMatch(block, /dailyClinicalCheckoutGate|assertDailyClinicalCheckoutReady/);
});

check('End-user feature name is Daily Statistics and Evaluation and technical explanations are removed', () => {
  const homeCard = source('app/dailyClinicalProgress/DailyClinicalProgressHomeCard.tsx');
  const educatorWorkspace = source('app/dailyClinicalProgress/ClinicalProgressWorkspace.tsx');
  const trainerDetail = source('app/educatorHub/TraineeReviewDetailsView.tsx');
  const trainerWorkspace = source('app/educatorHub/TraineeReviewsWorkspace.tsx');
  assert.match(homeCard, /Daily Statistics and Evaluation/);
  assert.match(progressScreen, /DAILY STATISTICS AND EVALUATION/);
  assert.match(educatorWorkspace, /Daily Statistics and Evaluation/);
  assert.match(trainerDetail, /DAILY STATISTICS AND EVALUATION/);
  assert.match(trainerWorkspace, /Daily Statistics and Evaluation/);
  [homeCard, progressScreen, educatorWorkspace, trainerDetail, trainerWorkspace].forEach((value) => {
    assert.doesNotMatch(value, /ROUTING LOCKED|captured trainer|revision-protected|remains here until handled|Current roster changes do not replace that owner/i);
  });
});

check('View As Daily Clinical Progress remains read-only', () => {
  assert.doesNotMatch(progressScreen, /Preview mode is read only/);
  assert.match(progressScreen, /disabled=\{viewAsPreview\}/);
  assert.match(progressScreen, /editable=\{!disabled\}/);
  assert.match(progressScreen, /disabled=\{saving \|\| viewAsPreview \|\|/);
});

check('Patch does not introduce a new Firebase Function export for reminders', () => {
  assert.doesNotMatch(index, /exports\.dailyClinicalProgressReminder/);
  assert.match(index, /exports\.dailyOrienteeEducationMatchingReminder/);
});

console.log('='.repeat(100));
console.log(` DAILY STATISTICS AND EVALUATION v1.2.0: ${pass} PASS, 0 FAIL`);
console.log(' Reminder eligibility  : NOT STARTED / DRAFT / RETURNED TO TRAINEE');
console.log(' Reminder times        : 06:00 + 18:00 / ACTIVE TRAINEE EVENT EXCLUDED');
console.log(' Educator summary      : 07:30 / 9D* + 8994 WHEN CODE STARTS 9');
console.log(' Checkout unlock       : SUBMITTED OR LATER');
console.log(' Trainer notification  : ON TRAINEE SUBMIT');
console.log(' Checkout enforcement  : DIRECT + QR SERVER TRANSACTIONS');
console.log('='.repeat(100));
