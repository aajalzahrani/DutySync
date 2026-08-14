import assert from 'node:assert/strict';

import {
  validateEducationalActivityDraft,
} from '../app/educationalActivities/educationalActivityDomain';
import {
  EDUCATIONAL_CREATE_REVIEW_STEP,
  educationalDraftStepErrors,
  educationalDraftValidationStep,
} from '../app/educationalActivities/educationalActivityWizard';
import {
  EMPTY_EDUCATIONAL_ACTIVITY_DRAFT,
  EducationalActivityDraft,
} from '../app/educationalActivities/educationalActivityTypes';

let assertions = 0;
function check(value: unknown, message: string) {
  assert.ok(value, message);
  assertions += 1;
}

const speaker = {
  employeeDocumentId: 'speaker-doc',
  authUid: 'speaker-auth',
  employeeId: '00123',
  employeeIdExact: '00123',
  employeeIdNormalized: '00123',
  fullName: 'Speaker One',
  role: 'employee',
};
const organizer = {
  employeeDocumentId: 'organizer-doc',
  authUid: 'organizer-auth',
  employeeId: '00456',
  employeeIdExact: '00456',
  employeeIdNormalized: '00456',
  fullName: 'Organizer One',
  role: 'line_manager',
};

const validDraft: EducationalActivityDraft = {
  ...EMPTY_EDUCATIONAL_ACTIVITY_DRAFT,
  title: 'Safe Airway Workshop',
  description: 'Hands-on learning activity.',
  speakerType: 'internal',
  speakers: [speaker],
  organizer,
  startDateKey: '2026-08-20',
  endDateKey: '2026-08-20',
  dateMode: 'specific_dates',
  specificDateKeys: ['2026-08-20'],
  weekdays: [],
  timeSlots: [{ key: 'custom_0900_1000', startTime: '09:00', endTime: '10:00' }],
  capacity: 20,
  audienceKeys: ['all'],
  location: 'Education Center',
  meetingLink: '',
};

check(validateEducationalActivityDraft(validDraft).length === 0, 'Canonical validator accepts the valid wizard Draft.');
check(EDUCATIONAL_CREATE_REVIEW_STEP === 5, 'Review remains the sixth wizard page after five data-entry pages.');

const missingActivity = { ...validDraft, title: '' };
check(educationalDraftStepErrors(missingActivity, 0).includes('Activity Title is required.'), 'Activity page blocks a missing title.');
check(educationalDraftStepErrors(missingActivity, 1).length === 0, 'Activity errors do not leak into the People page.');

const missingPeople = { ...validDraft, speakers: [], organizer: null };
check(educationalDraftStepErrors(missingPeople, 1).some((item) => item.includes('Internal Speaker')), 'People page blocks missing Speakers.');
check(educationalDraftStepErrors(missingPeople, 1).some((item) => item.includes('Organizer')), 'People page blocks a missing Organizer.');

const invalidSchedule = {
  ...validDraft,
  startDateKey: '',
  endDateKey: '',
  specificDateKeys: [],
  timeSlots: [],
};
check(educationalDraftStepErrors(invalidSchedule, 2).some((item) => item.includes('date range')), 'Schedule page blocks an invalid date range.');
check(educationalDraftStepErrors(invalidSchedule, 2).some((item) => item.includes('session time')), 'Schedule page blocks missing session times.');
check(educationalDraftStepErrors(invalidSchedule, 2).some((item) => item.includes('session date')), 'Schedule page blocks missing generated dates.');

const invalidAudience = { ...validDraft, audienceKeys: [], location: '' };
check(educationalDraftStepErrors(invalidAudience, 3).includes('Select a Target Audience.'), 'Audience page blocks a missing Target Audience.');
check(educationalDraftStepErrors(invalidAudience, 3).includes('Activity Location is required.'), 'Audience page blocks a missing physical location.');

const invalidOnline = { ...validDraft, deliveryMode: 'online' as const, location: '', meetingLink: 'not-a-url' };
check(educationalDraftStepErrors(invalidOnline, 3).includes('Enter a valid Online Meeting Link.'), 'Audience page validates the online meeting URL.');

const lateDeadline = { ...validDraft, bookingDeadline: '2026-08-20T10:00:00+03:00' };
check(educationalDraftStepErrors(lateDeadline, 3).includes('Booking Deadline must be before every session.'), 'Audience page blocks a late booking deadline.');

const invalidPolicy = {
  ...validDraft,
  structureMode: 'repeated_offering' as const,
  registrationMode: 'auto_enroll' as const,
};
check(educationalDraftStepErrors(invalidPolicy, 4).includes('Auto Enrollment and Manager Assignment require a Multi-session Course.'), 'Policies page blocks an incompatible registration policy.');

for (const error of validateEducationalActivityDraft({
  ...invalidPolicy,
  title: '',
  organizer: null,
  speakers: [],
  audienceKeys: [],
  location: '',
  startDateKey: '',
  endDateKey: '',
  specificDateKeys: [],
  timeSlots: [],
})) {
  const step = educationalDraftValidationStep(error);
  check(step >= 0 && step < EDUCATIONAL_CREATE_REVIEW_STEP, `Validation error maps to an editable wizard page: ${error}`);
}

const canonicalValidationMessages = [
  'Activity Title is required.',
  'Activity Title must be 120 characters or fewer.',
  'Activity Description must be 1200 characters or fewer.',
  'Select an Organizer.',
  'Select at least one Internal Speaker.',
  'Add at least one External Speaker.',
  'Select a Speaker Type.',
  'Select a valid date range.',
  'End Date cannot be before Start Date.',
  'Select at least one weekday.',
  'Select at least one session date.',
  'Select at least one session time.',
  'Enter a valid session time.',
  'Session end time must be after start time.',
  'Remove duplicate session times.',
  'Session times cannot overlap.',
  'Attendees per Session must be between 1 and 500.',
  'Select a Target Audience.',
  'Activity Location is required.',
  'Enter a valid Online Meeting Link.',
  'Add at least one session.',
  'Activities can contain up to 100 sessions.',
  'Booking Deadline must be before every session.',
  'Auto Enrollment and Manager Assignment require a Multi-session Course.',
  'Set the maximum number of approved extra attendees.',
  'The fixed attendance window must remain open for at least one minute.',
  'Minimum attendance must be between 1% and 100%.',
];
for (const message of canonicalValidationMessages) {
  const step = educationalDraftValidationStep(message);
  check(step >= 0 && step < EDUCATIONAL_CREATE_REVIEW_STEP, `Canonical validation maps to an editable page: ${message}`);
}
check(
  educationalDraftValidationStep('Future validation message') === EDUCATIONAL_CREATE_REVIEW_STEP - 1,
  'Unknown future validation falls back to the Policies page instead of an empty Review state.',
);

console.log(`Educational Activity wizard smoke passed: ${assertions} assertions.`);
