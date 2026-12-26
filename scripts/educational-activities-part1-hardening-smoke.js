const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const governance = require(path.join(ROOT, 'functions', 'educationalActivitiesGovernance.js'));
const backend = fs.readFileSync(
  path.join(ROOT, 'functions', 'educationalActivities.js'),
  'utf8',
).replace(/\r\n/g, '\n');
const types = fs.readFileSync(
  path.join(ROOT, 'app', 'educationalActivities', 'educationalActivityTypes.ts'),
  'utf8',
).replace(/\r\n/g, '\n');
const domain = fs.readFileSync(
  path.join(ROOT, 'app', 'educationalActivities', 'educationalActivityDomain.ts'),
  'utf8',
).replace(/\r\n/g, '\n');
const employeeScreen = fs.readFileSync(
  path.join(ROOT, 'app', 'EducationalActivitiesScreen.tsx'),
  'utf8',
).replace(/\r\n/g, '\n');
const detailsScreen = fs.readFileSync(
  path.join(ROOT, 'app', 'EducationalActivityManagementDetailsScreen.tsx'),
  'utf8',
).replace(/\r\n/g, '\n');
const editor = fs.readFileSync(
  path.join(ROOT, 'app', 'EducationalActivityEditorScreen.tsx'),
  'utf8',
).replace(/\r\n/g, '\n');
const demoRepository = fs.readFileSync(
  path.join(ROOT, 'app', 'demo', 'demoRepository.ts'),
  'utf8',
).replace(/\r\n/g, '\n');

let assertions = 0;
function check(value, message) {
  assertions += 1;
  assert.ok(value, message);
}

check(typeof governance.canCreateDraft === 'undefined', 'Shared governance no longer exposes the retired role-based Draft authority helper.');

const startingCounts = {
  attendedCount: 7,
  attendanceCount: 7,
  attendedHalfCount: 3,
  noShowCount: 2,
};
assert.deepEqual(
  governance.attendanceCounterTransition(startingCounts, 'no_show', 'attended'),
  {
    attendedCount: 8,
    attendanceCount: 8,
    attendedHalfCount: 3,
    noShowCount: 1,
  },
  'No Show to Attended decrements and increments the correct counters.',
);
assertions += 1;
assert.deepEqual(
  governance.attendanceCounterTransition(startingCounts, 'attended_half', 'attended'),
  {
    attendedCount: 8,
    attendanceCount: 8,
    attendedHalfCount: 2,
    noShowCount: 2,
  },
  'Half Session to Attended decrements and increments the correct counters.',
);
assertions += 1;
assert.deepEqual(
  governance.attendanceCounterTransition(startingCounts, 'attended', 'not_recorded'),
  {
    attendedCount: 6,
    attendanceCount: 6,
    attendedHalfCount: 3,
    noShowCount: 2,
  },
  'Clearing attendance decrements the prior final counter.',
);
assertions += 1;
assert.deepEqual(
  governance.attendanceCounterTransition(startingCounts, 'attended', 'attended'),
  startingCounts,
  'Idempotent attendance writes do not change counters.',
);
assertions += 1;
assert.deepEqual(
  governance.attendanceCounterTransition(
    { attendedCount: 0, attendedHalfCount: 0, noShowCount: 0 },
    'no_show',
    'not_recorded',
  ),
  { attendedCount: 0, attendanceCount: 0, attendedHalfCount: 0, noShowCount: 0 },
  'Counter correction never produces negative totals.',
);
assertions += 1;

check(
  backend.includes("currentPolicies.audiencePolicy !== 'live_until_registration_close'")
    && backend.includes("audienceRevisionState: 'refreshing_snapshot'"),
  'Published audience remains locked by default and uses explicit Live Audience revisions.',
);
check(
  editor.includes('publishedAudienceEditable')
    && editor.includes('only newly added employees receive the required alerts or automatic registration'),
  'The editor explains published target-audience changes in user-facing language.',
);
check(
  backend.includes("regularSessionAvailability(item.data() || {}, nowMs).state === 'available'"),
  'Attendance Request considers deadline-aware regular availability.',
);
check(
  backend.includes("requestedAvailability.state !== 'full'"),
  'Attendance Request accepts only a full, registration-open Session.',
);
check(
  backend.includes('bookingTotals') && backend.includes('requestTotals'),
  'Session operations return authoritative totals.',
);
check(
  detailsScreen.includes('Showing {bookings.length} of {bookingTotals?.total'),
  'Management shows loaded records versus authoritative total.',
);
check(
  detailsScreen.includes('unresolvedCount={bookingTotals?.unresolved'),
  'End Session uses the authoritative unresolved count.',
);
check(
  detailsScreen.includes("cancellationType = markNotHeld ? 'not_held' : 'cancelled'"),
  'Past unstarted Sessions use an explicit Not Held action.',
);
check(
  backend.includes("effectiveCancellationType === 'not_held'")
    && backend.includes("cancellationType: effectiveCancellationType"),
  'Not Held is retained idempotently in booking audit fields and callable responses.',
);
check(
  backend.includes("Attendance is available only for an active Activity."),
  'Draft attendance is rejected by the server.',
);
check(
  detailsScreen.includes('Publish this Activity before starting Sessions or recording attendance.'),
  'Draft operation lock is explained in management.',
);
check(
  domain.includes("first.availabilityState === 'all_full'"),
  'Employee availability uses server-provided Activity state.',
);
check(
  backend.includes('const resolvedCandidates = await resolveAvailableCandidatesWithBoundedConcurrency({')
    && backend.includes('totalAvailableSeats: exact.totalAvailableSeats'),
  'Returned Available cards use exact all-Session availability totals.',
);
check(
  employeeScreen.includes('availableRef.current = next'),
  'Available Load More keeps the ref and React state synchronized.',
);
check(
  editor.includes("title: 'Draft saved, publishing failed'"),
  'Save success and publish failure are reported separately.',
);
check(
  editor.includes('generateEducationalSessions(draft).length'),
  'Editor session summary is derived from the current draft.',
);
check(
  types.includes("cancellationType?: 'cancelled' | 'not_held'"),
  'Client contract exposes Not Held without a new collection or native dependency.',
);
check(
  types.includes('EducationalSessionBookingTotals'),
  'Client contract includes authoritative booking totals.',
);
check(
  backend.includes('const descriptiveSessionPatch = {')
    && backend.includes("const descriptiveEditable = ['scheduled', 'in_progress', 'ending'].includes(value.status)"),
  'Published descriptive changes synchronize only to non-final Sessions.',
);
check(
  backend.includes('const includeBookingTotals = includeBookings')
    && backend.includes('const includeRequestTotals = includeRequests'),
  'Pagination does not rescan authoritative totals after the first page.',
);
check(
  detailsScreen.includes('if (result.bookingTotals) setBookingTotals(result.bookingTotals)')
    && detailsScreen.includes('if (result.requestTotals) setRequestTotals(result.requestTotals)'),
  'Pagination preserves the first-page authoritative totals.',
);
check(
  demoRepository.includes("cancellationType?: 'cancelled' | 'not_held'")
    && demoRepository.includes("booking.sessionId === action.sessionId && booking.status !== 'cancelled'"),
  'Demo Not Held behavior matches production session and booking cancellation.',
);
check(
  backend.includes("const access = await assertManager(actor);")
    && backend.includes(".orderBy('updatedAt', 'desc')")
    && backend.includes(".orderBy(admin.firestore.FieldPath.documentId(), 'desc')"),
  'Managed Activities use the unified Hub-authorized bounded activity list.',
);
check(
  !backend.includes("actor.role !== 'operation'") && !backend.includes('modernSnap, legacySnap'),
  'Retired Line Manager/Operation ownership branching is absent from management loading.',
);

console.log(`Educational Activities Part 1 hardening smoke passed: ${assertions} assertions.`);
