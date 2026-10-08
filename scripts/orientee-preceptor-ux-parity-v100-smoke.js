const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
let pass = 0;
function check(name, fn) { fn(); pass += 1; console.log(`PASS ${String(pass).padStart(2, '0')} ${name}`); }

const home = read('app/HomeScreen.tsx');
const dailyHome = read('app/dailyClinicalProgress/DailyClinicalProgressHomeCard.tsx');
const attendance = read('app/TraineeAttendanceScreen.tsx');
const control = read('app/TraineeAttendanceControlPanelScreen.tsx');
const scanner = read('app/TraineeAttendanceQrScannerScreen.tsx');
const display = read('app/TraineeAttendanceQrDisplayScreen.tsx');
const spot = read('app/EducatorSpotCheckScreen.tsx');
const spotDetails = read('app/EducatorSpotCheckDetailsScreen.tsx');
const myDetails = read('app/MyEvaluationDetailsScreen.tsx');
const sum = read('app/EducatorSummativeScreen.tsx');
const reviewDetails = read('app/educatorHub/TraineeReviewDetailsView.tsx');

check('Personnel Home copy no longer explains sync mechanics', () => {
  assert.doesNotMatch(home, /Pending sync|Awaiting personnel sync/);
  assert.match(home, /Not available yet/);
});
check('Daily Statistics Home card owns the standard Home card gap', () => {
  assert.match(dailyHome, /shell:\{marginBottom:12\}/);
  assert.match(dailyHome, /style=\{s\.shell\}/);
});
check('Attendance direct-action UI branches on raw error internally but never renders it', () => {
  assert.match(attendance, /const rawMessage = String\(selfError\?\.message \|\| ''\)/);
  assert.match(attendance, /test\(rawMessage\)/);
  assert.match(attendance, /setMutationError\(message\)/);
});
check('Attendance QR scanner does not surface raw backend messages', () => {
  assert.doesNotMatch(scanner, /setMessage\(String\(error\?\.message/);
  assert.match(scanner, /Attendance could not be confirmed\. Try again\./);
});
check('Attendance QR display does not surface raw backend messages', () => {
  assert.doesNotMatch(display, /setError\(String\(loadError\?\.message/);
  assert.match(display, /Could not open this attendance code\. Try again\./);
});
check('Input-heavy attendance modals are keyboard protected', () => {
  assert.match(attendance, /KeyboardAvoidingView/);
  const nativeImport = attendance.match(/import\s*\{([^}]+)\}\s*from\s*['"]react-native['"]/);
  assert.ok(nativeImport, 'react-native import is required');
  assert.match(nativeImport[1], /(?:^|[\s,])Platform(?:[\s,]|$)/, 'Platform must be imported for KeyboardAvoidingView behavior');
  assert.match(control, /KeyboardAvoidingView/);
});
check('Attendance settings use user-facing method language', () => {
  assert.match(control, /Attendance method/);
  assert.doesNotMatch(control, />Verification controls</);
  assert.doesNotMatch(control, /Verification controls are updating/);
});
check('Visible evaluation copy uses Orientee rather than Preceptee', () => {
  for (const src of [spot, spotDetails, myDetails, sum, reviewDetails]) {
    assert.doesNotMatch(src, />Preceptee Recommendations</);
    assert.doesNotMatch(src, />PRECEPTEE</);
  }
  assert.match(spot, /Orientee Recommendations/);
  assert.match(sum, /Orientee Recommendations/);
});
check('Internal preceptee data contract remains intact', () => {
  assert.match(spot, /precepteeRecommendations/);
  assert.match(sum, /precepteeRecommendations/);
});

console.log(`\nORIENTEE + PRECEPTOR UX PARITY v1.0.0: ${pass}/${pass} PASS`);
