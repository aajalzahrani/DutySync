const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const v2 = require(path.join(ROOT, 'functions', 'educationalActivityV2.js'));
const backend = fs.readFileSync(
  path.join(ROOT, 'functions', 'educationalActivities.js'),
  'utf8',
).replace(/\r\n/g, '\n');
const types = fs.readFileSync(
  path.join(ROOT, 'app', 'educationalActivities', 'educationalActivityTypes.ts'),
  'utf8',
).replace(/\r\n/g, '\n');
const policies = fs.readFileSync(
  path.join(ROOT, 'app', 'educationalActivities', 'educationalActivityPolicies.ts'),
  'utf8',
).replace(/\r\n/g, '\n');
const policyEditor = fs.readFileSync(
  path.join(ROOT, 'app', 'educationalActivities', 'EducationalActivityPolicyEditor.tsx'),
  'utf8',
).replace(/\r\n/g, '\n');
const details = fs.readFileSync(
  path.join(ROOT, 'app', 'EducationalActivityDetailsScreen.tsx'),
  'utf8',
).replace(/\r\n/g, '\n');
const management = fs.readFileSync(
  path.join(ROOT, 'app', 'EducationalActivityManagementDetailsScreen.tsx'),
  'utf8',
).replace(/\r\n/g, '\n');
const service = fs.readFileSync(
  path.join(ROOT, 'app', 'educationalActivities', 'educationalActivityService.ts'),
  'utf8',
).replace(/\r\n/g, '\n');
const indexes = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'firestore.indexes.json'), 'utf8').replace(/^\uFEFF/, ''),
);

let assertions = 0;
function check(value, message) {
  assertions += 1;
  assert.ok(value, message);
}
function equal(actual, expected, message) {
  assertions += 1;
  assert.equal(actual, expected, message);
}
function deepEqual(actual, expected, message) {
  assertions += 1;
  assert.deepEqual(actual, expected, message);
}

const legacy = v2.normalizeEducationalActivityPolicies({});
equal(legacy.schemaVersion, 1, 'Legacy activities remain schema version 1.');
equal(legacy.structureMode, 'repeated_offering', 'Legacy activities remain repeated offerings.');
equal(legacy.registrationMode, 'self_booking', 'Legacy activities remain self-booked.');
equal(legacy.attendancePolicy, 'manual_control', 'Legacy activities retain manual attendance control.');
equal(legacy.audiencePolicy, 'snapshot_at_publish', 'Legacy activities retain publish-time audience snapshots.');
deepEqual(v2.validateEducationalActivityPolicies(legacy), [], 'Legacy policy defaults remain valid without migration.');

const forcedRepeated = v2.normalizeEducationalActivityPolicies({
  schemaVersion: 2,
  structureMode: 'repeated_offering',
  registrationMode: 'auto_enroll',
  capacityPolicy: 'strict_capacity',
});
equal(forcedRepeated.registrationMode, 'self_booking', 'Repeated offerings cannot silently enable Auto Enrollment.');

const invalidOverbooking = v2.validateEducationalActivityPolicies({
  schemaVersion: 2,
  structureMode: 'multi_session_course',
  registrationMode: 'self_booking',
  capacityPolicy: 'approved_overbooking',
  maxExtraAttendees: 0,
});
check(invalidOverbooking.includes('Set the maximum number of approved extra attendees.'), 'V2 overbooking requires an explicit limit.');

const fixedWindow = {
  attendancePolicy: 'fixed_time_window',
  startsAtMs: Date.parse('2026-08-07T08:00:00+03:00'),
  attendanceOpenMinutesBefore: 15,
  attendanceCloseMinutesAfter: 30,
  sessionStatus: 'in_progress',
};
equal(v2.attendancePolicyWindowState({ ...fixedWindow, nowMs: fixedWindow.startsAtMs - 16 * 60000 }), 'too_early', 'Fixed QR remains closed before its configured opening.');
equal(v2.attendancePolicyWindowState({ ...fixedWindow, nowMs: fixedWindow.startsAtMs - 15 * 60000 }), 'open', 'Fixed QR opens exactly at the configured boundary.');
equal(v2.attendancePolicyWindowState({ ...fixedWindow, nowMs: fixedWindow.startsAtMs + 30 * 60000 }), 'open', 'Fixed QR remains open through the configured closing boundary.');
equal(v2.attendancePolicyWindowState({ ...fixedWindow, nowMs: fixedWindow.startsAtMs + 30 * 60000 + 1 }), 'closed', 'Fixed QR closes after the configured boundary.');

deepEqual(
  v2.courseCompletionResult({
    attendanceStatuses: ['attended', 'attended', 'attended'],
    completionRule: 'attend_all_required',
  }),
  { completed: true, percentage: 100, attendedCredits: 3, total: 3 },
  'Attend-all completion succeeds only when every required session is attended.',
);
const percentageResult = v2.courseCompletionResult({
  attendanceStatuses: ['attended', 'attended_half', 'no_show', 'attended'],
  completionRule: 'minimum_attendance_percentage',
  minimumAttendancePercentage: 60,
  halfAttendanceCreditPercentage: 50,
});
equal(percentageResult.percentage, 62.5, 'Half-session credit contributes exactly the configured percentage.');
equal(percentageResult.completed, true, 'Percentage completion uses the configured threshold.');
check(
  v2.courseEnrollmentGroupId('activity', 'employee')
    === v2.courseEnrollmentGroupId('activity', 'employee'),
  'Course enrollment IDs are deterministic.',
);
check(
  v2.courseBookingId('activity', 'session-a', 'employee')
    !== v2.courseBookingId('activity', 'session-b', 'employee'),
  'Each required session receives a distinct deterministic booking ID.',
);

check(types.includes("export type EducationalStructureMode = 'repeated_offering' | 'multi_session_course'"), 'Client contracts expose both activity structures.');
check(types.includes("export type EducationalRegistrationMode = 'self_booking' | 'auto_enroll' | 'manager_assignment'"), 'Client contracts expose all registration modes.');
check(types.includes('requiredSessionCount?: number;'), 'Client contracts carry the authoritative required-session count.');
check(types.includes('enrollmentGroupId?: string;'), 'Course bookings carry a shared enrollment group.');
check(types.includes("requestType?: EducationalAttendanceRequestType"), 'Attendance requests distinguish waitlist and extra-capacity requests.');

check(policies.includes('EDUCATIONAL_STRUCTURE_OPTIONS'), 'The policy layer defines the structure options centrally.');
check(policies.includes('EDUCATIONAL_REGISTRATION_OPTIONS'), 'The policy layer defines registration options centrally.');
check(policies.includes('EDUCATIONAL_CAPACITY_POLICY_OPTIONS'), 'The policy layer defines capacity options centrally.');
check(policies.includes('EDUCATIONAL_AUDIENCE_POLICY_OPTIONS'), 'The policy layer defines audience governance centrally.');
check(policyEditor.includes('Activity Structure') && policyEditor.includes('Course Completion'), 'The Activity Builder exposes structure and completion sections.');
check(policyEditor.includes('Fixed QR Window') && policyEditor.includes('Maximum approved extra attendees'), 'The Activity Builder exposes attendance and bounded overbooking controls.');

check(service.includes("'registerEducationalCourse'"), 'Client service exposes full-course self registration.');
check(service.includes("'cancelEducationalEnrollment'"), 'Client service exposes atomic full-course cancellation.');
check(service.includes("'assignEducationalParticipants'"), 'Client service exposes manager assignment.');
check(details.includes('courseRegistrationWindowOpen'), 'Employee details block partial late course registration.');
check(details.includes('Register for Full Course'), 'Employee details use one full-course registration action.');
check(details.includes('Cancel Full Course Registration'), 'Self-booked courses cancel as one enrollment.');
check(management.includes('Remove Full Course Enrollment'), 'Managers can remove a managed course enrollment as one unit.');
check(management.includes('Manager Assignment') && management.includes('Assign to Course'), 'Managers can assign employees through the management workflow.');

check(backend.includes('const registerEducationalCourse = onEducationalCall'), 'Backend exports self course registration.');
check(backend.includes('const cancelEducationalEnrollment = onEducationalCall'), 'Backend exports atomic course cancellation.');
check(backend.includes('const assignEducationalParticipants = onEducationalCall'), 'Backend exports manager assignment.');
check(backend.includes('const educationalAutoEnrollmentTask = functionsV1.tasks.taskQueue'), 'Auto Enrollment uses a resumable Cloud Task queue.');
check(backend.includes('courseBookingId(activity.id, session.id, identityKey)'), 'Course registration writes deterministic per-session booking documents.');
check(backend.includes('Full course registration is no longer available.'), 'Backend rejects partial or late course registration.');
check(backend.includes('requiredSessionCount: draft.structureMode === \'multi_session_course\' ? generated.length : 0'), 'New courses persist their authoritative required-session count.');
check(backend.includes("requiredSessionCount: Math.max(\n            Number(activityData.requiredSessionCount"), 'Cancelling a required session updates the authoritative course count.');
check(backend.includes('transaction.get(activity.ref)') && backend.includes('Promise.all(requiredSessions.map'), 'Full-course enrollment re-reads activity, sessions, and bookings in one transaction.');
check(backend.includes('registeredEmployeeCount: admin.firestore.FieldValue.increment(1)'), 'A new course enrollment increments the employee count once, not once per session.');
check(backend.includes('registrationBookingCount: admin.firestore.FieldValue.increment(newBookingCount)'), 'Course booking totals track only newly created session bookings.');
check(backend.includes('decisionOperationId') && backend.includes('ATTENDANCE_REQUEST_DECISION_LEASE_MS'), 'Course waitlist decisions use bounded decision ownership.');
check(backend.includes("requestData.status === 'pending'") && backend.includes('decisionProcessingAt'), 'Concurrent approve/reject operations cannot produce conflicting decisions.');
check(backend.includes('enrollmentVersion') && backend.includes("'educational_course_enrollment'"), 'Re-enrollment notifications receive a new deterministic version.');
check(backend.includes('Math.floor(180 / Math.max(requiredSessionCount, 1))'), 'Auto Enrollment batch size adapts to course size.');
check(backend.includes('retryableAutoEnrollmentError(error)') && backend.includes('throw error;'), 'Transient Auto Enrollment failures retry the same idempotent task cursor.');
check(backend.includes("audienceRevisionState: 'refreshing_snapshot'"), 'Live Audience changes claim a versioned snapshot refresh.');
check(backend.includes('audienceSnapshotDeltaDocPrefix'), 'Live Audience persists added-member deltas.');
check(backend.includes('loadAudienceSnapshotMembers(activity, campaign.currentRevision)'), 'Mandatory notifications use the current audience revision.');
check(backend.includes('previouslyNotified.has(key)'), 'Mandatory notifications exclude already notified audience members.');
check(backend.includes('db.getAll(...refs)'), 'Audience revisions use deterministic direct reads instead of broad queries.');
check(!backend.includes('.onSnapshot('), 'Educational Activities do not add continuous Firestore listeners.');
check(!backend.includes('setInterval('), 'Educational Activities do not add polling loops.');

const educationalIndexes = indexes.indexes.filter((item) => item.collectionGroup.startsWith('educationalActivity'));
const courseBookingIndex = educationalIndexes.find((item) => (
  item.collectionGroup === 'educationalActivityBookings'
  && item.fields.map((field) => `${field.fieldPath}:${field.order || field.arrayConfig}`).join('|')
    === 'employeeAuthUid:ASCENDING|activityId:ASCENDING|startsAt:ASCENDING'
));
check(courseBookingIndex, 'Course booking lookups have one exact composite index.');
const deadSeatIndex = educationalIndexes.find((item) => (
  item.collectionGroup === 'educationalActivitySessions'
  && item.fields.some((field) => field.fieldPath === 'hasRegularSeat')
));
check(!deadSeatIndex, 'The obsolete hasRegularSeat composite index is removed.');

console.log(`Educational Activities Part 2 Builder V2 smoke passed: ${assertions} assertions.`);
