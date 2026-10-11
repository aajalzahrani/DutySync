import * as XLSX from 'xlsx';

import { EducationalActivityReport } from './educationalActivityTypes';

function forceTextColumn(sheet: XLSX.WorkSheet, header: string) {
  const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1:A1');
  let targetColumn = -1;
  for (let column = range.s.c; column <= range.e.c; column += 1) {
    const cell = sheet[XLSX.utils.encode_cell({ r: range.s.r, c: column })];
    if (String(cell?.v || '') === header) {
      targetColumn = column;
      break;
    }
  }
  if (targetColumn < 0) return;
  for (let row = range.s.r + 1; row <= range.e.r; row += 1) {
    const address = XLSX.utils.encode_cell({ r: row, c: targetColumn });
    const current = sheet[address];
    if (!current) continue;
    current.t = 's';
    current.v = String(current.v ?? '');
    delete current.w;
  }
}

export function educationalReportWorkbook(report: EducationalActivityReport): XLSX.WorkBook {
  const summaryRows = [
    { Field: 'Report Schema Version', Value: report.schemaVersion },
    { Field: 'Activity', Value: report.activity.title },
    { Field: 'Activity ID', Value: report.activity.id },
    { Field: 'Classification', Value: report.activity.classification },
    { Field: 'Activity Type', Value: report.activity.activityType },
    { Field: 'Delivery Mode', Value: report.activity.deliveryMode },
    { Field: 'Speaker Type', Value: report.activity.speakerType },
    { Field: 'Internal Speakers', Value: report.activity.internalSpeakerNames.join(', ') },
    {
      Field: 'External Speakers',
      Value: report.activity.externalSpeakers.map((speaker) => (
        [speaker.name, speaker.title, speaker.organization].filter(Boolean).join(' - ')
      )).join(', '),
    },
    { Field: 'Organizer', Value: report.activity.organizerName },
    { Field: 'Location', Value: report.activity.location },
    { Field: 'Meeting Link Available', Value: report.activity.meetingLinkPresent ? 'Yes' : 'No' },
    { Field: 'Start Date', Value: report.activity.startDateKey },
    { Field: 'End Date', Value: report.activity.endDateKey },
    { Field: 'Sessions', Value: report.activity.sessionCount },
    { Field: 'Audience at Publish', Value: report.activity.audienceSnapshotCount },
    { Field: 'Report Status', Value: report.reportStatus === 'final' ? 'Final' : 'In Progress' },
    { Field: 'Generated At', Value: report.generatedAt },
    { Field: 'Completed At', Value: report.completedAt || '' },
    { Field: 'Attendance Percentage', Value: report.attendancePercentage },
    {
      Field: 'Target Audience Attendance Percentage',
      Value: report.targetAudienceAttendancePercentage == null
        ? 'Not Applicable'
        : report.targetAudienceAttendancePercentage,
    },
    { Field: 'Participant Attendance Percentage', Value: report.participantAttendancePercentage },
    ...Object.entries(report.counts).map(([Field, Value]) => ({ Field, Value })),
  ];
  const attendanceRows = report.attendanceRows.map((row) => ({
    'Employee Name': row.employeeName,
    'Employee ID': String(row.employeeId || ''),
    Targeted: row.targeted ? 'Yes' : 'No',
    'Target Reason': row.targetReason,
    'Booking Status': row.bookingStatus,
    'Booking Type': row.bookingType,
    'Attendance Status': row.attendanceStatus,
    'Session Date': row.sessionDateKey,
    'Scheduled Start': row.scheduledStart || '',
    'Scheduled End': row.scheduledEnd || '',
    'Actual Start': row.actualStart || '',
    'Actual End': row.actualEnd || '',
    'Attendance Method': row.attendanceMethod,
    'Checked In At': row.checkedInAt || '',
    'Attendance Recorded At': row.attendanceRecordedAt || '',
    'Attendance Recorded By': row.attendanceRecordedBy,
    'Cancellation State': row.cancellationState,
    'Extra Approval State': row.extraApprovalState,
    Organizer: row.organizerContext,
    Sessions: row.sessionLabels.join(', '),
  }));
  const audienceRows = report.audienceRows.map((row) => ({
    'Employee Name': row.employeeName,
    'Employee ID': String(row.employeeId || ''),
    'Target Reason': row.targetReason,
    'Registration Outcome': row.registrationOutcome,
    'Attendance Outcome': row.attendanceOutcome,
    Session: row.sessionLabel,
    'Booking Type': row.bookingType,
  }));
  const sessionRows = report.sessionRows.map((row) => ({
    'Session ID': row.sessionId,
    'Session Date': row.sessionDateKey,
    'Scheduled Start': row.startsAt || '',
    'Scheduled End': row.endsAt || '',
    'Actual Start': row.actualStartedAt || '',
    'Actual End': row.actualEndedAt || '',
    Status: row.status,
    'Delivery Mode': row.deliveryMode,
    Location: row.location,
    Organizer: row.organizerName,
    Speakers: row.speakerNames.join(', '),
    Capacity: row.capacity,
    'Regular Bookings': row.bookedCount,
    'Approved Extra': row.extraCount,
    Attended: row.attendedCount,
    'Attended Half Session': row.attendedHalfCount,
    'No Show': row.noShowCount,
    'Not Recorded': row.notRecordedCount,
    'Cancelled Bookings': row.cancelledBookingCount,
  }));
  const workbook = XLSX.utils.book_new();
  const summarySheet = XLSX.utils.json_to_sheet(summaryRows);
  const attendanceSheet = XLSX.utils.json_to_sheet(attendanceRows);
  const audienceSheet = XLSX.utils.json_to_sheet(audienceRows);
  const sessionSheet = XLSX.utils.json_to_sheet(sessionRows);
  forceTextColumn(attendanceSheet, 'Employee ID');
  forceTextColumn(audienceSheet, 'Employee ID');
  XLSX.utils.book_append_sheet(workbook, summarySheet, 'Activity Summary');
  XLSX.utils.book_append_sheet(workbook, attendanceSheet, 'Attendance Detail');
  XLSX.utils.book_append_sheet(workbook, audienceSheet, 'Audience Summary');
  XLSX.utils.book_append_sheet(workbook, sessionSheet, 'Session Details');
  return workbook;
}

export function safeEducationalReportFilename(title: string, generatedAt: string): string {
  const safeTitle = String(title || 'Educational_Activity')
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60) || 'Educational_Activity';
  return `${safeTitle}_Attendance_Report_${String(generatedAt || new Date().toISOString()).slice(0, 10)}.xlsx`;
}
