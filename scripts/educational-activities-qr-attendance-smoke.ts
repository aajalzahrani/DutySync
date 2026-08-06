import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  educationalCheckInState,
  normalizeEducationalScanError,
  parseEducationalAttendanceQr,
} from '../app/educationalActivities/educationalAttendanceQr';
import {
  EducationalActivity,
  EducationalBooking,
  EducationalSession,
} from '../app/educationalActivities/educationalActivityTypes';

const ROOT = path.resolve(__dirname, '..');
const read = (relative: string) => fs.readFileSync(path.join(ROOT, relative), 'utf8');
const backend = require(path.join(ROOT, 'functions', 'educationalActivities.js'));
const scannerSource = read('app/EducationalActivityQrScannerScreen.tsx');
const detailsSource = read('app/EducationalActivityDetailsScreen.tsx');
const managementSource = read('app/EducationalActivityManagementDetailsScreen.tsx');
const displaySource = read('app/EducationalActivityQrDisplayScreen.tsx');
const serviceSource = read('app/educationalActivities/educationalActivityService.ts');
const backendSource = read('functions/educationalActivities.js');

let assertions = 0;
function check(value: unknown, message: string) {
  assertions += 1;
  assert.ok(value, message);
}

const startsAt = Date.parse('2026-07-27T16:30:00.000Z');
const activity: EducationalActivity = {
  id: 'activity-one',
  title: 'Safe Ventilation',
  description: '',
  classification: 'Clinical Education',
  activityType: 'mandatory',
  deliveryMode: 'physical',
  speakerType: 'internal',
  speakers: [{ fullName: 'Speaker One' }],
  externalSpeakers: [],
  organizer: { employeeId: '000777', fullName: 'Organizer One' },
  startDateKey: '2026-07-27',
  endDateKey: '2026-07-27',
  location: 'Room 1',
  meetingLink: '',
  instructionKeys: [],
  instructionNotes: '',
  bookingDeadline: '',
  status: 'in_progress',
  sessionCount: 1,
};
const session: EducationalSession = {
  id: 'session-one',
  activityId: activity.id,
  activityTitle: activity.title,
  activityType: activity.activityType,
  activityStartDateKey: activity.startDateKey,
  activityEndDateKey: activity.endDateKey,
  speakerNames: ['Speaker One'],
  sessionDateKey: '2026-07-27',
  startsAt,
  endsAt: startsAt + 60 * 60 * 1000,
  deliveryMode: 'physical',
  location: 'Room 1',
  meetingLink: '',
  capacity: 10,
  bookedCount: 1,
  extraAttendeeCount: 0,
  attendanceCount: 0,
  status: 'in_progress',
  attendanceOpen: true,
  actualStartedAt: new Date(startsAt).toISOString(),
};
const booking: EducationalBooking = {
  id: 'booking-one',
  activityId: activity.id,
  sessionId: session.id,
  activityTitle: activity.title,
  sessionDateKey: session.sessionDateKey,
  startsAt: session.startsAt,
  endsAt: session.endsAt,
  status: 'booked',
  attendanceStatus: 'not_recorded',
  bookingType: 'regular',
};

const validPayload = 'DSA1.session-one.abcdefghijklmnop.2';
check(parseEducationalAttendanceQr(validPayload)?.sessionId === 'session-one', 'QR parser accepts the DSA1 Session payload.');
check(parseEducationalAttendanceQr(validPayload)?.version === 2, 'QR parser returns the positive token version.');
check(parseEducationalAttendanceQr('DSA2.session-one.abcdefghijklmnop.2') === null, 'QR parser rejects unsupported schema.');
check(parseEducationalAttendanceQr('DSA1.session-one.short.2') === null, 'QR parser rejects malformed token content.');
check(parseEducationalAttendanceQr('not-a-qr') === null, 'QR parser rejects malformed payload.');

check(
  educationalCheckInState({ activity, session, booking, nowMs: startsAt }) === 'ready',
  'Scan action is eligible for the exact active booked Session.',
);
check(
  educationalCheckInState({
    activity,
    session: { ...session, id: 'session-two' },
    booking,
    nowMs: startsAt,
  }) === 'not_booked',
  'Scan action is not eligible for an unrelated Session.',
);
check(
  educationalCheckInState({
    activity,
    session,
    booking: { ...booking, status: 'cancelled' },
    nowMs: startsAt,
  }) === 'not_booked',
  'Cancelled booking never exposes Scan Attendance QR.',
);
check(
  educationalCheckInState({
    activity,
    session,
    booking: { ...booking, attendanceStatus: 'attended' },
    nowMs: startsAt,
  }) === 'present',
  'Present booking renders Attendance Confirmed instead of Scan.',
);
check(
  educationalCheckInState({
    activity,
    session,
    booking: { ...booking, status: 'extra_approved', bookingType: 'extra' },
    nowMs: startsAt,
  }) === 'ready',
  'Approved Extra attendee is eligible to scan.',
);
check(
  educationalCheckInState({
    activity,
    session,
    booking: { ...booking, status: 'extra_approved', bookingType: 'regular' },
    nowMs: startsAt,
  }) === 'not_booked',
  'Regular booking type cannot use an Extra approval status.',
);
check(
  educationalCheckInState({
    activity,
    session,
    booking: { ...booking, status: 'booked', bookingType: 'extra' },
    nowMs: startsAt,
  }) === 'not_booked',
  'Extra booking type requires an approved Extra status.',
);
check(
  educationalCheckInState({
    activity,
    session: { ...session, attendanceOpen: false },
    booking,
    nowMs: startsAt,
  }) === 'not_open',
  'Closed Attendance removes scanner eligibility immediately.',
);
check(
  educationalCheckInState({ activity, session, booking, nowMs: startsAt + 12 * 60 * 60 * 1000 }) === 'ready',
  'A manually active Session remains eligible until End Session.',
);

const backendBase = {
  activity: { status: 'in_progress' },
  session: {
    activityId: activity.id,
    status: 'in_progress',
    attendanceOpen: true,
    startsAt: { toMillis: () => startsAt },
    actualStartedAt: { toMillis: () => startsAt },
  },
  booking: {
    status: 'booked',
    bookingType: 'regular',
    activityId: activity.id,
    sessionId: session.id,
    employeeId: '001306',
    employeeIdNormalized: '1306',
    employeeAuthUid: 'auth-one',
    attendanceStatus: 'not_recorded',
  },
  bookingExists: true,
  actor: { employeeIdNormalized: '1306', uid: 'auth-one' },
  activityId: activity.id,
  sessionId: session.id,
  nowMs: startsAt,
};
check(backend.qrCheckInEligibility(backendBase).error === '', 'Correct regular booking passes server QR eligibility.');
check(
  backend.qrCheckInEligibility({
    ...backendBase,
    booking: { ...backendBase.booking, status: 'extra_approved', bookingType: 'extra' },
  }).error === '',
  'Approved Extra booking passes server QR eligibility.',
);
check(
  backend.qrCheckInEligibility({ ...backendBase, booking: {}, bookingExists: false }).error
    === 'No booking found for this session.',
  'Employee without booking is rejected.',
);
check(
  backend.qrCheckInEligibility({
    ...backendBase,
    booking: {},
    bookingExists: false,
    actor: { employeeIdNormalized: 'speaker-one', uid: 'speaker-auth', role: 'speaker' },
  }).error === 'No booking found for this session.',
  'Speaker assignment alone is not sufficient for check-in.',
);
check(
  backend.qrCheckInEligibility({
    ...backendBase,
    session: { ...backendBase.session, attendanceOpen: false },
  }).error === 'Attendance is not open.',
  'Server rejects check-in immediately after Attendance closes.',
);
check(
  backend.qrCheckInEligibility({ ...backendBase, nowMs: startsAt + 12 * 60 * 60 * 1000 }).error === '',
  'Server keeps check-in active until manual End Session.',
);
check(
  backend.qrCheckInEligibility({
    ...backendBase,
    booking: { ...backendBase.booking, attendanceStatus: 'attended' },
  }).alreadyPresent,
  'Repeated valid check-in returns already present.',
);

check(
  normalizeEducationalScanError(new Error('This QR belongs to another session.')).message
    === 'This QR belongs to another session.',
  'Wrong Session receives the exact production message.',
);
check(
  normalizeEducationalScanError(new Error('Unable to connect. Try again.')).recoverable,
  'Network failure permits Scan Again.',
);
check(
  !normalizeEducationalScanError(new Error('No booking found for this session.')).recoverable,
  'Missing booking returns Back to Booking.',
);

check(
  scannerSource.indexOf('parseEducationalAttendanceQr(event.data)')
    < scannerSource.indexOf('checkInEducationalSession({'),
  'Scanner validates schema before backend submission.',
);
check(
  scannerSource.includes('parsed.sessionId !== sessionId'),
  'Scanner rejects another Session before backend submission.',
);
check(
  scannerSource.includes("scannerState !== 'camera'")
    && scannerSource.includes("onBarcodeScanned={scannerState === 'camera' ? handleScan : undefined}"),
  'Scanner locks repeated requests while processing.',
);
check(scannerSource.includes('function scanAgain()'), 'Recoverable error explicitly re-enables scanning.');
check(scannerSource.includes('permission.canAskAgain'), 'Camera permission denied state follows the Expo permission contract.');
check(scannerSource.includes('onMountError='), 'Camera unavailable state is handled.');
check(scannerSource.includes('accessibilityLabel="Cancel Scanner"'), 'Scanner Cancel action is accessible.');
check(scannerSource.includes("title=\"Attendance Confirmed\"") || scannerSource.includes("title=\"Attendance Confirmed\""), 'Scanner has a dedicated success state.');
check(!scannerSource.includes('console.log') && !scannerSource.includes('{event.data}'), 'Scanner never logs or renders the raw QR payload.');

check(
  detailsSource.includes("navigation.navigate('EducationalActivityQrScanner'")
    && detailsSource.includes('bookingId: booking.id')
    && detailsSource.includes('sessionId: item.id'),
  'Booked Session opens scanner with exact Activity, Session, and Booking context.',
);
check(detailsSource.includes('useFocusEffect'), 'Returning from scanner refreshes the exact Activity bundle.');
check(detailsSource.includes("checkInState === 'present'"), 'Booking UI shows attendance confirmation immediately after focused refresh.');
check(
  managementSource.includes("'Start Session'") && managementSource.includes("busy === `start_${item.id}`")
    && managementSource.includes('title="Display QR"')
    && managementSource.includes('title="End Session"')
    && managementSource.includes('Manual Attendance'),
  'Session operations expose Start, QR, manual attendance, and End Session.',
);
check(
  displaySource.includes('Attendance')
    && !displaySource.includes('label="QR Payload"')
    && !displaySource.includes('<Text>{payload}</Text>'),
  'QR display shows Attendance state without raw payload text.',
);
check(
  serviceSource.includes('Open DutySync and scan from your booked session.'),
  'Shared QR image contains the concise in-app scanning instruction.',
);
check(
  serviceSource.includes('educational-session-qr-${Date.now()}.svg'),
  'Shared QR filename contains no token.',
);

check(
  backend.parseEducationalQrPayload(validPayload)?.sessionId === session.id,
  'Backend parser accepts the same valid DSA1 schema.',
);
check(backend.parseEducationalQrPayload('https://example.test') === null, 'Backend rejects external QR URLs.');
check(
  backendSource.includes('Number(secret.qrTokenVersion) !== parsed.version')
    && backendSource.includes('Number(sessionData.qrTokenVersion) !== parsed.version'),
  'Replaced QR version is rejected against both secret and Session.',
);
check(backendSource.includes('crypto.timingSafeEqual'), 'QR token hash uses timing-safe validation.');
check(
  backendSource.includes('requestedSessionId && parsed.sessionId !== requestedSessionId'),
  'Server validates scanned QR Session against requested Session.',
);
check(
  backendSource.includes('transaction.get(activity.ref)')
    && backendSource.includes('transaction.get(session.ref)')
    && backendSource.includes('transaction.get(bookingRef)'),
  'Check-in transaction reads Activity, Session, and exact Booking.',
);
check(
  backendSource.includes("checkedInAt: admin.firestore.FieldValue.serverTimestamp()"),
  'First successful scan records server checkedInAt.',
);
const duplicateQrGuardIndex = backendSource.indexOf('if (eligibility.alreadyPresent)');
const qrCounterTransitionIndex = backendSource.indexOf(
  'const counts = attendanceCounterTransition(',
  duplicateQrGuardIndex,
);
check(
  duplicateQrGuardIndex >= 0
    && qrCounterTransitionIndex > duplicateQrGuardIndex,
  'Duplicate scan exits before the attendance counter transition.',
);
check(
  backendSource.includes("method: 'qr'")
    && backendSource.includes('timestamp: admin.firestore.FieldValue.serverTimestamp()'),
  'QR attendance preserves current audit fields.',
);
check(
  backendSource.includes('!bookingSnap.exists')
    && !backendSource.includes("attendanceStatus: 'present',\n        bookingType:"),
  'QR check-in requires an existing booking and never creates booking identity.',
);
check(
  backendSource.includes("method = 'manual'")
    && backendSource.includes('async function applyManualAttendance')
    && backendSource.includes('transaction.set(historyRef, history.data'),
  'Manual attendance remains available with atomic history.',
);

console.log(`Educational Activities QR attendance smoke passed: ${assertions} assertions.`);
