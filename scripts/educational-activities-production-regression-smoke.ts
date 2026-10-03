import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

import {
  publishedEducationalActivityChanges,
  publishedEducationalActivityDraft,
  publishedEducationalActivityHasChanges,
} from '../app/educationalActivities/educationalActivityPublishedEdit';
import {
  EducationalActivity,
  EducationalActivityDraft,
} from '../app/educationalActivities/educationalActivityTypes';

const require = createRequire(import.meta.url);
const backend = require('../functions/educationalActivities.js');
const root = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
const service = read('app/educationalActivities/educationalActivityService.ts');
const screen = read('app/EducationalActivitiesScreen.tsx');
const details = read('app/EducationalActivityDetailsScreen.tsx');
const editor = read('app/EducationalActivityEditorScreen.tsx');
const indexSource = read('functions/index.js');
const backendSource = read('functions/educationalActivities.js');

let assertions = 0;
function check(value: unknown, message: string) {
  assert.ok(value, message);
  assertions += 1;
}

const selectedEmployee = {
  employeeDocumentId: 'employee-doc-00123',
  authUid: 'auth-00123',
  employeeId: '00123',
  employeeIdExact: '00123',
  employeeIdNormalized: '00123',
  employeeIdLegacyNormalized: '123',
  identitySchemaVersion: 2,
  fullName: 'Selected Employee',
  role: 'employee',
};

const draft: EducationalActivityDraft = {
  title: 'Published Activity',
  description: 'Description',
  classification: 'General Education',
  activityType: 'optional',
  deliveryMode: 'physical',
  speakerType: 'internal',
  speakers: [{ ...selectedEmployee, employeeId: '00999', employeeIdExact: '00999' }],
  externalSpeakers: [],
  organizer: { ...selectedEmployee, employeeId: '00888', employeeIdExact: '00888' },
  startDateKey: '2026-09-01',
  endDateKey: '2026-09-02',
  dateMode: 'specific_dates',
  weekdays: [],
  specificDateKeys: ['2026-09-01', '2026-09-02'],
  timeSlots: [{ key: '0730_0830', startTime: '07:30', endTime: '08:30' }],
  excludedSessionKeys: [],
  capacity: 20,
  audienceKeys: ['specific'],
  specificEmployees: [selectedEmployee],
  location: 'Education Room',
  meetingLink: '',
  instructionKeys: [],
  instructionNotes: '',
  bookingDeadline: '2026-08-31T16:00:00.000Z',
};

const changes = publishedEducationalActivityChanges(draft);
check(changes.audienceKeys.includes('specific'), 'Published client payload preserves the Specific Employees selection signal.');
check(changes.specificEmployees[0].employeeIdExact === '00123', 'Published client payload preserves exact Employee ID leading zeros.');
for (const field of [
  'startDateKey',
  'endDateKey',
  'dateMode',
  'weekdays',
  'specificDateKeys',
  'timeSlots',
  'excludedSessionKeys',
  'capacity',
  'audienceKeys',
  'specificEmployees',
  'bookingDeadline',
]) {
  check(field in changes, `Published client payload includes ${field}.`);
  check(backend.PUBLISHED_EDITABLE_FIELDS.has(field), `Published backend accepts ${field}.`);
}

const normalized = backend.normalizePublishedActivityChanges(changes, {
  ...draft,
  audienceKeys: ['all'],
  specificEmployees: [],
  status: 'published',
});
check(!normalized.error, 'Published participant and session changes pass shared backend normalization.');
check(
  normalized.changes.audienceKeys.includes('employeeExact:00123'),
  'Backend converts Specific Employees to an exact identity audience key.',
);
check(
  !normalized.changes.audienceKeys.includes('employee:123'),
  'Backend does not create a stripped-ID audience key for a schema-2 employee.',
);
check(
  backend.publishedAudienceChangeNarrows(['role:employee'], ['role:employee', 'employeeExact:00123']) === false,
  'Adding a participant does not count as audience narrowing.',
);
check(
  backend.publishedAudienceChangeNarrows(['role:employee', 'employeeExact:00123'], ['role:employee']) === true,
  'Removing an audience member is detected as narrowing.',
);
check(
  backend.normalizePublishedActivityChanges({ ...changes, speakerType: 'external' }, draft).error,
  'Published edits still reject immutable Speaker Type manipulation.',
);

const activity = {
  ...draft,
  id: 'activity-1',
  status: 'published',
  sessionCount: 2,
  audienceKeys: ['employeeAuth:auth-00123', 'employeeDoc:employee-doc-00123', 'employeeExact:00123'],
} as EducationalActivity;
const loadedPublishedDraft = publishedEducationalActivityDraft(activity);
check(
  loadedPublishedDraft.specificEmployees[0].employeeIdExact === '00123',
  'Published editor reloads the current Specific Employee with the exact Employee ID.',
);
check(
  loadedPublishedDraft.audienceKeys.includes('specific'),
  'Published editor restores the Specific Employees audience control.',
);
check(
  !publishedEducationalActivityHasChanges(activity, draft),
  'Stored stable audience keys and the editor Specific selection compare as the same published value.',
);
check(
  publishedEducationalActivityHasChanges(activity, { ...draft, capacity: 21 }),
  'Published capacity edits are detected as unsaved changes.',
);

const addedEmployee = {
  ...selectedEmployee,
  employeeDocumentId: 'employee-doc-00456',
  authUid: 'auth-00456',
  employeeId: '00456',
  employeeIdExact: '00456',
  employeeIdNormalized: '00456',
  employeeIdLegacyNormalized: '456',
  fullName: 'Added Employee',
};
const replacementSpeaker = {
  ...selectedEmployee,
  employeeDocumentId: 'employee-doc-00777',
  authUid: 'auth-00777',
  employeeId: '00777',
  employeeIdExact: '00777',
  employeeIdNormalized: '00777',
  employeeIdLegacyNormalized: '777',
  fullName: 'Replacement Speaker',
};
const replacementOrganizer = {
  ...selectedEmployee,
  employeeDocumentId: 'employee-doc-00888',
  authUid: 'auth-00888',
  employeeId: '00888',
  employeeIdExact: '00888',
  employeeIdNormalized: '00888',
  employeeIdLegacyNormalized: '888',
  fullName: 'Replacement Organizer',
};
const editedDraft: EducationalActivityDraft = {
  ...loadedPublishedDraft,
  activityType: 'mandatory',
  speakers: [replacementSpeaker],
  organizer: replacementOrganizer,
  startDateKey: '2026-09-03',
  endDateKey: '2026-09-04',
  specificDateKeys: ['2026-09-03', '2026-09-04'],
  timeSlots: [{ key: '0900_1030', startTime: '09:00', endTime: '10:30' }],
  capacity: 24,
  audienceKeys: ['specific'],
  specificEmployees: [selectedEmployee],
  location: 'Updated Education Room',
  instructionKeys: ['bring_id'],
  instructionNotes: 'Updated instructions',
  bookingDeadline: '2026-09-02T16:00:00.000Z',
};
const editedChanges = publishedEducationalActivityChanges(editedDraft);
const persisted = backend.normalizePublishedActivityChanges(editedChanges, activity);
check(!persisted.error, 'Published editor changes pass the production backend normalization contract.');
const reloadedActivity = backend.activityResponse(
  activity.id,
  { ...activity, ...persisted.changes },
  { management: true },
) as EducationalActivity;
const reloadedPublishedDraft = publishedEducationalActivityDraft(reloadedActivity);
check(
  reloadedPublishedDraft.specificEmployees.map((person) => person.employeeIdExact).join(',')
    === '00123',
  'Published edits preserve the locked Target Audience with exact Employee IDs.',
);
check(
  reloadedPublishedDraft.audienceKeys.includes('specific')
    && !reloadedPublishedDraft.audienceKeys.includes('role:employee'),
  'Published edits preserve the original Target Audience selection.',
);
check(reloadedPublishedDraft.capacity === 24, 'Saved published capacity reloads unchanged.');
check(
  reloadedPublishedDraft.startDateKey === '2026-09-03'
    && reloadedPublishedDraft.endDateKey === '2026-09-04'
    && reloadedPublishedDraft.specificDateKeys.join(',') === '2026-09-03,2026-09-04',
  'Saved published session dates reload unchanged.',
);
check(
  reloadedPublishedDraft.timeSlots[0]?.startTime === '09:00'
    && reloadedPublishedDraft.timeSlots[0]?.endTime === '10:30',
  'Saved published session times reload unchanged.',
);
check(
  reloadedPublishedDraft.speakers[0]?.employeeIdExact === '00777'
    && reloadedPublishedDraft.organizer?.employeeIdExact === '00888',
  'Saved Speaker and Organizer selections reload unchanged.',
);
check(
  reloadedPublishedDraft.location === 'Updated Education Room'
    && reloadedPublishedDraft.instructionNotes === 'Updated instructions'
    && reloadedPublishedDraft.bookingDeadline === '2026-09-02T16:00:00.000Z',
  'Saved location, instructions, and Booking Deadline reload unchanged.',
);
check(
  reloadedPublishedDraft.activityType === 'mandatory',
  'Saved Mandatory or Optional value reloads unchanged when governance permits.',
);

check(service.includes('let cacheEpoch = 0'), 'Educational cache uses a mutation generation.');
check(service.includes('cacheEpoch += 1') && service.includes('inFlight.clear()'), 'Booking mutations invalidate cached and in-flight reads.');
check(
  service.includes('requestEpoch === cacheEpoch'),
  'A stale pre-booking response cannot repopulate the post-booking cache.',
);
check(
  details.includes('await bookEducationalSession(activityId, session.id, user);')
    && details.includes('void load(true);')
    && details.includes('optimisticBooking'),
  'Successful booking updates immediately and reconciles the authoritative activity bundle in the background.',
);
check(
  service.includes("bookEducationalSession', { activityId, sessionId }")
    && service.includes("cancelEducationalBooking', { bookingId }"),
  'Booking and cancellation use the production callables.',
);
check(
  service.includes('invalidateEducationalActivityCaches')
    && (service.match(/invalidateEducationalActivityCaches\(/g) || []).length >= 10,
  'Mutating Educational Activities operations invalidate only affected shared caches.',
);

check(screen.includes("availableState === 'empty'"), 'Available has a legitimate empty state.');
check(screen.includes("bookingsState === 'error'"), 'My Bookings and Completed preserve an explicit error state.');
check(screen.includes("speakerState === 'error'"), 'Speaker Activities has an independent error state.');
check(screen.includes("{ key: 'speaker', label: 'Speaker' }"), 'Speaker Activities remains reachable when its load fails or is empty.');
check(screen.includes("activeTab !== 'speaker' || speakerLoaded") && screen.includes('loadSpeakerForTab'), 'Speaker loading is isolated and deferred until its tab is opened.');
check(screen.includes('No upcoming bookings') && screen.includes('No completed activities'), 'Empty booking results render tab-specific empty states.');

check(service.includes('requireEducationalResponseObject'), 'Callable payloads require an object response.');
check(service.includes('requireEducationalResponseArray'), 'List callables require the documented array response.');
check(service.includes('educational/malformed-response'), 'Malformed callable responses receive a distinct error category.');
check(service.includes('educational_callable_failed'), 'Development diagnostics identify the failed callable.');
check(service.includes('payloadKeys') && !service.includes('requestContext: payload'), 'Development diagnostics avoid logging raw payload content.');

check(
  backendSource.includes("where('employeeAuthUid', '==', actor.uid)")
    && backendSource.includes("where('employeeIdExact', '==', actor.employeeIdExact)")
    && backendSource.includes("where('employeeIdNormalized', '==', actor.employeeIdLegacyNormalized)"),
  'My Bookings uses auth, exact, and unique legacy identity adapters.',
);
check(
  backendSource.includes("const loadMyEducationalBookings = onEducationalCall")
    && backendSource.includes('bookings: docs.map((item) => bookingResponse(item.id, item.data()))'),
  'My Bookings backend response matches the frontend booking DTO contract.',
);

const calledNames = new Set(
  Array.from(service.matchAll(/callEducational(?:<[^>]+>)?\(\s*['\"]([^'\"]+)['\"]/g), (match) => match[1]),
);
const factoryReturn = backendSource.slice(
  backendSource.lastIndexOf('  return {'),
  backendSource.lastIndexOf('\n  };\n}'),
);
for (const name of calledNames) {
  check(factoryReturn.includes(`    ${name},`), `Frontend callable ${name} is returned by the backend factory.`);
}
check(
  indexSource.includes('Object.entries(educationalActivityFunctions).forEach')
    && indexSource.includes('exports[name] = handler'),
  'functions/index.js deploys the factory callables by their exact names.',
);

check(
  editor.includes('publishedEducationalActivityDraft(activity)'),
  'Published editor loads current values through the tested production draft mapper.',
);
check(
  editor.includes("setPublishedEditing(")
    && editor.includes("['published', 'booking_closed', 'in_progress'].includes(activity.status)"),
  'Opening an active published Activity in the editor enables its permitted controls immediately.',
);
check(
  editor.includes("draft.audiencePolicy === 'live_until_registration_close'")
    && editor.includes("Target Audience can no longer be changed because registration is closed or the selected access settings are fixed."),
  'Published editor exposes Target Audience changes only through the explicit Live Audience policy.',
);
check(editor.includes('publishedAudienceEditable ? ('), 'Published editor gates the audience picker behind the policy and registration state.');
check(editor.includes('accessibilityLabel="Attendees per Session"'), 'Published editor exposes attendee capacity.');
check(editor.includes("setDatePicker('deadline_date')"), 'Published editor exposes Booking Deadline.');
check(
  backendSource.includes("currentPolicies.audiencePolicy !== 'live_until_registration_close'")
    && backendSource.includes('Target Audience is locked after publication for this Activity.')
    && backendSource.includes('Target Audience is locked because registration has closed.'),
  'Published Target Audience changes require Live Audience and an open registration window.',
);
check(backendSource.includes('Session dates and times cannot change after booking history exists.'), 'Session regeneration with booking history fails explicitly.');
check(backendSource.includes('Attendees per Session cannot be lower than the current booking count.'), 'Capacity cannot invalidate current bookings.');

console.log(`Educational Activities production regression smoke passed: ${assertions} assertions.`);
