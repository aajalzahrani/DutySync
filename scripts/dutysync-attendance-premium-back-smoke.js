const fs = require('fs');
const path = require('path');

const root = process.argv[2] ? path.resolve(process.argv[2]) : process.cwd();
let pass = 0;
let fail = 0;

function file(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}
function check(name, condition) {
  if (condition) {
    pass += 1;
    console.log(`PASS ${name}`);
  } else {
    fail += 1;
    console.error(`FAIL ${name}`);
  }
}
function has(src, needle) { return src.includes(needle); }
function lacks(src, needle) { return !src.includes(needle); }

const app = file('App.tsx');
const hub = file('app/EducatorHubScreen.tsx');
const attendance = file('app/TraineeAttendanceScreen.tsx');
const control = file('app/TraineeAttendanceControlPanelScreen.tsx');
const qrDisplay = file('app/TraineeAttendanceQrDisplayScreen.tsx');
const qrScanner = file('app/TraineeAttendanceQrScannerScreen.tsx');
const visuals = file('app/traineeAttendance/AttendancePremiumVisuals.tsx');
const backCore = file('app/navigation/navigationBackCore.ts');
const theme = file('app/theme.ts');

check('DutySync core palette remains navy / cream / coral', has(theme, "navy: '#061B35'") && has(theme, "cream: '#FFF9F2'") && has(theme, "coral: '#FF6F61'"));
check('Attendance premium graphics are installed', has(visuals, 'AttendanceStationGraphic') && has(visuals, 'AttendanceControlGraphic') && has(visuals, 'AttendanceQrSignalGraphic'));
check('Attendance main uses premium gradient hero', has(attendance, "['#071C38', '#0B2B52', '#173B66']") && has(attendance, 'AttendanceStationGraphic'));
check('Attendance main uses DutySync cream background', has(attendance, 'backgroundColor: colors.cream'));
check('Attendance main no longer uses flat legacy blue hero', lacks(attendance, "backgroundColor: '#155B9D'"));
check('Attendance main has safe Home fallback', has(attendance, 'useAndroidNoHistoryBackFallback(navigation, APP_HOME_FALLBACK)') && has(attendance, 'goBackOrFallback(navigation, APP_HOME_FALLBACK)'));
check('Attendance main preserves View As read-only behavior', has(attendance, 'viewAsPreview') && has(attendance, 'Read-only preview') && has(attendance, 'disabled={viewAsPreview || !checkInQrAvailable}'));
check('Attendance Early Leave keeps mandatory reason contract', has(attendance, 'Reason *') && has(attendance, 'disabled={!reason.trim() || !!mutationBusy}'));
check('Attendance main preserves trainer and trainee loaders', has(attendance, 'loadTrainerAttendanceHome') && has(attendance, 'loadTraineeAttendanceHome'));

check('Attendance Control uses unified DutySync date calendar', has(control, "import DutySyncDateRangeCalendar from './components/DutySyncDateRangeCalendar'") && has(control, 'mode="single"') && has(control, 'Attendance Report Date'));
check('Attendance Control uses unified semantic time picker', has(control, "import DateTimePicker from './components/SemanticDateTimePicker'") && has(control, 'mode="time"') && has(control, 'is24Hour'));
check('Attendance Control removes manual HH:MM text entry', lacks(control, 'placeholder="HH:MM"') && lacks(control, 'keyboardType="numbers-and-punctuation"'));
check('Attendance Control uses clear end-user metric wording', has(control, 'Not checked in') && has(control, 'On duty'));
check('Attendance Control keeps server correction mutation contract', has(control, 'correctTraineeAttendance({') && has(control, 'expectedRevision: editing.revision'));
check('Attendance Control keeps mandatory correction note label contract', has(control, 'Correction Note *') && has(control, 'Save Correction'));
check('Attendance Control visible back targets Educator Hub', has(control, "name: 'EducatorHub'") && has(control, 'goBackOrFallback(navigation, fallback)'));

check('QR display uses premium DutySync graphics', has(qrDisplay, 'AttendanceQrSignalGraphic') && has(qrDisplay, "['#071C38', '#0B2B52', '#173B66']"));
check('QR display has Android no-history fallback', has(qrDisplay, 'useAndroidNoHistoryBackFallback(navigation, fallback)'));
check('QR display preserves rotating bundle contract', has(qrDisplay, 'issueTraineeAttendanceQrBundle') && has(qrDisplay, 'bundle.bundleExpiresAtMs - 5000'));
check('QR scanner has Android no-history fallback', has(qrScanner, 'useAndroidNoHistoryBackFallback(navigation, fallback)'));
check('QR scanner preserves preview then confirm protocol', has(qrScanner, 'previewTraineeAttendanceQr') && has(qrScanner, 'confirmTraineeAttendance'));
check('QR scanner uses premium review state', has(qrScanner, 'REVIEW &amp; CONFIRM') && has(qrScanner, 'AttendanceQrSignalGraphic') && has(qrScanner, "state === 'preview' || state === 'confirming'"));

check('Attendance Control has a dedicated root Stack route', has(app, '<Stack.Screen name="EducatorAttendanceControl" component={EducatorHubScreen} />'));
check('Trainee Events has a dedicated root Stack route', has(app, '<Stack.Screen name="EducatorTraineeEvents" component={EducatorHubScreen} />'));
check('Educator Hub maps dedicated attendance route to control mode', has(hub, "routeName === 'EducatorAttendanceControl' ? 'attendanceControl'"));
check('Educator Hub maps dedicated events route to events mode', has(hub, "routeName === 'EducatorTraineeEvents' ? 'traineeEvents'"));
check('Educator Hub no longer self-navigates for Attendance Control', has(hub, "navigation.navigate('EducatorAttendanceControl', { user })") && lacks(hub, "navigation.navigate('EducatorHub', { user, mode: 'attendanceControl' })"));
check('Educator Hub no longer self-navigates for Trainee Events', has(hub, "navigation.navigate('EducatorTraineeEvents', { user })") && lacks(hub, "navigation.navigate('EducatorHub', { user, mode: 'traineeEvents' })"));
check('Root gesture contract remains iOS-native and auth locks preserved', has(backCore, "gestureEnabled: platform === 'ios' && !intentionallyLocked") && has(backCore, "routeName === 'ForceChangePassword'"));

const attendanceFiles = [attendance, control, qrDisplay, qrScanner, visuals];
check('Attendance sources contain no known mojibake markers', attendanceFiles.every((src) => !/[Â]|â€“|â€”|â€¦|â€/.test(src)));
check('Attendance screens avoid direct navigation.goBack calls', [attendance, control, qrDisplay, qrScanner].every((src) => !src.includes('navigation.goBack()')));

console.log('');
console.log('============================================================');
console.log(`DUTYSYNC ATTENDANCE PREMIUM UX + BACK PARITY: ${fail ? 'FAIL' : 'PASS'}`);
console.log(`Checks: ${pass} PASS, ${fail} FAIL`);
console.log('============================================================');
process.exit(fail ? 1 : 0);
