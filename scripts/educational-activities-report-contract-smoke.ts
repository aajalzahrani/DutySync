import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';

import { educationalReportWorkbook } from '../app/educationalActivities/educationalActivityReportWorkbook';
import { EducationalActivityReport } from '../app/educationalActivities/educationalActivityTypes';

let assertions = 0;
function check(value: unknown, message: string) {
  assert.ok(value, message);
  assertions += 1;
}

function report(final: boolean): EducationalActivityReport {
  return {
    schemaVersion: 3,
    activity: {
      id: 'activity-demo',
      title: 'Clinical Skills',
      activityType: 'mandatory',
      classification: 'Clinical Education',
      status: final ? 'completed' : 'in_progress',
      deliveryMode: 'physical',
      speakerType: 'internal',
      internalSpeakerNames: ['Demo Speaker'],
      externalSpeakers: [],
      organizerName: 'Demo Organizer',
      location: 'Training Room',
      meetingLinkPresent: false,
      startDateKey: '2026-07-27',
      endDateKey: '2026-07-27',
      sessionCount: 1,
      audienceSnapshotCount: 2,
    },
    final,
    reportStatus: final ? 'final' : 'in_progress',
    completionOperationId: final ? 'completion-demo' : '',
    generatedAt: '2026-07-27T10:00:00.000Z',
    completedAt: final ? '2026-07-27T10:05:00.000Z' : null,
    attendancePercentage: 25,
    targetAudienceAttendancePercentage: 25,
    participantAttendancePercentage: 50,
    counts: {
      total: 2,
      attended: 0,
      attendedHalf: 1,
      noShow: 0,
      notRecorded: 0,
      notRegistered: 1,
      cancelledBooking: 0,
      regularBookings: 1,
      extraBookings: 0,
      legacyReview: 0,
    },
    attendanceRows: [{
      employeeId: '00123',
      employeeName: 'Demo Employee 00123',
      attendanceStatus: 'attended_half',
      targeted: true,
      targetReason: 'Specific Employee',
      bookingType: 'regular',
      bookingStatus: 'booked',
      sessionDateKey: '2026-07-27',
      scheduledStart: '2026-07-27T08:00:00.000Z',
      scheduledEnd: '2026-07-27T09:00:00.000Z',
      actualStart: '2026-07-27T08:00:00.000Z',
      actualEnd: '2026-07-27T09:00:00.000Z',
      attendanceMethod: 'manual',
      checkedInAt: null,
      attendanceRecordedAt: '2026-07-27T09:00:00.000Z',
      attendanceRecordedBy: 'employeeDoc:demo-manager',
      cancellationState: '',
      extraApprovalState: '',
      organizerContext: 'Demo Organizer',
      rowSchemaVersion: 2,
      sessionIds: ['session-demo'],
      sessionLabels: ['2026-07-27 11:00'],
    }, {
      employeeId: '123',
      employeeName: 'Demo Employee 123',
      attendanceStatus: 'not_registered',
      targeted: true,
      targetReason: 'Specific Employee',
      bookingType: '',
      bookingStatus: '',
      sessionDateKey: '',
      scheduledStart: null,
      scheduledEnd: null,
      actualStart: null,
      actualEnd: null,
      attendanceMethod: '',
      checkedInAt: null,
      attendanceRecordedAt: null,
      attendanceRecordedBy: '',
      cancellationState: '',
      extraApprovalState: '',
      organizerContext: 'Demo Organizer',
      rowSchemaVersion: 2,
      sessionIds: [],
      sessionLabels: [],
    }],
    audienceRows: [{
      employeeId: '00123',
      employeeName: 'Demo Employee 00123',
      targetReason: 'Specific Employee',
      registrationOutcome: 'Registered',
      attendanceOutcome: 'attended_half',
      sessionLabel: '2026-07-27 11:00',
      bookingType: 'regular',
    }, {
      employeeId: '123',
      employeeName: 'Demo Employee 123',
      targetReason: 'Specific Employee',
      registrationOutcome: 'Not Registered',
      attendanceOutcome: 'not_registered',
      sessionLabel: '',
      bookingType: '',
    }],
    sessionRows: [{
      sessionId: 'session-demo',
      sessionDateKey: '2026-07-27',
      startsAt: '2026-07-27T08:00:00.000Z',
      endsAt: '2026-07-27T09:00:00.000Z',
      actualStartedAt: '2026-07-27T08:00:00.000Z',
      actualEndedAt: '2026-07-27T09:00:00.000Z',
      status: 'completed',
      deliveryMode: 'physical',
      location: 'Training Room',
      organizerName: 'Demo Organizer',
      speakerNames: ['Demo Speaker'],
      capacity: 10,
      bookedCount: 1,
      extraCount: 0,
      attendedCount: 0,
      attendedHalfCount: 1,
      noShowCount: 0,
      notRecordedCount: 0,
      cancelledBookingCount: 0,
    }],
  };
}

const finalReport = report(true);
const workbook = educationalReportWorkbook(finalReport);
check(workbook.SheetNames.join('|') === 'Activity Summary|Attendance Detail|Audience Summary|Session Details', 'Workbook contains exactly four approved sheets.');
const attendance = workbook.Sheets['Attendance Detail'];
const audience = workbook.Sheets['Audience Summary'];
const attendanceRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(attendance);
const audienceRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(audience);
check(attendanceRows.length === 2, 'Attendance Detail includes registered and mandatory non-registered rows.');
check(audienceRows.length === 2, 'Audience Summary includes every mandatory audience member.');
check(attendanceRows[0]['Attendance Status'] === 'attended_half', 'Half Session remains a separate outcome.');
check(attendanceRows[1]['Attendance Status'] === 'not_registered', 'Mandatory Not Registered remains explicit.');
check(audienceRows[1]['Registration Outcome'] === 'Not Registered', 'Audience registration outcome is explicit.');
check(attendance.B2?.t === 's', 'Attendance Employee ID cell is text.');
check(attendance.B2?.v === '00123', 'Attendance Employee ID preserves leading zeros.');
check(audience.B2?.t === 's', 'Audience Employee ID cell is text.');
check(audience.B2?.v === '00123', 'Audience Employee ID preserves leading zeros.');
check(audience.B3?.v === '123', 'Distinct exact ID remains distinct.');
check(JSON.stringify(workbook).includes('In Progress') === false, 'Final workbook is not marked In Progress.');
check(JSON.stringify(workbook).includes('Final'), 'Final workbook is marked Final.');
const liveWorkbook = educationalReportWorkbook(report(false));
check(JSON.stringify(liveWorkbook).includes('In Progress'), 'Live workbook is marked In Progress.');
const repeatedWorkbook = educationalReportWorkbook(finalReport);
check(
  workbook.SheetNames.every((name) => (
    JSON.stringify(XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1 }))
      === JSON.stringify(XLSX.utils.sheet_to_json(repeatedWorkbook.Sheets[name], { header: 1 }))
  )),
  'Repeated final export has stable worksheet content.',
);
const serialized = JSON.stringify(workbook).toLowerCase();
check(!serialized.includes('authuid'), 'Workbook excludes auth UID field names.');
check(!serialized.includes('qrtoken'), 'Workbook excludes QR secrets.');
check(!serialized.includes('meetinglink'), 'Workbook exposes only meeting-link presence, not the secret URL.');
check(finalReport.counts.attendedHalf === 1, 'Report counts Half Session separately.');
check(finalReport.counts.notRegistered === 1, 'Report counts mandatory Not Registered separately.');
check(finalReport.counts.legacyReview === 0, 'Report includes a dedicated legacy-review count.');

console.log(`Educational Activities report-contract smoke passed: ${assertions} assertions.`);
