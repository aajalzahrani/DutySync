import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import {
  EDUCATIONAL_ACTIVITY_MAX_CAPACITY,
  EDUCATIONAL_ACTIVITY_MAX_SESSIONS,
  EDUCATIONAL_ATTENDANCE_LABELS,
  buildEducationalAudienceKeys,
  dedupeEducationalPeople,
  generateEducationalSessions,
  groupAvailableEducationalSessions,
  hasEducationalSpeakerAssignment,
  isEducationalBookingActive,
  isEducationalBookingCompleted,
  normalizeEducationalCapacity,
  normalizeAudienceKeys,
  normalizeEducationalEmployeeId,
  riyadhDateTimeIso,
  sanitizeEducationalCapacityInput,
  validateCustomEducationalTimeSlot,
  validateEducationalActivityDraft,
  validateTimeSlots,
} from '../app/educationalActivities/educationalActivityDomain';
import {
  EMPTY_EDUCATIONAL_ACTIVITY_DRAFT,
  EducationalActivityDraft,
} from '../app/educationalActivities/educationalActivityTypes';
import { buildEducationalQrMatrix } from '../app/educationalActivities/educationalQrEncoder';
import {
  educationalDateMillis,
  formatEducationalDate,
  formatEducationalDateTime,
  formatEducationalTimeRange,
} from '../app/educationalActivities/educationalActivityDateTime';
import {
  educationalActivityEditorMode,
  publishedEducationalActivityChanges,
} from '../app/educationalActivities/educationalActivityPublishedEdit';

let assertions = 0;
function check(value: unknown, message: string) {
  assertions += 1;
  assert.ok(value, message);
}

function draft(overrides: Partial<EducationalActivityDraft> = {}): EducationalActivityDraft {
  return {
    ...EMPTY_EDUCATIONAL_ACTIVITY_DRAFT,
    title: 'Airway Safety',
    description: 'Clinical education',
    activityType: 'mandatory',
    deliveryMode: 'blended',
    speakerType: 'internal',
    speakers: [{ employeeId: '001306', employeeIdNormalized: '1306', fullName: 'Speaker One', role: 'employee' }],
    organizer: { employeeId: '000777', fullName: 'Organizer One', role: 'line_manager' },
    startDateKey: '2026-07-26',
    endDateKey: '2026-08-02',
    dateMode: 'weekdays',
    weekdays: [0, 2],
    specificDateKeys: [],
    timeSlots: [{ key: '0730_0830', startTime: '07:30', endTime: '08:30' }],
    excludedSessionKeys: [],
    capacity: 12,
    audienceKeys: ['role:employee'],
    specificEmployees: [],
    location: 'Education Center',
    meetingLink: 'https://meet.example.test/airway',
    instructionKeys: ['reading_required'],
    instructionNotes: 'Bring your ID.',
    bookingDeadline: '',
    ...overrides,
  };
}

const valid = draft();
check(validateEducationalActivityDraft(valid).length === 0, 'Valid activity passes validation.');
check(validateEducationalActivityDraft(draft({ title: '   ' })).includes('Activity Title is required.'), 'Activity title is required.');
check(validateEducationalActivityDraft(draft({ deliveryMode: 'online', meetingLink: '' })).includes('Enter a valid Online Meeting Link.'), 'Online activities require a valid link.');
check(validateEducationalActivityDraft(draft({ deliveryMode: 'physical', location: '' })).includes('Activity Location is required.'), 'Physical activities require a location.');
check(validateEducationalActivityDraft(draft({ deliveryMode: 'blended', location: '' })).includes('Activity Location is required.'), 'Blended activities require a location.');
check(validateEducationalActivityDraft(draft({ deliveryMode: 'blended', meetingLink: '' })).includes('Enter a valid Online Meeting Link.'), 'Blended activities require a link.');
check(validateEducationalActivityDraft(draft({ endDateKey: '2026-07-25' })).includes('End Date cannot be before Start Date.'), 'End date validation is enforced.');
const oneHundredOneDates = Array.from({ length: EDUCATIONAL_ACTIVITY_MAX_SESSIONS + 1 }, (_, index) =>
  new Date(Date.parse('2026-01-01T00:00:00Z') + index * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
);
check(
  validateEducationalActivityDraft(draft({
    startDateKey: oneHundredOneDates[0],
    endDateKey: oneHundredOneDates[oneHundredOneDates.length - 1],
    dateMode: 'specific_dates',
    weekdays: [],
    specificDateKeys: oneHundredOneDates,
  })).includes('Activities can contain up to 100 sessions.'),
  'Client validation rejects activities with more than 100 sessions.',
);

const weekdaySessions = generateEducationalSessions(valid);
check(weekdaySessions.length === 3, 'Weekday generation returns every matching date.');
check(weekdaySessions.map((item) => item.sessionDateKey).join(',') === '2026-07-26,2026-07-28,2026-08-02', 'Weekday generation uses stable calendar dates.');

const specificSessions = generateEducationalSessions(draft({
  dateMode: 'specific_dates',
  weekdays: [],
  specificDateKeys: ['2026-07-27', '2026-07-27', '2026-08-01'],
  timeSlots: [
    { key: '0730_0830', startTime: '07:30', endTime: '08:30' },
    { key: '1330_1430', startTime: '13:30', endTime: '14:30' },
  ],
}));
check(specificSessions.length === 4, 'Specific dates multiply by selected time slots.');
check(new Set(specificSessions.map((item) => item.key)).size === 4, 'Duplicate sessions are removed.');
check(generateEducationalSessions(draft({ excludedSessionKeys: ['2026-07-26_0730_0830'] })).length === 2, 'An individual generated session can be removed.');
check(validateTimeSlots([{ key: 'bad', startTime: '09:00', endTime: '08:00' }]).length > 0, 'Custom end time must be after start time.');
check(validateTimeSlots([
  { key: 'one', startTime: '09:00', endTime: '10:00' },
  { key: 'two', startTime: '09:30', endTime: '10:30' },
]).includes('Session times cannot overlap.'), 'Overlapping custom times are rejected.');
check(
  validateCustomEducationalTimeSlot('09:00', '08:00', valid.timeSlots)
    .includes('Session end time must be after start time.'),
  'The custom clock selection rejects an end time before its start time.',
);
check(
  validateCustomEducationalTimeSlot('07:30', '08:30', [])
    .includes('Select the matching preset time.'),
  'A custom clock selection cannot duplicate an existing preset.',
);
check(
  validateCustomEducationalTimeSlot('09:00', '10:00', valid.timeSlots).length === 0,
  'A valid non-overlapping custom clock selection can be added.',
);
check(sanitizeEducationalCapacityInput('25') === '25', 'Direct capacity input accepts whole numbers.');
check(sanitizeEducationalCapacityInput('25.5') === '25', 'Direct capacity input rejects decimal content.');
check(sanitizeEducationalCapacityInput('-5') === '', 'Direct capacity input rejects negative content.');
check(normalizeEducationalCapacity('', 12) === 12, 'An empty capacity input safely restores the current value on blur.');
check(normalizeEducationalCapacity('0') === 1, 'Capacity is clamped to the minimum.');
check(
  normalizeEducationalCapacity(String(EDUCATIONAL_ACTIVITY_MAX_CAPACITY + 1)) === EDUCATIONAL_ACTIVITY_MAX_CAPACITY,
  'Capacity is clamped to the backend-supported maximum.',
);
check(
  validateEducationalActivityDraft(draft({ capacity: EDUCATIONAL_ACTIVITY_MAX_CAPACITY + 1 }))
    .includes(`Attendees per Session must be between 1 and ${EDUCATIONAL_ACTIVITY_MAX_CAPACITY}.`),
  'Client validation uses the exact backend capacity maximum.',
);

check(normalizeEducationalEmployeeId('001306') === '001306', 'Exact Employee ID keeps leading zeros.');
const people = dedupeEducationalPeople([
  { employeeId: '001306', fullName: 'Speaker One' },
  { employeeId: '001306', fullName: 'Duplicate Speaker' },
  { employeeId: '1306', fullName: 'Different Exact Employee' },
  { employeeId: '000045', fullName: 'Speaker Two' },
]);
check(people.length === 3, 'Exact duplicates are removed without collapsing distinct leading-zero IDs.');
check(people[0].employeeId === '001306', 'Original Employee ID keeps leading zeros.');
check(people[1].employeeId === '1306', 'A distinct exact Employee ID remains distinct.');
check(people[2].employeeId === '000045', 'Every original Employee ID remains a string.');

check(normalizeAudienceKeys(['all', 'role:employee'], []).join(',') === 'all', 'All Staff is mutually exclusive.');
check(normalizeAudienceKeys(['specific'], [{ employeeId: '001306', fullName: 'Selected Employee' }]).includes('employeeExact:001306'), 'Specific Employee audience uses an exact identity key.');
check(normalizeAudienceKeys(['role:employee'], [{ employeeId: '001306', fullName: 'Unselected Employee' }]).join(',') === 'role:employee', 'Removed Specific Employees do not remain in audience keys.');
check(buildEducationalAudienceKeys({ role: 'orientee', employeeId: '000045' }).includes('status:orientee'), 'Orientees receive the canonical audience key.');
check(buildEducationalAudienceKeys({ role: 'line_manager', employeeId: '001306' }).includes('role:line_manager'), 'Line Manager audience uses the canonical role.');
check(buildEducationalAudienceKeys({ role: 'employee', employeeId: '001306' }).includes('employeeExact:001306'), 'Specific Employee visibility uses exact identity.');
const leadingZeroPerson = dedupeEducationalPeople([
  { employeeId: '001306', fullName: 'Employee One' },
])[0];
check(leadingZeroPerson.employeeId === '001306', 'Specific Employee selection preserves the original leading-zero ID.');
check(leadingZeroPerson.employeeIdNormalized === '001306', 'Specific Employee selection keeps exact normalized identity.');
check(leadingZeroPerson.employeeIdLegacyNormalized === '1306', 'Specific Employee selection stores the legacy adapter separately.');
check(
  normalizeAudienceKeys(['specific'], [leadingZeroPerson]).includes('employeeExact:001306'),
  'Specific Employee selection builds the exact queryable audience key.',
);
check(
  !normalizeAudienceKeys(['specific'], [leadingZeroPerson]).includes('employee:1306'),
  'Specific Employee selection does not add a stripped legacy audience key.',
);

const riyadhSessionIso = '2026-07-27T04:30:00.000Z';
check(educationalDateMillis({ _seconds: Date.parse(riyadhSessionIso) / 1000 }) === Date.parse(riyadhSessionIso), 'Legacy callable Timestamp JSON is parsed.');
check(formatEducationalDateTime(riyadhSessionIso).includes('Jul 27, 2026'), 'Valid ISO Session date never renders unavailable.');
check(formatEducationalDate(riyadhSessionIso).includes('Jul 27, 2026'), 'Riyadh Session date remains on the intended calendar date.');
check(
  formatEducationalTimeRange(riyadhSessionIso, '2026-07-27T05:30:00.000Z').includes('7:30')
    && formatEducationalTimeRange(riyadhSessionIso, '2026-07-27T05:30:00.000Z').includes('8:30'),
  'Riyadh Session selector distinguishes start and end time.',
);
check(formatEducationalDateTime(null) === 'Not available', 'Unavailable fallback is reserved for missing legacy values.');

check(educationalActivityEditorMode(null) === 'create', 'A new Activity opens in create mode.');
check(educationalActivityEditorMode({ status: 'draft' }) === 'edit_draft', 'A Draft opens in edit_draft mode.');
check(educationalActivityEditorMode({ status: 'published' }) === 'edit_published', 'A Published Activity opens in edit_published mode.');
const publishedChanges = publishedEducationalActivityChanges(valid);
const expectedPublishedFields = [
  'activityType',
  'audienceKeys',
  'bookingDeadline',
  'capacity',
  'classification',
  'dateMode',
  'deliveryMode',
  'description',
  'endDateKey',
  'excludedSessionKeys',
  'externalSpeakers',
  'instructionKeys',
  'instructionNotes',
  'location',
  'meetingLink',
  'organizer',
  'specificDateKeys',
  'specificEmployees',
  'speakers',
  'startDateKey',
  'timeSlots',
  'title',
  'weekdays',
];
check(
  Object.keys(publishedChanges).length === expectedPublishedFields.length
    && expectedPublishedFields.every((field) => field in publishedChanges),
  'Published client payload contains only approved editable fields.',
);

check(riyadhDateTimeIso('2026-07-26', '07:30') === '2026-07-26T04:30:00.000Z', 'Session time is anchored to Asia/Riyadh.');
check(hasEducationalSpeakerAssignment([{ speakerEmployeeIdsNormalized: ['001306'] }], '001306'), 'Speaker tab uses exact normalized Employee ID.');
check(!hasEducationalSpeakerAssignment([{ speakerEmployeeIdsNormalized: ['1306'] }], '000045'), 'Unassigned employees do not receive Speaker Activities.');
check(EDUCATIONAL_ATTENDANCE_LABELS.no_show === 'No Show', 'No Show has a production display label.');

const availableSessions: any[] = [
  {
    id: 'a-late',
    activityId: 'activity-a',
    activityTitle: 'Activity A',
    activityType: 'mandatory',
    activityStartDateKey: '2026-08-01',
    activityEndDateKey: '2026-08-03',
    speakerNames: ['Speaker One'],
    startsAt: '2026-08-03T07:30:00+03:00',
    deliveryMode: 'physical',
    capacity: 10,
    bookedCount: 8,
  },
  {
    id: 'b',
    activityId: 'activity-b',
    activityTitle: 'Activity B',
    activityType: 'optional',
    activityStartDateKey: '2026-08-02',
    activityEndDateKey: '2026-08-02',
    speakerNames: ['Speaker Two'],
    startsAt: '2026-08-02T07:30:00+03:00',
    deliveryMode: 'online',
    capacity: 5,
    bookedCount: 4,
  },
  {
    id: 'a-early',
    activityId: 'activity-a',
    activityTitle: 'Activity A',
    activityType: 'mandatory',
    activityStartDateKey: '2026-08-01',
    activityEndDateKey: '2026-08-03',
    speakerNames: ['Speaker One'],
    startsAt: '2026-08-01T07:30:00+03:00',
    deliveryMode: 'physical',
    capacity: 10,
    bookedCount: 7,
  },
];
const groupedActivities = groupAvailableEducationalSessions(availableSessions);
check(groupedActivities.length === 2, 'Available sessions are grouped into one card per activity.');
check(groupedActivities[0].activityId === 'activity-a', 'Grouped activities are ordered by the next available session.');
check(groupedActivities[0].sessions.map((session) => session.id).join(',') === 'a-early,a-late', 'Sessions remain ordered inside an activity.');
check(groupedActivities[0].availableSessionCount === 2, 'Grouped activity reports its available session count.');
check(groupedActivities[0].availableSeatCount === 5, 'Grouped activity reports its aggregate available seats.');

const activeBooking: any = {
  status: 'booked',
  activityStatus: 'published',
  sessionStatus: 'scheduled',
};
check(isEducationalBookingActive(activeBooking), 'Published scheduled bookings remain active.');
check(!isEducationalBookingCompleted(activeBooking), 'Active bookings are not completed by time alone.');
check(!isEducationalBookingActive({ ...activeBooking, status: 'cancelled' }), 'Cancelled future bookings are never active.');
check(isEducationalBookingCompleted({ ...activeBooking, status: 'cancelled' }), 'Cancelled bookings use the authoritative Completed history.');
check(isEducationalBookingCompleted({ ...activeBooking, sessionStatus: 'completed' }), 'Completed session status drives Completed classification.');
check(!isEducationalBookingCompleted({ ...activeBooking, startsAt: '2020-01-01T00:00:00Z' }), 'Past start time alone does not complete a booking.');

const qrPayload = 'DSA1.12345678901234567890123456789012.ABCDEFGHIJKLMNOPQRSTUVWX.1';
const qrMatrix = buildEducationalQrMatrix(qrPayload);
check(qrMatrix.length === 37 && qrMatrix.every((row) => row.length === 37), 'Session QR uses a complete Version 5 matrix.');
check(qrMatrix[0][0] && qrMatrix[6][6] && qrMatrix[3][3], 'Session QR contains the top-left finder pattern.');
check(JSON.stringify(buildEducationalQrMatrix(qrPayload)) === JSON.stringify(qrMatrix), 'Session QR generation is deterministic.');
check(
  createHash('sha256')
    .update(qrMatrix.map((row) => row.map((value) => value ? '1' : '0').join('')).join(''))
    .digest('hex') === '5a26565c4a28777e311aad702ebaa35027275be8d281d38e718304b900bc2e61',
  'Session QR matches the independently decoded conformance matrix.',
);
check(() => {
  try {
    buildEducationalQrMatrix(`DSA1.${'A'.repeat(120)}`);
    return false;
  } catch {
    return true;
  }
}, 'Oversized QR payloads are rejected.');

console.log(`Educational activities domain smoke passed: ${assertions} assertions.`);
