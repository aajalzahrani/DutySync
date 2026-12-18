#!/usr/bin/env node
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const attendance = read('functions/traineeAttendance.js');
const scheduleCodesSource = read('functions/shared/domain/scheduleCodes.js');
const scheduleCodes = require(path.join(ROOT, 'functions/shared/domain/scheduleCodes.js'));
const hub = read('functions/educatorHub.js');
const summative = read('functions/educatorSummative.js');
const matching = read('functions/orienteeMatching.js');
const hubHome = read('app/educatorHub/EducatorHubHomeCard.tsx');
const hubScreen = read('app/EducatorHubScreen.tsx');
const home = read('app/HomeScreen.tsx');
const guard = read('app/viewAs/guardedFunctions.ts');
const toolCards = read('app/educatorHub/EducatorHubToolCards.tsx');
const control = read('app/TraineeAttendanceControlPanelScreen.tsx');
const scanner = read('app/TraineeAttendanceQrScannerScreen.tsx');
const indexes = read('firestore.indexes.json');
const traineeScreen = read('app/TraineeAttendanceScreen.tsx');
const service = read('app/traineeAttendance/traineeAttendanceService.ts');
const types = read('app/traineeAttendance/traineeAttendanceTypes.ts');
const rules = read('firestore.rules');
let count = 0;
function check(label, fn) { fn(); count += 1; console.log(`PASS ${String(count).padStart(2,'0')} ${label}`); }
function has(source, value) { assert(source.includes(value), `Missing: ${value}`); }
check('weekend Hub no longer accepts legacy supervisor weekend duty codes', () => {
  assert(!hub.includes('WEEKEND_EDUCATOR_HUB_CODES'));
  assert(!hubHome.includes('WEEKEND_EDUCATOR_HUB_CODES'));
  assert(!hub.includes("reason: 'weekend_duty'"));
  assert(!hubHome.includes("reason: 'weekend_duty'"));
});
check('Education weekend workweek maps Friday and Saturday to the preceding Sunday through Thursday', () => {
  assert.deepStrictEqual(scheduleCodes.educationWeekendWorkweekDateKeys('2026-09-18'), ['2026-09-13', '2026-09-14', '2026-09-15', '2026-09-16', '2026-09-17']);
  assert.deepStrictEqual(scheduleCodes.educationWeekendWorkweekDateKeys('2026-09-19'), ['2026-09-13', '2026-09-14', '2026-09-15', '2026-09-16', '2026-09-17']);
  assert.deepStrictEqual(scheduleCodes.educationWeekendWorkweekDateKeys('2026-09-20'), []);
  assert.deepStrictEqual(scheduleCodes.educationWeekendWorkweekDateKeys('bad-date'), []);
  assert.strictEqual(scheduleCodes.EDUCATION_WEEKEND_MIN_9D_DAYS, 3);
  has(scheduleCodesSource, 'educationWeekendWorkweekDateKeys');
});
check('Week A and Week B weekend eligibility are independent roster weeks', () => {
  const weekA = scheduleCodes.educationWeekendWorkweekDateKeys('2026-09-18');
  const weekB = scheduleCodes.educationWeekendWorkweekDateKeys('2026-09-25');
  assert.strictEqual(weekA.length, 5);
  assert.strictEqual(weekB.length, 5);
  assert.strictEqual(weekA.some((dateKey) => weekB.includes(dateKey)), false);
});
check('weekend server access derives 9D eligibility from five effective operational day snapshots', () => {
  has(hub, 'applyOperationalLocksToDutySnapshot');
  require('./consumption-weekend-view-behavior.cjs');
  has(hub, 'loadEffectiveEducation9DIds(dateKey, view)');
  has(hub, 'Promise.all(weekDateKeys.map((dateKey) => loadEffectiveEducation9DIds(dateKey, view)))');
  has(hub, 'education9DDays >= EDUCATION_WEEKEND_MIN_9D_DAYS');
  assert(!hub.includes('collectWeekendDutyIdsFromDutySnapshot'));
});
check('legacy Thursday and Sunday bridge is not used by Hub or Attendance authority', () => {
  assert(!hub.includes('weekendEducationBridgeDateKeys'));
  assert(!attendance.includes('weekendEducationBridgeDateKeys'));
  assert(!hubHome.includes('weekendEducationBridgeDateKeys'));
  assert(!hub.includes('thursday9DIds.has(actor.employeeId)'));
  assert(!attendance.includes('thursday9DIds.has(currentActor.employeeId)'));
});
check('Home card counts distinct 9D dates from the same weekend workweek', () => {
  has(hubHome, 'EDUCATION_WEEKEND_MIN_9D_DAYS = 3');
  has(hubHome, 'const workweek = new Set(weekDateKeys)');
  has(hubHome, 'const unique9DDates = new Set(');
  has(hubHome, 'workweek.has(item.date) && isEducation9DCode(item.shiftCode)');
  has(hubHome, 'education9DDays >= EDUCATION_WEEKEND_MIN_9D_DAYS');
});
check('weekly 9D Home card keeps the premium weekend cue', () => {
  has(hubHome, 'weekendCoverage: true');
  has(hubHome, 'WEEKEND {education9DDays}D');
  has(home, 'weekendCoverage={educatorHubHomeAccess.weekendCoverage === true}');
  has(home, 'education9DDays={educatorHubHomeAccess.education9DDays || 0}');
});
check('existing owner 8994 and 9D Hub reasons remain', () => {
  has(hub, "reason: 'owner'");
  has(hub, "reason: 'employee_8994'");
  has(hub, "reason: 'education_9d'");
});
check('check-in server window starts 30 minutes before shift and closes at end', () => { has(attendance, 'CHECK_IN_QR_EARLY_MINUTES = 30'); has(attendance, 'nowMs < checkInOpensAtMs'); has(attendance, 'nowMs >= times.endMs'); });
check('normal checkout opens at shift end not before', () => { has(attendance, 'if (nowMs < times.endMs)'); has(attendance, 'Normal check-out opens when the shift ends'); });
check('normal checkout has bounded 60 minute post-shift grace before Auto Checkout', () => { has(attendance, 'NORMAL_CHECKOUT_WINDOW_MINUTES = 60'); has(attendance, 'times.endMs + NORMAL_CHECKOUT_WINDOW_MINUTES * 60 * 1000'); has(attendance, 'window has closed'); });
check('Early Leave remains before shift end and after shift start', () => { has(attendance, 'if (nowMs < times.startMs)'); has(attendance, 'if (nowMs >= times.endMs)'); });
check('Early Leave request reason is mandatory in trainee UI and server', () => { has(traineeScreen, 'Request Early Leave'); has(traineeScreen, 'disabled={!reason.trim() || !!mutationBusy}'); has(attendance, 'if (!reason) throw new HttpsError("invalid-argument", "Reason is required.")'); });
check('Early Leave request reason stays outside compact QR and is stored server-side', () => { has(attendance, 'earlyLeaveRequestReason: reason'); has(attendance, 'traineeAttendanceQrApprovals'); has(attendance, 'reason: earlyLeaveRequest.reason'); assert(!/signCompactQr[\s\S]{0,600}(reason|earlyLeaveRequestReason)/.test(attendance)); });
check('Attendance Control API is on existing callable surface', () => { has(attendance, 'attendance_report_day'); has(attendance, 'attendance_manual_correction'); has(service, 'loadTraineeAttendanceDayReport'); has(service, 'correctTraineeAttendance'); });
check('Attendance Control access uses the same 3-day weekly Education eligibility', () => {
  has(attendance, 'ATTENDANCE_CONTROL_EMPLOYEE_ID = "8994"');
  has(attendance, 'currentActor.role === "owner"');
  has(attendance, 'today9DIds.has(currentActor.employeeId)');
  has(attendance, 'educationWeekendWorkweekDateKeys(weekendDateKey)');
  has(attendance, 'education9DDays >= EDUCATION_WEEKEND_MIN_9D_DAYS');
  has(attendance, 'eligible 9D Education staff');
});
check('weekly Education weekend access reuses education_9d authority so Attendance Control stays aligned', () => {
  has(hub, "if (weekendEducationEligibility.eligible) education9DIds.add(actor.employeeId)");
  has(attendance, 'return { reason: "education_9d", weekendWeeklyEligibility: true');
  has(hubScreen, "['owner', 'education_9d', 'employee_8994'].includes(accessReason)");
  assert(!hubScreen.includes("weekend_duty'].includes(accessReason)"));
});
check('Attendance remains a standalone fourth Clinical Assessments card', () => { has(toolCards, '<ToolCard kind="spot"'); has(toolCards, '<ToolCard kind="summative"'); has(toolCards, '<ToolCard kind="events"'); has(toolCards, '<ToolCard kind="attendance"'); });
check('Educator Hub separator source is encoding-safe', () => { assert(!hubScreen.includes('Â·')); has(hubScreen, '\\u00B7'); });
check('Attendance Home card is visible during employee View As preview', () => { has(home, "(!session.isViewAsActive || isViewAsEmployeePreview()) && !isDemoUser(user)"); has(home, '<TraineeAttendanceHomeCard user={user} navigation={navigation} />'); });
check('View As guard permits only Attendance trainer/trainee home reads', () => { has(guard, 'TRAINEE_ATTENDANCE_VIEW_AS_READ_ACTIONS'); has(guard, "'trainer_home', 'trainee_home'"); has(guard, "name === 'traineeAttendanceApi'"); assert(!/TRAINEE_ATTENDANCE_VIEW_AS_READ_ACTIONS[\s\S]{0,120}(issue_qr_bundle|preview|confirm|attendance_manual_correction)/.test(guard)); });
check('View As guard forwards selected employee context to Attendance reads', () => { has(guard, 'const attendanceRead = isTraineeAttendanceViewAsRead(name, data);'); has(guard, '!attendanceRead'); has(guard, 'viewAsPreview: preview'); });
check('Attendance backend resolves View As employee only for read-only home actions', () => { has(attendance, 'ATTENDANCE_VIEW_AS_READ_ACTIONS = new Set(["trainer_home", "trainee_home", "home_coverage"])'); has(attendance, 'viewAsConfig.ownerEmail'); has(attendance, 'db.collection("employees").doc(employeeDocumentId).get()'); has(attendance, 'viewAsPreview: true'); });
check('Attendance backend blocks View As mutations even if client guard is bypassed', () => { has(attendance, 'if (!ATTENDANCE_VIEW_AS_READ_ACTIONS.has(action))'); has(attendance, 'View As is read-only. Exit preview mode to perform this attendance action.'); });
check('Attendance View As remains read-only without duplicate preview copy', () => { assert(!traineeScreen.includes('Read-only preview')); assert(!traineeScreen.includes('READ-ONLY PREVIEW')); has(traineeScreen, 'disabled={viewAsPreview || !checkInQrAvailable}'); has(traineeScreen, 'disabled={readOnly}'); assert(!traineeScreen.includes('Â·')); assert(!traineeScreen.includes('â€“')); has(traineeScreen, '\\u00B7'); has(traineeScreen, '\\u2013'); });
check('daily report keeps expected trainees while reading existing attendance records by date', () => { has(attendance, 'authority.relationships'); has(attendance, '.where("date", "==", dateKey)'); has(attendance, 'publicSession(relationship, records.get(relationship.sessionId), serverNowMs)'); has(attendance, 'pending: rows.filter'); assert(!attendance.includes('reportAttendanceMap(authority.relationships)')); });
check('report scope is bounded', () => has(attendance, 'CONTROL_REPORT_LIMIT = 220'));
check('manual correction requires note and revision match', () => { has(attendance, 'Correction Note is required.'); has(attendance, 'currentRevision !== expectedRevision'); });
check('manual correction creates immutable before and after audit evidence', () => { has(attendance, 'action: "manual_correction"'); has(attendance, 'revisionBefore'); has(attendance, 'revisionAfter'); has(attendance, 'before,'); has(attendance, 'after,'); });
check('manual correction does not change trainee or schedule identity from client input', () => { has(attendance, 'const relationship = authority.relationships.find'); assert(!/payload\?\.traineeEmployeeId/.test(attendance)); });
check('checkout cannot precede check-in', () => has(attendance, 'Check-out cannot be earlier than check-in.'));
check('existing Early Leave status and note are preserved during time correction', () => { has(attendance, 'preserveEarlyLeave'); has(attendance, 'update.earlyLeaveReason = clean(existing?.earlyLeaveReason'); has(attendance, 'Math.ceil((times.endMs - checkOutAtMs) / 60000)'); });
check('control UI shows Early Leave note and correction note', () => { has(control, 'EARLY LEAVE NOTE'); has(control, 'Correction Note *'); has(control, 'Save Correction'); });
check('control route uses existing Educator Hub route without new native surface', () => { has(hubScreen, "routeMode === 'attendanceControl'"); has(hubScreen, 'TraineeAttendanceControlPanelScreen'); });
check('direct attendance writes remain denied', () => { has(rules, 'match /traineeAttendance/{document=**}'); has(rules, 'allow read, write: if false;'); });
check('no location dependency is introduced', () => { assert(!attendance.includes('expo-location')); assert(!control.includes('expo-location')); });

check('late check-in starts exactly at 60 seconds and uses completed minutes', () => { has(attendance, 'LATE_CHECK_IN_THRESHOLD_MS = 60 * 1000'); has(attendance, 'captured >= scheduled + LATE_CHECK_IN_THRESHOLD_MS'); has(attendance, 'Math.floor((captured - scheduled) / 60000)'); });
check('late check-in capture is signed before justification and remains bounded', () => { has(attendance, 'LATE_CHECK_IN_CONFIRMATION_MS = 10 * 60 * 1000'); has(attendance, 'ci: capturedCheckInAtMs'); has(attendance, 'exp: confirmationExpiresAtMs'); has(attendance, 'capturedCheckInAtMs !== Number(confirmation.nbf || 0)'); });
check('late justification is mandatory on client and server', () => { has(scanner, 'Justification *'); has(scanner, 'Required to complete check-in'); has(scanner, 'late && !justification.trim()'); has(attendance, 'Justification is required for a late check-in.'); });
check('late check-in commits the captured time not note submit time', () => { has(attendance, 'checkInAtMs: capturedCheckInAtMs'); has(attendance, 'admin.firestore.Timestamp.fromMillis(capturedCheckInAtMs)'); has(attendance, 'lifecycleAtMs = action === "check_in" ? capturedCheckInAtMs : serverNowMs'); });
check('late check-in stores review fields on the same attendance record', () => { has(attendance, 'countedLateMinutes: 0'); has(attendance, 'latenessReviewStatus: capturedLateness.isLate ? "PENDING" : "NOT_LATE"'); has(attendance, 'lateJustification: capturedLateness.isLate ? lateJustification : ""'); assert(!attendance.includes('traineeAttendanceLateness')); });
check('Attendance Control exposes audited Accept and Reject lateness decisions', () => { has(attendance, 'handleLatenessDecision'); has(attendance, 'lateness_accepted'); has(attendance, 'lateness_rejected'); has(attendance, 'currentRevision !== expectedRevision'); has(control, 'Accept Lateness'); has(control, 'Reject Lateness'); });
check('accepted lateness preserves actual minutes and counts zero', () => { has(attendance, 'const countedLateMinutes = nextStatus === "REJECTED" ? currentLateness.actualLateMinutes : 0'); has(attendance, 'actualLateMinutes: currentLateness.actualLateMinutes'); });
check('pending lateness counts zero until reviewed', () => { has(attendance, 'countedLateMinutes: reviewStatus === "REJECTED" ? lateness.actualLateMinutes : 0'); has(attendance, 'rawStatus') ; has(attendance, ': "PENDING"'); });
check('manual correction recalculates lateness and resets changed decisions to pending', () => { has(attendance, 'const correctedLateness = checkInLateness(times.startMs, checkInAtMs)'); has(attendance, 'beforeLateness.actualLateMinutes === correctedLateness.actualLateMinutes'); has(attendance, '? priorReviewStatus : "PENDING"'); has(attendance, ': "NOT_LATE"'); });
check('trainee search is explicit and bounded under Attendance Control access', () => { has(attendance, 'handleAttendanceControlSearch'); has(attendance, 'CONTROL_SEARCH_LIMIT = 20'); has(attendance, 'await assertAttendanceControlAccess(currentActor)'); has(control, 'onPress={onSearch}'); has(control, 'Search</Text>'); assert(!control.includes('useEffect(() => { void runTraineeSearch')); });
check('Attendance Control searches the active Orientee Directory instead of sparse employee fullNameKey fields', () => {
  has(attendance, 'db.collection("orienteeDirectory")');
  has(attendance, '.where("searchTokens", "array-contains", token)');
  has(attendance, 'data.orienteeActive === false');
  assert(!/handleAttendanceControlSearch[\s\S]{0,1800}orderBy\("fullNameKey"\)/.test(attendance));
});
check('numeric dual identity fallback is unique email proven and fails closed', () => {
  has(attendance, '/^(?:A)?\\d+$/i.test(compact)');
  has(attendance, '.where("employeeIdNormalized", "==", normalized)');
  has(attendance, '.where("kfmcEmail", "==", email)');
  has(attendance, 'employeeSnapshot.size === 1');
  has(attendance, 'activeAliasDocs.length === 1');
  has(hub, 'resolveUniqueOrienteeAliasByEmployeeIdentity');
  has(hub, "employeeSnapshot.size !== 1");
  has(hub, "active.length === 1 ? active[0].value : null");
  assert(!attendance.includes('`A${compact}`'));
  assert(!hub.includes('`A${compact}`'));
});
check('Spot Check and Summative shared Hub search receives the same safe alias fallback', () => {
  has(hub, "if (!rows.size) {\n      const alias = await resolveUniqueOrienteeAliasByEmployeeIdentity(searchText);");
  has(hub, "where('searchTokens', 'array-contains', token)");
  has(hub, "where('kfmcEmail', '==', email)");
});
check('Attendance Control search result carries trainee level into a premium compact badge', () => {
  has(attendance, 'level: clean(data.level || profile.level, 120)');
  has(types, 'level?: string');
  has(control, 'styles.levelPill');
  has(control, 'styles.levelPillStrong');
});
check('9OL 9OR 9OS and 9OH prefixes are trainee codes while 9P and 9DA remain staff codes', () => {
  for (const code of ['9OL', '9OR', '9OS', '9OH', '9OL2', '9OR1', '9OSX', '9OH7']) assert.strictEqual(scheduleCodes.isOrienteeCode(code), true, code);
  assert.strictEqual(scheduleCodes.isOrienteeCode('9P'), false);
  assert.strictEqual(scheduleCodes.isOrienteeCode('9DA'), false);
  assert.strictEqual(scheduleCodes.classifyScheduleCode('9O', { rosterType: 'ambulatory' }).classification, 'nine_duty');
});
check('9OL maps to Ambulatory 9P and 9OR maps to Ambulatory 9DA with 9-hour day semantics', () => {
  const left = scheduleCodes.resolveOrienteeTrainerTarget({ orienteeCode: '9OL', sourceRosterType: 'ambulatory' });
  const right = scheduleCodes.resolveOrienteeTrainerTarget({ orienteeCode: '9OR', sourceRosterType: 'ambulatory' });
  assert.deepStrictEqual([left.derivedTargetTrainerCode, left.targetArea, left.targetShift, left.targetDurationHours], ['9P', 'ambulatory', 'day', 9]);
  assert.deepStrictEqual([right.derivedTargetTrainerCode, right.targetArea, right.targetShift, right.targetDurationHours], ['9DA', 'ambulatory', 'day', 9]);
});
check('legacy 9O rows already stored as Ambulatory coverageStaff become Hub trainees without becoming trainer candidates', () => {
  has(hub, "const legacy = coverageArray(coverage, ['coverageStaff'])");
  has(hub, 'isOrienteeCode(member?.orienteeCode || coverageMemberCode(member))');
  has(hub, 'if (isOrienteeCode(member?.orienteeCode || coverageMemberCode(member))) return;');
  has(matching, 'legacyCoverageOrientees');
  has(matching, '.filter((item) => isOrienteeCode(item?.orienteeCode || item?.shiftCode))');
});
check('Spot Check and Summative consume the shared 9O-aware duty roster snapshot', () => {
  has(hub, 'buildDutyRosterSnapshot(coverageDocs)');
  has(hub, 'buildDutyContextForTrainee');
  has(summative, 'buildDutyRosterSnapshot');
  has(summative, 'buildDutyContextForTrainee');
  has(summative, 'applyOperationalLocksToDutySnapshot(buildDutyRosterSnapshot(coverageDocs)');
});
check('9OS and 9OH stay unassigned in the Hub and use self attendance only', () => {
  for (const code of ['9OS', '9OH']) {
    const resolved = scheduleCodes.resolveOrienteeTrainerTarget({ orienteeCode: code, sourceRosterType: 'ambulatory' });
    assert.strictEqual(resolved.targetResolutionType, 'self_attendance');
    assert.strictEqual(resolved.derivedTargetTrainerCode, '');
    assert.strictEqual(resolved.selfAttendanceAllowed, true);
  }
  has(attendance, 'relationshipStatus(manual, manualTrainer, automaticTrainer, selfAttendanceAllowed');
  has(attendance, 'if (selfAttendanceAllowed) return "SELF_ATTENDANCE"');
  has(attendance, 'This independent orientee duty does not use a preceptor assignment.');
});
check('direct-attendance UX is server-authoritative while independent rotations retain their no-trainer contract', () => {
  has(types, 'selfAttendanceAllowed: boolean');
  has(service, "'self_attendance', input");
  has(traineeScreen, 'INDEPENDENT ROTATION');
  has(traineeScreen, 'Check in and out here — no QR scan needed.');
  has(traineeScreen, "canUseDirectAttendance(sessions[0], 'check_in')");
  has(attendance, 'resolveAttendanceVerificationMethod(relationship, action, verificationSettings, verificationSecret)');
  has(traineeScreen, 'disabled={readOnly || !!busy || !selfCheckInOpen}');
  has(traineeScreen, 'const earlyLeaveOpen = !independentRotation');
  has(attendance, 'attendanceStateAllows(action, existing, relationship, lifecycleAtMs, HttpsError)');
  has(attendance, 'capturedLateness.isLate && !lateJustification');
});
check('trainee history report is on-demand and capped to 366 days', () => { has(attendance, 'TRAINEE_HISTORY_MAX_DAYS = 366'); has(attendance, '.where("traineeEmployeeId", "==", employeeId)'); has(attendance, '.where("date", ">=", fromDate)'); has(attendance, '.where("date", "<=", toDate)'); has(control, 'Generate Report'); has(control, "if (days > 366)"); });
check('trainee history summary separates actual counted and decision totals', () => { for (const value of ['lateOccurrences', 'actualLateMinutes', 'acceptedLateness', 'rejectedLateness', 'pendingLateness', 'countedLateMinutes', 'earlyLeaveOccurrences', 'earlyLeaveMinutes']) has(attendance, value); has(control, 'Counted min'); has(control, 'Early Leave min'); });
check('completed Early Leave only contributes to history Early Leave totals', () => { has(attendance, 'rows.filter((row) => row.status === "EARLY_LEAVE_APPROVED")'); });
check('trainee report composite index is declared once', () => { const parsed = JSON.parse(indexes); const matches = parsed.indexes.filter((item) => item.collectionGroup === 'traineeAttendance' && item.fields?.length === 2 && item.fields[0]?.fieldPath === 'traineeEmployeeId' && item.fields[1]?.fieldPath === 'date'); assert.strictEqual(matches.length, 1); });
check('Attendance Control report and history have no listener or polling path', () => { assert(!/\bonSnapshot\s*\(/.test(control)); assert(!control.includes('setInterval(')); assert(!/\bonSnapshot\s*\(/.test(service)); });
check('Attendance Control shows bounded server-side check-in attempt evidence', () => { has(attendance, 'CONTROL_ATTEMPT_LIMIT = 440'); has(attendance, 'reportCheckInAttemptRecords'); has(attendance, 'mergeCheckInAttemptsIntoSessions'); has(control, 'Check-in issue'); has(control, 'Check-in completed'); });
check('attempt monitoring does not replace or block the primary attendance report', () => { has(attendance, 'attemptMonitorAvailable: attemptReport.available'); has(attendance, 'return { available: false, truncated: false, records: [] }'); has(types, 'CheckInAttemptSummary'); });
check('Attendance Control resolves every styles.* reference to StyleSheet.create', () => {
  // Validate the REAL themed source rather than reconstructing an obsolete
  // whole-file presentation hash. Source-byte protection remains in the gate.
  const ts = require('typescript');
  const tree = ts.createSourceFile('control.tsx', control, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const definitions = new Set();
  const references = new Set();
  function visit(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(tree) === 'baseReviewedStyles' && node.initializer && ts.isCallExpression(node.initializer)) {
      assert.strictEqual(node.initializer.expression.getText(tree), 'StyleSheet.create');
      const object = node.initializer.arguments[0];
      assert(ts.isObjectLiteralExpression(object));
      for (const property of object.properties) if (ts.isPropertyAssignment(property)) definitions.add(property.name.getText(tree));
    }
    if (ts.isPropertyAccessExpression(node) && node.expression.getText(tree) === 'styles') references.add(node.name.text);
    ts.forEachChild(node, visit);
  }
  visit(tree);
  assert(definitions.size > 0, 'Attendance Control StyleSheet.create block is missing');
  assert(control.includes('useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.attendanceControl)'));
  assert(control.includes('const styles = appearance.styles;'));
  const unresolved = Array.from(references).filter((name) => !definitions.has(name)).sort();
  assert.deepStrictEqual(unresolved, [], `Unresolved Attendance Control styles: ${unresolved.join(', ')}`);
});
console.log(`\nTrainee Attendance Control + Weekend Hub: ${count} PASS, 0 FAIL`);
