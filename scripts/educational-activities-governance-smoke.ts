import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  attendanceEvidencePatch,
  canCreateEducationalDraft,
  canManagePublishedEducationalActivity,
  canSeeEducationalManagementEntry,
  educationalAttendanceCorrectionAllowed,
  educationalAudienceKeysForPerson,
  educationalCompletionBlockers,
  educationalPersonStableKey,
  educationalSessionAwaitingClosure,
  educationalSessionCanStart,
  exactEducationalEmployeeId,
  legacyEducationalEmployeeId,
  normalizeEducationalAttendanceStatus,
} from '../app/educationalActivities/educationalActivityGovernance';
import { educationalReportWorkbook } from '../app/educationalActivities/educationalActivityReportWorkbook';
import {
  EducationalActivity,
  EducationalActivityReport,
  EducationalBooking,
  EducationalSession,
} from '../app/educationalActivities/educationalActivityTypes';

let assertions = 0;
function check(value: unknown, message: string) {
  assert.ok(value, message);
  assertions += 1;
}

const root = path.resolve(__dirname, '..');
const backend = fs.readFileSync(path.join(root, 'functions', 'educationalActivities.js'), 'utf8');
const service = fs.readFileSync(path.join(root, 'app', 'educationalActivities', 'educationalActivityService.ts'), 'utf8');
const management = fs.readFileSync(path.join(root, 'app', 'EducationalActivityManagementDetailsScreen.tsx'), 'utf8');
const editor = fs.readFileSync(path.join(root, 'app', 'EducationalActivityEditorScreen.tsx'), 'utf8');
const profile = fs.readFileSync(path.join(root, 'app', 'ProfileScreen.tsx'), 'utf8');

check(!canSeeEducationalManagementEntry('employee'), 'Employee management entry is hidden.');
check(!canSeeEducationalManagementEntry('orientee'), 'Orientee management entry is hidden.');
check(canSeeEducationalManagementEntry('line_manager'), 'Line Manager management entry is visible.');
check(canSeeEducationalManagementEntry('operation'), 'Operation management entry is visible.');
check(canSeeEducationalManagementEntry('owner'), 'Owner management entry is visible.');
check(!canSeeEducationalManagementEntry('supervisor'), 'Unknown and non-management roles cannot see Activity Studio.');
check(canCreateEducationalDraft('line_manager'), 'Line Manager can create Drafts.');
check(canCreateEducationalDraft('owner'), 'Owner can create Drafts.');
check(canCreateEducationalDraft('operation'), 'Operation can create Drafts.');
check(canManagePublishedEducationalActivity('operation'), 'Operation can manage Published Activities.');
check(profile.includes('canSeeEducationalManagementEntry'), 'Profile uses the production visibility gate.');
check(editor.includes('canCreateEducationalDraft'), 'Editor uses the production Draft gate.');
check(backend.includes('assertDraftCreator(actor)'), 'Backend enforces the Draft creator gate.');

check(exactEducationalEmployeeId('001306') === '001306', 'Exact Employee ID keeps leading zeros.');
check(legacyEducationalEmployeeId('001306') === '1306', 'Legacy adapter remains available.');
check(exactEducationalEmployeeId('00123') !== exactEducationalEmployeeId('123'), 'Exact IDs do not collide.');
check(educationalPersonStableKey({ employeeDocumentId: '001306', fullName: 'A' }) === 'employeeDoc:001306', 'Document ID is the primary stable key.');
const audienceKeys = educationalAudienceKeysForPerson({
  employeeDocumentId: '001306',
  employeeId: '001306',
  employeeIdExact: '001306',
  identitySchemaVersion: 2,
  fullName: 'A',
});
check(audienceKeys.includes('employeeDoc:001306'), 'Audience includes the stable document key.');
check(audienceKeys.includes('employeeExact:001306'), 'Audience includes the exact Employee ID adapter.');
check(!audienceKeys.includes('employee:1306'), 'Schema 2 audience excludes the legacy stripped-ID key.');

check(normalizeEducationalAttendanceStatus('present') === 'attended', 'Legacy present maps to Attended.');
check(normalizeEducationalAttendanceStatus('absent') === 'no_show', 'Legacy absent maps to No Show.');
check(normalizeEducationalAttendanceStatus('attended_half') === 'attended_half', 'Half Session is preserved.');
const cleared = attendanceEvidencePatch('not_recorded', { attendanceRecordedAt: 'stale' });
check(cleared.attendanceRecordedAt === null, 'Not Recorded clears its timestamp.');
check(cleared.attendanceRecordedBy === null, 'Not Recorded clears its actor.');
check(cleared.attendanceMethod === null, 'Not Recorded clears its method.');
check(cleared.checkedInAt === null, 'Not Recorded clears check-in evidence.');

const now = Date.parse('2026-07-27T10:00:00Z');
const baseSession = {
  id: 'S1',
  activityId: 'A1',
  activityTitle: 'Test',
  activityType: 'optional',
  activityStartDateKey: '2026-07-27',
  activityEndDateKey: '2026-07-27',
  speakerNames: ['Speaker'],
  sessionDateKey: '2026-07-27',
  startsAt: '2026-07-27T09:50:00Z',
  endsAt: '2026-07-27T09:59:00Z',
  deliveryMode: 'physical',
  location: 'Room',
  meetingLink: '',
  capacity: 10,
  bookedCount: 1,
  extraAttendeeCount: 0,
  attendanceCount: 0,
  status: 'scheduled',
  attendanceOpen: false,
} satisfies EducationalSession;
check(educationalSessionCanStart(baseSession, now), 'Late Session start is allowed.');
check(!educationalSessionCanStart({ ...baseSession, startsAt: '2026-07-27T10:20:01Z' }, now), 'Start earlier than 15 minutes is blocked.');
check(educationalSessionAwaitingClosure({
  ...baseSession,
  status: 'in_progress',
  actualStartedAt: '2026-07-27T09:50:00Z',
}, now), 'Active Session past scheduled end is Awaiting Closure.');

const activity = {
  id: 'A1',
  title: 'Test',
  description: '',
  classification: 'Education',
  activityType: 'optional',
  deliveryMode: 'physical',
  speakerType: 'internal',
  speakers: [],
  externalSpeakers: [],
  organizer: null,
  startDateKey: '2026-07-27',
  endDateKey: '2026-07-27',
  location: 'Room',
  meetingLink: '',
  instructionKeys: [],
  instructionNotes: '',
  bookingDeadline: '',
  status: 'in_progress',
  sessionCount: 1,
} satisfies EducationalActivity;
const booking = {
  id: 'B1',
  activityId: 'A1',
  sessionId: 'S1',
  activityTitle: 'Test',
  sessionDateKey: '2026-07-27',
  startsAt: baseSession.startsAt,
  endsAt: baseSession.endsAt,
  status: 'booked',
  attendanceStatus: 'not_recorded',
  bookingType: 'regular',
} satisfies EducationalBooking;
check(educationalCompletionBlockers({
  activity,
  sessions: [{ ...baseSession, status: 'in_progress', actualStartedAt: baseSession.startsAt }],
  bookings: [booking],
  pendingRequestCount: 0,
}).includes('A Session is still in progress.'), 'Active Session blocks completion.');
check(educationalCompletionBlockers({
  activity,
  sessions: [{ ...baseSession, status: 'completed', actualStartedAt: baseSession.startsAt, actualEndedAt: baseSession.endsAt }],
  bookings: [booking],
  pendingRequestCount: 0,
}).includes('Attendance is not complete.'), 'Not Recorded blocks completion.');
check(educationalCompletionBlockers({
  activity,
  sessions: [{ ...baseSession, status: 'completed', actualStartedAt: baseSession.startsAt, actualEndedAt: baseSession.endsAt }],
  bookings: [{ ...booking, attendanceStatus: 'attended' }],
  pendingRequestCount: 1,
}).includes('Attendance Requests are still pending.'), 'Pending Attendance Request blocks completion.');
check(educationalCompletionBlockers({
  activity,
  sessions: [{ ...baseSession, status: 'completed', actualStartedAt: baseSession.startsAt, actualEndedAt: baseSession.endsAt }],
  bookings: [{ ...booking, attendanceStatus: 'attended' }],
  pendingRequestCount: 0,
}).length === 0, 'Resolved completed Sessions pass completion.');
check(educationalAttendanceCorrectionAllowed({
  role: 'speaker',
  isScopedOperator: true,
  session: { ...baseSession, status: 'completed', actualEndedAt: new Date(now - 23 * 60 * 60 * 1000).toISOString() },
  activity,
  nowMs: now,
}), 'Scoped correction is allowed within 24 hours.');
check(!educationalAttendanceCorrectionAllowed({
  role: 'speaker',
  isScopedOperator: true,
  session: { ...baseSession, status: 'completed', actualEndedAt: new Date(now - 25 * 60 * 60 * 1000).toISOString() },
  activity,
  nowMs: now,
}), 'Scoped correction is rejected after 24 hours.');

const report: EducationalActivityReport = {
  schemaVersion: 3,
  activity: {
    id: 'A1',
    title: 'Test',
    activityType: 'optional',
    classification: 'Education',
    status: 'completed',
    deliveryMode: 'physical',
    speakerType: 'internal',
    internalSpeakerNames: ['Speaker'],
    externalSpeakers: [],
    organizerName: 'Organizer',
    location: 'Room',
    meetingLinkPresent: false,
    startDateKey: '2026-07-27',
    endDateKey: '2026-07-27',
    sessionCount: 1,
    audienceSnapshotCount: 0,
  },
  final: true,
  reportStatus: 'final',
  generatedAt: '2026-07-27T10:00:00Z',
  completedAt: '2026-07-27T10:00:00Z',
  attendancePercentage: 100,
  targetAudienceAttendancePercentage: null,
  participantAttendancePercentage: 100,
  counts: {
    total: 1, attended: 1, attendedHalf: 0, noShow: 0, notRecorded: 0,
    notRegistered: 0, cancelledBooking: 0, regularBookings: 1, extraBookings: 0,
    legacyReview: 0,
  },
  attendanceRows: [{
    employeeId: '001306', employeeName: 'Test Employee', attendanceStatus: 'attended',
    targeted: false, targetReason: '', bookingType: 'regular', bookingStatus: 'booked',
    sessionDateKey: '2026-07-27', scheduledStart: baseSession.startsAt, scheduledEnd: baseSession.endsAt,
    actualStart: baseSession.startsAt, actualEnd: baseSession.endsAt, attendanceMethod: 'manual',
    checkedInAt: null, attendanceRecordedAt: baseSession.endsAt, attendanceRecordedBy: 'employeeDoc:manager',
    cancellationState: '', extraApprovalState: '', organizerContext: 'Organizer', rowSchemaVersion: 2,
    sessionIds: ['S1'], sessionLabels: ['Session 1'],
  }],
  sessionRows: [{
    sessionId: 'S1', sessionDateKey: '2026-07-27', startsAt: baseSession.startsAt, endsAt: baseSession.endsAt,
    actualStartedAt: baseSession.startsAt, actualEndedAt: baseSession.endsAt, status: 'completed',
    deliveryMode: 'physical', location: 'Room', organizerName: 'Organizer', speakerNames: ['Speaker'], capacity: 10,
    bookedCount: 1, extraCount: 0, attendedCount: 1, attendedHalfCount: 0, noShowCount: 0, notRecordedCount: 0,
    cancelledBookingCount: 0,
  }],
  audienceRows: [],
};
const workbook = educationalReportWorkbook(report);
check(workbook.SheetNames.join('|') === 'Activity Summary|Attendance Detail|Audience Summary|Session Details', 'XLSX contains exactly four approved sheets.');
check(workbook.Sheets['Attendance Detail'].B2?.t === 's', 'XLSX Employee ID remains a text cell.');
check(workbook.Sheets['Attendance Detail'].B2?.v === '001306', 'XLSX preserves leading zeros.');

check(service.includes("callEducational('startEducationalSession'"), 'Rendered service uses Start Session callable.');
check(service.includes("callEducational('endEducationalSession'"), 'Rendered service uses End Session callable.');
check(management.includes('Mark All Attended Half Session'), 'End Session modal includes Half Session bulk resolution.');
check(management.includes('Review Individually'), 'End Session modal includes individual review.');
check(backend.includes("attendanceStatus: 'attended'"), 'QR writes Attended.');
check(backend.includes("collection('attendanceHistory')"), 'Attendance corrections append history.');
check(backend.includes("collection('audienceSnapshots')"), 'Publish stores the audience snapshot.');
check(backend.includes("collection('reportChunks')"), 'Final report uses bounded chunks.');
check(backend.includes('loadEducationalActivityReport'), 'Report callable is exported.');
check(backend.includes('withdrawEducationalAttendanceRequest'), 'Attendance Request withdrawal is exported.');

console.log(`Educational Activities governance smoke passed: ${assertions} assertions.`);
