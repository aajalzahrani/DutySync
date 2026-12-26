import { educationalPolicyDefaults } from './educationalActivityPolicies';
import {
  EducationalActivity,
  EducationalBooking,
  EducationalSession,
} from './educationalActivityTypes';

export type EducationalQrPayload = {
  sessionId: string;
  token: string;
  version: number;
};

export type EducationalCheckInState =
  | 'ready'
  | 'present'
  | 'not_booked'
  | 'inactive'
  | 'not_open'
  | 'too_early'
  | 'closed';

export function parseEducationalAttendanceQr(value: unknown): EducationalQrPayload | null {
  const payload = String(value || '').trim();
  if (!payload || payload.length > 300) return null;
  const parts = payload.split('.');
  if (parts.length !== 4 || parts[0] !== 'DSA1') return null;
  const sessionId = parts[1];
  const token = parts[2];
  const version = Number(parts[3]);
  if (
    !/^[A-Za-z0-9_-]{1,200}$/.test(sessionId)
    || !/^[A-Za-z0-9_-]{16,200}$/.test(token)
    || !Number.isSafeInteger(version)
    || version < 1
  ) {
    return null;
  }
  return { sessionId, token, version };
}

export function educationalCheckInState({
  activity,
  session,
  booking,
  nowMs = Date.now(),
}: {
  activity: EducationalActivity;
  session: EducationalSession;
  booking: EducationalBooking | null | undefined;
  nowMs?: number;
}): EducationalCheckInState {
  const bookingIsActive = (booking?.status === 'booked' && booking?.bookingType === 'regular')
    || (booking?.status === 'extra_approved' && booking?.bookingType === 'extra');
  if (
    !booking
    || booking.sessionId !== session.id
    || booking.activityId !== activity.id
    || !bookingIsActive
  ) {
    return 'not_booked';
  }
  if (['present', 'attended'].includes(booking.attendanceStatus)) return 'present';
  if (
    !['published', 'booking_closed', 'in_progress'].includes(activity.status)
    || session.status !== 'in_progress'
  ) {
    return 'inactive';
  }
  if (!session.actualStartedAt || session.actualEndedAt) return 'not_open';
  const policy = educationalPolicyDefaults({
    schemaVersion: activity.schemaVersion ?? (session.structureMode ? 2 : 1),
    structureMode: activity.structureMode || session.structureMode,
    registrationMode: activity.registrationMode || session.registrationMode,
    attendancePolicy: activity.attendancePolicy || session.attendancePolicy,
    attendanceOpenMinutesBefore: activity.attendanceOpenMinutesBefore ?? session.attendanceOpenMinutesBefore,
    attendanceCloseMinutesAfter: activity.attendanceCloseMinutesAfter ?? session.attendanceCloseMinutesAfter,
    capacityPolicy: activity.capacityPolicy || session.capacityPolicy,
    maxExtraAttendees: activity.maxExtraAttendees ?? session.maxExtraAttendees,
    audiencePolicy: activity.audiencePolicy,
    completionRule: activity.completionRule,
    minimumAttendancePercentage: activity.minimumAttendancePercentage,
    halfAttendanceCreditPercentage: activity.halfAttendanceCreditPercentage,
  });
  if (policy.attendancePolicy === 'fixed_time_window') {
    const startsAtMs = typeof session.startsAt === 'number'
      ? session.startsAt
      : Date.parse(String(session.startsAt || ''));
    if (!Number.isFinite(startsAtMs) || startsAtMs <= 0) return 'not_open';
    const opensAt = startsAtMs - policy.attendanceOpenMinutesBefore * 60 * 1000;
    const closesAt = startsAtMs + policy.attendanceCloseMinutesAfter * 60 * 1000;
    if (nowMs < opensAt) return 'too_early';
    if (nowMs > closesAt) return 'closed';
    return 'ready';
  }
  if (!session.attendanceOpen) return 'not_open';
  return 'ready';
}

export type EducationalScanError = {
  title: string;
  message: string;
  recoverable: boolean;
};

export function normalizeEducationalScanError(error: unknown): EducationalScanError {
  const message = String((error as any)?.message || '').trim();
  const lower = message.toLowerCase();
  if (lower.includes('another session')) {
    return { title: 'Wrong session', message: 'This QR belongs to another session.', recoverable: true };
  }
  if (lower.includes('invalid qr') || lower.includes('qr code is invalid')) {
    return { title: 'Invalid QR', message: 'Invalid QR code.', recoverable: true };
  }
  if (lower.includes('replaced') || lower.includes('expired')) {
    return { title: 'QR expired', message: 'This QR code has expired.', recoverable: true };
  }
  if (lower.includes('not open') || lower.includes('not available yet')) {
    return { title: 'Attendance unavailable', message: 'Attendance is not open yet.', recoverable: true };
  }
  if (lower.includes('too early')) {
    return { title: 'Attendance unavailable', message: 'Attendance is not open yet.', recoverable: true };
  }
  if (lower.includes('window') || lower.includes('closed')) {
    return { title: 'Attendance unavailable', message: 'The attendance window has closed.', recoverable: false };
  }
  if (lower.includes('no booking') || lower.includes('not registered')) {
    return { title: 'Booking unavailable', message: 'You are not registered for this session.', recoverable: false };
  }
  if (lower.includes('no longer active') || lower.includes('booking unavailable')) {
    return { title: 'Booking unavailable', message: 'This booking is no longer active.', recoverable: false };
  }
  if (lower.includes('unable to connect') || lower.includes('network')) {
    return { title: 'Connection unavailable', message: 'Unable to connect. Try again.', recoverable: true };
  }
  return { title: 'Check-in unavailable', message: 'Could not confirm attendance.', recoverable: true };
}
