'use strict';
// UX hardening + structured attendance error contract. No Firebase or production calls.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const screen = read('app/TraineeAttendanceScreen.tsx');
const control = read('app/TraineeAttendanceControlPanelScreen.tsx');
const attendanceHome = read('app/traineeAttendance/TraineeAttendanceHomeCard.tsx');
const progressHome = read('app/dailyClinicalProgress/DailyClinicalProgressHomeCard.tsx');
const progressScreen = read('app/dailyClinicalProgress/DailyClinicalProgressScreen.tsx');
const spot = read('app/EducatorSpotCheckDetailsScreen.tsx');
const mySpot = read('app/educatorHub/MySpotCheckDetailsView.tsx');
const backend = read('functions/traineeAttendance.js');
const home = read('app/HomeScreen.tsx');
let passed = 0;
function check(label, fn) { fn(); passed++; console.log(`PASS ${String(passed).padStart(2, '0')} ${label}`); }
const includes = (v, token) => assert.ok(v.includes(token), `Missing: ${token}`);
const excludes = (v, token) => assert.ok(!v.includes(token), `Forbidden: ${token}`);
check('Personnel Home sync mechanics are not visible', () => { excludes(home, 'Pending sync'); excludes(home, 'Awaiting personnel sync'); });
check('QR entry surfaces retain user-safe error language', () => {
  const qr = read('app/TraineeAttendanceQrScannerScreen.tsx');
  const display = read('app/TraineeAttendanceQrDisplayScreen.tsx');
  excludes(qr, '{error?.message}'); excludes(display, '{loadError?.message}');
  includes(qr, 'This attendance code could not be verified.');
});
check('Visible recommendation terminology is Orientee', () => {
  excludes(spot, 'Preceptee Recommendations'); excludes(mySpot, 'Preceptee Recommendations');
  includes(mySpot, 'Orientee Recommendations');
  includes(mySpot, 'item.precepteeRecommendations'); // immutable data contract
});
check('Daily Clinical Home card retains 12px Home gap', () => includes(progressHome, 'shell:{marginBottom:12}'));
check('Orientee Spot Check cards share 14px detail rhythm', () => {
  ['statusCard:{marginBottom:14}', 'note:{marginBottom:14}', 'responseCard:{marginTop:3,marginBottom:14}'].forEach((x) => includes(mySpot, x));
});
check('Educator Spot Check cards share 14px detail rhythm', () => {
  ['noteCard:{marginBottom:14}', 'ackCard:{marginBottom:14,', 'finalCard:{marginTop:4,marginBottom:14', 'deleteCard:{marginTop:4,marginBottom:14'].forEach((x) => includes(spot, x));
});
check('Both input-heavy Attendance modals scroll with keyboard protection', () => {
  assert.equal((screen.match(/<KeyboardAvoidingView style=\{styles\.modalKeyboard\}/g) || []).length, 2);
  assert.equal((screen.match(/<ScrollView style=\{styles\.modalScroll\}/g) || []).length, 2);
  includes(screen, 'keyboardShouldPersistTaps="handled"');
});
check('Attendance correction modal scrolls with keyboard protection', () => {
  includes(control, '<KeyboardAvoidingView style={styles.modalKeyboard}');
  includes(control, '<ScrollView style={styles.modalScroll}');
  excludes(control, "modalCard: { width: '100%', maxWidth: 500, maxHeight: '94%'");
});
check('Attendance branches on structured backend details codes', () => {
  includes(screen, "String(details?.code || '').trim().toLowerCase()");
  ['daily_clinical_progress_required', 'attendance_qr_required', 'attendance_verification_changed', 'attendance_late_justification_required'].forEach((x) => includes(screen, x));
});
check('Legacy fallback never controls UI when a structured code exists', () => {
  includes(screen, 'const legacy = !reasonCode;');
  includes(screen, '(legacy && /QR verification is required|Attendance verification changed/i.test(rawMessage))');
  includes(screen, '(legacy && /justification.*required|reason.*required/i.test(rawMessage))');
  excludes(screen, 'setMutationError(rawMessage)');
});
check('Production backend returns structured QR policy codes', () => {
  assert.equal((backend.match(/code: "attendance_qr_required"/g) || []).length, 2);
  assert.equal((backend.match(/code: "attendance_verification_changed"/g) || []).length, 1);
});
check('Production backend returns structured late check-in code', () => {
  assert.equal((backend.match(/code: "attendance_late_justification_required"/g) || []).length, 2);
});
check('Attendance copy is outcome oriented, not a sync explanation', () => {
  includes(screen, 'No QR needed for this step.');
  excludes(screen, 'Direct verification');
  excludes(screen, 'Current attendance actions are completed');
  includes(control, 'Method selection is temporarily unavailable.');
  excludes(control, 'Attendance methods are updating.');
});
check('Attendance Home adapts to compact and accessibility text', () => {
  includes(attendanceHome, 'useWindowDimensions()');
  includes(attendanceHome, 'fontScale > 1.45');
  includes(attendanceHome, 'numberOfLines={compact ? undefined : 1}');
});
check('Daily Statistics Home retains default graphics and compact rail fallback', () => {
  includes(progressHome, 'useWindowDimensions()');
  includes(progressHome, 'compact && s.cardCompact');
  includes(progressHome, 'compact && s.railCompact');
  includes(progressHome, '!compact && <View style={[s.railLine');
});
check('Small 42px back controls have touch slop', () => {
  assert.equal((progressScreen.match(/style=\{styles\.back\} hitSlop=\{2\}/g) || []).length, 2);
});
check('Small numeric steppers gain touch area without visual resizing', () => {
  assert.equal((progressScreen.match(/hitSlop=\{\{ top: 5, bottom: 5, left: 7, right: 7 \}\}/g) || []).length, 2);
  includes(progressScreen, 'stepperButton: { width: 36, height: 39');
});
check('Attendance edit and modal close controls gain touch slop', () => {
  includes(control, 'style={styles.editButton} hitSlop={{ top: 3, bottom: 3, left: 3, right: 3 }}');
  includes(control, 'style={styles.modalClose} hitSlop={4}');
});
check('No new navigation or fire-and-forget service access in home UI', () => {
  excludes(attendanceHome, 'onSnapshot('); excludes(progressHome, 'onSnapshot(');
  excludes(progressHome, 'setInterval('); excludes(attendanceHome, 'setInterval(');
});
check('No developer-oriented technical copy added to attendance screens', () => {
  for(const token of ['Firebase', 'SHA256', 'Roster Snapshot', 'Workflow Engine', 'Cloud Function']) {
    assert.ok(!screen.includes(`<Text>${token}`));
    assert.ok(!control.includes(`<Text>${token}`));
  }
});
console.log(`ORIENTEE + PRECEPTOR COMPLETE UX PARITY v2.0.0: ${passed}/${passed} PASS`);
