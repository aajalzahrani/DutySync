import {
  EducationalActivity,
  EducationalAttendanceStatus,
  EducationalBooking,
  EducationalPerson,
  EducationalSession,
} from './educationalActivityTypes';

export const EDUCATIONAL_IDENTITY_SCHEMA_VERSION = 2;
export const EDUCATIONAL_AUDIENCE_SNAPSHOT_SCHEMA_VERSION = 1;
export const EDUCATIONAL_REPORT_SCHEMA_VERSION = 3;
export const EDUCATIONAL_ATTENDANCE_CORRECTION_MS = 24 * 60 * 60 * 1000;

export type EducationalSpeakerType = 'internal' | 'external';
export type EducationalAttendanceOutcome =
  | 'not_recorded'
  | 'attended'
  | 'attended_half'
  | 'no_show'
  | 'excused_legacy';
export type EducationalScopedAssignment = 'speaker' | 'organizer' | 'speaker_organizer' | '';

export type EducationalExternalSpeaker = {
  name: string;
  title?: string;
  organization?: string;
};

export function normalizeEducationalRole(value: unknown): string {
  const role = String(value ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (role === 'operations') return 'operation';
  if (role === 'manager' || role === 'linemanager') return 'line_manager';
  return role || 'employee';
}

export function exactEducationalEmployeeId(value: unknown): string {
  return String(value ?? '').trim().replace(/\s+/g, '').toUpperCase();
}

export function legacyEducationalEmployeeId(value: unknown): string {
  const exact = exactEducationalEmployeeId(value);
  if (/^\d+$/.test(exact)) return exact.replace(/^0+/, '') || '0';
  return exact;
}

export function educationalPersonStableKey(person: Partial<EducationalPerson>): string {
  const authUid = String(person.authUid || '').trim();
  if (authUid) return `employeeAuth:${authUid}`;
  const docId = String(person.employeeDocumentId || '').trim();
  if (docId) return `employeeDoc:${docId}`;
  const exact = exactEducationalEmployeeId(
    person.employeeIdExact
      || (Number(person.identitySchemaVersion || 1) >= 2 ? person.employeeId : ''),
  );
  return exact ? `employeeExact:${exact}` : '';
}

export function educationalPersonMatches(
  person: Partial<EducationalPerson>,
  candidate: Partial<EducationalPerson>,
): boolean {
  const leftAuth = String(person.authUid || '').trim();
  const rightAuth = String(candidate.authUid || '').trim();
  if (leftAuth) return !!rightAuth && leftAuth === rightAuth;
  const leftDocument = String(person.employeeDocumentId || '').trim();
  const rightDocument = String(candidate.employeeDocumentId || '').trim();
  if (leftDocument) return !!rightDocument && leftDocument === rightDocument;
  const leftExact = exactEducationalEmployeeId(
    person.employeeIdExact
      || (Number(person.identitySchemaVersion || 1) >= 2 ? person.employeeId : ''),
  );
  const rightExact = exactEducationalEmployeeId(
    candidate.employeeIdExact
      || (Number(candidate.identitySchemaVersion || 1) >= 2 ? candidate.employeeId : ''),
  );
  return !!leftExact && leftExact === rightExact;
}

export function educationalAudienceKeysForPerson(person: Partial<EducationalPerson>): string[] {
  const keys = new Set<string>();
  const stable = educationalPersonStableKey(person);
  const exact = exactEducationalEmployeeId(
    person.employeeIdExact
      || (Number(person.identitySchemaVersion || 1) >= 2 ? person.employeeId : ''),
  );
  if (stable) keys.add(stable);
  if (person.authUid) keys.add(`employeeAuth:${String(person.authUid).trim()}`);
  if (person.employeeDocumentId) keys.add(`employeeDoc:${String(person.employeeDocumentId).trim()}`);
  if (exact) keys.add(`employeeExact:${exact}`);
  return Array.from(keys);
}

export function normalizeEducationalAttendanceStatus(value: unknown): EducationalAttendanceOutcome {
  const status = String(value ?? '').trim().toLowerCase();
  if (status === 'present' || status === 'attended') return 'attended';
  if (status === 'absent' || status === 'no_show') return 'no_show';
  if (status === 'excused' || status === 'excused_legacy') return 'excused_legacy';
  if (status === 'attended_half') return 'attended_half';
  return 'not_recorded';
}

export function attendanceEvidencePatch(
  status: EducationalAttendanceOutcome,
  evidence: Record<string, unknown> = {},
): Record<string, unknown> {
  if (status === 'not_recorded') {
    return {
      attendanceStatus: 'not_recorded',
      attendanceRecordedAt: null,
      attendanceRecordedBy: null,
      attendanceMethod: null,
      checkedInAt: null,
      attendanceReason: null,
    };
  }
  return {
    attendanceStatus: status,
    ...(status === 'no_show' ? { checkedInAt: null } : {}),
    ...evidence,
  };
}

export function canSeeEducationalManagementEntry(role: unknown): boolean {
  return ['line_manager', 'operation', 'owner'].includes(normalizeEducationalRole(role));
}

export function educationalProfileDestination(
  role: unknown,
): 'hidden' | 'management' | 'employee_hub' {
  const normalizedRole = normalizeEducationalRole(role);
  if (['employee', 'orientee', ''].includes(normalizedRole)) return 'hidden';
  if (['line_manager', 'operation', 'owner'].includes(normalizedRole)) return 'management';
  return 'employee_hub';
}

export function canCreateEducationalDraft(role: unknown): boolean {
  return ['line_manager', 'operation', 'owner'].includes(normalizeEducationalRole(role));
}

export function canPublishEducationalDraft(role: unknown): boolean {
  return canCreateEducationalDraft(role);
}

export function canManagePublishedEducationalActivity(role: unknown): boolean {
  return ['line_manager', 'operation', 'owner'].includes(normalizeEducationalRole(role));
}

export function scopedEducationalAssignment(
  activity: Pick<EducationalActivity, 'speakers' | 'organizer'>,
  user: Partial<EducationalPerson>,
): EducationalScopedAssignment {
  const speaker = (activity.speakers || []).some((person) => educationalPersonMatches(person, user));
  const organizer = !!activity.organizer && educationalPersonMatches(activity.organizer, user);
  if (speaker && organizer) return 'speaker_organizer';
  if (speaker) return 'speaker';
  if (organizer) return 'organizer';
  return '';
}

export function educationalAssignmentLabel(value: EducationalScopedAssignment): string {
  if (value === 'speaker_organizer') return 'Speaker & Organizer';
  if (value === 'speaker') return 'Speaker';
  if (value === 'organizer') return 'Organizer';
  return '';
}

export function educationalSessionAwaitingClosure(session: EducationalSession, nowMs = Date.now()): boolean {
  if (session.status !== 'in_progress' || session.actualEndedAt) return false;
  const scheduledEnd = Date.parse(String(session.endsAt || ''));
  return Number.isFinite(scheduledEnd) && nowMs > scheduledEnd;
}

export function educationalSessionCanStart(session: EducationalSession, nowMs = Date.now()): boolean {
  if (session.status === 'in_progress') return true;
  if (session.status !== 'scheduled' || session.actualEndedAt) return false;
  const scheduledStart = Date.parse(String(session.startsAt || ''));
  return Number.isFinite(scheduledStart) && nowMs >= scheduledStart - 15 * 60 * 1000;
}

export function educationalAttendanceCorrectionAllowed({
  role,
  isScopedOperator,
  session,
  activity,
  nowMs = Date.now(),
}: {
  role: unknown;
  isScopedOperator: boolean;
  session: EducationalSession;
  activity: EducationalActivity;
  nowMs?: number;
}): boolean {
  if (activity.status === 'completed') return false;
  const normalizedRole = normalizeEducationalRole(role);
  if (['owner', 'operation'].includes(normalizedRole)) return true;
  if (normalizedRole === 'line_manager') return true;
  if (!isScopedOperator || !session.actualEndedAt) return session.status === 'in_progress' && isScopedOperator;
  const endedAt = Date.parse(String(session.actualEndedAt));
  return Number.isFinite(endedAt) && nowMs <= endedAt + EDUCATIONAL_ATTENDANCE_CORRECTION_MS;
}

export function educationalCompletionBlockers({
  activity,
  sessions,
  bookings,
  pendingRequestCount,
}: {
  activity: EducationalActivity;
  sessions: EducationalSession[];
  bookings: EducationalBooking[];
  pendingRequestCount: number;
}): string[] {
  const blockers: string[] = [];
  if (!['published', 'booking_closed', 'in_progress'].includes(activity.status)) {
    blockers.push('Activity is not active.');
  }
  if (sessions.some((session) => session.status === 'in_progress')) blockers.push('A Session is still in progress.');
  if (sessions.some((session) => session.attendanceOpen)) blockers.push('Attendance is still open.');
  if (sessions.some((session) => !['completed', 'cancelled'].includes(session.status))) {
    blockers.push('A Session has not been ended.');
  }
  const completedIds = new Set(sessions.filter((session) => session.status === 'completed').map((session) => session.id));
  if (bookings.some((booking) =>
    completedIds.has(booking.sessionId)
    && booking.status !== 'cancelled'
    && !['attended', 'attended_half', 'no_show'].includes(
      normalizeEducationalAttendanceStatus(booking.attendanceStatus),
    ))) {
    blockers.push('Attendance is not complete.');
  }
  if (pendingRequestCount > 0) blockers.push('Attendance Requests are still pending.');
  return Array.from(new Set(blockers));
}

export function attendanceStatusForWrite(value: EducationalAttendanceStatus | EducationalAttendanceOutcome): EducationalAttendanceOutcome {
  return normalizeEducationalAttendanceStatus(value);
}
