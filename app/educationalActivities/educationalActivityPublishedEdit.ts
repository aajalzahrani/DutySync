import {
  EducationalActivity,
  EducationalActivityDraft,
  EducationalExternalSpeaker,
  EducationalPerson,
} from './educationalActivityTypes';
import { normalizeAudienceKeys } from './educationalActivityDomain';
import { educationalPolicyDefaults } from './educationalActivityPolicies';

export type EducationalActivityEditorMode = 'create' | 'edit_draft' | 'edit_published';

export type PublishedEducationalActivityChanges = {
  title: string;
  description: string;
  classification: string;
  activityType: EducationalActivityDraft['activityType'];
  deliveryMode: EducationalActivityDraft['deliveryMode'];
  speakers: EducationalPerson[];
  externalSpeakers: EducationalExternalSpeaker[];
  organizer: EducationalPerson | null;
  instructionKeys: string[];
  instructionNotes: string;
  location: string;
  meetingLink: string;
  startDateKey: string;
  endDateKey: string;
  dateMode: EducationalActivityDraft['dateMode'];
  weekdays: number[];
  specificDateKeys: string[];
  timeSlots: EducationalActivityDraft['timeSlots'];
  excludedSessionKeys: string[];
  capacity: number;
  audienceKeys: string[];
  specificEmployees: EducationalPerson[];
  bookingDeadline: string;
};

export function educationalActivityEditorMode(
  activity?: Pick<EducationalActivity, 'status'> | null,
): EducationalActivityEditorMode {
  if (!activity) return 'create';
  return activity.status === 'draft' ? 'edit_draft' : 'edit_published';
}

export function publishedEducationalActivityDraft(
  activity: EducationalActivity,
): EducationalActivityDraft {
  const specificEmployees = activity.specificEmployees || [];
  const audienceKeys = (activity.audienceKeys || ['all'])
    .filter((key) => !key.startsWith('employeeAuth:')
      && !key.startsWith('employeeDoc:')
      && !key.startsWith('employeeExact:')
      && !key.startsWith('employee:'));
  if (specificEmployees.length && !audienceKeys.includes('specific')) {
    audienceKeys.push('specific');
  }
  return {
    ...educationalPolicyDefaults(activity),
    title: activity.title,
    description: activity.description || '',
    classification: activity.classification || 'General Education',
    activityType: activity.activityType,
    deliveryMode: activity.deliveryMode,
    speakerType: activity.speakerType || 'internal',
    speakers: activity.speakers || [],
    externalSpeakers: activity.externalSpeakers || [],
    organizer: activity.organizer || null,
    startDateKey: activity.startDateKey,
    endDateKey: activity.endDateKey,
    dateMode: activity.dateMode || 'weekdays',
    weekdays: activity.weekdays || [],
    specificDateKeys: activity.specificDateKeys || [],
    timeSlots: activity.timeSlots || [],
    excludedSessionKeys: activity.excludedSessionKeys || [],
    capacity: activity.capacity || 1,
    audienceKeys,
    specificEmployees,
    location: activity.location || '',
    meetingLink: activity.meetingLink || '',
    instructionKeys: activity.instructionKeys || [],
    instructionNotes: activity.instructionNotes || '',
    bookingDeadline: activity.bookingDeadline || '',
  };
}

export function publishedEducationalActivityChanges(
  draft: EducationalActivityDraft,
): PublishedEducationalActivityChanges {
  return {
    title: String(draft.title || '').trim(),
    description: String(draft.description || '').trim(),
    classification: String(draft.classification || '').trim(),
    activityType: draft.activityType,
    deliveryMode: draft.deliveryMode,
    speakers: draft.speakers,
    externalSpeakers: draft.externalSpeakers,
    organizer: draft.organizer,
    instructionKeys: draft.instructionKeys,
    instructionNotes: String(draft.instructionNotes || '').trim(),
    location: draft.deliveryMode === 'online' ? '' : String(draft.location || '').trim(),
    meetingLink: draft.deliveryMode === 'physical' ? '' : String(draft.meetingLink || '').trim(),
    startDateKey: draft.startDateKey,
    endDateKey: draft.endDateKey,
    dateMode: draft.dateMode,
    weekdays: [...draft.weekdays].sort((left, right) => left - right),
    specificDateKeys: [...draft.specificDateKeys].sort(),
    timeSlots: draft.timeSlots.map((slot) => ({ ...slot })),
    excludedSessionKeys: [...draft.excludedSessionKeys].sort(),
    capacity: draft.capacity,
    audienceKeys: [...draft.audienceKeys].sort(),
    specificEmployees: draft.specificEmployees,
    bookingDeadline: String(draft.bookingDeadline || '').trim(),
  };
}

export function publishedEducationalActivityHasChanges(
  activity: EducationalActivity,
  draft: EducationalActivityDraft,
): boolean {
  const current = publishedEducationalActivityChanges(
    publishedEducationalActivityDraft(activity),
  );
  const next = publishedEducationalActivityChanges(draft);
  const comparable = (value: PublishedEducationalActivityChanges) => ({
    ...value,
    audienceKeys: normalizeAudienceKeys(value.audienceKeys, value.specificEmployees).sort(),
  });
  return JSON.stringify(comparable(current)) !== JSON.stringify(comparable(next));
}
