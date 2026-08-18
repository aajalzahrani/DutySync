const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const backend = require(path.join(ROOT, 'functions', 'educationalActivities.js'));
const source = fs.readFileSync(path.join(ROOT, 'functions', 'educationalActivities.js'), 'utf8').replace(/\r\n/g, '\n');
let assertions = 0;

function check(value, message) {
  assertions += 1;
  assert.ok(value, message);
}

const validDraft = backend.normalizeDraft({
  title: '  Safe   Ventilation  ',
  description: 'Practice',
  classification: 'Clinical Education',
  activityType: 'mandatory',
  deliveryMode: 'physical',
  speakerType: 'internal',
  speakers: [
    {
      authUid: 'speaker-auth',
      employeeDocumentId: 'speaker-doc',
      employeeIdExact: '001306',
      employeeId: '001306',
      identitySchemaVersion: 2,
      fullName: 'Speaker One',
      role: 'employee',
    },
    {
      authUid: 'speaker-auth',
      employeeDocumentId: 'speaker-doc',
      employeeIdExact: '001306',
      employeeId: '001306',
      identitySchemaVersion: 2,
      fullName: 'Duplicate',
      role: 'supervisor',
    },
  ],
  organizer: {
    authUid: 'organizer-auth',
    employeeDocumentId: 'organizer-doc',
    employeeIdExact: '000777',
    employeeId: '000777',
    identitySchemaVersion: 2,
    fullName: 'Organizer One',
    role: 'line_manager',
  },
  startDateKey: '2026-07-26',
  endDateKey: '2026-07-28',
  dateMode: 'specific_dates',
  specificDateKeys: ['2026-07-26', '2026-07-28'],
  timeSlots: [{ key: 'one', startTime: '07:30', endTime: '08:30' }],
  capacity: 1,
  audienceKeys: ['specific'],
  specificEmployees: [{
    authUid: 'employee-auth',
    employeeDocumentId: 'employee-doc',
    employeeIdExact: '000045',
    employeeId: '000045',
    identitySchemaVersion: 2,
    fullName: 'Employee One',
  }],
  location: 'Room 1',
});

check(validDraft.title === 'Safe Ventilation', 'Server trims and normalizes activity titles.');
check(validDraft.speakers.length === 1, 'Server prevents duplicate Speakers.');
check(validDraft.speakers[0].employeeId === '001306', 'Server preserves original Employee ID.');
check(validDraft.speakers[0].employeeIdNormalized === '001306', 'Server stores exact normalized Employee ID.');
check(validDraft.speakers[0].employeeIdLegacyNormalized === '1306', 'Server stores the legacy Employee ID adapter separately.');
check(validDraft.audienceKeys.includes('employeeExact:000045'), 'Server builds stable exact Specific Employee audience keys.');
check(backend.validateDraft(validDraft).length === 0, 'Server accepts a valid draft.');
check(backend.generateSessions(validDraft).length === 2, 'Server generates deterministic sessions.');
check(backend.deterministicId('a', 'b') === backend.deterministicId('a', 'b'), 'Operation IDs are deterministic.');
check(backend.deterministicId('a', 'b') !== backend.deterministicId('a', 'c'), 'Different operations receive different IDs.');
check(!backend.PUBLISHED_IMMUTABLE_FIELDS.includes('bookingDeadline'), 'Published booking deadlines are editable with session validation.');
check(!backend.PUBLISHED_IMMUTABLE_FIELDS.includes('excludedSessionKeys'), 'Published session exclusions are editable before booking history exists.');
check(!backend.PUBLISHED_IMMUTABLE_FIELDS.includes('deliveryMode'), 'Published delivery mode is an approved editable field.');
check(!backend.publishedImmutableFieldsChanged(validDraft, { ...validDraft, capacity: 2 }), 'Published capacity changes are governed instead of rejected blindly.');
check(backend.publishedImmutableFieldsChanged(validDraft, { ...validDraft, speakerType: 'external' }), 'Published Speaker Type remains immutable.');
check(!backend.publishedImmutableFieldsChanged(validDraft, { ...validDraft, title: 'Updated title' }), 'Published descriptive edits remain allowed.');
check(backend.ATTENDANCE_STATUSES.has('no_show'), 'No Show is accepted by backend attendance validation.');
check(backend.MAX_SESSIONS_PER_ACTIVITY === 100, 'The server session maximum is exactly 100.');
check(
  backend.educationalDraftDeletionBlockReason({ role: 'employee', status: 'draft' })
    === 'Only the Owner can delete an Activity Draft.',
  'Draft deletion rejects non-Owners.',
);
check(
  backend.educationalDraftDeletionBlockReason({ role: 'owner', status: 'published' })
    === 'Only Draft Activities can be deleted. Cancel published Activities instead.',
  'Draft deletion rejects published Activities.',
);
check(
  backend.educationalDraftDeletionBlockReason({ role: 'owner', status: 'draft', hasOperationalHistory: true })
    === 'This Draft has operational history and cannot be deleted.',
  'Draft deletion rejects unexpected operational history.',
);
check(
  backend.educationalDraftDeletionBlockReason({ role: 'owner', status: 'draft' }) === '',
  'A clean Owner Draft is eligible for deletion.',
);

const tooManyDates = [];
for (let cursor = Date.parse('2026-01-01T00:00:00Z'); tooManyDates.length < 101; cursor += 24 * 60 * 60 * 1000) {
  tooManyDates.push(new Date(cursor).toISOString().slice(0, 10));
}
const oversizedDraft = backend.normalizeDraft({
  ...validDraft,
  startDateKey: tooManyDates[0],
  endDateKey: tooManyDates[tooManyDates.length - 1],
  specificDateKeys: tooManyDates,
});
check(
  backend.validateDraft(oversizedDraft).includes('Activities can contain up to 100 sessions.'),
  'The server rejects activities with more than 100 sessions.',
);

const startsAtMs = Date.parse('2026-07-26T07:30:00+03:00');
check(backend.attendanceWindowContains(startsAtMs, startsAtMs - 15 * 60 * 1000), 'Attendance opens exactly 15 minutes before start.');
check(backend.attendanceWindowContains(startsAtMs, startsAtMs + 30 * 60 * 1000), 'Attendance remains open exactly 30 minutes after start.');
check(!backend.attendanceWindowContains(startsAtMs, startsAtMs + 30 * 60 * 1000 + 1), 'Attendance closes after 30 minutes from start.');

const timestamp = (milliseconds) => ({ toMillis: () => milliseconds });
const cancellable = {
  booking: { status: 'booked', attendanceStatus: 'not_recorded' },
  session: { status: 'scheduled', startsAt: timestamp(startsAtMs) },
  activity: { status: 'published' },
  nowMs: startsAtMs - 60 * 1000,
};
check(backend.bookingCancellationBlockReason(cancellable) === '', 'A future unattended booking can be cancelled.');
check(
  backend.bookingCancellationBlockReason({ ...cancellable, nowMs: startsAtMs }) === 'Bookings cannot be cancelled after the session starts.',
  'Cancellation is rejected after session start.',
);
check(
  backend.bookingCancellationBlockReason({
    ...cancellable,
    booking: { status: 'booked', attendanceStatus: 'present' },
  }) === 'Recorded attendance cannot be cancelled.',
  'Cancellation is rejected after attendance.',
);
const cancellableSession = {
  session: { status: 'scheduled', startsAt: timestamp(startsAtMs), attendanceOpen: false, attendanceCount: 0 },
  activity: { status: 'published' },
  nowMs: startsAtMs - 60 * 1000,
};
check(backend.sessionCancellationBlockReason(cancellableSession) === '', 'A future unattended session can be cancelled.');
check(
  backend.sessionCancellationBlockReason({ ...cancellableSession, nowMs: startsAtMs })
    === 'Use Mark Not Held for a past Session that never started.',
  'Past unstarted Sessions require the explicit Not Held path.',
);
check(
  backend.sessionCancellationBlockReason({
    ...cancellableSession,
    nowMs: startsAtMs,
    cancellationType: 'not_held',
  }) === '',
  'A past unstarted Session can be marked as Not Held.',
);
check(
  backend.sessionCancellationBlockReason({
    ...cancellableSession,
    cancellationType: 'not_held',
  }) === 'A future Session should be cancelled, not marked as Not Held.',
  'A future Session cannot be marked as Not Held.',
);
check(
  backend.sessionCancellationBlockReason({
    ...cancellableSession,
    session: { ...cancellableSession.session, attendanceOpen: true },
  }) === 'Close Attendance before cancelling this session.',
  'Session cancellation is rejected while Attendance is open.',
);
check(
  backend.sessionCancellationBlockReason({
    ...cancellableSession,
    hasRecordedAttendance: true,
  }) === 'Recorded attendance prevents session cancellation.',
  'Session cancellation is rejected when an active booking has recorded attendance.',
);
check(!backend.qrAccessAllowed('published', 'scheduled'), 'Scheduled Session QR is unavailable before manual Start Session.');
check(backend.qrAccessAllowed('in_progress', 'in_progress'), 'Active Session QR is available after manual Start Session.');
check(!backend.qrAccessAllowed('draft', 'scheduled'), 'Draft Activity QR is unavailable.');
check(!backend.qrAccessAllowed('completed', 'scheduled'), 'Completed Activity QR is unavailable.');
check(!backend.qrAccessAllowed('published', 'cancelled'), 'Cancelled Session QR is unavailable.');

const employeeBookingDto = backend.bookingResponse('booking-1', {
  activityId: 'activity-1',
  sessionId: 'session-1',
  employeeAuthUid: 'sensitive-auth-uid',
  employeeId: '001306',
  employeeName: 'Employee One',
  status: 'booked',
});
check(!Object.hasOwn(employeeBookingDto, 'employeeAuthUid'), 'Employee booking DTO excludes auth UID.');
check(!Object.hasOwn(employeeBookingDto, 'employeeId'), 'Employee booking DTO excludes employee identity.');
const employeeActivityDto = backend.activityResponse('activity-1', {
  title: 'Safe Ventilation',
  audienceKeys: ['employee:1306'],
  specificEmployees: [{ employeeId: '001306', fullName: 'Employee One' }],
  mandatoryNotificationCampaignStatus: 'processing',
});
check(!Object.hasOwn(employeeActivityDto, 'audienceKeys'), 'Employee activity DTO excludes audience implementation fields.');
check(!Object.hasOwn(employeeActivityDto, 'specificEmployees'), 'Employee activity DTO excludes specific employee lists.');
check(!Object.hasOwn(employeeActivityDto, 'mandatoryNotificationCampaignStatus'), 'Employee activity DTO excludes campaign fields.');
const dtoTimestamp = { toDate: () => new Date('2026-07-27T04:30:00.000Z') };
const serializedSession = backend.sessionResponse('session-iso', {
  startsAt: dtoTimestamp,
  endsAt: { _seconds: Date.parse('2026-07-27T05:30:00.000Z') / 1000 },
  bookingDeadlineAt: { seconds: Date.parse('2026-07-26T20:59:00.000Z') / 1000 },
});
check(serializedSession.startsAt === '2026-07-27T04:30:00.000Z', 'Session startsAt is serialized as JSON-safe ISO.');
check(serializedSession.endsAt === '2026-07-27T05:30:00.000Z', 'Session endsAt supports Admin Timestamp JSON shape.');
check(serializedSession.bookingDeadlineAt === '2026-07-26T20:59:00.000Z', 'Booking deadline is serialized as JSON-safe ISO.');
check(backend.timestampIso(dtoTimestamp) === '2026-07-27T04:30:00.000Z', 'Firestore Timestamp conversion is deterministic.');

const safePublishedEdit = backend.normalizePublishedActivityChanges({
  title: 'Updated Title',
  description: 'Updated description',
  classification: 'Updated Classification',
  activityType: 'mandatory',
  deliveryMode: 'blended',
  speakers: [{
    authUid: 'speaker-auth',
    employeeDocumentId: 'speaker-doc',
    employeeIdExact: '001306',
    employeeId: '001306',
    identitySchemaVersion: 2,
    fullName: 'Speaker One',
  }],
  externalSpeakers: [],
  organizer: {
    authUid: 'organizer-auth',
    employeeDocumentId: 'organizer-doc',
    employeeIdExact: '000777',
    employeeId: '000777',
    identitySchemaVersion: 2,
    fullName: 'Organizer One',
  },
  instructionKeys: ['reading_required'],
  instructionNotes: 'Bring notes',
  location: 'Room 2',
  meetingLink: 'https://example.test/meeting',
}, {
  ...validDraft,
  deliveryMode: 'blended',
  meetingLink: 'https://example.test/meeting',
  organizer: {
    authUid: 'organizer-auth',
    employeeDocumentId: 'organizer-doc',
    employeeIdExact: '000777',
    employeeId: '000777',
    identitySchemaVersion: 2,
    fullName: 'Organizer One',
  },
});
check(!safePublishedEdit.error && safePublishedEdit.changes.title === 'Updated Title', 'Published descriptive edits are accepted.');
check(safePublishedEdit.changes.speakers[0].employeeId === '001306', 'Published Speaker updates preserve original Employee ID.');
check(safePublishedEdit.changes.speakers[0].employeeIdNormalized === '001306', 'Published Speaker updates retain exact identity.');
check(safePublishedEdit.changes.speakers[0].employeeIdLegacyNormalized === '1306', 'Published Speaker updates retain the legacy adapter.');
const lockedPublishedEdit = backend.normalizePublishedActivityChanges({
  title: 'Updated Title',
  speakerType: 'external',
}, validDraft);
check(lockedPublishedEdit.error === 'Published session settings cannot be changed.', 'Direct published locked-field manipulation is rejected.');

check(backend.audienceMatches(['all'], { role: 'employee', employeeId: '1' }), 'All Staff matches active staff.');
check(backend.audienceMatches(['role:line_manager'], { role: 'line_manager', employeeId: '1' }), 'Canonical role audience matches.');
check(backend.audienceMatches(['status:orientee'], { role: 'orientee', employeeId: '1' }), 'Orientee audience matches.');
check(
  backend.audienceMatches(
    ['employeeExact:001306'],
    { role: 'employee', employeeIdExact: '001306', identitySchemaVersion: 2 },
  ),
  'Specific Employee audience matches exact schema 2 identity.',
);
check(
  !backend.audienceMatches(
    ['employeeExact:001306'],
    { role: 'employee', employeeIdExact: '000045', identitySchemaVersion: 2 },
  ),
  'Non-targeted employee is rejected.',
);
check(
  !backend.audienceMatches(
    ['employeeExact:001306'],
    { role: 'owner', employeeIdExact: '999999', identitySchemaVersion: 2 },
  ),
  'Owner role does not bypass Specific Employee targeting.',
);
check(
  !backend.audienceMatches(
    ['employeeExact:001306'],
    { role: 'employee', employeeIdExact: '000045', identitySchemaVersion: 2, speaker: true },
  ),
  'Speaker identity does not bypass Specific Employee targeting.',
);

check(source.includes("db.runTransaction(async (transaction) =>"), 'Authoritative mutations use Firestore transactions.');
check(source.includes("const loadAvailableEducationalSessions = onEducationalCall"), 'Available sessions use the authenticated Gen 2 callable adapter.');
check(source.includes("const loadSpeakerEducationalActivities = onEducationalCall(async (data, context)"), 'Speaker callable passes its actual request payload to actor resolution.');
check(source.includes("const updatePublishedEducationalActivity = onEducationalCall"), 'Published Activity edits use a dedicated callable.');
check(source.includes('Object.keys(raw).filter((field) => !PUBLISHED_EDITABLE_FIELDS.has(field))'), 'Published edit payload rejects every non-approved field.');
check(source.includes('speakerEmployeeIdsNormalized: normalized.changes.speakerEmployeeIdsNormalized'), 'Published Speaker updates invalidate the activity-scoped Speaker assignment data.');
check(source.includes("console.error('educational_available_query_failed'"), 'Available query failures emit a safe structured server log.');
check(source.includes("where('audienceKeys', 'array-contains-any', audienceKeys)"), 'Available sessions are targeted by server-resolved audience keys.');
check(!source.includes("sessionQuery.where('hasRegularSeat', '==', true)"), 'Home keeps fully booked Request Attendance Activities visible.');
check(source.includes('const candidates = new Map()') && source.includes('candidates.set(activityId, current)'), 'Available output is deduplicated by Activity.');
check(source.includes('transaction.get(futureSessionsQuery)'), 'Attendance Request evaluates all future Sessions inside the transaction.');
check(
  source.includes("const hasAvailableRegularSeat = policies.structureMode === 'multi_session_course'"),
  'Attendance Request detects any bookable repeated Session or complete required-course seat set.',
);
check(source.includes("? 'Register for the available course instead.'")
  && source.includes(": 'Book an available session instead.'"), 'Attendance Request is rejected while a normal registration path remains available.');
check(
  source.includes("where('speakerAssignmentKeys', 'array-contains', stableKey)")
    && source.includes("where('speakerEmployeeIdsNormalized', 'array-contains', actor.employeeIdLegacyNormalized)"),
  'Speaker list prefers stable identity and retains the legacy adapter.',
);
check(source.includes("['published', 'booking_closed', 'in_progress', 'completed'].includes(value.status)"), 'Speaker list excludes drafts and cancelled activities.');
check(source.includes("Number(sessionData.bookedCount || 0) >= Number(sessionData.capacity || 0)"), 'Last-seat capacity is checked inside the booking transaction.');
check(source.includes("throw new HttpsError('already-exists', 'You already have a booking for this activity.')"), 'Duplicate active booking is rejected.');
check(source.includes("bookedCount: admin.firestore.FieldValue.increment(1)"), 'Successful regular booking increments once.');
check(source.includes("hasRegularSeat: Number(sessionData.bookedCount || 0) + 1 < Number(sessionData.capacity || 0)"), 'Last regular seat closes availability inside the booking transaction.');
check(source.includes("[counter]: Math.max(current - 1, 0)"), 'Cancellation cannot make counters negative.');
check(source.includes("hasRegularSeat: Number(session.capacity || 0) > 0"), 'Regular cancellation reopens session availability.');
check(source.includes("status: freshRequestType === 'waitlist' ? 'booked' : 'extra_approved'"), 'Attendance approval distinguishes a regular waitlist seat from approved extra attendance.');
check(source.includes("extraAttendeeCount: admin.firestore.FieldValue.increment(1)"), 'Extra approval does not consume regular capacity.');
check(source.includes("requestData.status !== 'pending'"), 'Concurrent request decisions permit only one decision.');
check(source.includes('if (eligibility.alreadyPresent)'), 'Duplicate QR scans are idempotent.');
check(source.includes('!bookingSnap.exists') && source.includes("No booking found for this session."), 'QR check-in requires an existing session booking.');
check(source.includes("const bookingRef = db.collection(COLLECTIONS.bookings).doc("), 'QR check-in resolves only the deterministic existing booking.');
check(source.includes("crypto.timingSafeEqual"), 'QR token hashes use timing-safe comparison.');
check(source.includes("qrTokenVersion"), 'QR replacement is versioned.');
check(source.includes("attendanceOpen"), 'QR check-in requires attendance to be open.');
check(source.includes('const counts = attendanceCounterTransition('), 'QR check-in applies one authoritative attendance counter transition.');
check(
  source.includes('const counts = attendanceCounterTransition(sessionData, oldStatus, status)'),
  'Manual attendance corrections use the same authoritative counter transition.',
);

check(source.includes("activityData.activityType !== 'mandatory' || activityData.status !== 'published'"), 'Optional or unpublished activities cannot announce.');
check(source.includes("mandatoryNotificationCampaignStatus: 'processing'"), 'Mandatory campaign state is claimed atomically.');
check(source.includes("mandatoryNotificationLeaseExpiresAt"), 'Concurrent mandatory campaigns are blocked by a bounded lease.');
check(source.includes("mandatoryNotificationCampaignStatus: 'completed'"), 'Mandatory campaign completes once.');
check(source.includes('deterministicId(campaign.campaignId, recipientKey)'), 'Mandatory notification documents are deterministic per audience revision.');
check(source.includes("isAssignedSpeaker(actor, activity.data,"), 'Speaker access is activity-scoped and collision-aware.');
check(source.includes("Operational access is limited to assigned activities."), 'Unassigned scoped operations are rejected.');
check(source.includes("if (!await canManageActivitySafe(actor, activity.data))"), 'Speaker assignment does not grant manager-only actions.');
check(
  source.includes("['completing', 'completed', 'cancelled'].includes(activity.data.status)")
    && source.includes('const activityData = freshActivity.data() || {}'),
  'Completed and cancelled activities are read-only and mutation transactions re-read activity state.',
);
check(source.includes("!ACTIVE_BOOKING_STATUSES.has(bookingSnap.data()?.status)"), 'Manual attendance rejects cancelled bookings inside its transaction.');
check(source.includes("transaction.get(activity.ref)"), 'Attendance mutations recheck activity status inside transactions.');
check(source.includes("status: 'in_progress'") && source.includes("status: 'completed'"), 'Session lifecycle uses explicit Start and End states.');
check(source.includes("if (!qrAccessAllowed(activity.data.status, session.data.status))"), 'QR operations enforce the exact active Activity and Session contract.');

check(source.includes("taskQueue(TASK_QUEUE_NAME).enqueue"), 'Reminders use Cloud Tasks.');
check(source.includes("id: deterministicId(\n            'educational_booking_reminder_task',\n            bookingId,"), 'Each booking reminder uses a deterministic Cloud Task ID.');
check(source.includes("expectedSessionStartMs - 30 * 60 * 1000"), 'Reminder time is session start minus 30 minutes.');
check(source.includes("Number(booking.reminderVersion || 0) !== reminderVersion"), 'Old booking reminder versions no-op.');
check(source.includes("await scheduleBookingReminder(reminder);"), 'Regular and Extra booking paths schedule their booking reminder.');
check(source.includes("deterministicId('educational_booking_reminder', bookingId, reminderVersion, expectedSessionStartMs)"), 'Reminder retries cannot duplicate notifications.');
check(source.includes("reminderState: 'staged'") || source.includes("return { state: 'staged' }"), 'Far-future reminders are staged.');
check(
  !source.slice(source.indexOf('async function executeReminder'), source.indexOf('const educationalSessionReminderTask')).includes('.limit(500)'),
  'Reminder delivery has no 500-booking session fan-out limit.',
);
const reminderHandler = source.slice(source.indexOf('async function executeReminder'), source.indexOf('const educationalSessionReminderTask'));
check(!reminderHandler.includes('.where('), 'Reminder handler reads one booking and never queries session attendees.');
check(reminderHandler.includes('db.collection(COLLECTIONS.bookings).doc(bookingId).get()'), 'Reminder handler reads the payload booking directly.');
check(reminderHandler.includes("reason: 'booking_inactive'"), 'Cancelled bookings safely no-op.');
check(reminderHandler.includes("reason: 'activity_inactive'"), 'Cancelled activities safely no-op.');
check(reminderHandler.includes("reason: 'session_inactive'"), 'Cancelled sessions safely no-op.');
check(source.includes('bookingId,\n          activityId,\n          sessionId,\n          expectedSessionStartMs,\n          reminderVersion,'), 'Cloud Task payload contains the complete booking identity and version.');
check(source.includes("where('reminderState', '==', 'staged')") && source.includes("where('reminderAt', '<=', threshold)"), 'Low-frequency staging scans only eligible booking reminders.');

check(source.includes('freshRequestedSessionId !== session.id'), 'Approval rejects any Session other than the requested Session.');
check(source.includes("const requestedSessionId = clean(data?.requestedSessionId"), 'Attendance Request stores one selected Session.');
check(source.includes("const reason = clean(data?.reason, 500)"), 'Attendance Request stores an optional bounded Reason.');
check(source.includes("['pending', 'approved'].includes(existingRequest.status)"), 'Pending and Approved requests cannot be duplicated.');
check(source.includes('decisionHistory: requestSnap?.exists ? requestDecisionHistory(existingRequest) : []'), 'Rejected and Cancelled requests preserve prior decision history when resubmitted.');
check(source.includes('startsAtMs <= Date.now() || sessionData.status !== \'scheduled\''), 'Approval rejects past and unscheduled sessions.');
check(source.includes("A regular seat is available for this session."), 'Approval rejects a non-full session.');
check(source.includes('updateRelatedBookings({'), 'Activity and session cancellation propagate to related bookings.');
check(source.includes("cancellationReason: 'activity_cancelled'"), 'Activity cancellation records a booking cancellation reason.');
check(source.includes("effectiveCancellationType === 'not_held'") && source.includes("'session_not_held'"), 'Session cancellation distinguishes Cancelled from Not Held.');
check(source.includes("booking.bookingType === 'extra'") && source.includes("status: 'cancelled'"), 'Cancelling an approved Extra booking releases its Attendance Request for a later resubmission.');
check(
  source.includes('bookedActivityIds.forEach((activityId) => candidates.delete(activityId));')
    && source.includes('excludedActivityIds.has(activityId)'),
  'Available paging returns one card per Activity and skips booked or previously loaded Activities.',
);
check(source.includes('scanned < scanLimit') && source.includes('cursorStartsAtMillis'), 'Available paging exposes a stable bounded continuation cursor.');
check(source.includes("scope === 'both' || scope === 'bookings'") && source.includes('bookingsNextCursor'), 'Attendee operations return independently paged booking results.');
check(source.includes("scope === 'both' || scope === 'requests'") && source.includes('requestsNextCursor'), 'Attendance Request operations return independently paged request results.');
check(source.includes('.orderBy(admin.firestore.FieldPath.documentId(), \'asc\')'), 'Booking pagination uses a document ID tie-breaker.');
check(source.includes('.orderBy(admin.firestore.FieldPath.documentId(), \'desc\')'), 'Request pagination uses a document ID tie-breaker.');
check(!source.includes('.limit(150)'), 'Session attendee operations no longer stop at 150 records.');
check(source.includes('.limit(SESSION_OPERATIONS_PAGE_SIZE)'), 'Session operations use the shared 100-record page limit.');
check(source.includes('transaction.get(attendedBookedQuery)') && source.includes('transaction.get(attendedExtraQuery)'), 'Session cancellation rechecks active recorded attendance inside the transaction.');
const cancellationHandler = source.slice(source.indexOf('const cancelEducationalSession'), source.indexOf('async function executeReminder'));
check(!cancellationHandler.includes('attendanceCount: 0'), 'Session cancellation never erases the attendance count.');

check(source.includes(".where('authUid', '==', uid).limit(2)"), 'Every callable resolves the authenticated employee with a bounded query.');
check(source.includes("evaluateEmployeeAccess(employee, todayIsoRiyadh())"), 'Every callable checks dynamic active access.');
check(source.includes("employeeId: actor.employeeId"), 'Writes preserve original Employee ID.');
check(source.includes("employeeIdNormalized: actor.employeeIdExact"), 'Writes store exact normalized Employee ID without stripping zeros.');
check(source.includes("employeeIdLegacyNormalized: actor.employeeIdLegacyNormalized"), 'Writes keep the legacy adapter separately.');
check(!source.includes("Number(actor.employeeId"), 'Employee ID is never cast to a number.');
check(!source.includes("console.log(parsed.token"), 'Raw QR tokens are not logged.');

console.log(`Educational activities backend smoke passed: ${assertions} assertions.`);
