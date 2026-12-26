const crypto = require('crypto');

const EDUCATIONAL_ACTIVITY_SCHEMA_VERSION = 2;
const STRUCTURE_MODES = new Set(['repeated_offering', 'multi_session_course']);
const REGISTRATION_MODES = new Set(['self_booking', 'auto_enroll', 'manager_assignment']);
const ATTENDANCE_POLICIES = new Set(['manual_control', 'fixed_time_window']);
const CAPACITY_POLICIES = new Set(['strict_capacity', 'waitlist', 'approved_overbooking']);
const AUDIENCE_POLICIES = new Set(['snapshot_at_publish', 'live_until_registration_close']);
const COMPLETION_RULES = new Set(['attend_all_required', 'minimum_attendance_percentage']);

function normalizeEducationalActivityPolicies(raw = {}) {
  const structureMode = STRUCTURE_MODES.has(raw.structureMode)
    ? raw.structureMode
    : 'repeated_offering';
  const registrationMode = REGISTRATION_MODES.has(raw.registrationMode)
    ? raw.registrationMode
    : 'self_booking';
  return {
    schemaVersion: Number(raw.schemaVersion || 1) >= EDUCATIONAL_ACTIVITY_SCHEMA_VERSION
      ? EDUCATIONAL_ACTIVITY_SCHEMA_VERSION
      : 1,
    structureMode,
    registrationMode: structureMode === 'repeated_offering' ? 'self_booking' : registrationMode,
    attendancePolicy: ATTENDANCE_POLICIES.has(raw.attendancePolicy)
      ? raw.attendancePolicy
      : 'manual_control',
    attendanceOpenMinutesBefore: clampInteger(raw.attendanceOpenMinutesBefore, 0, 180, 15),
    attendanceCloseMinutesAfter: clampInteger(raw.attendanceCloseMinutesAfter, 0, 720, 30),
    capacityPolicy: CAPACITY_POLICIES.has(raw.capacityPolicy)
      ? raw.capacityPolicy
      : 'approved_overbooking',
    maxExtraAttendees: clampInteger(raw.maxExtraAttendees, 0, 1000, 0),
    audiencePolicy: AUDIENCE_POLICIES.has(raw.audiencePolicy)
      ? raw.audiencePolicy
      : 'snapshot_at_publish',
    completionRule: COMPLETION_RULES.has(raw.completionRule)
      ? raw.completionRule
      : 'attend_all_required',
    minimumAttendancePercentage: clampInteger(raw.minimumAttendancePercentage, 1, 100, 100),
    halfAttendanceCreditPercentage: clampInteger(raw.halfAttendanceCreditPercentage, 0, 100, 50),
  };
}

function validateEducationalActivityPolicies(raw = {}) {
  const policy = normalizeEducationalActivityPolicies(raw);
  const errors = [];
  if (policy.structureMode === 'repeated_offering' && policy.registrationMode !== 'self_booking') {
    errors.push('Repeated Offerings support Self Booking only.');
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
  return errors;
}

function courseEnrollmentGroupId(activityId, identityKey) {
  return deterministicId('educational_course_enrollment', activityId, identityKey);
}

function courseBookingId(activityId, sessionId, identityKey) {
  return deterministicId('educational_course_booking', activityId, sessionId, identityKey);
}

function courseCompletionResult({
  attendanceStatuses = [],
  completionRule = 'attend_all_required',
  minimumAttendancePercentage = 100,
  halfAttendanceCreditPercentage = 50,
} = {}) {
  const total = attendanceStatuses.length;
  if (!total) return { completed: false, percentage: 0, attendedCredits: 0, total };
  const halfCredit = Math.min(Math.max(Number(halfAttendanceCreditPercentage || 0), 0), 100) / 100;
  const attendedCredits = attendanceStatuses.reduce((sum, status) => {
    if (status === 'attended' || status === 'present') return sum + 1;
    if (status === 'attended_half') return sum + halfCredit;
    return sum;
  }, 0);
  const percentage = Math.round((attendedCredits / total) * 10000) / 100;
  const completed = completionRule === 'minimum_attendance_percentage'
    ? percentage >= Math.min(Math.max(Number(minimumAttendancePercentage || 100), 1), 100)
    : attendanceStatuses.every((status) => status === 'attended' || status === 'present');
  return { completed, percentage, attendedCredits, total };
}

function attendancePolicyWindowState({
  attendancePolicy = 'manual_control',
  startsAtMs = 0,
  attendanceOpenMinutesBefore = 15,
  attendanceCloseMinutesAfter = 30,
  nowMs = Date.now(),
  attendanceOpen = false,
  sessionStatus = '',
  actualEndedAt = null,
} = {}) {
  if (attendancePolicy !== 'fixed_time_window') {
    return attendanceOpen && sessionStatus === 'in_progress' && !actualEndedAt ? 'open' : 'closed';
  }
  if (!Number.isFinite(startsAtMs) || startsAtMs <= 0 || actualEndedAt) return 'closed';
  const opensAt = startsAtMs - clampInteger(attendanceOpenMinutesBefore, 0, 180, 15) * 60 * 1000;
  const closesAt = startsAtMs + clampInteger(attendanceCloseMinutesAfter, 0, 720, 30) * 60 * 1000;
  if (nowMs < opensAt) return 'too_early';
  if (nowMs > closesAt) return 'closed';
  return 'open';
}

function requestTypeForCapacityPolicy(capacityPolicy) {
  return capacityPolicy === 'waitlist' ? 'waitlist' : 'extra_capacity';
}

function deterministicId(...parts) {
  return crypto.createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 32);
}

function clampInteger(value, minimum, maximum, fallback) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) return fallback;
  return Math.min(Math.max(parsed, minimum), maximum);
}

module.exports = {
  ATTENDANCE_POLICIES,
  AUDIENCE_POLICIES,
  CAPACITY_POLICIES,
  COMPLETION_RULES,
  EDUCATIONAL_ACTIVITY_SCHEMA_VERSION,
  REGISTRATION_MODES,
  STRUCTURE_MODES,
  attendancePolicyWindowState,
  courseBookingId,
  courseCompletionResult,
  courseEnrollmentGroupId,
  normalizeEducationalActivityPolicies,
  requestTypeForCapacityPolicy,
  validateEducationalActivityPolicies,
};
