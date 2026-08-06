const crypto = require('crypto');

const IDENTITY_SCHEMA_VERSION = 2;
const AUDIENCE_SNAPSHOT_SCHEMA_VERSION = 1;
const REPORT_SCHEMA_VERSION = 3;
const ATTENDANCE_HISTORY_SCHEMA_VERSION = 2;
const ATTENDANCE_CORRECTION_MS = 24 * 60 * 60 * 1000;
const FINAL_ATTENDANCE_STATUSES = new Set(['not_recorded', 'attended', 'attended_half', 'no_show']);
const RESOLVED_ATTENDANCE_STATUSES = new Set(['attended', 'attended_half', 'no_show']);

function clean(value, max = 1000) {
  return String(value ?? '').trim().slice(0, max);
}

function exactEmployeeId(value) {
  return clean(value, 80).normalize('NFKC').replace(/\s+/g, '').toUpperCase();
}

function legacyEmployeeId(value) {
  const exact = exactEmployeeId(value);
  if (/^\d+$/.test(exact)) return exact.replace(/^0+/, '') || '0';
  return exact;
}

function normalizeAttendanceStatus(value) {
  const status = clean(value, 40).toLowerCase();
  if (status === 'present' || status === 'attended') return 'attended';
  if (status === 'absent' || status === 'no_show') return 'no_show';
  if (status === 'excused' || status === 'excused_legacy') return 'excused_legacy';
  if (status === 'attended_half') return 'attended_half';
  return 'not_recorded';
}

function identitySchemaVersion(value = {}) {
  const explicit = Number(value.identitySchemaVersion || value.employeeIdentitySchemaVersion || 0);
  if (explicit >= IDENTITY_SCHEMA_VERSION) return IDENTITY_SCHEMA_VERSION;
  return 1;
}

function personIdentity(value = {}, options = {}) {
  const schemaVersion = options.forWrite === false
    ? identitySchemaVersion(value)
    : IDENTITY_SCHEMA_VERSION;
  const employeeIdExact = exactEmployeeId(
    value.employeeIdExact
      || value.employeeIdRaw
      || (schemaVersion >= IDENTITY_SCHEMA_VERSION ? value.employeeId : '')
      || (options.allowLegacyExactFallback ? value.employeeIdNormalized : ''),
  );
  const authUid = clean(value.employeeAuthUid || value.authUid || value.uid, 200);
  const employeeDocumentId = clean(
    value.employeeDocumentId || value.employeeDocId || value.documentId || value.employeeDocRef,
    200,
  );
  return {
    employeeDocumentId,
    authUid,
    employeeAuthUid: authUid,
    employeeId: employeeIdExact,
    employeeIdExact,
    employeeIdNormalized: employeeIdExact,
    employeeIdLegacyNormalized: legacyEmployeeId(
      value.employeeIdLegacyNormalized || value.employeeIdNormalized || employeeIdExact,
    ),
    fullName: clean(value.fullName || value.employeeName, 160).replace(/\s+/g, ' '),
    role: clean(value.role, 80).toLowerCase().replace(/[\s-]+/g, '_'),
    identitySchemaVersion: schemaVersion,
  };
}

function personStableKey(value = {}) {
  const person = personIdentity(value);
  if (person.authUid) return `employeeAuth:${person.authUid}`;
  if (person.employeeDocumentId) return `employeeDoc:${person.employeeDocumentId}`;
  return person.employeeIdExact ? `employeeExact:${person.employeeIdExact}` : '';
}

function personAudienceKeys(value = {}) {
  const person = personIdentity(value);
  const keys = new Set();
  const stable = personStableKey(person);
  if (stable) keys.add(stable);
  if (person.authUid) keys.add(`employeeAuth:${person.authUid}`);
  if (person.employeeDocumentId) keys.add(`employeeDoc:${person.employeeDocumentId}`);
  if (person.employeeIdExact) keys.add(`employeeExact:${person.employeeIdExact}`);
  return Array.from(keys);
}

function personMatches(left = {}, right = {}, options = {}) {
  const leftPerson = personIdentity(left, { forWrite: false });
  const rightPerson = personIdentity(right, { forWrite: false });
  const stableSchema = leftPerson.identitySchemaVersion >= IDENTITY_SCHEMA_VERSION;
  if (leftPerson.authUid) {
    return !!rightPerson.authUid && leftPerson.authUid === rightPerson.authUid;
  }
  if (leftPerson.employeeDocumentId) {
    return !!rightPerson.employeeDocumentId
      && leftPerson.employeeDocumentId === rightPerson.employeeDocumentId;
  }
  if (leftPerson.employeeIdExact && rightPerson.employeeIdExact
    && leftPerson.employeeIdExact === rightPerson.employeeIdExact) return true;
  if (stableSchema || options.allowLegacy !== true || options.legacyUnique !== true) return false;
  return !!leftPerson.employeeIdLegacyNormalized
    && leftPerson.employeeIdLegacyNormalized === rightPerson.employeeIdLegacyNormalized;
}


function resolvedActorDocumentMatches(document = {}, actor = {}, legacyOwner = null) {
  if (personMatches(document, actor)) return true;
  if (identitySchemaVersion(document) >= IDENTITY_SCHEMA_VERSION || !legacyOwner) return false;
  return personMatches(document, legacyOwner, { allowLegacy: true, legacyUnique: true })
    && personMatches(actor, legacyOwner, { allowLegacy: true, legacyUnique: true });
}

function personDedupeKey(value = {}) {
  const person = personIdentity(value, { forWrite: false });
  if (person.authUid) return `employeeAuth:${person.authUid}`;
  if (person.employeeDocumentId) return `employeeDoc:${person.employeeDocumentId}`;
  if (person.employeeIdExact) return `employeeExact:${person.employeeIdExact}`;
  return '';
}

function attendanceStatusIsResolved(value) {
  return RESOLVED_ATTENDANCE_STATUSES.has(normalizeAttendanceStatus(value));
}

function attendanceEvidencePatch({
  status,
  timestamp,
  actor,
  method,
  reason = '',
}) {
  const normalized = normalizeAttendanceStatus(status);
  if (normalized === 'not_recorded') {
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
    attendanceStatus: normalized,
    attendanceRecordedAt: timestamp,
    attendanceRecordedBy: clean(actor, 200),
    attendanceMethod: clean(method, 40),
    attendanceReason: clean(reason, 300) || null,
    ...(normalized === 'no_show' ? { checkedInAt: null } : {}),
  };
}

function canCreateDraft(role) {
  return ['line_manager', 'operation', 'owner'].includes(
    clean(role, 80).toLowerCase().replace(/[\s-]+/g, '_'),
  );
}

function attendanceCounterTransition(session = {}, previousStatus, nextStatus) {
  const previous = normalizeAttendanceStatus(previousStatus);
  const next = normalizeAttendanceStatus(nextStatus);
  const counts = {
    attendedCount: Math.max(Number(session.attendedCount ?? session.attendanceCount ?? 0), 0),
    attendedHalfCount: Math.max(Number(session.attendedHalfCount || 0), 0),
    noShowCount: Math.max(Number(session.noShowCount || 0), 0),
  };
  if (previous === next) {
    return {
      ...counts,
      attendanceCount: counts.attendedCount,
    };
  }
  const counterFor = (status) => {
    if (status === 'attended') return 'attendedCount';
    if (status === 'attended_half') return 'attendedHalfCount';
    if (status === 'no_show') return 'noShowCount';
    return '';
  };
  const previousCounter = counterFor(previous);
  const nextCounter = counterFor(next);
  if (previousCounter) counts[previousCounter] = Math.max(counts[previousCounter] - 1, 0);
  if (nextCounter) counts[nextCounter] += 1;
  return {
    ...counts,
    attendanceCount: counts.attendedCount,
  };
}

function canManagePublished(role) {
  return ['line_manager', 'operation', 'owner'].includes(clean(role, 80).toLowerCase().replace(/[\s-]+/g, '_'));
}

function completionBlockers({ activity = {}, sessions = [], bookings = [], pendingRequests = [] }) {
  const blockers = [];
  if (!['published', 'booking_closed', 'in_progress'].includes(activity.status)) {
    blockers.push('Activity is not active.');
  }
  if (activity.status === 'completing') blockers.push('Activity completion is already in progress.');
  if (sessions.some((session) => ['in_progress', 'ending'].includes(session.status))) {
    blockers.push('A Session is still in progress.');
  }
  if (sessions.some((session) => session.attendanceOpen === true)) blockers.push('Attendance is still open.');
  if (sessions.some((session) => !['completed', 'cancelled'].includes(session.status))) {
    blockers.push('A Session has not been ended.');
  }
  const completedSessionIds = new Set(
    sessions.filter((session) => session.status === 'completed').map((session) => session.id),
  );
  if (bookings.some((booking) =>
    completedSessionIds.has(booking.sessionId)
    && booking.status !== 'cancelled'
    && !attendanceStatusIsResolved(booking.attendanceStatus))) {
    blockers.push('Attendance is not complete.');
  }
  if (pendingRequests.some((request) => request.status === 'pending')) {
    blockers.push('Attendance Requests are still pending.');
  }
  return Array.from(new Set(blockers));
}

function reportOutcome(values) {
  const statuses = values.map((value) => normalizeAttendanceStatus(value));
  if (statuses.includes('excused_legacy')) return 'excused_legacy';
  if (statuses.includes('attended')) return 'attended';
  if (statuses.includes('attended_half')) return 'attended_half';
  if (statuses.includes('no_show')) return 'no_show';
  return 'not_recorded';
}

function deterministicOperationId(...parts) {
  return crypto.createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 40);
}

function attendanceHistoryId({
  bookingId,
  operationId,
  previousStatus,
  nextStatus,
}) {
  return deterministicOperationId(
    'educational_attendance_history',
    bookingId,
    operationId,
    normalizeAttendanceStatus(previousStatus),
    normalizeAttendanceStatus(nextStatus),
  );
}

function sessionEndOperationId({ sessionId, actualStartedAt, targetStatus }) {
  return deterministicOperationId(
    'educational_session_end',
    sessionId,
    String(actualStartedAt || ''),
    normalizeAttendanceStatus(targetStatus),
  );
}

function activityCompletionOperationId({ activityId, sourceVersion }) {
  return deterministicOperationId(
    'educational_activity_completion',
    activityId,
    String(sourceVersion || ''),
  );
}

function reportChunkId(reportId, chunkIndex) {
  return `${clean(reportId, 120)}_${String(Number(chunkIndex) || 0).padStart(4, '0')}`;
}

function attendancePercentage({ attended = 0, attendedHalf = 0, denominator = 0 }) {
  const total = Math.max(Number(denominator) || 0, 0);
  if (!total) return 0;
  return Math.round((((Number(attended) || 0) + (Number(attendedHalf) || 0) * 0.5) / total) * 10000) / 100;
}

module.exports = {
  ATTENDANCE_CORRECTION_MS,
  ATTENDANCE_HISTORY_SCHEMA_VERSION,
  AUDIENCE_SNAPSHOT_SCHEMA_VERSION,
  FINAL_ATTENDANCE_STATUSES,
  IDENTITY_SCHEMA_VERSION,
  REPORT_SCHEMA_VERSION,
  RESOLVED_ATTENDANCE_STATUSES,
  activityCompletionOperationId,
  attendanceHistoryId,
  attendancePercentage,
  attendanceEvidencePatch,
  attendanceCounterTransition,
  attendanceStatusIsResolved,
  canCreateDraft,
  canManagePublished,
  completionBlockers,
  deterministicOperationId,
  exactEmployeeId,
  identitySchemaVersion,
  legacyEmployeeId,
  normalizeAttendanceStatus,
  personAudienceKeys,
  personDedupeKey,
  personIdentity,
  personMatches,
  personStableKey,
  reportChunkId,
  reportOutcome,
  resolvedActorDocumentMatches,
  sessionEndOperationId,
};
