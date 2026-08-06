import { EducationalActivity, EducationalActivityDraft } from './educationalActivityTypes';

export const EDUCATIONAL_ACTIVITY_SCHEMA_VERSION = 2 as const;

export const EDUCATIONAL_STRUCTURE_OPTIONS = [
  {
    key: 'repeated_offering',
    label: 'Repeated Offering',
    description: 'The same content is offered at alternative times. Each employee chooses one session.',
  },
  {
    key: 'multi_session_course',
    label: 'Multi-session Course',
    description: 'One course contains multiple required sessions. Registration covers the full course.',
  },
] as const;

export const EDUCATIONAL_REGISTRATION_OPTIONS = [
  {
    key: 'self_booking',
    label: 'Self Booking',
    description: 'Eligible employees register themselves.',
  },
  {
    key: 'auto_enroll',
    label: 'Auto Enroll',
    description: 'Eligible employees are enrolled from the audience snapshot after publication.',
  },
  {
    key: 'manager_assignment',
    label: 'Manager Assignment',
    description: 'Managers select the employees who should attend.',
  },
] as const;

export const EDUCATIONAL_ATTENDANCE_POLICY_OPTIONS = [
  {
    key: 'manual_control',
    label: 'Manual Open / Close',
    description: 'Attendance opens when the session is started and closes manually.',
  },
  {
    key: 'fixed_time_window',
    label: 'Fixed QR Window',
    description: 'QR attendance follows the configured time window around the session start.',
  },
] as const;

export const EDUCATIONAL_CAPACITY_POLICY_OPTIONS = [
  {
    key: 'strict_capacity',
    label: 'Strict Capacity',
    description: 'Registration stops when the session reaches capacity.',
  },
  {
    key: 'waitlist',
    label: 'Waitlist',
    description: 'Employees can join a timestamped waitlist when capacity is full.',
  },
  {
    key: 'approved_overbooking',
    label: 'Approved Extra Attendance',
    description: 'Managers may approve a limited number of attendees above capacity.',
  },
] as const;

export const EDUCATIONAL_AUDIENCE_POLICY_OPTIONS = [
  {
    key: 'snapshot_at_publish',
    label: 'Snapshot at Publish',
    description: 'The target audience is frozen when the activity is published.',
  },
  {
    key: 'live_until_registration_close',
    label: 'Live Until Registration Closes',
    description: 'Audience changes are allowed until registration closes and are versioned.',
  },
] as const;

export const EDUCATIONAL_COMPLETION_RULE_OPTIONS = [
  {
    key: 'attend_all_required',
    label: 'Attend All Required Sessions',
    description: 'The course is complete only when every required session is attended.',
  },
  {
    key: 'minimum_attendance_percentage',
    label: 'Minimum Attendance Percentage',
    description: 'Course completion is based on the configured attendance percentage.',
  },
] as const;

export type EducationalPolicySource = Partial<EducationalActivityDraft & EducationalActivity>;

export function educationalPolicyDefaults(source: EducationalPolicySource = {}) {
  const structureMode = source.structureMode === 'multi_session_course'
    ? 'multi_session_course'
    : 'repeated_offering';
  return {
    schemaVersion: Number(source.schemaVersion || 1) >= EDUCATIONAL_ACTIVITY_SCHEMA_VERSION
      ? EDUCATIONAL_ACTIVITY_SCHEMA_VERSION
      : 1,
    structureMode,
    registrationMode: source.registrationMode === 'auto_enroll'
      || source.registrationMode === 'manager_assignment'
      ? source.registrationMode
      : 'self_booking',
    attendancePolicy: source.attendancePolicy === 'fixed_time_window'
      ? 'fixed_time_window'
      : 'manual_control',
    attendanceOpenMinutesBefore: clampInteger(source.attendanceOpenMinutesBefore, 0, 180, 15),
    attendanceCloseMinutesAfter: clampInteger(source.attendanceCloseMinutesAfter, 0, 720, 30),
    capacityPolicy: source.capacityPolicy === 'strict_capacity'
      || source.capacityPolicy === 'waitlist'
      ? source.capacityPolicy
      : 'approved_overbooking',
    maxExtraAttendees: clampInteger(source.maxExtraAttendees, 0, 1000, 0),
    audiencePolicy: source.audiencePolicy === 'live_until_registration_close'
      ? 'live_until_registration_close'
      : 'snapshot_at_publish',
    completionRule: source.completionRule === 'minimum_attendance_percentage'
      ? 'minimum_attendance_percentage'
      : 'attend_all_required',
    minimumAttendancePercentage: clampInteger(source.minimumAttendancePercentage, 1, 100, 100),
    halfAttendanceCreditPercentage: clampInteger(source.halfAttendanceCreditPercentage, 0, 100, 50),
  } as const;
}

export function applyEducationalPolicyDefaults<T extends EducationalPolicySource>(source: T): T & ReturnType<typeof educationalPolicyDefaults> {
  return { ...source, ...educationalPolicyDefaults(source) };
}

export function educationalPolicyValidation(source: EducationalPolicySource): string[] {
  const policy = educationalPolicyDefaults(source);
  const errors: string[] = [];
  if (policy.structureMode === 'repeated_offering' && policy.registrationMode !== 'self_booking') {
    errors.push('Auto Enrollment and Manager Assignment require a Multi-session Course.');
  }
  if (policy.schemaVersion >= EDUCATIONAL_ACTIVITY_SCHEMA_VERSION
    && policy.capacityPolicy === 'approved_overbooking'
    && policy.maxExtraAttendees < 1) {
    errors.push('Set the maximum number of approved extra attendees.');
  }
  if (policy.attendancePolicy === 'fixed_time_window'
    && policy.attendanceOpenMinutesBefore === 0
    && policy.attendanceCloseMinutesAfter === 0) {
    errors.push('The fixed attendance window must remain open for at least one minute.');
  }
  if (policy.structureMode === 'multi_session_course'
    && policy.completionRule === 'minimum_attendance_percentage'
    && (policy.minimumAttendancePercentage < 1 || policy.minimumAttendancePercentage > 100)) {
    errors.push('Minimum attendance must be between 1% and 100%.');
  }
  return errors;
}

function clampInteger(value: unknown, minimum: number, maximum: number, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) return fallback;
  return Math.min(Math.max(parsed, minimum), maximum);
}
