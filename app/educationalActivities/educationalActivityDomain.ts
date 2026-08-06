import {
  AvailableEducationalActivity,
  EducationalActivityDraft,
  EducationalBooking,
  EducationalPerson,
  EducationalSession,
  EducationalTimeSlot,
} from './educationalActivityTypes';
import {
  educationalAudienceKeysForPerson,
  educationalPersonStableKey,
  exactEducationalEmployeeId,
  legacyEducationalEmployeeId,
} from './educationalActivityGovernance';
import {
  applyEducationalPolicyDefaults,
  educationalPolicyValidation,
} from './educationalActivityPolicies';

export const EDUCATIONAL_TIME_ZONE = 'Asia/Riyadh';
export const RIYADH_OFFSET = '+03:00';
export const EDUCATIONAL_ACTIVITY_TITLE_MAX = 120;
export const EDUCATIONAL_ACTIVITY_DESCRIPTION_MAX = 1200;
export const EDUCATIONAL_ACTIVITY_MAX_SESSIONS = 100;
export const EDUCATIONAL_ACTIVITY_MAX_CAPACITY = 10000;

export const PRESET_EDUCATIONAL_TIME_SLOTS: EducationalTimeSlot[] = [
  { key: '0730_0830', startTime: '07:30', endTime: '08:30' },
  { key: '1330_1430', startTime: '13:30', endTime: '14:30' },
  { key: '1930_2030', startTime: '19:30', endTime: '20:30' },
  { key: '2130_2230', startTime: '21:30', endTime: '22:30' },
];

export const EDUCATIONAL_AUDIENCE_OPTIONS = [
  { key: 'all', label: 'All Staff' },
  { key: 'role:operation', label: 'Operation' },
  { key: 'role:line_manager', label: 'Line Managers' },
  { key: 'role:supervisor', label: 'Supervisors' },
  { key: 'role:employee', label: 'Employees' },
  { key: 'status:orientee', label: 'Orientees' },
  { key: 'specific', label: 'Specific Employees' },
] as const;

export const EDUCATIONAL_INSTRUCTION_OPTIONS = [
  { key: 'reading_required', label: 'Reading material is required before attending' },
  { key: 'survey_required', label: 'Pre/post educational activity survey' },
  { key: 'video_required', label: 'Watching videos before attending is required' },
  { key: 'other', label: 'Other instructions' },
] as const;

export const EDUCATIONAL_ATTENDANCE_LABELS = {
  not_recorded: 'Not Recorded',
  attended: 'Attended',
  attended_half: 'Attended Half Session',
  no_show: 'No Show',
  present: 'Attended',
  absent: 'No Show',
  excused: 'Requires Review',
  excused_legacy: 'Requires Review',
} as const;

export const EDUCATIONAL_REQUEST_STATUS_LABELS = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
} as const;

export function normalizeEducationalEmployeeId(value: unknown): string {
  return exactEducationalEmployeeId(value);
}

export function educationalPerson(value: Partial<EducationalPerson>): EducationalPerson {
  const employeeId = exactEducationalEmployeeId(
    value.employeeIdExact || value.employeeId || value.employeeIdNormalized,
  );
  return {
    employeeDocumentId: String(value.employeeDocumentId ?? '').trim(),
    authUid: String(value.authUid ?? '').trim(),
    employeeId,
    employeeIdExact: employeeId,
    employeeIdNormalized: employeeId,
    employeeIdLegacyNormalized: legacyEducationalEmployeeId(
      value.employeeIdLegacyNormalized || value.employeeIdNormalized || employeeId,
    ),
    fullName: String(value.fullName ?? '').trim().replace(/\s+/g, ' '),
    role: String(value.role ?? '').trim(),
  };
}

export function dedupeEducationalPeople(values: Array<Partial<EducationalPerson>>): EducationalPerson[] {
  const seen = new Set<string>();
  return values.map(educationalPerson).filter((person) => {
    const key = educationalPersonStableKey(person);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function buildEducationalAudienceKeys(user: any): string[] {
  const role = String(user?.role || 'employee').trim().toLowerCase().replace(/[\s-]+/g, '_');
  const person = educationalPerson({
    employeeDocumentId: user?.employeeDocumentId || user?.employeeDocId || user?.documentId || user?.id,
    authUid: user?.authUid,
    employeeId: user?.employeeId || user?.employeeIdExact || user?.employeeIdNormalized,
    fullName: user?.fullName || user?.employeeName || '',
  });
  const keys = ['all'];
  if (role === 'orientee') {
    keys.push('status:orientee');
  } else {
    keys.push(`role:${['owner', 'operation', 'line_manager', 'supervisor', 'employee'].includes(role) ? role : 'employee'}`);
  }
  keys.push(...educationalAudienceKeysForPerson(person));
  return Array.from(new Set(keys)).slice(0, 10);
}

export function normalizeAudienceKeys(
  selectedKeys: string[],
  people: Array<Partial<EducationalPerson>>,
): string[] {
  if (selectedKeys.includes('all')) return ['all'];
  const keys: string[] = [
    ...selectedKeys.filter((key) => key !== 'specific' && key !== 'all'),
    ...(selectedKeys.includes('specific')
      ? dedupeEducationalPeople(people).flatMap(educationalAudienceKeysForPerson)
      : []),
  ];
  return Array.from(new Set<string>(keys)).filter(Boolean);
}

export function isIsoDateKey(value: unknown): value is string {
  const text = String(value || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const parsed = Date.parse(`${text}T00:00:00Z`);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === text;
}

export function isTimeKey(value: unknown): value is string {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value || ''));
}

export function riyadhDateTimeMs(dateKey: string, timeKey: string): number {
  if (!isIsoDateKey(dateKey) || !isTimeKey(timeKey)) return Number.NaN;
  return Date.parse(`${dateKey}T${timeKey}:00${RIYADH_OFFSET}`);
}

export function riyadhDateTimeIso(dateKey: string, timeKey: string): string {
  const milliseconds = riyadhDateTimeMs(dateKey, timeKey);
  return Number.isFinite(milliseconds) ? new Date(milliseconds).toISOString() : '';
}

export function riyadhDateKey(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: EDUCATIONAL_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function validateTimeSlots(slots: EducationalTimeSlot[]): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  slots.forEach((slot) => {
    if (!isTimeKey(slot.startTime) || !isTimeKey(slot.endTime)) {
      errors.push('Enter a valid session time.');
      return;
    }
    const start = Number(slot.startTime.replace(':', ''));
    const end = Number(slot.endTime.replace(':', ''));
    if (end <= start) errors.push('Session end time must be after start time.');
    const key = `${slot.startTime}-${slot.endTime}`;
    if (seen.has(key)) errors.push('Remove duplicate session times.');
    seen.add(key);
  });
  const sorted = [...slots].sort((a, b) => a.startTime.localeCompare(b.startTime));
  for (let index = 1; index < sorted.length; index += 1) {
    if (sorted[index].startTime < sorted[index - 1].endTime) {
      errors.push('Session times cannot overlap.');
      break;
    }
  }
  return Array.from(new Set(errors));
}

export function validateCustomEducationalTimeSlot(
  startTime: string,
  endTime: string,
  selectedSlots: EducationalTimeSlot[],
): string[] {
  if (!startTime || !endTime) return ['Select Start Time and End Time.'];
  if (PRESET_EDUCATIONAL_TIME_SLOTS.some(
    (slot) => slot.startTime === startTime && slot.endTime === endTime,
  )) {
    return ['Select the matching preset time.'];
  }
  return validateTimeSlots([
    ...selectedSlots,
    {
      key: `custom_${startTime.replace(':', '')}_${endTime.replace(':', '')}`,
      startTime,
      endTime,
    },
  ]);
}

export function sanitizeEducationalCapacityInput(value: unknown): string {
  const text = String(value ?? '').trim();
  if (!text) return '';
  return text.match(/^\d+/)?.[0] || '';
}

export function normalizeEducationalCapacity(value: unknown, fallback = 1): number {
  const cleanFallback = Number.isInteger(fallback)
    ? Math.min(Math.max(fallback, 1), EDUCATIONAL_ACTIVITY_MAX_CAPACITY)
    : 1;
  const text = sanitizeEducationalCapacityInput(value);
  if (!text) return cleanFallback;
  const parsed = Number(text);
  if (!Number.isSafeInteger(parsed)) return cleanFallback;
  return Math.min(Math.max(parsed, 1), EDUCATIONAL_ACTIVITY_MAX_CAPACITY);
}

export type GeneratedEducationalSession = {
  key: string;
  sessionDateKey: string;
  startTime: string;
  endTime: string;
  startsAtIso: string;
  endsAtIso: string;
};

export function generateEducationalSessions(draft: EducationalActivityDraft): GeneratedEducationalSession[] {
  draft = applyEducationalPolicyDefaults(draft);
  const dateKeys = new Set<string>();
  if (draft.dateMode === 'specific_dates') {
    draft.specificDateKeys.forEach((dateKey) => {
      if (isIsoDateKey(dateKey) && dateKey >= draft.startDateKey && dateKey <= draft.endDateKey) dateKeys.add(dateKey);
    });
  } else if (isIsoDateKey(draft.startDateKey) && isIsoDateKey(draft.endDateKey)) {
    const allowed = new Set(draft.weekdays);
    for (
      let cursor = Date.parse(`${draft.startDateKey}T00:00:00Z`);
      cursor <= Date.parse(`${draft.endDateKey}T00:00:00Z`);
      cursor += 24 * 60 * 60 * 1000
    ) {
      const date = new Date(cursor);
      if (allowed.has(date.getUTCDay())) dateKeys.add(date.toISOString().slice(0, 10));
    }
  }

  const sessions = new Map<string, GeneratedEducationalSession>();
  Array.from(dateKeys).sort().forEach((dateKey) => {
    draft.timeSlots.forEach((slot) => {
      if (!isTimeKey(slot.startTime) || !isTimeKey(slot.endTime)) return;
      const key = `${dateKey}_${slot.startTime.replace(':', '')}_${slot.endTime.replace(':', '')}`;
      sessions.set(key, {
        key,
        sessionDateKey: dateKey,
        startTime: slot.startTime,
        endTime: slot.endTime,
        startsAtIso: riyadhDateTimeIso(dateKey, slot.startTime),
        endsAtIso: riyadhDateTimeIso(dateKey, slot.endTime),
      });
    });
  });
  const excluded = new Set(draft.excludedSessionKeys || []);
  return Array.from(sessions.values())
    .filter((session) => !excluded.has(session.key))
    .sort((a, b) => a.startsAtIso.localeCompare(b.startsAtIso));
}

export function validateEducationalActivityDraft(draft: EducationalActivityDraft): string[] {
  draft = applyEducationalPolicyDefaults(draft);
  const errors: string[] = [...educationalPolicyValidation(draft)];
  const title = String(draft.title || '').trim();
  if (!title) errors.push('Activity Title is required.');
  if (title.length > EDUCATIONAL_ACTIVITY_TITLE_MAX) errors.push(`Activity Title must be ${EDUCATIONAL_ACTIVITY_TITLE_MAX} characters or fewer.`);
  if (String(draft.description || '').trim().length > EDUCATIONAL_ACTIVITY_DESCRIPTION_MAX) {
    errors.push(`Activity Description must be ${EDUCATIONAL_ACTIVITY_DESCRIPTION_MAX} characters or fewer.`);
  }
  if (!draft.organizer) errors.push('Select an Organizer.');
  if (draft.speakerType === 'internal' && !draft.speakers.length) errors.push('Select at least one Internal Speaker.');
  if (draft.speakerType === 'external' && !draft.externalSpeakers.some((speaker) => String(speaker.name || '').trim())) {
    errors.push('Add at least one External Speaker.');
  }
  if (!['internal', 'external'].includes(draft.speakerType)) errors.push('Select a Speaker Type.');
  if (!isIsoDateKey(draft.startDateKey) || !isIsoDateKey(draft.endDateKey)) errors.push('Select a valid date range.');
  else if (draft.endDateKey < draft.startDateKey) errors.push('End Date cannot be before Start Date.');
  if (draft.dateMode === 'weekdays' && !draft.weekdays.length) errors.push('Select at least one weekday.');
  if (draft.dateMode === 'specific_dates' && !draft.specificDateKeys.length) errors.push('Select at least one session date.');
  if (!draft.timeSlots.length) errors.push('Select at least one session time.');
  errors.push(...validateTimeSlots(draft.timeSlots));
  if (
    !Number.isInteger(draft.capacity)
    || draft.capacity < 1
    || draft.capacity > EDUCATIONAL_ACTIVITY_MAX_CAPACITY
  ) {
    errors.push(`Attendees per Session must be between 1 and ${EDUCATIONAL_ACTIVITY_MAX_CAPACITY}.`);
  }
  if (!draft.audienceKeys.length) errors.push('Select a Target Audience.');
  if (draft.deliveryMode !== 'online' && !String(draft.location || '').trim()) errors.push('Activity Location is required.');
  if (draft.deliveryMode !== 'physical') {
    try {
      const url = new URL(String(draft.meetingLink || '').trim());
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error('invalid');
    } catch {
      errors.push('Enter a valid Online Meeting Link.');
    }
  }
  const generated = generateEducationalSessions(draft);
  if (!generated.length) errors.push('Add at least one session.');
  if (generated.length > EDUCATIONAL_ACTIVITY_MAX_SESSIONS) {
    errors.push(`Activities can contain up to ${EDUCATIONAL_ACTIVITY_MAX_SESSIONS} sessions.`);
  }
  if (draft.bookingDeadline) {
    const deadline = Date.parse(draft.bookingDeadline);
    if (!Number.isFinite(deadline) || generated.some((session) => deadline >= Date.parse(session.startsAtIso))) {
      errors.push('Booking Deadline must be before every session.');
    }
  }
  return Array.from(new Set(errors));
}

export function groupAvailableEducationalSessions(
  sessions: EducationalSession[],
): AvailableEducationalActivity[] {
  const grouped = new Map<string, EducationalSession[]>();
  sessions.forEach((session) => {
    if (!session.activityId) return;
    const current = grouped.get(session.activityId) || [];
    current.push(session);
    grouped.set(session.activityId, current);
  });
  return Array.from(grouped.entries()).map(([activityId, values]) => {
    const sorted = [...values].sort((left, right) => {
      return educationalDateValueMillis(left.startsAt) - educationalDateValueMillis(right.startsAt);
    });
    const first = sorted[0];
    const fallbackAvailableSeats = sorted.reduce(
      (sum, session) => sum + Math.max(
        Number(session.capacity || 0) - Number(session.bookedCount || 0),
        0,
      ),
      0,
    );
    const availabilityState: AvailableEducationalActivity['availabilityState'] = first.availabilityState === 'all_full'
      || (!first.availabilityState && fallbackAvailableSeats <= 0)
      ? 'all_full'
      : 'available';
    return {
      activityId,
      title: first.activityTitle,
      activityType: first.activityType,
      deliveryMode: first.deliveryMode,
      speakers: first.speakerNames || [],
      startDateKey: first.activityStartDateKey,
      endDateKey: first.activityEndDateKey,
      nextSession: first,
      sessions: sorted,
      availabilityState,
      availableSessionCount: Math.max(
        Number(first.bookableSessionCount ?? sorted.filter(
          (session) => Number(session.bookedCount || 0) < Number(session.capacity || 0),
        ).length),
        0,
      ),
      availableSeatCount: Math.max(
        Number(first.totalAvailableSeats ?? fallbackAvailableSeats),
        0,
      ),
      structureMode: first.structureMode || 'repeated_offering',
      registrationMode: first.registrationMode || 'self_booking',
    };
  }).sort((left, right) => {
    return educationalDateValueMillis(left.nextSession.startsAt)
      - educationalDateValueMillis(right.nextSession.startsAt);
  });
}

function educationalDateValueMillis(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const candidate = value as any;
  if (typeof candidate?.toMillis === 'function') return Number(candidate.toMillis()) || 0;
  const seconds = Number(candidate?._seconds ?? candidate?.seconds);
  if (Number.isFinite(seconds)) return seconds * 1000;
  const parsed = Date.parse(String(value || ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

export function isEducationalBookingActive(booking: EducationalBooking): boolean {
  if (!['booked', 'extra_approved'].includes(booking.status)) return false;
  if (booking.activityStatus && !['published', 'booking_closed', 'in_progress'].includes(booking.activityStatus)) return false;
  if (booking.sessionStatus && ['completed', 'cancelled'].includes(booking.sessionStatus)) return false;
  return true;
}

export function isEducationalBookingCompleted(booking: EducationalBooking): boolean {
  return booking.status === 'cancelled'
    || booking.activityStatus === 'completed'
    || booking.activityStatus === 'cancelled'
    || booking.sessionStatus === 'completed'
    || booking.sessionStatus === 'cancelled';
}

export function canCreateEducationalActivities(role: unknown): boolean {
  return ['owner', 'operation', 'line_manager'].includes(
    String(role || '').trim().toLowerCase().replace(/[\s-]+/g, '_'),
  );
}

export function hasEducationalSpeakerAssignment(
  activities: Array<{ speakerEmployeeIdsNormalized?: string[] }>,
  employeeId: unknown,
): boolean {
  const normalized = normalizeEducationalEmployeeId(employeeId);
  return !!normalized && activities.some((activity) =>
    (activity.speakerEmployeeIdsNormalized || []).includes(normalized),
  );
}
