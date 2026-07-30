const crypto = require('crypto');
const { getFunctions } = require('firebase-admin/functions');
const {
  ATTENDANCE_CORRECTION_MS,
  ATTENDANCE_HISTORY_SCHEMA_VERSION,
  AUDIENCE_SNAPSHOT_SCHEMA_VERSION,
  FINAL_ATTENDANCE_STATUSES,
  IDENTITY_SCHEMA_VERSION,
  REPORT_SCHEMA_VERSION,
  activityCompletionOperationId,
  attendanceHistoryId,
  attendancePercentage,
  attendanceEvidencePatch,
  attendanceStatusIsResolved,
  canCreateDraft,
  completionBlockers,
  deterministicOperationId,
  exactEmployeeId,
  legacyEmployeeId,
  normalizeAttendanceStatus,
  personDedupeKey,
  personAudienceKeys,
  personIdentity,
  personMatches,
  personStableKey,
  reportChunkId,
  reportOutcome,
  resolvedActorDocumentMatches,
  sessionEndOperationId,
} = require('./educationalActivitiesGovernance');
const { buildCanonicalNotificationFields } = require('./notificationContract');

const COLLECTIONS = {
  activities: 'educationalActivities',
  sessions: 'educationalActivitySessions',
  bookings: 'educationalActivityBookings',
  requests: 'educationalActivityAttendanceRequests',
  secrets: 'educationalActivitySessionSecrets',
  notifications: 'notifications',
};

const MANAGER_ROLES = new Set(['owner', 'operation', 'line_manager']);
const ACTIVITY_TYPES = new Set(['mandatory', 'optional']);
const DELIVERY_MODES = new Set(['online', 'physical', 'blended']);
const ATTENDANCE_STATUSES = new Set([
  ...FINAL_ATTENDANCE_STATUSES,
  'present',
  'absent',
]);
const ACTIVE_BOOKING_STATUSES = new Set(['booked', 'extra_approved']);
const ACTIVE_ACTIVITY_STATUSES = new Set(['published', 'booking_closed', 'in_progress']);
const MUTABLE_ACTIVITY_STATUSES = new Set(['published', 'booking_closed', 'in_progress']);
const SESSION_END_BATCH_SIZE = 200;
const REPORT_ROW_CHUNK_SIZE = 200;
const MAX_REPORT_BOOKINGS = 10000;
const LEGACY_IDENTITY_CACHE_MS = 5 * 60 * 1000;
const TASK_QUEUE_NAME = 'educationalSessionReminderTask';
const MAX_TASK_SCHEDULE_MS = 29 * 24 * 60 * 60 * 1000;
const MAX_SESSIONS_PER_ACTIVITY = 100;
const AVAILABLE_PAGE_SIZE = 30;
const MAX_AVAILABLE_SESSION_SCAN = 300;
const MAX_ACTIVE_BOOKINGS_SCAN = 500;
const SESSION_OPERATIONS_PAGE_SIZE = 100;
const PUBLISHED_IMMUTABLE_FIELDS = [
  'speakerType',
];
const PUBLISHED_EDITABLE_FIELDS = new Set([
  'title',
  'description',
  'classification',
  'activityType',
  'deliveryMode',
  'speakers',
  'externalSpeakers',
  'organizer',
  'instructionKeys',
  'instructionNotes',
  'location',
  'meetingLink',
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
]);
const PUBLISHED_SCHEDULE_FIELDS = [
  'startDateKey',
  'endDateKey',
  'dateMode',
  'weekdays',
  'specificDateKeys',
  'timeSlots',
  'excludedSessionKeys',
];

function clean(value, max = 1000) {
  return String(value ?? '').trim().slice(0, max);
}

function normalizeEmployeeId(value) {
  return legacyEmployeeId(value);
}

function safeErrorCode(value) {
  return clean(value?.code || value?.message || value, 120)
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '_')
    .slice(0, 80);
}

function normalizeRoleValue(value) {
  const role = clean(value, 80).toLowerCase().replace(/[\s-]+/g, '_');
  if (role === 'operations') return 'operation';
  if (role === 'manager' || role === 'linemanager') return 'line_manager';
  return role || 'employee';
}

function isIsoDateKey(value) {
  const text = clean(value, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

function isTimeKey(value) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(clean(value, 5));
}

function dateTimeMs(dateKey, timeKey) {
  return Date.parse(`${dateKey}T${timeKey}:00+03:00`);
}

function hash(value) {
  return crypto.createHash('sha256').update(String(value || '')).digest('hex');
}

function randomToken() {
  return crypto.randomBytes(18).toString('base64url');
}

function parseEducationalQrPayload(payload) {
  const parts = clean(payload, 300).split('.');
  if (parts.length !== 4 || parts[0] !== 'DSA1') return null;
  const version = Number(parts[3]);
  if (
    !/^[A-Za-z0-9_-]{1,200}$/.test(parts[1])
    || !/^[A-Za-z0-9_-]{16,200}$/.test(parts[2])
    || !Number.isSafeInteger(version)
    || version < 1
  ) return null;
  return { sessionId: parts[1], token: parts[2], version };
}

function qrCheckInEligibility({
  activity = {},
  session = {},
  booking = {},
  bookingExists = false,
  actor = {},
  legacyOwner = null,
  activityId = '',
  sessionId = '',
  nowMs = Date.now(),
}) {
  if (!ACTIVE_ACTIVITY_STATUSES.has(activity.status)
    || clean(session.activityId, 200) !== activityId
    || session.status !== 'in_progress') {
    return { error: 'This booking is no longer active.', alreadyPresent: false };
  }
  if (!session.attendanceOpen || session.status !== 'in_progress'
    || !session.actualStartedAt || session.actualEndedAt) {
    return { error: 'Attendance is not open.', alreadyPresent: false };
  }
  const bookingTypeValid = (booking.status === 'booked' && booking.bookingType === 'regular')
    || (booking.status === 'extra_approved' && booking.bookingType === 'extra');
  if (
    !bookingExists
    || !ACTIVE_BOOKING_STATUSES.has(booking.status)
    || !bookingTypeValid
    || clean(booking.activityId, 200) !== activityId
    || clean(booking.sessionId, 200) !== sessionId
    || !resolvedActorDocumentMatches(booking, actor, legacyOwner)
    || (booking.employeeAuthUid && clean(booking.employeeAuthUid, 200) !== actor.uid)
  ) {
    return { error: 'No booking found for this session.', alreadyPresent: false };
  }
  return { error: '', alreadyPresent: normalizeAttendanceStatus(booking.attendanceStatus) === 'attended' };
}

function deterministicId(...parts) {
  return crypto.createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 32);
}

function actorScopedDocumentIds(activityId, actor = {}) {
  return Array.from(new Set([
    actor.uid ? deterministicId(activityId, `employeeAuth:${actor.uid}`) : '',
    actor.employeeDocId ? deterministicId(activityId, `employeeDoc:${actor.employeeDocId}`) : '',
    actor.employeeIdExact
      ? deterministicId(activityId, `employeeExact:${actor.employeeIdExact}`)
      : '',
    actor.employeeIdExact ? deterministicId(activityId, actor.employeeIdExact) : '',
    actor.employeeIdLegacyNormalized
      ? deterministicId(activityId, actor.employeeIdLegacyNormalized)
      : '',
  ].filter(Boolean)));
}

function attendanceWindowState(startsAtMs, nowMs) {
  if (!Number.isFinite(startsAtMs) || startsAtMs <= 0) return 'unavailable';
  if (nowMs < startsAtMs - 15 * 60 * 1000) return 'too_early';
  if (nowMs > startsAtMs + 30 * 60 * 1000) return 'closed';
  return 'open';
}

function attendanceWindowContains(startsAtMs, nowMs) {
  return attendanceWindowState(startsAtMs, nowMs) === 'open';
}

function bookingCancellationBlockReason({ booking = {}, session = {}, activity = {}, nowMs }) {
  if (booking.status === 'cancelled') return 'Booking is already cancelled.';
  if (!ACTIVE_BOOKING_STATUSES.has(booking.status)) return 'Booking cannot be cancelled.';
  if (normalizeAttendanceStatus(booking.attendanceStatus) !== 'not_recorded') {
    return 'Recorded attendance cannot be cancelled.';
  }
  if (['in_progress', 'ending', 'completed', 'cancelled'].includes(session.status)) return 'This session cannot be cancelled.';
  if (['completing', 'completed', 'cancelled'].includes(activity.status)) return 'This activity cannot be cancelled.';
  const startsAtMs = session.startsAt?.toMillis?.() || 0;
  if (!startsAtMs || nowMs >= startsAtMs) return 'Bookings cannot be cancelled after the session starts.';
  const deadlineMs = session.bookingDeadlineAt?.toMillis?.() || 0;
  if (deadlineMs && nowMs >= deadlineMs) return 'The cancellation deadline has passed.';
  return '';
}

function sessionCancellationBlockReason({
  session = {},
  activity = {},
  hasRecordedAttendance = false,
  nowMs,
}) {
  if (['ending', 'completed'].includes(session.status)
    || ['completing', 'completed'].includes(activity.status)) {
    return 'Completed sessions are read-only.';
  }
  if (session.attendanceOpen === true || session.status === 'in_progress') {
    return 'Close Attendance before cancelling this session.';
  }
  if (Number(session.attendanceCount || 0) > 0 || hasRecordedAttendance) {
    return 'Recorded attendance prevents session cancellation.';
  }
  const startsAtMs = session.startsAt?.toMillis?.() || 0;
  if (!startsAtMs || nowMs >= startsAtMs) {
    return 'Sessions cannot be cancelled after they start.';
  }
  return '';
}

function qrAccessAllowed(activityStatus, sessionStatus) {
  return ACTIVE_ACTIVITY_STATUSES.has(clean(activityStatus, 30))
    && clean(sessionStatus, 30) === 'in_progress';
}

function requestDecisionHistory(data = {}) {
  const history = Array.isArray(data.decisionHistory) ? data.decisionHistory.slice(-19) : [];
  const status = clean(data.status, 30);
  if (!status) return history;
  history.push({
    status,
    requestedSessionId: clean(data.requestedSessionId || data.preferredSessionIds?.[0], 200),
    reason: clean(data.reason, 500),
    requestedAt: data.requestedAt || null,
    decidedAt: data.decidedAt || null,
    decidedBy: clean(data.decidedBy, 80),
    approvedSessionId: clean(data.approvedSessionId, 200),
  });
  return history.slice(-20);
}

function buildAudienceKeysForEmployee(employee = {}, options = {}) {
  const role = normalizeRoleValue(employee.role);
  const identity = personIdentity(employee);
  const keys = ['all'];
  if (role === 'orientee') keys.push('status:orientee');
  else keys.push(`role:${['owner', 'operation', 'line_manager', 'supervisor', 'employee'].includes(role) ? role : 'employee'}`);
  keys.push(...personAudienceKeys(identity));
  if (options.includeLegacy === true && identity.employeeIdLegacyNormalized) {
    keys.push(`employee:${identity.employeeIdLegacyNormalized}`);
  }
  return Array.from(new Set(keys));
}

function audienceMatches(audienceKeys, employee) {
  const allowed = new Set(Array.isArray(audienceKeys) ? audienceKeys.map((item) => clean(item, 120)) : []);
  return buildAudienceKeysForEmployee(employee).some((key) => allowed.has(key));
}

function normalizePeople(values) {
  const seen = new Set();
  return (Array.isArray(values) ? values : []).map((value) => {
    const hasStableInput = Boolean(
      clean(value?.employeeAuthUid || value?.authUid, 200)
        || clean(value?.employeeDocumentId, 200)
        || exactEmployeeId(value?.employeeIdExact || value?.employeeIdRaw),
    );
    return personIdentity(value, { forWrite: hasStableInput });
  }).filter((person) => {
    const key = personStableKey(person)
      || (person.employeeIdLegacyNormalized
        ? `legacy:${person.employeeIdLegacyNormalized}`
        : '');
    if (!key || !person.fullName || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function normalizeAudienceKeys(values, specificEmployees) {
  const source = Array.isArray(values) ? values.map((value) => clean(value, 120)).filter(Boolean) : [];
  if (source.includes('all')) return ['all'];
  return Array.from(new Set([
    ...source.filter((value) => value !== 'specific' && !value.startsWith('employee:')),
    ...(source.includes('specific')
      ? normalizePeople(specificEmployees).flatMap(personAudienceKeys)
      : []),
  ])).slice(0, 100);
}

function normalizeExternalSpeakers(values) {
  const seen = new Set();
  return (Array.isArray(values) ? values : []).map((value) => ({
    name: clean(value?.name, 160).replace(/\s+/g, ' '),
    title: clean(value?.title, 120).replace(/\s+/g, ' '),
    organization: clean(value?.organization, 160).replace(/\s+/g, ' '),
  })).filter((speaker) => {
    const key = `${speaker.name.toLowerCase()}|${speaker.organization.toLowerCase()}`;
    if (!speaker.name || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function publishedImmutableFieldsChanged(existing, draft) {
  return PUBLISHED_IMMUTABLE_FIELDS.some(
    (field) => JSON.stringify(existing?.[field] ?? null) !== JSON.stringify(draft?.[field] ?? null),
  );
}

function publishedFieldsChanged(existing, changes, fields) {
  return fields.some(
    (field) => JSON.stringify(existing?.[field] ?? null) !== JSON.stringify(changes?.[field] ?? null),
  );
}

function publishedAudienceChangeNarrows(existingKeys, nextKeys) {
  const current = new Set(Array.isArray(existingKeys) ? existingKeys : []);
  const next = new Set(Array.isArray(nextKeys) ? nextKeys : []);
  if (next.has('all')) return false;
  if (current.has('all')) return !next.has('all');
  return Array.from(current).some((key) => !next.has(key));
}

function timestampIso(value) {
  if (!value) return null;
  if (typeof value.toDate === 'function') {
    const date = value.toDate();
    return Number.isFinite(date?.getTime?.()) ? date.toISOString() : null;
  }
  if (typeof value.toMillis === 'function') {
    const milliseconds = Number(value.toMillis());
    return Number.isFinite(milliseconds) ? new Date(milliseconds).toISOString() : null;
  }
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value.toISOString() : null;
  }
  const seconds = Number(value?._seconds ?? value?.seconds);
  if (Number.isFinite(seconds)) return new Date(seconds * 1000).toISOString();
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

function normalizePublishedActivityChanges(values = {}, existing = {}) {
  const raw = values && typeof values === 'object' && !Array.isArray(values) ? values : {};
  const unexpectedFields = Object.keys(raw).filter((field) => !PUBLISHED_EDITABLE_FIELDS.has(field));
  if (unexpectedFields.length) {
    return { error: 'Published session settings cannot be changed.', changes: null };
  }
  const speakerType = clean(existing.speakerType || (existing.externalSpeakers?.length ? 'external' : 'internal'), 20);
  const normalized = normalizeDraft({
    ...existing,
    ...raw,
    speakerType,
  });
  const validation = validateDraft(normalized);
  if (validation.length) return { error: validation[0], changes: null };
  const { speakerType: ignoredSpeakerType, ...changes } = normalized;
  void ignoredSpeakerType;
  return { error: '', changes };
}

function activityResponse(id, data = {}, options = {}) {
  const management = options.management === true;
  const speakerType = clean(data.speakerType || (data.externalSpeakers?.length ? 'external' : 'internal'), 20);
  const speakers = normalizePeople(data.speakers).map((person) => management
    ? person
    : { fullName: person.fullName });
  const response = {
    id,
    title: clean(data.title, 120),
    description: clean(data.description, 1200),
    classification: clean(data.classification || 'General Education', 120),
    activityType: clean(data.activityType, 20),
    deliveryMode: clean(data.deliveryMode, 20),
    speakerType,
    speakers,
    externalSpeakers: normalizeExternalSpeakers(data.externalSpeakers),
    organizer: management ? personIdentity(data.organizer || {}, { forWrite: false }) : {
      fullName: clean(data.organizer?.fullName, 160),
    },
    startDateKey: clean(data.startDateKey, 10),
    endDateKey: clean(data.endDateKey, 10),
    location: clean(data.location, 300),
    meetingLink: clean(data.meetingLink, 600),
    instructionKeys: Array.isArray(data.instructionKeys)
      ? data.instructionKeys.map((value) => clean(value, 80)).filter(Boolean)
      : [],
    instructionNotes: clean(data.instructionNotes, 1200),
    bookingDeadline: clean(data.bookingDeadline, 50),
    status: clean(data.status, 30),
    sessionCount: Math.max(Number(data.sessionCount || 0), 0),
    createdAt: timestampIso(data.createdAt),
    updatedAt: timestampIso(data.updatedAt),
    publishedAt: timestampIso(data.publishedAt),
    completedAt: timestampIso(data.completedAt),
    completionOperationId: clean(data.completionOperationId, 200),
    completionStartedAt: timestampIso(data.completionStartedAt),
    completionStartedBy: clean(data.completionStartedBy, 200),
    completionFinishedAt: timestampIso(data.completionFinishedAt),
    completionErrorCode: clean(data.completionErrorCode, 80),
    completionStatus: clean(data.completionStatus, 40),
    completionProcessedBookingCount: Math.max(
      Number(data.completionProcessedBookingCount || 0),
      0,
    ),
    completionLastBookingId: clean(data.completionLastBookingId, 200),
    readyToComplete: data.readyToComplete === true,
    reportStatus: clean(data.reportStatus || 'none', 30),
    finalReportId: clean(data.finalReportId, 200),
    audienceSnapshotVersion: Number(data.audienceSnapshotVersion || 0),
    audienceSnapshotCreatedAt: timestampIso(data.audienceSnapshotCreatedAt),
    assignment: clean(options.assignment, 30),
  };
  if (management) {
    Object.assign(response, {
      dateMode: clean(data.dateMode, 30),
      weekdays: Array.isArray(data.weekdays) ? data.weekdays.map(Number) : [],
      specificDateKeys: Array.isArray(data.specificDateKeys)
        ? data.specificDateKeys.map((value) => clean(value, 10)).filter(Boolean)
        : [],
      timeSlots: Array.isArray(data.timeSlots)
        ? data.timeSlots.map((slot) => ({
          key: clean(slot?.key, 80),
          startTime: clean(slot?.startTime, 5),
          endTime: clean(slot?.endTime, 5),
        }))
        : [],
      excludedSessionKeys: Array.isArray(data.excludedSessionKeys)
        ? data.excludedSessionKeys.map((value) => clean(value, 80)).filter(Boolean)
        : [],
      capacity: Number(data.capacity || 0),
      audienceKeys: Array.isArray(data.audienceKeys)
        ? data.audienceKeys.map((value) => clean(value, 120)).filter(Boolean)
        : [],
      specificEmployees: normalizePeople(data.specificEmployees),
      speakerEmployeeIdsNormalized: Array.isArray(data.speakerEmployeeIdsNormalized)
        ? data.speakerEmployeeIdsNormalized.map(exactEmployeeId).filter(Boolean)
        : [],
      speakerEmployeeDocumentIds: Array.isArray(data.speakerEmployeeDocumentIds)
        ? data.speakerEmployeeDocumentIds.map((value) => clean(value, 200)).filter(Boolean)
        : [],
      organizerEmployeeDocumentId: clean(data.organizerEmployeeDocumentId, 200),
      organizerEmployeeIdExact: exactEmployeeId(data.organizerEmployeeIdExact || data.organizer?.employeeId),
      mandatoryNotificationSentAt: timestampIso(data.mandatoryNotificationSentAt),
    });
  }
  return response;
}

function sessionResponse(id, data = {}) {
  return {
    id,
    activityId: clean(data.activityId, 200),
    activityTitle: clean(data.activityTitle, 120),
    activityType: clean(data.activityType, 20),
    classification: clean(data.classification || 'General Education', 120),
    activityStartDateKey: clean(data.activityStartDateKey, 10),
    activityEndDateKey: clean(data.activityEndDateKey, 10),
    speakerNames: Array.isArray(data.speakerNames)
      ? data.speakerNames.map((value) => clean(value, 160)).filter(Boolean)
      : [],
    sessionDateKey: clean(data.sessionDateKey, 10),
    startsAt: timestampIso(data.startsAt),
    endsAt: timestampIso(data.endsAt),
    deliveryMode: clean(data.deliveryMode, 20),
    location: clean(data.location, 300),
    meetingLink: clean(data.meetingLink, 600),
    capacity: Math.max(Number(data.capacity || 0), 0),
    bookedCount: Math.max(Number(data.bookedCount || 0), 0),
    hasRegularSeat: data.hasRegularSeat === true,
    extraAttendeeCount: Math.max(Number(data.extraAttendeeCount || 0), 0),
    attendanceCount: Math.max(Number(data.attendanceCount || 0), 0),
    status: clean(data.status, 30),
    activityStatus: clean(data.activityStatus, 30),
    attendanceOpen: data.attendanceOpen === true,
    attendanceOpenedAt: timestampIso(data.attendanceOpenedAt),
    attendanceOpenedBy: clean(data.attendanceOpenedBy, 80),
    attendanceClosedAt: timestampIso(data.attendanceClosedAt),
    actualStartedAt: timestampIso(data.actualStartedAt),
    actualStartedBy: clean(data.actualStartedBy, 200),
    actualEndedAt: timestampIso(data.actualEndedAt),
    actualEndedBy: clean(data.actualEndedBy, 200),
    attendedCount: Math.max(Number(data.attendedCount ?? data.attendanceCount ?? 0), 0),
    attendedHalfCount: Math.max(Number(data.attendedHalfCount || 0), 0),
    noShowCount: Math.max(Number(data.noShowCount || 0), 0),
    endingStartedAt: timestampIso(data.endingStartedAt),
    endingStartedBy: clean(data.endingStartedBy, 200),
    endingCompletedAt: timestampIso(data.endingCompletedAt),
    endOperationId: clean(data.endOperationId, 200),
    endingTargetStatus: clean(data.endingTargetStatus, 40),
    endingProcessedCount: Math.max(Number(data.endingProcessedCount || 0), 0),
    endingLastBookingId: clean(data.endingLastBookingId, 200),
    endingStatus: clean(data.endingStatus, 30),
    endingErrorCode: clean(data.endingErrorCode, 80),
    bookingDeadlineAt: timestampIso(data.bookingDeadlineAt),
    createdAt: timestampIso(data.createdAt),
    updatedAt: timestampIso(data.updatedAt),
  };
}

function bookingResponse(id, data = {}, options = {}) {
  const includeEmployee = options.includeEmployee === true;
  const response = {
    id,
    activityId: clean(data.activityId, 200),
    sessionId: clean(data.sessionId, 200),
    activityTitle: clean(data.activityTitle, 120),
    activityType: clean(data.activityType, 20),
    sessionDateKey: clean(data.sessionDateKey, 10),
    startsAt: timestampIso(data.startsAt),
    endsAt: timestampIso(data.endsAt),
    status: clean(data.status, 30),
    activityStatus: clean(data.activityStatus, 30),
    sessionStatus: clean(data.sessionStatus, 30),
    attendanceStatus: normalizeAttendanceStatus(data.attendanceStatus),
    bookingType: clean(data.bookingType, 20),
    bookedAt: timestampIso(data.bookedAt),
    cancelledAt: timestampIso(data.cancelledAt),
    cancellationReason: clean(data.cancellationReason, 120),
    checkedInAt: timestampIso(data.checkedInAt),
    attendanceRecordedAt: timestampIso(data.attendanceRecordedAt),
    attendanceMethod: clean(data.attendanceMethod, 40),
    attendanceRecordedBy: clean(data.attendanceRecordedBy, 200),
  };
  if (includeEmployee) {
    Object.assign(response, {
      employeeId: clean(data.employeeId, 80),
      employeeIdNormalized: exactEmployeeId(data.employeeIdExact || data.employeeId || data.employeeIdNormalized),
      employeeIdExact: exactEmployeeId(data.employeeIdExact || data.employeeId || data.employeeIdNormalized),
      employeeIdLegacyNormalized: legacyEmployeeId(data.employeeIdLegacyNormalized || data.employeeIdNormalized || data.employeeId),
      employeeDocumentId: clean(data.employeeDocumentId, 200),
      employeeName: clean(data.employeeName, 160),
    });
  }
  return response;
}

function attendanceRequestResponse(id, data = {}, options = {}) {
  const includeEmployee = options.includeEmployee === true;
  const response = {
    id,
    activityId: clean(data.activityId, 200),
    status: clean(data.status, 30),
    requestedSessionId: clean(data.requestedSessionId || data.preferredSessionIds?.[0], 200),
    reason: clean(data.reason, 500),
    preferredSessionIds: Array.isArray(data.preferredSessionIds)
      ? data.preferredSessionIds.map((value) => clean(value, 200)).filter(Boolean)
      : [],
    approvedSessionId: clean(data.approvedSessionId, 200),
    requestedAt: timestampIso(data.requestedAt),
    decidedAt: timestampIso(data.decidedAt),
    decidedBy: clean(data.decidedBy, 80),
    decisionHistory: (Array.isArray(data.decisionHistory) ? data.decisionHistory : []).slice(-20).map((entry) => ({
      status: clean(entry?.status, 30),
      requestedSessionId: clean(entry?.requestedSessionId, 200),
      reason: clean(entry?.reason, 500),
      requestedAt: timestampIso(entry?.requestedAt),
      decidedAt: timestampIso(entry?.decidedAt),
      approvedSessionId: clean(entry?.approvedSessionId, 200),
    })),
  };
  if (includeEmployee) {
    Object.assign(response, {
      employeeId: clean(data.employeeId, 80),
      employeeIdNormalized: exactEmployeeId(data.employeeIdExact || data.employeeId || data.employeeIdNormalized),
      employeeIdExact: exactEmployeeId(data.employeeIdExact || data.employeeId || data.employeeIdNormalized),
      employeeIdLegacyNormalized: legacyEmployeeId(data.employeeIdLegacyNormalized || data.employeeIdNormalized || data.employeeId),
      employeeDocumentId: clean(data.employeeDocumentId, 200),
      employeeName: clean(data.employeeName, 160),
    });
  }
  return response;
}

function generateSessions(draft) {
  const dates = new Set();
  if (draft.dateMode === 'specific_dates') {
    (draft.specificDateKeys || []).forEach((dateKey) => {
      if (isIsoDateKey(dateKey) && dateKey >= draft.startDateKey && dateKey <= draft.endDateKey) dates.add(dateKey);
    });
  } else {
    const weekdays = new Set((draft.weekdays || []).map(Number));
    for (
      let cursor = Date.parse(`${draft.startDateKey}T00:00:00Z`);
      cursor <= Date.parse(`${draft.endDateKey}T00:00:00Z`);
      cursor += 24 * 60 * 60 * 1000
    ) {
      const value = new Date(cursor);
      if (weekdays.has(value.getUTCDay())) dates.add(value.toISOString().slice(0, 10));
    }
  }
  const excluded = new Set(Array.isArray(draft.excludedSessionKeys) ? draft.excludedSessionKeys.map((value) => clean(value, 80)) : []);
  const result = new Map();
  Array.from(dates).sort().forEach((sessionDateKey) => {
    draft.timeSlots.forEach((slot) => {
      const startTime = clean(slot.startTime, 5);
      const endTime = clean(slot.endTime, 5);
      if (!isTimeKey(startTime) || !isTimeKey(endTime)) return;
      const key = `${sessionDateKey}_${startTime.replace(':', '')}_${endTime.replace(':', '')}`;
      if (excluded.has(key)) return;
      result.set(key, {
        key,
        sessionDateKey,
        startTime,
        endTime,
        startsAtMs: dateTimeMs(sessionDateKey, startTime),
        endsAtMs: dateTimeMs(sessionDateKey, endTime),
      });
    });
  });
  return Array.from(result.values()).sort((a, b) => a.startsAtMs - b.startsAtMs);
}

function normalizeDraft(raw = {}) {
  const speakers = normalizePeople(raw.speakers);
  const externalSpeakers = normalizeExternalSpeakers(raw.externalSpeakers);
  const organizer = personIdentity(raw.organizer || {});
  const specificEmployees = normalizePeople(raw.specificEmployees);
  const timeSlots = (Array.isArray(raw.timeSlots) ? raw.timeSlots : []).map((slot) => ({
    key: clean(slot?.key, 80),
    startTime: clean(slot?.startTime, 5),
    endTime: clean(slot?.endTime, 5),
  }));
  return {
    title: clean(raw.title, 120).replace(/\s+/g, ' '),
    description: clean(raw.description, 1200),
    classification: clean(raw.classification || 'General Education', 120),
    activityType: clean(raw.activityType, 20).toLowerCase(),
    deliveryMode: clean(raw.deliveryMode, 20).toLowerCase(),
    speakerType: clean(raw.speakerType || (externalSpeakers.length ? 'external' : 'internal'), 20).toLowerCase(),
    speakers,
    externalSpeakers,
    organizer,
    speakerEmployeeIdsNormalized: speakers.map((person) => person.employeeIdNormalized),
    speakerEmployeeIdsExact: speakers.map((person) => person.employeeIdExact),
    speakerAuthUids: speakers.map((person) => person.authUid).filter(Boolean),
    speakerEmployeeDocumentIds: speakers.map((person) => person.employeeDocumentId).filter(Boolean),
    speakerAssignmentKeys: speakers.flatMap(personAudienceKeys),
    organizerEmployeeDocumentId: organizer.employeeDocumentId,
    organizerAuthUid: organizer.authUid,
    organizerEmployeeIdExact: organizer.employeeIdExact,
    organizerAssignmentKey: personStableKey(organizer),
    startDateKey: clean(raw.startDateKey, 10),
    endDateKey: clean(raw.endDateKey, 10),
    dateMode: clean(raw.dateMode, 30),
    weekdays: Array.from(new Set((Array.isArray(raw.weekdays) ? raw.weekdays : []).map(Number).filter((value) => Number.isInteger(value) && value >= 0 && value <= 6))),
    specificDateKeys: Array.from(new Set((Array.isArray(raw.specificDateKeys) ? raw.specificDateKeys : []).map((value) => clean(value, 10)).filter(isIsoDateKey))).sort(),
    timeSlots,
    excludedSessionKeys: Array.from(new Set((Array.isArray(raw.excludedSessionKeys) ? raw.excludedSessionKeys : []).map((value) => clean(value, 80)).filter(Boolean))),
    capacity: Number(raw.capacity),
    audienceKeys: normalizeAudienceKeys(raw.audienceKeys, specificEmployees),
    specificEmployees,
    location: clean(raw.location, 300),
    meetingLink: clean(raw.meetingLink, 600),
    instructionKeys: Array.from(new Set((Array.isArray(raw.instructionKeys) ? raw.instructionKeys : []).map((value) => clean(value, 80)).filter(Boolean))).slice(0, 20),
    instructionNotes: clean(raw.instructionNotes, 1200),
    bookingDeadline: clean(raw.bookingDeadline, 50),
  };
}

function validateDraft(draft) {
  const errors = [];
  if (!draft.title) errors.push('Activity Title is required.');
  if (!ACTIVITY_TYPES.has(draft.activityType)) errors.push('Select an Activity Type.');
  if (!DELIVERY_MODES.has(draft.deliveryMode)) errors.push('Select Session Delivery.');
  if (!['internal', 'external'].includes(draft.speakerType)) errors.push('Select a Speaker Type.');
  if (draft.speakerType === 'internal' && !draft.speakers.length) errors.push('Select at least one Internal Speaker.');
  if (draft.speakerType === 'external' && !draft.externalSpeakers.length) errors.push('Add at least one External Speaker.');
  if (!draft.organizer.employeeDocumentId && !draft.organizer.employeeIdExact) errors.push('Select an Organizer.');
  if (!isIsoDateKey(draft.startDateKey) || !isIsoDateKey(draft.endDateKey) || draft.endDateKey < draft.startDateKey) errors.push('Select a valid date range.');
  if (draft.dateMode === 'weekdays' && !draft.weekdays.length) errors.push('Select at least one weekday.');
  if (draft.dateMode === 'specific_dates' && !draft.specificDateKeys.length) errors.push('Select at least one session date.');
  if (!['weekdays', 'specific_dates'].includes(draft.dateMode)) errors.push('Select Session Date Generation.');
  if (!draft.timeSlots.length) errors.push('Select at least one session time.');
  const timeKeys = new Set();
  const sorted = [...draft.timeSlots].sort((a, b) => a.startTime.localeCompare(b.startTime));
  sorted.forEach((slot, index) => {
    if (!isTimeKey(slot.startTime) || !isTimeKey(slot.endTime) || slot.endTime <= slot.startTime) errors.push('Enter a valid session time.');
    const key = `${slot.startTime}-${slot.endTime}`;
    if (timeKeys.has(key)) errors.push('Remove duplicate session times.');
    timeKeys.add(key);
    if (index && slot.startTime < sorted[index - 1].endTime) errors.push('Session times cannot overlap.');
  });
  if (!Number.isInteger(draft.capacity) || draft.capacity < 1 || draft.capacity > 10000) errors.push('Attendees per Session must be a positive whole number.');
  if (!draft.audienceKeys.length) errors.push('Select a Target Audience.');
  if (draft.deliveryMode !== 'online' && !draft.location) errors.push('Activity Location is required.');
  if (draft.deliveryMode !== 'physical') {
    try {
      const url = new URL(draft.meetingLink);
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error('invalid');
    } catch {
      errors.push('Enter a valid Online Meeting Link.');
    }
  }
  const sessions = generateSessions(draft);
  if (!sessions.length) errors.push('Add at least one session.');
  if (sessions.length > MAX_SESSIONS_PER_ACTIVITY) {
    errors.push(`Activities can contain up to ${MAX_SESSIONS_PER_ACTIVITY} sessions.`);
  }
  if (draft.bookingDeadline) {
    const deadline = Date.parse(draft.bookingDeadline);
    if (!Number.isFinite(deadline) || sessions.some((session) => deadline >= session.startsAtMs)) errors.push('Booking Deadline must be before every session.');
  }
  return Array.from(new Set(errors));
}

function createEducationalV2Callable(functions, handler) {
  return functions.https.onCall(async (request) => {
    const data = request?.data && typeof request.data === 'object' ? request.data : {};
    return handler(data, request || {});
  });
}

function createEducationalActorResolver({
  admin,
  db,
  evaluateEmployeeAccess,
  todayIsoRiyadh,
  HttpsError,
}) {
  return async function actorFor(context, payload = {}) {
    let uid = clean(context?.auth?.uid, 200);
    let tokenEmail = clean(context?.auth?.token?.email, 320).toLowerCase();
    const suppliedToken = clean(payload?.idToken || payload?.authToken, 10000);

    if (!uid && suppliedToken) {
      try {
        const decoded = await admin.auth().verifyIdToken(suppliedToken);
        uid = clean(decoded?.uid, 200);
        tokenEmail = clean(decoded?.email, 320).toLowerCase();
      } catch (error) {
        console.log('educational_actor_token_verification_failed', {
          code: clean(error?.code || error?.message, 200),
        });
      }
    }

    if (!uid) throw new HttpsError('unauthenticated', 'Session expired. Please sign in again.');

    let snap = await db.collection('employees').where('authUid', '==', uid).limit(2).get();
    if (snap.empty && tokenEmail) {
      snap = await db.collection('employees').where('email', '==', tokenEmail).limit(2).get();
    }
    if (snap.empty) throw new HttpsError('failed-precondition', 'Your employee profile could not be verified.');
    if (snap.size > 1) throw new HttpsError('failed-precondition', 'Employee account requires review.');
    const employeeDoc = snap.docs[0];
    const employee = employeeDoc.data() || {};
    const access = evaluateEmployeeAccess(employee, todayIsoRiyadh());
    if (!access.allowed) throw new HttpsError('permission-denied', 'Employee account is not active.');
    const employeeId = exactEmployeeId(
      employee.employeeIdExact
        || employee.employeeIdRaw
        || employee.employeeId
        || employeeDoc.id,
    );
    const employeeIdLegacyNormalized = legacyEmployeeId(
      employee.employeeIdNormalized || employee.employeeId || employeeId,
    );
    const employeeIdentity = personIdentity({
      ...employee,
      authUid: uid,
      employeeDocumentId: employeeDoc.id,
      employeeIdExact: employeeId,
      employeeIdLegacyNormalized,
    });
    return {
      uid,
      authUid: uid,
      employeeDocId: employeeDoc.id,
      employee: { ...employee, ...employeeIdentity },
      employeeId,
      employeeIdExact: employeeId,
      employeeIdNormalized: employeeId,
      employeeIdLegacyNormalized,
      identitySchemaVersion: IDENTITY_SCHEMA_VERSION,
      fullName: clean(employee.fullName || employee.employeeName, 160),
      role: normalizeRoleValue(employee.role),
    };
  };
}

function createEducationalActivitiesFunctions({
  functions,
  functionsV1,
  admin,
  db,
  evaluateEmployeeAccess,
  todayIsoRiyadh,
}) {
  const HttpsError = functions.https.HttpsError;
  const onEducationalCall = (handler) => createEducationalV2Callable(functions, handler);
  const actorFor = createEducationalActorResolver({
    admin,
    db,
    evaluateEmployeeAccess,
    todayIsoRiyadh,
    HttpsError,
  });
  const legacyIdentityCache = new Map();

  async function markOperationFailureIfCurrent({
    ref,
    expectedStatus,
    operationField,
    operationId,
    failurePatch,
  }) {
    return db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      if (!snapshot.exists) return false;
      const current = snapshot.data() || {};
      if (clean(current.status, 40) !== expectedStatus
        || clean(current[operationField], 200) !== clean(operationId, 200)) {
        return false;
      }
      transaction.set(ref, {
        ...failurePatch,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      return true;
    });
  }

  function completionOperationRef(activityRef, operationId) {
    return activityRef.collection('completionOperations').doc(clean(operationId, 200));
  }

  function assertCompletionOperationCurrent(activityData, operationId) {
    if (activityData.status !== 'completing'
      || clean(activityData.completionOperationId, 200) !== clean(operationId, 200)) {
      throw new HttpsError('failed-precondition', 'Activity completion must be resumed.');
    }
  }

  function assertManager(actor) {
    if (!MANAGER_ROLES.has(actor.role)) throw new HttpsError('permission-denied', 'Access restricted.');
  }

  function assertDraftCreator(actor) {
    if (!canCreateDraft(actor.role)) {
      throw new HttpsError('permission-denied', 'Only Line Managers and Owners can create or publish Drafts.');
    }
  }

  function canManageActivity(actor, activity, legacyUnique = false) {
    if (['owner', 'operation'].includes(actor.role)) return true;
    if (actor.role !== 'line_manager') return false;
    if (clean(activity.createdByAuthUid || activity.createdByUid, 200)) {
      return clean(activity.createdByAuthUid || activity.createdByUid, 200) === actor.uid;
    }
    if (clean(activity.createdByEmployeeDocumentId, 200)) {
      return clean(activity.createdByEmployeeDocumentId, 200) === actor.employeeDocId;
    }
    if (exactEmployeeId(activity.createdByEmployeeIdExact || activity.createdByEmployeeIdRaw)) {
      return exactEmployeeId(activity.createdByEmployeeIdExact || activity.createdByEmployeeIdRaw)
        === actor.employeeIdExact;
    }
    return legacyUnique
      && normalizeEmployeeId(
        activity.createdByEmployeeIdNormalized || activity.createdByEmployeeId,
      ) === actor.employeeIdLegacyNormalized;
  }

  function isAssignedSpeaker(actor, activity, legacyUnique = false) {
    const speakers = normalizePeople(activity.speakers);
    if (speakers.some((person) => personMatches(person, actor))
      || (activity.speakerAuthUids || []).map((value) => clean(value, 200)).includes(actor.uid)
      || (activity.speakerEmployeeDocumentIds || []).map((value) => clean(value, 200)).includes(actor.employeeDocId)
      || (activity.speakerEmployeeIdsExact || []).map(exactEmployeeId).includes(actor.employeeIdExact)) {
      return true;
    }
    if (!legacyUnique) return false;
    return speakers.some((person) => (
      Number(person.identitySchemaVersion || 1) < IDENTITY_SCHEMA_VERSION
      && personMatches(person, actor, { allowLegacy: true, legacyUnique: true })
    )) || (activity.speakerEmployeeIdsNormalized || [])
      .map(normalizeEmployeeId)
      .includes(actor.employeeIdLegacyNormalized);
  }

  function isAssignedOrganizer(actor, activity, legacyUnique = false) {
    if (personMatches(activity.organizer || {}, actor)
      || clean(activity.organizerAuthUid, 200) === actor.uid
      || clean(activity.organizerEmployeeDocumentId, 200) === actor.employeeDocId) {
      return true;
    }
    if (!legacyUnique || Number(activity.organizer?.identitySchemaVersion || 1) >= IDENTITY_SCHEMA_VERSION) {
      return false;
    }
    return personMatches(
      activity.organizer || {
        employeeIdNormalized: activity.organizerEmployeeIdNormalized,
      },
      actor,
      { allowLegacy: true, legacyUnique: true },
    );
  }

  function assertOperationalAccess(actor, activity, legacyUnique = false) {
    if (!canManageActivity(actor, activity, legacyUnique)
      && !isAssignedSpeaker(actor, activity, legacyUnique)
      && !isAssignedOrganizer(actor, activity, legacyUnique)) {
      throw new HttpsError('permission-denied', 'Operational access is limited to assigned activities.');
    }
  }

  async function getActivity(activityId) {
    const id = clean(activityId, 200);
    if (!id) throw new HttpsError('invalid-argument', 'Activity unavailable.');
    const ref = db.collection(COLLECTIONS.activities).doc(id);
    const snap = await ref.get();
    if (!snap.exists) throw new HttpsError('not-found', 'Activity unavailable.');
    return { ref, id, data: snap.data() || {} };
  }

  async function getSession(sessionId) {
    const id = clean(sessionId, 200);
    if (!id) throw new HttpsError('invalid-argument', 'Session unavailable.');
    const ref = db.collection(COLLECTIONS.sessions).doc(id);
    const snap = await ref.get();
    if (!snap.exists) throw new HttpsError('not-found', 'Session unavailable.');
    return { ref, id, data: snap.data() || {} };
  }

  async function assertSessionActivity(session, activityId) {
    if (clean(session.data.activityId, 200) !== clean(activityId, 200)) {
      throw new HttpsError('failed-precondition', 'Session does not belong to this activity.');
    }
  }

  function actorScopedRefs(collectionName, activityId, actor) {
    return actorScopedDocumentIds(activityId, actor)
      .map((id) => db.collection(collectionName).doc(id));
  }

  function identityScopedRefs(collectionName, activityId, identityValue) {
    const identity = personIdentity(identityValue, { forWrite: false });
    const ids = Array.from(new Set([
      identity.authUid ? deterministicId(activityId, `employeeAuth:${identity.authUid}`) : '',
      identity.employeeDocumentId
        ? deterministicId(activityId, `employeeDoc:${identity.employeeDocumentId}`)
        : '',
      identity.employeeIdExact
        ? deterministicId(activityId, `employeeExact:${identity.employeeIdExact}`)
        : '',
      identity.employeeIdExact ? deterministicId(activityId, identity.employeeIdExact) : '',
      identity.employeeIdLegacyNormalized
        ? deterministicId(activityId, identity.employeeIdLegacyNormalized)
        : '',
    ].filter(Boolean)));
    return ids.map((id) => db.collection(collectionName).doc(id));
  }

  function scopedSnapshotForIdentity(snapshots, identityValue, legacyOwner) {
    const identity = personIdentity(identityValue, { forWrite: false });
    for (const snapshot of snapshots) {
      if (!snapshot.exists) continue;
      const value = snapshot.data() || {};
      if (personMatches(value, identity)) return snapshot;
      const schemaVersion = Number(value.identitySchemaVersion || value.employeeIdentitySchemaVersion || 1);
      if (schemaVersion < IDENTITY_SCHEMA_VERSION
        && legacyOwner
        && personMatches(value, legacyOwner, { allowLegacy: true, legacyUnique: true })
        && personMatches(identity, legacyOwner, { allowLegacy: true, legacyUnique: true })) {
        return snapshot;
      }
    }
    if (snapshots.some((snapshot) => snapshot.exists)) {
      throw new HttpsError('failed-precondition', 'Identity conflict detected.');
    }
    return null;
  }

  async function resolveLegacyIdentityOwner(legacyValue) {
    const key = legacyEmployeeId(legacyValue);
    if (!key) return false;
    const cached = legacyIdentityCache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.uniqueOwner || null;
    const snap = await db.collection('employees')
      .where('employeeIdNormalized', '==', key)
      .limit(3)
      .get();
    const active = snap.docs.filter((item) => (
      evaluateEmployeeAccess(item.data() || {}, todayIsoRiyadh()).allowed
    ));
    const exactIds = new Set(active.map((item) => exactEmployeeId(
      item.data()?.employeeIdExact
        || item.data()?.employeeIdRaw
        || item.data()?.employeeId
        || item.id,
    )).filter(Boolean));
    const uniqueOwner = active.length === 1 && exactIds.size === 1
      ? {
        employeeDocumentId: active[0].id,
        authUid: clean(active[0].data()?.authUid, 200),
        employeeIdExact: Array.from(exactIds)[0],
        employeeIdLegacyNormalized: key,
        identitySchemaVersion: IDENTITY_SCHEMA_VERSION,
      }
      : null;
    legacyIdentityCache.set(key, {
      expiresAt: Date.now() + LEGACY_IDENTITY_CACHE_MS,
      uniqueOwner,
    });
    return uniqueOwner;
  }

  async function legacyIdentityIsUnique(actor) {
    const owner = await resolveLegacyIdentityOwner(actor.employeeIdLegacyNormalized);
    return !!owner && owner.employeeDocumentId === actor.employeeDocId;
  }

  async function canManageActivitySafe(actor, activity) {
    if (canManageActivity(actor, activity, false)) return true;
    if (actor.role !== 'line_manager') return false;
    const legacyCreator = normalizeEmployeeId(
      activity.createdByEmployeeIdNormalized || activity.createdByEmployeeId,
    );
    if (!legacyCreator || legacyCreator !== actor.employeeIdLegacyNormalized) return false;
    return canManageActivity(actor, activity, await legacyIdentityIsUnique(actor));
  }

  async function operationalLegacyUnique(actor, activity) {
    if (canManageActivity(actor, activity, false)
      || isAssignedSpeaker(actor, activity, false)
      || isAssignedOrganizer(actor, activity, false)) {
      return false;
    }
    return legacyIdentityIsUnique(actor);
  }

  async function assertOperationalAccessSafe(actor, activity) {
    assertOperationalAccess(actor, activity, await operationalLegacyUnique(actor, activity));
  }

  function actorAudienceMatchesWithLegacy(audienceKeys, actor, legacyUnique) {
    if (audienceMatches(audienceKeys, actor.employee)) return true;
    if (!legacyUnique) return false;
    const legacyKey = `employee:${actor.employeeIdLegacyNormalized}`;
    return (Array.isArray(audienceKeys) ? audienceKeys : []).includes(legacyKey);
  }

  async function actorAudienceMatches(audienceKeys, actor) {
    return actorAudienceMatchesWithLegacy(
      audienceKeys,
      actor,
      await legacyIdentityIsUnique(actor),
    );
  }

  async function verifyActorDocumentOwnership(data, actor) {
    if (personMatches(data, actor)) return true;
    const schemaVersion = Number(data?.identitySchemaVersion || data?.employeeIdentitySchemaVersion || 1);
    if (schemaVersion >= IDENTITY_SCHEMA_VERSION) return false;
    const legacy = legacyEmployeeId(
      data?.employeeIdLegacyNormalized
        || data?.employeeIdNormalized
        || data?.employeeId,
    );
    if (!legacy || legacy !== actor.employeeIdLegacyNormalized) return false;
    const unique = await legacyIdentityIsUnique(actor);
    if (!unique) {
      throw new HttpsError('failed-precondition', 'Identity conflict detected.');
    }
    return personMatches(data, actor, { allowLegacy: true, legacyUnique: true });
  }

  function scopedSnapshotForActor(snapshots, actor, legacyUnique) {
    for (const snapshot of snapshots) {
      if (!snapshot.exists) continue;
      const value = snapshot.data() || {};
      if (personMatches(value, actor)) return snapshot;
      const schemaVersion = Number(value.identitySchemaVersion || value.employeeIdentitySchemaVersion || 1);
      if (schemaVersion < IDENTITY_SCHEMA_VERSION
        && legacyUnique
        && personMatches(value, actor, { allowLegacy: true, legacyUnique: true })) {
        return snapshot;
      }
    }
    if (snapshots.some((snapshot) => snapshot.exists)) {
      throw new HttpsError('permission-denied', 'This booking cannot be matched safely.');
    }
    return null;
  }

  async function resolveActorEducationalDocument({
    collectionName,
    activityId,
    actor,
    explicitDocumentId = '',
  }) {
    const refs = actorScopedRefs(collectionName, activityId, actor);
    const explicit = clean(explicitDocumentId, 200);
    const candidates = explicit
      ? [
        db.collection(collectionName).doc(explicit),
        ...refs.filter((ref) => ref.id !== explicit),
      ]
      : refs;
    for (const candidate of candidates) {
      const snapshot = await candidate.get();
      if (!snapshot.exists) continue;
      if (await verifyActorDocumentOwnership(snapshot.data() || {}, actor)) return snapshot;
      throw new HttpsError('permission-denied', 'This booking cannot be matched safely.');
    }
    return null;
  }

  async function loadActorEducationalDocuments({
    collectionName,
    actor,
    pageSize,
    orderField,
  }) {
    const capped = Math.min(Math.max(Number(pageSize || 100), 1), 100);
    const queries = [
      db.collection(collectionName)
        .where('employeeAuthUid', '==', actor.uid)
        .orderBy(orderField, 'desc')
        .limit(capped),
      db.collection(collectionName)
        .where('employeeIdExact', '==', actor.employeeIdExact)
        .orderBy(orderField, 'desc')
        .limit(capped),
    ];
    const legacyUnique = await legacyIdentityIsUnique(actor);
    if (legacyUnique) {
      queries.push(
        db.collection(collectionName)
          .where('employeeIdNormalized', '==', actor.employeeIdLegacyNormalized)
          .orderBy(orderField, 'desc')
          .limit(capped),
      );
    }
    const pages = await Promise.all(queries.map((query) => query.get()));
    const byId = new Map();
    for (const item of pages.flatMap((page) => page.docs)) {
      if (byId.has(item.id)) continue;
      if (await verifyActorDocumentOwnership(item.data() || {}, actor)) byId.set(item.id, item);
    }
    return Array.from(byId.values())
      .sort((left, right) => {
        const leftMs = left.data()?.[orderField]?.toMillis?.() || 0;
        const rightMs = right.data()?.[orderField]?.toMillis?.() || 0;
        return rightMs - leftMs || left.id.localeCompare(right.id);
      })
      .slice(0, capped);
  }

  async function enqueueBookingReminder({
    bookingId,
    activityId,
    sessionId,
    expectedSessionStartMs,
    reminderVersion,
  }) {
    const scheduleTimeMs = expectedSessionStartMs - 30 * 60 * 1000;
    if (scheduleTimeMs <= Date.now()) return { state: 'past' };
    if (scheduleTimeMs - Date.now() > MAX_TASK_SCHEDULE_MS) return { state: 'staged' };
    try {
      await getFunctions().taskQueue(TASK_QUEUE_NAME).enqueue(
        {
          bookingId,
          activityId,
          sessionId,
          expectedSessionStartMs,
          reminderVersion,
        },
        {
          scheduleTime: new Date(scheduleTimeMs),
          id: deterministicId(
            'educational_booking_reminder_task',
            bookingId,
            reminderVersion,
            expectedSessionStartMs,
          ),
        },
      );
    } catch (error) {
      const code = clean(error?.code || error?.message, 300).toLowerCase();
      if (!code.includes('task-already-exists') && !code.includes('already exists')) throw error;
    }
    return { state: 'enqueued' };
  }

  async function scheduleBookingReminder(reminder) {
    const bookingRef = db.collection(COLLECTIONS.bookings).doc(reminder.bookingId);
    const reminderAt = admin.firestore.Timestamp.fromMillis(
      reminder.expectedSessionStartMs - 30 * 60 * 1000,
    );
    let result;
    try {
      result = await enqueueBookingReminder(reminder);
    } catch (error) {
      console.error('educational_booking_reminder_enqueue_failed', {
        bookingId: reminder.bookingId,
        activityId: reminder.activityId,
        sessionId: reminder.sessionId,
        reminderVersion: reminder.reminderVersion,
        message: clean(error?.message, 300),
      });
      result = { state: 'staged' };
    }
    await db.runTransaction(async (transaction) => {
      const bookingSnap = await transaction.get(bookingRef);
      const booking = bookingSnap.exists ? bookingSnap.data() || {} : {};
      if (!bookingSnap.exists
        || !ACTIVE_BOOKING_STATUSES.has(booking.status)
        || Number(booking.reminderVersion || 0) !== reminder.reminderVersion
        || clean(booking.sessionId, 200) !== reminder.sessionId) {
        return;
      }
      transaction.set(bookingRef, {
        reminderAt,
        reminderExpectedSessionStartMs: reminder.expectedSessionStartMs,
        reminderState: result.state,
        reminderScheduledAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
    });
    return result;
  }

  async function ensureQrSecret(session, actor, regenerate = false) {
    const secretRef = db.collection(COLLECTIONS.secrets).doc(session.id);
    const secretSnap = await secretRef.get();
    const existing = secretSnap.exists ? secretSnap.data() || {} : {};
    if (!regenerate && existing.qrToken && Number(existing.qrTokenVersion) === Number(session.data.qrTokenVersion || 1)) {
      return { token: existing.qrToken, version: Number(existing.qrTokenVersion || 1) };
    }
    const version = regenerate ? Number(session.data.qrTokenVersion || 1) + 1 : Number(session.data.qrTokenVersion || 1);
    const token = randomToken();
    const batch = db.batch();
    batch.set(secretRef, {
      activityId: session.data.activityId,
      sessionId: session.id,
      qrToken: token,
      tokenHash: hash(token),
      qrTokenVersion: version,
      createdAt: existing.createdAt || admin.firestore.FieldValue.serverTimestamp(),
      createdBy: existing.createdBy || actor.employeeIdNormalized,
      regeneratedAt: regenerate ? admin.firestore.FieldValue.serverTimestamp() : null,
      regeneratedBy: regenerate ? actor.employeeIdNormalized : null,
    }, { merge: true });
    batch.set(session.ref, { qrTokenVersion: version, updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
    await batch.commit();
    return { token, version };
  }

  function qrPayload(sessionId, token, version) {
    return `DSA1.${sessionId}.${token}.${version}`;
  }

  function parseQrPayload(payload) {
    return parseEducationalQrPayload(payload);
  }

  async function writeNotification({
    ref,
    recipient,
    type,
    title,
    body,
    activityId,
    sessionId = '',
    bookingId = '',
  }) {
    const recipientIdentity = personIdentity(
      typeof recipient === 'string' ? { employeeIdExact: recipient } : recipient,
    );
    const recipientKey = personDedupeKey(recipientIdentity);
    if (!recipientKey) {
      throw new HttpsError('failed-precondition', 'Notification recipient could not be verified.');
    }
    const contractFields = buildCanonicalNotificationFields({
      type,
      recipientEmployeeId: recipientIdentity.employeeIdExact,
      recipientAuthUid: recipientIdentity.authUid,
      recipientEmployeeDocumentId: recipientIdentity.employeeDocumentId,
      recipientEmployeeIdExact: recipientIdentity.employeeIdExact,
      entityType: 'educational_activity',
      entityId: activityId,
      targetRoute: 'EducationalActivityDetails',
      data: {
        activityId,
        sessionId,
        bookingId,
        shouldPush: true,
      },
    });
    await ref.set({
      userId: recipientIdentity.employeeIdExact,
      employeeId: recipientIdentity.employeeIdExact,
      recipientEmployeeId: recipientIdentity.employeeIdExact,
      recipientAuthUid: recipientIdentity.authUid || null,
      recipientEmployeeDocumentId: recipientIdentity.employeeDocumentId || null,
      recipientEmployeeIdExact: recipientIdentity.employeeIdExact,
      recipientEmployeeIdLegacyNormalized: recipientIdentity.employeeIdLegacyNormalized || null,
      recipientIdentitySchemaVersion: IDENTITY_SCHEMA_VERSION,
      title,
      message: body,
      body,
      activityId,
      sessionId,
      bookingId,
      ...contractFields,
      read: false,
      isRead: false,
      hiddenFromAlerts: false,
      shouldPush: true,
      delivery: { inApp: true, push: true },
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: false });
  }

  function snapshotMatchReason(activityData, employee) {
    const employeeKeys = buildAudienceKeysForEmployee(employee);
    const allowed = new Set(activityData.audienceKeys || []);
    return employeeKeys.find((key) => allowed.has(key)) || '';
  }

  async function createAudienceSnapshot(activity, actor) {
    if (Number(activity.data.audienceSnapshotVersion || 0) >= AUDIENCE_SNAPSHOT_SCHEMA_VERSION) {
      return Number(activity.data.audienceSnapshotCount || 0);
    }
    const members = [];
    let cursor = null;
    do {
      let query = db.collection('employees')
        .orderBy(admin.firestore.FieldPath.documentId())
        .limit(300);
      if (cursor) query = query.startAfter(cursor);
      const page = await query.get();
      if (page.empty) break;
      page.docs.forEach((item) => {
        const employee = item.data() || {};
        const access = evaluateEmployeeAccess(employee, todayIsoRiyadh());
        const reason = snapshotMatchReason(activity.data, {
          ...employee,
          employeeDocumentId: item.id,
        });
        if (!access.allowed || !reason) return;
        const identity = personIdentity({
          ...employee,
          employeeDocumentId: item.id,
        });
        members.push({
          employeeDocumentId: identity.employeeDocumentId,
          employeeAuthUid: identity.authUid,
          employeeId: identity.employeeId,
          employeeIdExact: identity.employeeIdExact,
          employeeIdLegacyNormalized: identity.employeeIdLegacyNormalized,
          identitySchemaVersion: IDENTITY_SCHEMA_VERSION,
          fullName: identity.fullName,
          targetReason: reason,
        });
      });
      cursor = page.docs[page.docs.length - 1];
      if (page.size < 300) break;
    } while (members.length <= 10000);
    if (members.length > 10000) {
      throw new HttpsError('resource-exhausted', 'Target Audience is too large to publish safely.');
    }
    const chunkSize = 200;
    const chunkCount = Math.max(Math.ceil(members.length / chunkSize), 1);
    for (let offset = 0; offset < chunkCount; offset += 400) {
      const batch = db.batch();
      for (let index = offset; index < Math.min(offset + 400, chunkCount); index += 1) {
        batch.set(activity.ref.collection('audienceSnapshots').doc(`v1_${String(index).padStart(4, '0')}`), {
          activityId: activity.id,
          schemaVersion: AUDIENCE_SNAPSHOT_SCHEMA_VERSION,
          chunkIndex: index,
          memberCount: members.slice(index * chunkSize, (index + 1) * chunkSize).length,
          members: members.slice(index * chunkSize, (index + 1) * chunkSize),
          createdBy: personStableKey(actor),
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: false });
      }
      await batch.commit();
    }
    await activity.ref.set({
      audienceSnapshotVersion: AUDIENCE_SNAPSHOT_SCHEMA_VERSION,
      audienceSnapshotCount: members.length,
      audienceSnapshotChunkCount: chunkCount,
      audienceSnapshotCreatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });
    return members.length;
  }

  async function notificationRecipients(activityData, sessionId = '') {
    const recipients = new Map();
    const addRecipient = (value) => {
      const identity = personIdentity(value);
      const key = personDedupeKey(identity);
      if (key) recipients.set(key, identity);
    };
    let cursor = null;
    let scanned = 0;
    do {
      let query = db.collection(COLLECTIONS.bookings)
        .where(sessionId ? 'sessionId' : 'activityId', '==', sessionId || clean(activityData.id, 200))
        .orderBy(admin.firestore.FieldPath.documentId(), 'asc')
        .limit(300);
      if (cursor) query = query.startAfter(cursor);
      const bookings = await query.get();
      bookings.docs.forEach((item) => {
        const value = item.data() || {};
        if (!ACTIVE_BOOKING_STATUSES.has(value.status)) return;
        addRecipient(value);
      });
      scanned += bookings.size;
      cursor = bookings.docs[bookings.docs.length - 1] || null;
      if (bookings.size < 300) break;
    } while (cursor && scanned < 10000);
    if (scanned >= 10000) {
      throw new HttpsError('resource-exhausted', 'Notification audience is too large to process safely.');
    }
    normalizePeople(activityData.speakers).forEach(addRecipient);
    addRecipient(activityData.organizer || {});
    return Array.from(recipients.values());
  }

  async function writeOperationalNotifications({
    eventType,
    activity,
    session = null,
    body,
    version,
  }) {
    const activityData = { ...activity.data, id: activity.id };
    const recipients = await notificationRecipients(activityData, session?.id || '');
    await Promise.all(recipients.map((recipient) => {
      const recipientKey = personDedupeKey(recipient);
      const ref = db.collection(COLLECTIONS.notifications).doc(deterministicId(
        eventType,
        activity.id,
        session?.id || '',
        recipientKey,
        version,
      ));
      return writeNotification({
        ref,
        recipient,
        type: eventType,
        title: clean(activity.data.title, 120),
        body,
        activityId: activity.id,
        sessionId: session?.id || '',
      }).catch((error) => {
        if (clean(error?.code, 100).includes('already-exists')) return;
        throw error;
      });
    }));
    return recipients.length;
  }

  const saveEducationalActivityDraft = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data);
    assertDraftCreator(actor);
    const draft = normalizeDraft(data?.draft || {});
    if (!draft.organizer.employeeDocumentId && !draft.organizer.employeeIdExact) {
      draft.organizer = personIdentity(actor);
      draft.organizerEmployeeDocumentId = actor.employeeDocId;
      draft.organizerEmployeeIdExact = actor.employeeIdExact;
      draft.organizerAssignmentKey = personStableKey(actor);
    }
    const validation = validateDraft(draft);
    if (validation.length) throw new HttpsError('invalid-argument', validation[0]);
    const generated = generateSessions(draft);
    const requestedId = clean(data?.activityId, 200);
    const activityRef = requestedId
      ? db.collection(COLLECTIONS.activities).doc(requestedId)
      : db.collection(COLLECTIONS.activities).doc();
    const existingSnap = await activityRef.get();
    const existing = existingSnap.exists ? existingSnap.data() || {} : null;
    if (existing) {
      if (!await canManageActivitySafe(actor, existing)) {
        throw new HttpsError('permission-denied', 'Access restricted.');
      }
      if (existing.status !== 'draft') {
        throw new HttpsError('failed-precondition', 'Use Edit Published Activity.');
      }
    }

    const sessionsSnap = await db.collection(COLLECTIONS.sessions)
      .where('activityId', '==', activityRef.id)
      .limit(MAX_SESSIONS_PER_ACTIVITY + 1)
      .get();
    if (sessionsSnap.size > MAX_SESSIONS_PER_ACTIVITY) {
      throw new HttpsError('resource-exhausted', `Activities can contain up to ${MAX_SESSIONS_PER_ACTIVITY} sessions.`);
    }
    const bookingDeadlineAt = draft.bookingDeadline
      ? admin.firestore.Timestamp.fromDate(new Date(draft.bookingDeadline))
      : null;
    const batch = db.batch();
    batch.set(activityRef, {
      ...draft,
      identitySchemaVersion: IDENTITY_SCHEMA_VERSION,
      status: existing?.status || 'draft',
      sessionCount: generated.length,
      createdByEmployeeId: existing?.createdByEmployeeId || actor.employeeId,
      createdByEmployeeIdExact: existing?.createdByEmployeeIdExact || actor.employeeIdExact,
      createdByEmployeeIdNormalized: existing?.createdByEmployeeIdNormalized || actor.employeeIdLegacyNormalized,
      createdByEmployeeDocumentId: existing?.createdByEmployeeDocumentId || actor.employeeDocId,
      createdByAuthUid: existing?.createdByAuthUid || existing?.createdByUid || actor.uid,
      createdByUid: existing?.createdByUid || actor.uid,
      createdAt: existing?.createdAt || admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });

    if (!existing || existing.status === 'draft') {
      const wantedIds = new Set();
      generated.forEach((generatedSession) => {
        const sessionId = deterministicId(activityRef.id, generatedSession.key);
        wantedIds.add(sessionId);
        const ref = db.collection(COLLECTIONS.sessions).doc(sessionId);
        const old = sessionsSnap.docs.find((item) => item.id === sessionId)?.data() || {};
        batch.set(ref, {
          activityId: activityRef.id,
          identitySchemaVersion: IDENTITY_SCHEMA_VERSION,
          activityTitle: draft.title,
          activityType: draft.activityType,
          classification: draft.classification,
          activityStartDateKey: draft.startDateKey,
          activityEndDateKey: draft.endDateKey,
          speakerNames: draft.speakerType === 'internal'
            ? draft.speakers.map((person) => person.fullName)
            : draft.externalSpeakers.map((person) => person.name),
          sessionDateKey: generatedSession.sessionDateKey,
          startsAt: admin.firestore.Timestamp.fromMillis(generatedSession.startsAtMs),
          endsAt: admin.firestore.Timestamp.fromMillis(generatedSession.endsAtMs),
          deliveryMode: draft.deliveryMode,
          location: draft.location,
          meetingLink: draft.meetingLink,
          capacity: draft.capacity,
          bookedCount: Number(old.bookedCount || 0),
          hasRegularSeat: Number(old.bookedCount || 0) < draft.capacity,
          extraAttendeeCount: Number(old.extraAttendeeCount || 0),
          attendanceCount: Number(old.attendanceCount || 0),
          audienceKeys: draft.audienceKeys,
          speakerEmployeeIdsNormalized: draft.speakerEmployeeIdsNormalized,
          speakerEmployeeIdsExact: draft.speakerEmployeeIdsExact,
          speakerAuthUids: draft.speakerAuthUids,
          speakerEmployeeDocumentIds: draft.speakerEmployeeDocumentIds,
          organizer: draft.organizer,
          organizerEmployeeDocumentId: draft.organizerEmployeeDocumentId,
          organizerAuthUid: draft.organizerAuthUid,
          activityStatus: existing?.status || 'draft',
          status: 'scheduled',
          attendanceOpen: false,
          attendanceOpenedAt: null,
          attendanceOpenedBy: '',
          attendanceClosedAt: null,
          reminderVersion: Number(old.reminderVersion || 1),
          qrTokenVersion: Number(old.qrTokenVersion || 1),
          bookingDeadlineAt,
          createdAt: old.createdAt || admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
      });
      sessionsSnap.docs.forEach((item) => {
        if (!wantedIds.has(item.id)) batch.delete(item.ref);
      });
    } else {
      sessionsSnap.docs.forEach((item) => {
        batch.set(item.ref, {
          activityTitle: draft.title,
          activityType: draft.activityType,
          activityStartDateKey: draft.startDateKey,
          activityEndDateKey: draft.endDateKey,
          speakerNames: draft.speakers.map((person) => person.fullName),
          deliveryMode: draft.deliveryMode,
          location: draft.location,
          meetingLink: draft.meetingLink,
          speakerEmployeeIdsNormalized: draft.speakerEmployeeIdsNormalized,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
      });
    }
    await batch.commit();
    console.log('educational_activity_draft_saved', { activityId: activityRef.id, actor: actor.employeeIdNormalized, sessions: generated.length });
    return { activityId: activityRef.id, sessionCount: generated.length };
  });

  const updatePublishedEducationalActivity = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data);
    assertManager(actor);
    const activityId = clean(data?.activityId, 200);
    if (!activityId) throw new HttpsError('invalid-argument', 'Activity unavailable.');
    const activityRef = db.collection(COLLECTIONS.activities).doc(activityId);
    const sessionsQuery = db.collection(COLLECTIONS.sessions)
      .where('activityId', '==', activityId)
      .limit(MAX_SESSIONS_PER_ACTIVITY + 1);
    const bookingHistoryQuery = db.collection(COLLECTIONS.bookings)
      .where('activityId', '==', activityId)
      .limit(1);
    const managerLegacyUnique = actor.role === 'line_manager'
      ? await legacyIdentityIsUnique(actor)
      : false;
    const nowMs = Date.now();
    const result = await db.runTransaction(async (transaction) => {
      const freshActivity = await transaction.get(activityRef);
      if (!freshActivity.exists) throw new HttpsError('not-found', 'Activity unavailable.');
      const activityData = freshActivity.data() || {};
      if (!canManageActivity(actor, activityData, managerLegacyUnique)) {
        throw new HttpsError('permission-denied', 'Access restricted.');
      }
      if (!ACTIVE_ACTIVITY_STATUSES.has(activityData.status)) {
        throw new HttpsError(
          'failed-precondition',
          activityData.status === 'completing'
            ? 'Activity completion is already in progress.'
            : 'Only a published activity can be updated.',
        );
      }
      const normalized = normalizePublishedActivityChanges(data?.changes, activityData);
      if (normalized.error || !normalized.changes) {
        throw new HttpsError('invalid-argument', normalized.error || 'Activity changes are invalid.');
      }
      const typeChanged = normalized.changes.activityType !== activityData.activityType;
      const scheduleChanged = publishedFieldsChanged(
        activityData,
        normalized.changes,
        PUBLISHED_SCHEDULE_FIELDS,
      );
      const audienceChanged = publishedFieldsChanged(
        activityData,
        normalized.changes,
        ['audienceKeys', 'specificEmployees'],
      );
      const audienceNarrows = audienceChanged && publishedAudienceChangeNarrows(
        activityData.audienceKeys,
        normalized.changes.audienceKeys,
      );
      const needsBookingHistory = typeChanged || scheduleChanged || audienceNarrows;
      const [sessionsSnap, bookingHistory] = await Promise.all([
        transaction.get(sessionsQuery),
        needsBookingHistory ? transaction.get(bookingHistoryQuery) : Promise.resolve(null),
      ]);
      if (sessionsSnap.size > MAX_SESSIONS_PER_ACTIVITY) {
        throw new HttpsError(
          'resource-exhausted',
          `Activities can contain up to ${MAX_SESSIONS_PER_ACTIVITY} sessions.`,
        );
      }
      const hasBookingHistory = Boolean(bookingHistory && !bookingHistory.empty);
      if (typeChanged
        && (hasBookingHistory || activityData.mandatoryNotificationSentAt)) {
        throw new HttpsError(
          'failed-precondition',
          'Mandatory or Optional is locked after booking or announcement history.',
        );
      }
      if (scheduleChanged && hasBookingHistory) {
        throw new HttpsError(
          'failed-precondition',
          'Session dates and times cannot change after booking history exists.',
        );
      }
      if (audienceNarrows && hasBookingHistory) {
        throw new HttpsError(
          'failed-precondition',
          'Target Audience cannot be narrowed while booking history exists.',
        );
      }
      if (scheduleChanged && (
        activityData.status === 'in_progress'
        || sessionsSnap.docs.some((item) => item.data()?.status !== 'scheduled')
      )) {
        throw new HttpsError(
          'failed-precondition',
          'Session dates and times cannot change after a session has started.',
        );
      }
      if (sessionsSnap.docs.some((item) => (
        Number(item.data()?.bookedCount || 0) > normalized.changes.capacity
      ))) {
        throw new HttpsError(
          'failed-precondition',
          'Attendees per Session cannot be lower than the current booking count.',
        );
      }
      const generatedSessions = scheduleChanged
        ? generateSessions(normalized.changes)
        : [];
      if (generatedSessions.some((item) => item.startsAtMs <= nowMs)) {
        throw new HttpsError(
          'failed-precondition',
          'Published session dates and times must be in the future.',
        );
      }
      const bookingDeadlineAt = normalized.changes.bookingDeadline
        ? admin.firestore.Timestamp.fromDate(new Date(normalized.changes.bookingDeadline))
        : null;
      const deliveryChanged = ['deliveryMode', 'location', 'meetingLink'].some(
        (field) => clean(normalized.changes[field], 600) !== clean(activityData[field], 600),
      );
      transaction.set(activityRef, {
        ...normalized.changes,
        sessionCount: scheduleChanged ? generatedSessions.length : sessionsSnap.size,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      const sessionPatch = {
        identitySchemaVersion: IDENTITY_SCHEMA_VERSION,
        activityTitle: normalized.changes.title,
        activityType: normalized.changes.activityType,
        classification: normalized.changes.classification,
        activityStartDateKey: normalized.changes.startDateKey,
        activityEndDateKey: normalized.changes.endDateKey,
        speakerNames: activityData.speakerType === 'external'
          ? normalized.changes.externalSpeakers.map((person) => person.name)
          : normalized.changes.speakers.map((person) => person.fullName),
        speakerEmployeeIdsNormalized: normalized.changes.speakerEmployeeIdsNormalized,
        speakerEmployeeIdsExact: normalized.changes.speakerEmployeeIdsExact,
        speakerAuthUids: normalized.changes.speakerAuthUids,
        speakerEmployeeDocumentIds: normalized.changes.speakerEmployeeDocumentIds,
        organizer: normalized.changes.organizer,
        organizerEmployeeDocumentId: normalized.changes.organizerEmployeeDocumentId,
        organizerAuthUid: normalized.changes.organizerAuthUid,
        deliveryMode: normalized.changes.deliveryMode,
        location: normalized.changes.location,
        meetingLink: normalized.changes.meetingLink,
        capacity: normalized.changes.capacity,
        audienceKeys: normalized.changes.audienceKeys,
        bookingDeadlineAt,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };
      if (scheduleChanged) {
        const existingById = new Map(sessionsSnap.docs.map((item) => [item.id, item]));
        const wantedIds = new Set();
        generatedSessions.forEach((generatedSession) => {
          const sessionId = deterministicId(activityId, generatedSession.key);
          wantedIds.add(sessionId);
          const oldSnapshot = existingById.get(sessionId);
          const old = oldSnapshot?.data() || {};
          transaction.set(db.collection(COLLECTIONS.sessions).doc(sessionId), {
            ...sessionPatch,
            activityId,
            sessionDateKey: generatedSession.sessionDateKey,
            startsAt: admin.firestore.Timestamp.fromMillis(generatedSession.startsAtMs),
            endsAt: admin.firestore.Timestamp.fromMillis(generatedSession.endsAtMs),
            bookedCount: Number(old.bookedCount || 0),
            hasRegularSeat: Number(old.bookedCount || 0) < normalized.changes.capacity,
            extraAttendeeCount: Number(old.extraAttendeeCount || 0),
            attendanceCount: Number(old.attendanceCount || 0),
            activityStatus: activityData.status,
            status: 'scheduled',
            attendanceOpen: false,
            attendanceOpenedAt: null,
            attendanceOpenedBy: '',
            attendanceClosedAt: null,
            reminderVersion: Number(old.reminderVersion || 1),
            qrTokenVersion: Number(old.qrTokenVersion || 1),
            createdAt: old.createdAt || admin.firestore.FieldValue.serverTimestamp(),
          }, { merge: true });
        });
        sessionsSnap.docs.forEach((item) => {
          if (!wantedIds.has(item.id)) transaction.delete(item.ref);
        });
      } else {
        const futureSessions = sessionsSnap.docs.filter((item) => {
          const value = item.data() || {};
          return value.status === 'scheduled' && (value.startsAt?.toMillis?.() || 0) > nowMs;
        });
        futureSessions.forEach((item) => {
          const bookedCount = Number(item.data()?.bookedCount || 0);
          transaction.set(item.ref, {
            ...sessionPatch,
            hasRegularSeat: bookedCount < normalized.changes.capacity,
          }, { merge: true });
        });
      }
      return {
        activityData,
        changes: normalized.changes,
        deliveryChanged,
        sessionCount: scheduleChanged ? generatedSessions.length : sessionsSnap.size,
      };
    });
    if (result.deliveryChanged) {
      await writeOperationalNotifications({
        eventType: 'educational_activity_updated',
        activity: {
          ref: activityRef,
          id: activityId,
          data: { ...result.activityData, ...result.changes },
        },
        body: 'Session delivery details were updated. Open the activity for current information.',
        version: deterministicId(
          result.changes.deliveryMode,
          result.changes.location,
          result.changes.meetingLink,
        ),
      });
    }
    console.log('educational_activity_published_details_updated', {
      activityId,
      actor: actor.employeeIdNormalized,
      sessionCount: result.sessionCount,
    });
    return { activityId, updated: true };
  });

  const loadAvailableEducationalSessions = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data);
    const audienceKeys = buildAudienceKeysForEmployee(actor.employee);
    if (await legacyIdentityIsUnique(actor)) {
      audienceKeys.push(`employee:${actor.employeeIdLegacyNormalized}`);
    }
    const home = data?.home === true;
    const requestedPageSize = Math.min(Math.max(Number(data?.pageSize || AVAILABLE_PAGE_SIZE), 1), AVAILABLE_PAGE_SIZE);
    const cursorStartsAtMillis = Number(data?.cursorStartsAtMillis || 0);
    const cursorId = clean(data?.cursorId, 200);
    const excludedActivityIds = new Set(
      (Array.isArray(data?.excludedActivityIds) ? data.excludedActivityIds : [])
        .map((value) => clean(value, 200))
        .filter(Boolean)
        .slice(0, 300),
    );
    const bookedActivityIds = new Set();
    let bookingCursor = null;
    let bookingScanned = 0;
    do {
      let bookingQuery = db.collection(COLLECTIONS.bookings)
        .where('employeeAuthUid', '==', actor.uid)
        .where('status', 'in', ['booked', 'extra_approved'])
        .orderBy('startsAt', 'asc')
        .limit(100);
      if (bookingCursor) bookingQuery = bookingQuery.startAfter(bookingCursor);
      const bookingPage = await bookingQuery.get();
      if (bookingPage.empty) break;
      bookingPage.docs.forEach((item) => {
        const activityId = clean(item.data()?.activityId, 200);
        if (activityId) bookedActivityIds.add(activityId);
      });
      bookingScanned += bookingPage.size;
      bookingCursor = bookingPage.docs[bookingPage.docs.length - 1];
      if (bookingPage.size < 100) break;
    } while (bookingScanned < MAX_ACTIVE_BOOKINGS_SCAN);
    const now = Date.now();
    const sessions = [];
    const pageActivityIds = new Set();
    let scanned = 0;
    let cursor = cursorStartsAtMillis > 0 && cursorId
      ? {
        startsAt: admin.firestore.Timestamp.fromMillis(cursorStartsAtMillis),
        id: cursorId,
      }
      : null;
    let lastScanned = null;
    let exhausted = false;
    const scanLimit = home ? 100 : MAX_AVAILABLE_SESSION_SCAN;
    const resultLimit = home ? 10 : requestedPageSize;
    do {
      let sessionQuery = db.collection(COLLECTIONS.sessions)
        .where('audienceKeys', 'array-contains-any', audienceKeys)
        .where('activityStatus', '==', 'published')
        .where('status', '==', 'scheduled');
      sessionQuery = sessionQuery
        .where('startsAt', '>', admin.firestore.Timestamp.now())
        .orderBy('startsAt', 'asc')
        .orderBy(admin.firestore.FieldPath.documentId(), 'asc')
        .limit(AVAILABLE_PAGE_SIZE);
      if (cursor) sessionQuery = sessionQuery.startAfter(cursor.startsAt, cursor.id);
      let page;
      try {
        page = await sessionQuery.get();
      } catch (error) {
        console.error('educational_available_query_failed', {
          code: clean(error?.code, 80),
          home,
          audienceKeyCount: audienceKeys.length,
          hasCursor: !!cursor,
        });
        throw error;
      }
      if (page.empty) {
        exhausted = true;
        break;
      }
      scanned += page.size;
      page.docs.forEach((item) => {
        if (sessions.length >= resultLimit) return;
        const session = item.data() || {};
        const activityId = clean(session.activityId, 200);
        if (bookedActivityIds.has(activityId)) return;
        if (excludedActivityIds.has(activityId) || pageActivityIds.has(activityId)) return;
        if (pageActivityIds.size >= resultLimit) return;
        pageActivityIds.add(activityId);
        sessions.push(sessionResponse(item.id, session));
      });
      lastScanned = page.docs[page.docs.length - 1];
      cursor = {
        startsAt: lastScanned.data()?.startsAt,
        id: lastScanned.id,
      };
      if (page.size < AVAILABLE_PAGE_SIZE) {
        exhausted = true;
        break;
      }
      if (home && sessions.length >= resultLimit) break;
    } while (scanned < scanLimit);
    return {
      sessions,
      nextCursor: !exhausted && lastScanned
        ? {
          cursorStartsAtMillis: lastScanned.data()?.startsAt?.toMillis?.() || 0,
          cursorId: lastScanned.id,
        }
        : null,
    };
  });

  const loadMyEducationalBookings = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data);
    const pageSize = Math.min(Math.max(Number(data?.pageSize || 100), 1), 100);
    const docs = await loadActorEducationalDocuments({
      collectionName: COLLECTIONS.bookings,
      actor,
      pageSize,
      orderField: 'startsAt',
    });
    return {
      bookings: docs.map((item) => bookingResponse(item.id, item.data())),
    };
  });

  const publishEducationalActivity = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data);
    const activity = await getActivity(data?.activityId);
    assertDraftCreator(actor);
    if (!await canManageActivitySafe(actor, activity.data)) {
      throw new HttpsError('permission-denied', 'Access restricted.');
    }
    const alreadyPublished = activity.data.status === 'published';
    if (!alreadyPublished && activity.data.status !== 'draft') throw new HttpsError('failed-precondition', 'Only a draft activity can be published.');
    const sessionsSnap = await db.collection(COLLECTIONS.sessions)
      .where('activityId', '==', activity.id)
      .orderBy('startsAt', 'asc')
      .limit(MAX_SESSIONS_PER_ACTIVITY + 1)
      .get();
    if (sessionsSnap.empty) throw new HttpsError('failed-precondition', 'Add at least one session.');
    if (sessionsSnap.size > MAX_SESSIONS_PER_ACTIVITY) {
      throw new HttpsError('resource-exhausted', `Activities can contain up to ${MAX_SESSIONS_PER_ACTIVITY} sessions.`);
    }
    if (!alreadyPublished) {
      await createAudienceSnapshot(activity, actor);
      const batch = db.batch();
      batch.set(activity.ref, {
        status: 'published',
        publishedAt: admin.firestore.FieldValue.serverTimestamp(),
        publishedBy: actor.employeeIdNormalized,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      sessionsSnap.docs.forEach((item) => batch.set(item.ref, {
        status: 'scheduled',
        activityStatus: 'published',
        hasRegularSeat: Number(item.data()?.bookedCount || 0) < Number(item.data()?.capacity || 0),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true }));
      await batch.commit();
    }
    console.log('educational_activity_published', { activityId: activity.id, actor: actor.employeeIdNormalized });
    return { activityId: activity.id, published: true, unchanged: alreadyPublished };
  });

  const bookEducationalSession = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data);
    const activity = await getActivity(data?.activityId);
    const session = await getSession(data?.sessionId);
    await assertSessionActivity(session, activity.id);
    if (!['published', 'in_progress'].includes(activity.data.status) || session.data.status !== 'scheduled') {
      throw new HttpsError('failed-precondition', 'Session is unavailable.');
    }
    if (!await actorAudienceMatches(activity.data.audienceKeys, actor)) {
      throw new HttpsError('permission-denied', 'You are not eligible for this activity.');
    }
    const bookingRefs = actorScopedRefs(COLLECTIONS.bookings, activity.id, actor);
    const requestRefs = actorScopedRefs(COLLECTIONS.requests, activity.id, actor);
    const legacyUnique = await legacyIdentityIsUnique(actor);
    let selectedBookingRef = bookingRefs[0];
    const reminder = await db.runTransaction(async (transaction) => {
      const [freshActivity, freshSession, bookingSnaps, requestSnaps] = await Promise.all([
        transaction.get(activity.ref),
        transaction.get(session.ref),
        Promise.all(bookingRefs.map((ref) => transaction.get(ref))),
        Promise.all(requestRefs.map((ref) => transaction.get(ref))),
      ]);
      const bookingSnap = scopedSnapshotForActor(bookingSnaps, actor, legacyUnique);
      const requestSnap = scopedSnapshotForActor(requestSnaps, actor, legacyUnique);
      const bookingRef = bookingSnap?.ref || bookingRefs[0];
      const requestRef = requestSnap?.ref || requestRefs[0];
      selectedBookingRef = bookingRef;
      const activityData = freshActivity.data() || {};
      const sessionData = freshSession.data() || {};
      const oldBooking = bookingSnap?.exists ? bookingSnap.data() || {} : {};
      if (ACTIVE_BOOKING_STATUSES.has(oldBooking.status)) throw new HttpsError('already-exists', 'You already have a booking for this activity.');
      if (!['published', 'in_progress'].includes(activityData.status) || sessionData.status !== 'scheduled') {
        throw new HttpsError('failed-precondition', 'Session is unavailable.');
      }
      const startsAtMs = sessionData.startsAt?.toMillis?.() || 0;
      const deadlineMs = sessionData.bookingDeadlineAt?.toMillis?.() || startsAtMs;
      if (!startsAtMs || Date.now() >= deadlineMs) throw new HttpsError('failed-precondition', 'Booking deadline has passed.');
      if (Number(sessionData.bookedCount || 0) >= Number(sessionData.capacity || 0)) throw new HttpsError('resource-exhausted', 'This session is full.');
      const reminderVersion = Math.max(
        Number(sessionData.reminderVersion || 1),
        Number(oldBooking.reminderVersion || 0) + 1,
      );
      transaction.set(bookingRef, {
        activityId: activity.id,
        sessionId: session.id,
        activityTitle: activityData.title,
        activityType: activityData.activityType,
        activityStatus: activityData.status,
        sessionStatus: sessionData.status,
        sessionDateKey: sessionData.sessionDateKey,
        startsAt: sessionData.startsAt,
        endsAt: sessionData.endsAt,
        employeeId: actor.employeeId,
        employeeIdExact: actor.employeeIdExact,
        employeeIdNormalized: actor.employeeIdExact,
        employeeIdLegacyNormalized: actor.employeeIdLegacyNormalized,
        employeeDocumentId: actor.employeeDocId,
        employeeName: actor.fullName,
        employeeAuthUid: actor.uid,
        identitySchemaVersion: IDENTITY_SCHEMA_VERSION,
        status: 'booked',
        bookingType: 'regular',
        attendanceStatus: 'not_recorded',
        bookedAt: admin.firestore.FieldValue.serverTimestamp(),
        cancelledAt: null,
        cancellationReason: null,
        reminderVersion,
        reminderExpectedSessionStartMs: startsAtMs,
        reminderAt: admin.firestore.Timestamp.fromMillis(startsAtMs - 30 * 60 * 1000),
        reminderState: 'scheduling',
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      transaction.update(session.ref, {
        bookedCount: admin.firestore.FieldValue.increment(1),
        hasRegularSeat: Number(sessionData.bookedCount || 0) + 1 < Number(sessionData.capacity || 0),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      if (requestSnap?.exists && requestSnap.data()?.status === 'pending') {
        transaction.set(requestRef, {
          status: 'cancelled',
          cancelledReason: 'regular_booking_created',
          decidedAt: admin.firestore.FieldValue.serverTimestamp(),
          decidedBy: actor.employeeIdNormalized,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
      }
      return {
        bookingId: bookingRef.id,
        activityId: activity.id,
        sessionId: session.id,
        expectedSessionStartMs: startsAtMs,
        reminderVersion,
      };
    });
    await scheduleBookingReminder(reminder);
    return { bookingId: selectedBookingRef.id, status: 'booked' };
  });

  const cancelEducationalBooking = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data);
    const bookingRef = db.collection(COLLECTIONS.bookings).doc(clean(data?.bookingId, 200));
    const legacyUnique = await legacyIdentityIsUnique(actor);
    await db.runTransaction(async (transaction) => {
      const bookingSnap = await transaction.get(bookingRef);
      if (!bookingSnap.exists) throw new HttpsError('not-found', 'Booking unavailable.');
      scopedSnapshotForActor([bookingSnap], actor, legacyUnique);
      const booking = bookingSnap.data() || {};
      const sessionRef = db.collection(COLLECTIONS.sessions).doc(booking.sessionId);
      const activityRef = db.collection(COLLECTIONS.activities).doc(booking.activityId);
      const [sessionSnap, activitySnap] = await Promise.all([
        transaction.get(sessionRef),
        transaction.get(activityRef),
      ]);
      if (!sessionSnap.exists) throw new HttpsError('not-found', 'Session unavailable.');
      if (!activitySnap.exists) throw new HttpsError('not-found', 'Activity unavailable.');
      const session = sessionSnap.data() || {};
      const activity = activitySnap.data() || {};
      const cancellationBlockReason = bookingCancellationBlockReason({
        booking,
        session,
        activity,
        nowMs: Date.now(),
      });
      if (cancellationBlockReason) throw new HttpsError('failed-precondition', cancellationBlockReason);
      const counter = booking.bookingType === 'extra' ? 'extraAttendeeCount' : 'bookedCount';
      const current = Number(session[counter] || 0);
      transaction.set(bookingRef, {
        status: 'cancelled',
        cancelledAt: admin.firestore.FieldValue.serverTimestamp(),
        cancelledBy: actor.employeeIdNormalized,
        cancellationReason: 'employee_cancelled',
        reminderVersion: Number(booking.reminderVersion || 1) + 1,
        reminderState: 'cancelled',
        activityStatus: activity.status,
        sessionStatus: session.status,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      transaction.update(sessionRef, {
        [counter]: Math.max(current - 1, 0),
        ...(counter === 'bookedCount' ? { hasRegularSeat: Number(session.capacity || 0) > 0 } : {}),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    });
    return { bookingId: bookingRef.id, status: 'cancelled' };
  });

  const submitEducationalAttendanceRequest = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data);
    const activity = await getActivity(data?.activityId);
    const requestedSessionId = clean(data?.requestedSessionId, 200);
    const reason = clean(data?.reason, 500);
    if (!requestedSessionId) throw new HttpsError('invalid-argument', 'Select one full session.');
    if (!['published', 'in_progress'].includes(activity.data.status)
      || !await actorAudienceMatches(activity.data.audienceKeys, actor)) {
      throw new HttpsError('permission-denied', 'Activity unavailable.');
    }
    const requestRefs = actorScopedRefs(COLLECTIONS.requests, activity.id, actor);
    const bookingRefs = actorScopedRefs(COLLECTIONS.bookings, activity.id, actor);
    const legacyUnique = await legacyIdentityIsUnique(actor);
    let selectedRequestRef = requestRefs[0];
    const nowMs = Date.now();
    const futureSessionsQuery = db.collection(COLLECTIONS.sessions)
      .where('activityId', '==', activity.id)
      .where('status', '==', 'scheduled')
      .where('startsAt', '>', admin.firestore.Timestamp.fromMillis(nowMs))
      .orderBy('startsAt', 'asc')
      .limit(MAX_SESSIONS_PER_ACTIVITY + 1);
    await db.runTransaction(async (transaction) => {
      const [freshActivity, futureSessionsSnap, requestSnaps, bookingSnaps] = await Promise.all([
        transaction.get(activity.ref),
        transaction.get(futureSessionsQuery),
        Promise.all(requestRefs.map((ref) => transaction.get(ref))),
        Promise.all(bookingRefs.map((ref) => transaction.get(ref))),
      ]);
      const requestSnap = scopedSnapshotForActor(requestSnaps, actor, legacyUnique);
      const bookingSnap = scopedSnapshotForActor(bookingSnaps, actor, legacyUnique);
      const requestRef = requestSnap?.ref || requestRefs[0];
      selectedRequestRef = requestRef;
      const activityData = freshActivity.data() || {};
      if (!ACTIVE_ACTIVITY_STATUSES.has(activityData.status)
        || !actorAudienceMatchesWithLegacy(activityData.audienceKeys, actor, legacyUnique)) {
        throw new HttpsError('failed-precondition', 'Activity unavailable.');
      }
      if (futureSessionsSnap.size > MAX_SESSIONS_PER_ACTIVITY) {
        throw new HttpsError('resource-exhausted', `Activities can contain up to ${MAX_SESSIONS_PER_ACTIVITY} sessions.`);
      }
      if (futureSessionsSnap.empty) {
        throw new HttpsError('failed-precondition', 'No future sessions are available.');
      }
      const requestedSessionSnap = futureSessionsSnap.docs.find((item) => item.id === requestedSessionId);
      if (!requestedSessionSnap) {
        throw new HttpsError('failed-precondition', 'Selected session is unavailable.');
      }
      const hasAvailableRegularSeat = futureSessionsSnap.docs.some((item) => {
        const sessionData = item.data() || {};
        return Number(sessionData.bookedCount || 0) < Number(sessionData.capacity || 0);
      });
      if (hasAvailableRegularSeat) {
        throw new HttpsError('failed-precondition', 'Book an available session instead.');
      }
      const requestedSessionData = requestedSessionSnap.data() || {};
      if (clean(requestedSessionData.activityId, 200) !== activity.id
        || requestedSessionData.status !== 'scheduled'
        || (requestedSessionData.startsAt?.toMillis?.() || 0) <= nowMs) {
        throw new HttpsError('failed-precondition', 'Session unavailable.');
      }
      const existingRequest = requestSnap?.exists ? requestSnap.data() || {} : {};
      if (['pending', 'approved'].includes(existingRequest.status)) {
        throw new HttpsError('already-exists', 'Attendance request already exists.');
      }
      if (bookingSnap?.exists && ACTIVE_BOOKING_STATUSES.has(bookingSnap.data()?.status)) {
        throw new HttpsError('already-exists', 'You already have a booking for this activity.');
      }
      transaction.set(requestRef, {
        activityId: activity.id,
        employeeId: actor.employeeId,
        employeeIdExact: actor.employeeIdExact,
        employeeIdNormalized: actor.employeeIdExact,
        employeeIdLegacyNormalized: actor.employeeIdLegacyNormalized,
        employeeDocumentId: actor.employeeDocId,
        employeeName: actor.fullName,
        employeeAuthUid: actor.uid,
        identitySchemaVersion: IDENTITY_SCHEMA_VERSION,
        requestedSessionId: requestedSessionSnap.id,
        preferredSessionIds: [requestedSessionSnap.id],
        reason,
        status: 'pending',
        approvedSessionId: null,
        decidedAt: null,
        decidedBy: null,
        cancelledReason: null,
        decisionHistory: requestSnap?.exists ? requestDecisionHistory(existingRequest) : [],
        submissionVersion: Number(existingRequest.submissionVersion || 0) + 1,
        requestedAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
    });
    const decisionMakers = new Map();
    const addDecisionMaker = (value) => {
      const identity = personIdentity(value);
      const key = personDedupeKey(identity);
      if (key) decisionMakers.set(key, identity);
    };
    normalizePeople(activity.data.speakers).forEach(addDecisionMaker);
    addDecisionMaker(activity.data.organizer || {});
    addDecisionMaker({
      authUid: activity.data.createdByAuthUid || activity.data.createdByUid,
      employeeDocumentId: activity.data.createdByEmployeeDocumentId,
      employeeIdExact: activity.data.createdByEmployeeIdExact,
      employeeIdLegacyNormalized: activity.data.createdByEmployeeIdNormalized,
    });
    await Promise.all(Array.from(decisionMakers.entries()).map(([recipientKey, recipient]) => writeNotification({
      ref: db.collection(COLLECTIONS.notifications).doc(deterministicId(
        'educational_attendance_request_created',
        selectedRequestRef.id,
        recipientKey,
        actor.employeeIdExact,
      )),
      recipient,
      type: 'educational_attendance_request',
      title: clean(activity.data.title, 120),
      body: 'A new Attendance Request needs review.',
      activityId: activity.id,
      sessionId: requestedSessionId,
    })));
    return { requestId: selectedRequestRef.id, status: 'pending' };
  });

  const withdrawEducationalAttendanceRequest = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data);
    const requestRef = db.collection(COLLECTIONS.requests).doc(clean(data?.requestId, 200));
    const legacyUnique = await legacyIdentityIsUnique(actor);
    await db.runTransaction(async (transaction) => {
      const requestSnap = await transaction.get(requestRef);
      if (!requestSnap.exists) throw new HttpsError('not-found', 'Attendance request unavailable.');
      scopedSnapshotForActor([requestSnap], actor, legacyUnique);
      const request = requestSnap.data() || {};
      if (request.status === 'cancelled') return;
      if (request.status !== 'pending') {
        throw new HttpsError('failed-precondition', 'Only a pending Attendance Request can be withdrawn.');
      }
      transaction.set(requestRef, {
        status: 'cancelled',
        cancelledReason: 'employee_withdrew',
        cancelledAt: admin.firestore.FieldValue.serverTimestamp(),
        cancelledBy: personStableKey(actor),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
    });
    return { requestId: requestRef.id, status: 'cancelled' };
  });

  const loadEducationalActivityBundle = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data);
    const activity = await getActivity(data?.activityId);
    const [bookingSnap, requestSnap] = await Promise.all([
      resolveActorEducationalDocument({
        collectionName: COLLECTIONS.bookings,
        activityId: activity.id,
        actor,
      }),
      resolveActorEducationalDocument({
        collectionName: COLLECTIONS.requests,
        activityId: activity.id,
        actor,
      }),
    ]);
    const employeeVisible = activity.data.status !== 'draft'
      && ((activity.data.status !== 'cancelled' && await actorAudienceMatches(activity.data.audienceKeys, actor))
        || bookingSnap?.exists);
    const assignmentLegacyUnique = await operationalLegacyUnique(actor, activity.data);
    const speakerVisible = !['draft', 'cancelled'].includes(activity.data.status)
      && isAssignedSpeaker(actor, activity.data, assignmentLegacyUnique);
    const organizerVisible = !['draft', 'cancelled'].includes(activity.data.status)
      && isAssignedOrganizer(actor, activity.data, assignmentLegacyUnique);
    const managerAccess = await canManageActivitySafe(actor, activity.data);
    if (!employeeVisible && !managerAccess && !speakerVisible && !organizerVisible) {
      throw new HttpsError('permission-denied', 'Activity unavailable.');
    }
    const sessionsSnap = await db.collection(COLLECTIONS.sessions)
      .where('activityId', '==', activity.id)
      .orderBy('startsAt', 'asc')
      .limit(MAX_SESSIONS_PER_ACTIVITY + 1)
      .get();
    if (sessionsSnap.size > MAX_SESSIONS_PER_ACTIVITY) {
      throw new HttpsError('resource-exhausted', `Activities can contain up to ${MAX_SESSIONS_PER_ACTIVITY} sessions.`);
    }
    return {
      activity: activityResponse(activity.id, activity.data, { management: managerAccess }),
      sessions: sessionsSnap.docs.map((item) => sessionResponse(item.id, item.data() || {})),
      myBooking: bookingSnap?.exists ? bookingResponse(bookingSnap.id, bookingSnap.data() || {}) : null,
      myAttendanceRequest: requestSnap?.exists
        ? attendanceRequestResponse(requestSnap.id, requestSnap.data() || {})
        : null,
      permissions: {
        canManage: managerAccess,
        isSpeaker: speakerVisible,
        isOrganizer: organizerVisible,
        canCreateDraft: canCreateDraft(actor.role),
        canPublish: canCreateDraft(actor.role),
        canOperate: managerAccess || speakerVisible || organizerVisible,
        canViewReport: ['owner', 'operation'].includes(actor.role)
          || (actor.role === 'line_manager' && managerAccess),
      },
    };
  });

  const loadManagedEducationalActivities = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data);
    assertManager(actor);
    const pageSize = 20;
    const cursorMillis = Number(data?.cursorUpdatedAtMillis || 0);
    const cursorId = clean(data?.cursorId, 200);
    const base = db.collection(COLLECTIONS.activities);
    let activityQuery = ['owner', 'operation'].includes(actor.role)
      ? base.orderBy('updatedAt', 'desc').orderBy(admin.firestore.FieldPath.documentId(), 'desc')
      : base.where('createdByAuthUid', '==', actor.uid).orderBy('updatedAt', 'desc').orderBy(admin.firestore.FieldPath.documentId(), 'desc');
    if (cursorMillis > 0 && cursorId) {
      activityQuery = activityQuery.startAfter(admin.firestore.Timestamp.fromMillis(cursorMillis), cursorId);
    }
    activityQuery = activityQuery.limit(pageSize);
    let snap = await activityQuery.get();
    let managerLegacyUnique = false;
    if (actor.role === 'line_manager' && snap.empty) {
      managerLegacyUnique = await legacyIdentityIsUnique(actor);
      if (managerLegacyUnique) {
        let legacyQuery = base
          .where('createdByEmployeeIdNormalized', '==', actor.employeeIdLegacyNormalized)
          .orderBy('updatedAt', 'desc')
          .orderBy(admin.firestore.FieldPath.documentId(), 'desc');
        if (cursorMillis > 0 && cursorId) {
          legacyQuery = legacyQuery.startAfter(
            admin.firestore.Timestamp.fromMillis(cursorMillis),
            cursorId,
          );
        }
        snap = await legacyQuery.limit(pageSize).get();
      }
    }
    const last = snap.docs[snap.docs.length - 1];
    return {
      activities: snap.docs
        .filter((item) => actor.role !== 'operation' || item.data()?.status !== 'draft')
        .filter((item) => canManageActivity(actor, item.data() || {}, managerLegacyUnique))
        .map((item) => activityResponse(item.id, item.data() || {}, { management: true })),
      nextCursor: snap.size === pageSize && last
        ? { cursorUpdatedAtMillis: last.data()?.updatedAt?.toMillis?.() || 0, cursorId: last.id }
        : null,
    };
  });

  const loadSpeakerEducationalActivities = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data);
    const stableKey = personStableKey(actor);
    const legacyUnique = await legacyIdentityIsUnique(actor);
    const [stableSpeakers, legacySpeakers, organizers] = await Promise.all([
      stableKey
        ? db.collection(COLLECTIONS.activities).where('speakerAssignmentKeys', 'array-contains', stableKey).limit(80).get()
        : Promise.resolve({ docs: [] }),
      legacyUnique
        ? db.collection(COLLECTIONS.activities)
          .where('speakerEmployeeIdsNormalized', 'array-contains', actor.employeeIdLegacyNormalized)
          .limit(80)
          .get()
        : Promise.resolve({ docs: [] }),
      stableKey
        ? db.collection(COLLECTIONS.activities).where('organizerAssignmentKey', '==', stableKey).limit(80).get()
        : Promise.resolve({ docs: [] }),
    ]);
    const docs = new Map();
    [...stableSpeakers.docs, ...legacySpeakers.docs, ...organizers.docs].forEach((item) => {
      const value = item.data() || {};
      if (['published', 'booking_closed', 'in_progress', 'completed'].includes(value.status)
        && (isAssignedSpeaker(actor, value, legacyUnique)
          || isAssignedOrganizer(actor, value, legacyUnique))) {
        docs.set(item.id, item);
      }
    });
    return {
      activities: Array.from(docs.values())
        .sort((left, right) => clean(right.data()?.endDateKey, 10).localeCompare(clean(left.data()?.endDateKey, 10)))
        .slice(0, 40)
        .map((item) => {
          const value = item.data() || {};
          const speaker = isAssignedSpeaker(actor, value, legacyUnique);
          const organizer = isAssignedOrganizer(actor, value, legacyUnique);
          return activityResponse(item.id, value, {
            assignment: speaker && organizer ? 'speaker_organizer' : speaker ? 'speaker' : 'organizer',
          });
        }),
    };
  });

  const loadEducationalSessionOperations = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data);
    const session = await getSession(data?.sessionId);
    const activity = await getActivity(session.data.activityId);
    await assertOperationalAccessSafe(actor, activity.data);
    const scope = ['bookings', 'requests'].includes(clean(data?.scope, 20))
      ? clean(data?.scope, 20)
      : 'both';
    const bookingsBookedAtMillis = Number(data?.bookingsBookedAtMillis || 0);
    const bookingsCursorId = clean(data?.bookingsCursorId, 200);
    const requestsRequestedAtMillis = Number(data?.requestsRequestedAtMillis || 0);
    const requestsCursorId = clean(data?.requestsCursorId, 200);
    let bookingsQuery = db.collection(COLLECTIONS.bookings)
        .where('sessionId', '==', session.id)
        .orderBy('bookedAt', 'asc')
        .orderBy(admin.firestore.FieldPath.documentId(), 'asc')
        .limit(SESSION_OPERATIONS_PAGE_SIZE);
    if (bookingsBookedAtMillis > 0 && bookingsCursorId) {
      bookingsQuery = bookingsQuery.startAfter(
        admin.firestore.Timestamp.fromMillis(bookingsBookedAtMillis),
        bookingsCursorId,
      );
    }
    let requestsQuery = db.collection(COLLECTIONS.requests)
      .where('requestedSessionId', '==', session.id)
      .orderBy('requestedAt', 'desc')
      .orderBy(admin.firestore.FieldPath.documentId(), 'desc')
      .limit(SESSION_OPERATIONS_PAGE_SIZE);
    if (requestsRequestedAtMillis > 0 && requestsCursorId) {
      requestsQuery = requestsQuery.startAfter(
        admin.firestore.Timestamp.fromMillis(requestsRequestedAtMillis),
        requestsCursorId,
      );
    }
    const [bookingsSnap, requestsSnap] = await Promise.all([
      scope === 'both' || scope === 'bookings' ? bookingsQuery.get() : Promise.resolve(null),
      scope === 'both' || scope === 'requests' ? requestsQuery.get() : Promise.resolve(null),
    ]);
    const lastBooking = bookingsSnap?.docs?.[bookingsSnap.docs.length - 1];
    const lastRequest = requestsSnap?.docs?.[requestsSnap.docs.length - 1];
    return {
      bookings: bookingsSnap
        ? bookingsSnap.docs.map((item) => bookingResponse(item.id, item.data() || {}, { includeEmployee: true }))
        : [],
      bookingsNextCursor: bookingsSnap?.size === SESSION_OPERATIONS_PAGE_SIZE && lastBooking
        ? {
          bookingsBookedAtMillis: lastBooking.data()?.bookedAt?.toMillis?.() || 0,
          bookingsCursorId: lastBooking.id,
        }
        : null,
      requests: requestsSnap
        ? requestsSnap.docs.map((item) => attendanceRequestResponse(item.id, item.data() || {}, { includeEmployee: true }))
        : [],
      requestsNextCursor: requestsSnap?.size === SESSION_OPERATIONS_PAGE_SIZE && lastRequest
        ? {
          requestsRequestedAtMillis: lastRequest.data()?.requestedAt?.toMillis?.() || 0,
          requestsCursorId: lastRequest.id,
        }
        : null,
    };
  });

  const decideEducationalAttendanceRequest = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data);
    const requestRef = db.collection(COLLECTIONS.requests).doc(clean(data?.requestId, 200));
    const requestSnap = await requestRef.get();
    if (!requestSnap.exists) throw new HttpsError('not-found', 'Attendance request unavailable.');
    const request = requestSnap.data() || {};
    const activity = await getActivity(request.activityId);
    const operationalLegacy = await operationalLegacyUnique(actor, activity.data);
    assertOperationalAccess(actor, activity.data, operationalLegacy);
    if (['completing', 'completed', 'cancelled'].includes(activity.data.status)) {
      throw new HttpsError('failed-precondition', 'This activity is read-only.');
    }
    const decision = clean(data?.decision, 20);
    if (!['approved', 'rejected'].includes(decision)) throw new HttpsError('invalid-argument', 'Select Approve or Reject.');
    const requestedSessionId = clean(request.requestedSessionId || request.preferredSessionIds?.[0], 200);
    const suppliedSessionId = clean(data?.sessionId, 200);
    if (decision === 'approved' && (!requestedSessionId || (suppliedSessionId && suppliedSessionId !== requestedSessionId))) {
      throw new HttpsError('failed-precondition', 'Only the requested session can be approved.');
    }
    const session = decision === 'approved' ? await getSession(requestedSessionId) : null;
    if (session) await assertSessionActivity(session, activity.id);
    const requestPerson = personIdentity(request, { forWrite: false });
    const requestSchemaVersion = Number(request.identitySchemaVersion || 1);
    const legacyOwner = requestSchemaVersion >= IDENTITY_SCHEMA_VERSION
      ? null
      : await resolveLegacyIdentityOwner(requestPerson.employeeIdLegacyNormalized);
    if (requestSchemaVersion < IDENTITY_SCHEMA_VERSION && !legacyOwner) {
      throw new HttpsError('failed-precondition', 'Identity conflict detected.');
    }
    const bookingRefs = identityScopedRefs(COLLECTIONS.bookings, activity.id, requestPerson);
    let selectedBookingRef = bookingRefs[0];
    const reminder = await db.runTransaction(async (transaction) => {
      const reads = [
        transaction.get(requestRef),
        transaction.get(activity.ref),
      ];
      if (session) reads.push(
        transaction.get(session.ref),
        Promise.all(bookingRefs.map((ref) => transaction.get(ref))),
      );
      const [freshRequest, freshActivity, freshSession, bookingSnaps = []] = await Promise.all(reads);
      const bookingSnap = scopedSnapshotForIdentity(bookingSnaps, requestPerson, legacyOwner);
      const bookingRef = bookingSnap?.ref || bookingRefs[0];
      selectedBookingRef = bookingRef;
      const requestData = freshRequest.data() || {};
      const activityData = freshActivity.data() || {};
      if (!freshRequest.exists || requestData.status !== 'pending') throw new HttpsError('failed-precondition', 'Attendance request has already been decided.');
      assertOperationalAccess(actor, activityData, operationalLegacy);
      if (!ACTIVE_ACTIVITY_STATUSES.has(activityData.status)) throw new HttpsError('failed-precondition', 'This activity is read-only.');
      if (decision === 'rejected') {
        transaction.set(requestRef, {
          status: 'rejected',
          decidedAt: admin.firestore.FieldValue.serverTimestamp(),
          decidedBy: actor.employeeIdNormalized,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
        return null;
      }
      const sessionData = freshSession.data() || {};
      if (!freshSession.exists || clean(sessionData.activityId, 200) !== activity.id) {
        throw new HttpsError('failed-precondition', 'Session unavailable.');
      }
      const freshRequestedSessionId = clean(
        requestData.requestedSessionId || requestData.preferredSessionIds?.[0],
        200,
      );
      if (freshRequestedSessionId !== session.id) {
        throw new HttpsError('failed-precondition', 'Only the requested session can be approved.');
      }
      const startsAtMs = sessionData.startsAt?.toMillis?.() || 0;
      if (!startsAtMs || startsAtMs <= Date.now() || sessionData.status !== 'scheduled') {
        throw new HttpsError('failed-precondition', 'Session unavailable.');
      }
      if (Number(sessionData.bookedCount || 0) < Number(sessionData.capacity || 0)) {
        throw new HttpsError('failed-precondition', 'A regular seat is available for this session.');
      }
      if (bookingSnap?.exists && ACTIVE_BOOKING_STATUSES.has(bookingSnap.data()?.status)) throw new HttpsError('already-exists', 'Employee already has a booking.');
      const oldBooking = bookingSnap?.exists ? bookingSnap.data() || {} : {};
      if (oldBooking.attendanceStatus && oldBooking.attendanceStatus !== 'not_recorded') {
        throw new HttpsError('failed-precondition', 'Attendance has already been recorded for this activity.');
      }
      const reminderVersion = Math.max(
        Number(sessionData.reminderVersion || 1),
        Number(oldBooking.reminderVersion || 0) + 1,
      );
      transaction.set(bookingRef, {
        activityId: activity.id,
        sessionId: session.id,
        activityTitle: activityData.title,
        activityType: activityData.activityType,
        activityStatus: activityData.status,
        sessionStatus: sessionData.status,
        sessionDateKey: sessionData.sessionDateKey,
        startsAt: sessionData.startsAt,
        endsAt: sessionData.endsAt,
        employeeId: requestPerson.employeeId,
        employeeIdExact: requestPerson.employeeIdExact,
        employeeIdNormalized: requestPerson.employeeIdExact,
        employeeIdLegacyNormalized: requestPerson.employeeIdLegacyNormalized,
        employeeDocumentId: requestPerson.employeeDocumentId,
        employeeName: clean(requestData.employeeName, 160),
        employeeAuthUid: requestPerson.authUid,
        identitySchemaVersion: IDENTITY_SCHEMA_VERSION,
        status: 'extra_approved',
        bookingType: 'extra',
        attendanceRequestId: requestRef.id,
        attendanceStatus: 'not_recorded',
        bookedAt: admin.firestore.FieldValue.serverTimestamp(),
        cancelledAt: null,
        cancellationReason: null,
        reminderVersion,
        reminderExpectedSessionStartMs: startsAtMs,
        reminderAt: admin.firestore.Timestamp.fromMillis(startsAtMs - 30 * 60 * 1000),
        reminderState: 'scheduling',
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      transaction.update(session.ref, {
        extraAttendeeCount: admin.firestore.FieldValue.increment(1),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      transaction.set(requestRef, {
        status: 'approved',
        approvedSessionId: session.id,
        decidedAt: admin.firestore.FieldValue.serverTimestamp(),
        decidedBy: actor.employeeIdNormalized,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      return {
        bookingId: bookingRef.id,
        activityId: activity.id,
        sessionId: session.id,
        expectedSessionStartMs: startsAtMs,
        reminderVersion,
      };
    });
    if (reminder) await scheduleBookingReminder(reminder);
    const recipient = legacyOwner || requestPerson;
    if (personDedupeKey(recipient)) {
      await writeNotification({
        ref: db.collection(COLLECTIONS.notifications).doc(deterministicId(
          'educational_attendance_request_decision',
          requestRef.id,
          decision,
          Number(request.submissionVersion || 1),
        )),
        recipient,
        type: 'educational_attendance_request',
        title: clean(activity.data.title, 120),
        body: decision === 'approved'
          ? 'Your Attendance Request was approved.'
          : 'Your Attendance Request was not approved.',
        activityId: activity.id,
        sessionId: requestedSessionId,
        bookingId: reminder?.bookingId || selectedBookingRef?.id || '',
      });
    }
    return { requestId: requestRef.id, status: decision };
  });

  const startEducationalSession = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data);
    const session = await getSession(data?.sessionId);
    const activity = await getActivity(session.data.activityId);
    const operationalLegacy = await operationalLegacyUnique(actor, activity.data);
    assertOperationalAccess(actor, activity.data, operationalLegacy);
    const result = await db.runTransaction(async (transaction) => {
      const [freshActivity, freshSession] = await Promise.all([
        transaction.get(activity.ref),
        transaction.get(session.ref),
      ]);
      const activityData = freshActivity.data() || {};
      const sessionData = freshSession.data() || {};
      assertOperationalAccess(actor, activityData, operationalLegacy);
      if (sessionData.status === 'in_progress' && sessionData.actualStartedAt && !sessionData.actualEndedAt) {
        return { unchanged: true };
      }
      if (sessionData.status !== 'scheduled' || !MUTABLE_ACTIVITY_STATUSES.has(activityData.status)) {
        throw new HttpsError('failed-precondition', 'This Session cannot be started.');
      }
      const startsAtMs = sessionData.startsAt?.toMillis?.() || 0;
      if (!startsAtMs || Date.now() < startsAtMs - 15 * 60 * 1000) {
        throw new HttpsError('failed-precondition', 'Session can be started 15 minutes before its scheduled time.');
      }
      transaction.set(session.ref, {
        status: 'in_progress',
        attendanceOpen: true,
        actualStartedAt: admin.firestore.FieldValue.serverTimestamp(),
        actualStartedBy: personStableKey(actor),
        actualEndedAt: null,
        actualEndedBy: null,
        attendanceOpenedAt: admin.firestore.FieldValue.serverTimestamp(),
        attendanceOpenedBy: personStableKey(actor),
        attendanceClosedAt: null,
        hasRegularSeat: false,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      if (activityData.status !== 'in_progress') {
        transaction.set(activity.ref, {
          status: 'in_progress',
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
      }
      return { unchanged: false };
    });
    return { sessionId: session.id, status: 'in_progress', attendanceOpen: true, ...result };
  });

  function attendanceHistoryPayload({
    activityId,
    sessionId,
    booking,
    previousStatus,
    nextStatus,
    actor,
    method,
    reason = '',
    revision,
    operationId,
    operationType = method,
  }) {
    const resolvedOperationId = clean(operationId, 200) || deterministicOperationId(
      operationType,
      activityId,
      sessionId,
      booking.id,
      revision,
      previousStatus,
      nextStatus,
    );
    const historyId = attendanceHistoryId({
      bookingId: booking.id,
      operationId: resolvedOperationId,
      previousStatus,
      nextStatus,
    });
    return {
      historyId,
      operationId: resolvedOperationId,
      data: {
        schemaVersion: ATTENDANCE_HISTORY_SCHEMA_VERSION,
        identitySchemaVersion: IDENTITY_SCHEMA_VERSION,
        activityId,
        sessionId,
        bookingId: booking.id,
        employeeDocumentId: clean(booking.data.employeeDocumentId, 200),
        employeeIdExact: exactEmployeeId(
          booking.data.employeeIdExact
            || booking.data.employeeIdRaw
            || booking.data.employeeId,
        ),
        previousStatus,
        attendanceStatus: nextStatus,
        method,
        operationType,
        operationId: resolvedOperationId,
        reason: clean(reason, 300) || null,
        changedBy: personStableKey(actor),
        changedAt: admin.firestore.FieldValue.serverTimestamp(),
        revision,
      },
    };
  }

  async function applyManualAttendance({
    bookingRef,
    status,
    actor,
    reason = '',
    method = 'manual',
    operationId = '',
  }) {
    const actorLegacyUnique = await legacyIdentityIsUnique(actor);
    await db.runTransaction(async (transaction) => {
      const bookingSnap = await transaction.get(bookingRef);
      if (!bookingSnap.exists || !ACTIVE_BOOKING_STATUSES.has(bookingSnap.data()?.status)) {
        throw new HttpsError('failed-precondition', 'Booking unavailable.');
      }
      const booking = bookingSnap.data() || {};
      const sessionRef = db.collection(COLLECTIONS.sessions).doc(booking.sessionId);
      const activityRef = db.collection(COLLECTIONS.activities).doc(booking.activityId);
      const [freshSession, freshActivity] = await Promise.all([
        transaction.get(sessionRef),
        transaction.get(activityRef),
      ]);
      const sessionData = freshSession.data() || {};
      const activityData = freshActivity.data() || {};
      assertOperationalAccess(actor, activityData, actorLegacyUnique);
      if (['completing', 'completed'].includes(activityData.status)) {
        throw new HttpsError('failed-precondition', 'Attendance is locked after Activity completion.');
      }
      if (sessionData.status === 'ending') {
        throw new HttpsError('failed-precondition', 'Session closure is already in progress.');
      }
      const fullManager = ['owner', 'operation'].includes(actor.role)
        || canManageActivity(actor, activityData, actorLegacyUnique);
      const endedAtMs = sessionData.actualEndedAt?.toMillis?.() || 0;
      if (!fullManager && endedAtMs && Date.now() > endedAtMs + ATTENDANCE_CORRECTION_MS) {
        throw new HttpsError('failed-precondition', 'The attendance correction window has closed.');
      }
      if (!fullManager && sessionData.status !== 'in_progress' && !endedAtMs) {
        throw new HttpsError('failed-precondition', 'Attendance is unavailable.');
      }
      const oldStatus = normalizeAttendanceStatus(booking.attendanceStatus);
      if (oldStatus === status) return;
      const revision = Number(booking.attendanceRevision || 0) + 1;
      const counts = {
        attendedCount: Number(sessionData.attendedCount ?? sessionData.attendanceCount ?? 0),
        attendedHalfCount: Number(sessionData.attendedHalfCount || 0),
        noShowCount: Number(sessionData.noShowCount || 0),
      };
      const counterFor = (value) => value === 'attended'
        ? 'attendedCount'
        : value === 'attended_half'
          ? 'attendedHalfCount'
          : value === 'no_show'
            ? 'noShowCount'
            : '';
      const oldCounter = counterFor(oldStatus);
      const nextCounter = counterFor(status);
      if (oldCounter) counts[oldCounter] = Math.max(counts[oldCounter] - 1, 0);
      if (nextCounter) counts[nextCounter] += 1;
      const evidence = attendanceEvidencePatch({
        status,
        timestamp: admin.firestore.FieldValue.serverTimestamp(),
        actor: personStableKey(actor),
        method,
        reason,
      });
      transaction.set(bookingRef, {
        ...evidence,
        attendanceRevision: revision,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      transaction.set(sessionRef, {
        ...counts,
        attendanceCount: counts.attendedCount,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      const history = attendanceHistoryPayload({
        activityId: activityRef.id,
        sessionId: sessionRef.id,
        booking: { id: bookingRef.id, data: booking },
        previousStatus: oldStatus,
        nextStatus: status,
        actor,
        method,
        reason,
        revision,
        operationId,
        operationType: method === 'qr' ? 'qr' : 'manual',
      });
      const historyRef = activityRef.collection('attendanceHistory').doc(history.historyId);
      transaction.set(historyRef, history.data, { merge: false });
    });
  }

  async function scanSessionBookings(sessionId, visitor) {
    let cursor = null;
    let scanned = 0;
    do {
      let query = db.collection(COLLECTIONS.bookings)
        .where('sessionId', '==', sessionId)
        .orderBy(admin.firestore.FieldPath.documentId(), 'asc')
        .limit(SESSION_END_BATCH_SIZE);
      if (cursor) query = query.startAfter(cursor);
      const page = await query.get();
      if (page.empty) break;
      const result = await visitor(page.docs, cursor);
      scanned += page.size;
      if (scanned > MAX_REPORT_BOOKINGS) {
        throw new HttpsError('resource-exhausted', 'This Session is too large to close safely.');
      }
      cursor = page.docs[page.docs.length - 1];
      if (result === false || page.size < SESSION_END_BATCH_SIZE) break;
    } while (cursor);
    return scanned;
  }

  async function sessionAttendanceSummary(sessionId) {
    const summary = {
      unresolved: 0,
      attended: 0,
      attendedHalf: 0,
      noShow: 0,
    };
    await scanSessionBookings(sessionId, async (docs) => {
      docs.forEach((item) => {
        const booking = item.data() || {};
        if (!ACTIVE_BOOKING_STATUSES.has(booking.status)) return;
        const status = normalizeAttendanceStatus(booking.attendanceStatus);
        if (status === 'attended') summary.attended += 1;
        else if (status === 'attended_half') summary.attendedHalf += 1;
        else if (status === 'no_show') summary.noShow += 1;
        else summary.unresolved += 1;
      });
      return true;
    });
    return summary;
  }

  async function unresolvedSessionAttendanceCount(sessionId) {
    return (await sessionAttendanceSummary(sessionId)).unresolved;
  }

  async function beginSessionEnding({ session, activity, actor, targetStatus }) {
    const operationalLegacy = await operationalLegacyUnique(actor, activity.data);
    const candidateOperationId = sessionEndOperationId({
      sessionId: session.id,
      actualStartedAt: session.data.actualStartedAt?.toMillis?.()
        || timestampIso(session.data.actualStartedAt)
        || '',
      targetStatus,
    });
    return db.runTransaction(async (transaction) => {
      const [freshSession, freshActivity] = await Promise.all([
        transaction.get(session.ref),
        transaction.get(activity.ref),
      ]);
      if (!freshSession.exists || !freshActivity.exists) {
        throw new HttpsError('not-found', 'Session unavailable.');
      }
      const sessionData = freshSession.data() || {};
      const activityData = freshActivity.data() || {};
      assertOperationalAccess(actor, activityData, operationalLegacy);
      if (sessionData.status === 'completed' && sessionData.actualEndedAt) {
        return {
          operationId: clean(sessionData.endOperationId, 200),
          completed: true,
          resumed: true,
        };
      }
      if (activityData.status === 'completing') {
        throw new HttpsError('failed-precondition', 'Activity completion is already in progress.');
      }
      if (sessionData.status === 'ending') {
        if (clean(sessionData.endingTargetStatus, 30) !== targetStatus) {
          throw new HttpsError('failed-precondition', 'Session closure must be resumed.');
        }
        return {
          operationId: clean(sessionData.endOperationId, 200),
          completed: false,
          resumed: true,
        };
      }
      if (sessionData.status !== 'in_progress' || !sessionData.actualStartedAt) {
        throw new HttpsError('failed-precondition', 'Only an active Session can be ended.');
      }
      transaction.set(session.ref, {
        status: 'ending',
        attendanceOpen: false,
        attendanceClosedAt: admin.firestore.FieldValue.serverTimestamp(),
        endingStartedAt: admin.firestore.FieldValue.serverTimestamp(),
        endingStartedBy: personStableKey(actor),
        endingTargetStatus: targetStatus,
        endingProcessedCount: 0,
        endingLastBookingId: '',
        endingStatus: 'processing',
        endingErrorCode: null,
        endOperationId: candidateOperationId,
        hasRegularSeat: false,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      return {
        operationId: candidateOperationId,
        completed: false,
        resumed: false,
      };
    });
  }

  async function processSessionEnding({ session, activity, actor, operationId, targetStatus }) {
    const freshSession = await session.ref.get();
    const stored = freshSession.data() || {};
    let cursor = clean(stored.endingLastBookingId, 200);
    let processed = Number(stored.endingProcessedCount || 0);
    do {
      let query = db.collection(COLLECTIONS.bookings)
        .where('sessionId', '==', session.id)
        .orderBy(admin.firestore.FieldPath.documentId(), 'asc')
        .limit(SESSION_END_BATCH_SIZE);
      if (cursor) query = query.startAfter(cursor);
      const pageResult = await db.runTransaction(async (transaction) => {
        const [sessionSnap, page] = await Promise.all([
          transaction.get(session.ref),
          transaction.get(query),
        ]);
        const sessionData = sessionSnap.data() || {};
        if (sessionData.status === 'completed') {
          return { done: true, cursor, processed, pageSize: 0 };
        }
        if (sessionData.status !== 'ending'
          || clean(sessionData.endOperationId, 200) !== operationId) {
          throw new HttpsError('failed-precondition', 'Session closure must be resumed.');
        }
        const storedCursor = clean(sessionData.endingLastBookingId, 200);
        const storedProcessed = Number(sessionData.endingProcessedCount || 0);
        if (storedCursor !== cursor) {
          return {
            done: false,
            restart: true,
            cursor: storedCursor,
            processed: storedProcessed,
            pageSize: 0,
          };
        }
        if (page.empty) {
          return { done: true, cursor, processed: storedProcessed, pageSize: 0 };
        }
        if (storedProcessed + page.size > MAX_REPORT_BOOKINGS) {
          throw new HttpsError('resource-exhausted', 'This Session is too large to close safely.');
        }
        page.docs.forEach((item) => {
          const booking = item.data() || {};
          if (!ACTIVE_BOOKING_STATUSES.has(booking.status)) return;
          const previousStatus = normalizeAttendanceStatus(booking.attendanceStatus);
          const needsResolution = !attendanceStatusIsResolved(previousStatus);
          const revision = Number(booking.attendanceRevision || 0) + (needsResolution ? 1 : 0);
          const patch = {
            sessionStatus: 'completed',
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          };
          if (needsResolution) {
            Object.assign(patch, attendanceEvidencePatch({
              status: targetStatus,
              timestamp: admin.firestore.FieldValue.serverTimestamp(),
              actor: personStableKey(actor),
              method: 'bulk_end_session',
              reason: 'Session end bulk resolution',
            }), {
              attendanceRevision: revision,
            });
            const history = attendanceHistoryPayload({
              activityId: activity.id,
              sessionId: session.id,
              booking: { id: item.id, data: booking },
              previousStatus,
              nextStatus: targetStatus,
              actor,
              method: 'bulk_end_session',
              operationType: 'bulk_end_session',
              operationId,
              reason: 'Session end bulk resolution',
              revision,
            });
            transaction.set(
              activity.ref.collection('attendanceHistory').doc(history.historyId),
              history.data,
              { merge: false },
            );
          }
          transaction.set(item.ref, patch, { merge: true });
        });
        const lastId = page.docs[page.docs.length - 1].id;
        transaction.set(session.ref, {
          endingProcessedCount: storedProcessed + page.size,
          endingLastBookingId: lastId,
          endingStatus: 'processing',
          endingErrorCode: null,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
        return {
          done: page.size < SESSION_END_BATCH_SIZE,
          cursor: lastId,
          processed: storedProcessed + page.size,
          pageSize: page.size,
        };
      });
      cursor = pageResult.cursor;
      processed = pageResult.processed;
      if (pageResult.done) break;
    } while (cursor);
    return processed;
  }

  async function finalizeSessionEnding({ session, activity, actor, operationId }) {
    const operationalLegacy = await operationalLegacyUnique(actor, activity.data);
    const summary = await sessionAttendanceSummary(session.id);
    if (summary.unresolved) {
      throw new HttpsError('failed-precondition', 'Attendance requires review before completion.');
    }
    await db.runTransaction(async (transaction) => {
      const [freshSession, freshActivity] = await Promise.all([
        transaction.get(session.ref),
        transaction.get(activity.ref),
      ]);
      const sessionData = freshSession.data() || {};
      const activityData = freshActivity.data() || {};
      assertOperationalAccess(actor, activityData, operationalLegacy);
      if (sessionData.status === 'completed' && sessionData.actualEndedAt) return;
      if (sessionData.status !== 'ending'
        || clean(sessionData.endOperationId, 200) !== operationId
        || sessionData.attendanceOpen === true) {
        throw new HttpsError('failed-precondition', 'Session closure must be resumed.');
      }
      transaction.set(session.ref, {
        status: 'completed',
        attendanceOpen: false,
        actualEndedAt: admin.firestore.FieldValue.serverTimestamp(),
        actualEndedBy: personStableKey(actor),
        endingCompletedAt: admin.firestore.FieldValue.serverTimestamp(),
        endingStatus: 'completed',
        endingErrorCode: null,
        endingLastBookingId: null,
        attendedCount: summary.attended,
        attendanceCount: summary.attended,
        attendedHalfCount: summary.attendedHalf,
        noShowCount: summary.noShow,
        hasRegularSeat: false,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
    });
  }

  const endEducationalSession = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data);
    const session = await getSession(data?.sessionId);
    const activity = await getActivity(session.data.activityId);
    await assertOperationalAccessSafe(actor, activity.data);
    if (session.data.status === 'completed' && session.data.actualEndedAt) {
      return {
        sessionId: session.id,
        status: 'completed',
        unchanged: true,
        unresolvedCount: 0,
        endOperationId: clean(session.data.endOperationId, 200),
      };
    }
    const unresolvedBefore = await unresolvedSessionAttendanceCount(session.id);
    const requestedTargetStatus = normalizeAttendanceStatus(data?.bulkAttendanceStatus);
    const targetStatus = session.data.status === 'ending'
      ? normalizeAttendanceStatus(session.data.endingTargetStatus)
      : requestedTargetStatus;
    if (unresolvedBefore && !attendanceStatusIsResolved(targetStatus)) {
      return {
        sessionId: session.id,
        status: 'in_progress',
        reviewRequired: true,
        unresolvedCount: unresolvedBefore,
      };
    }
    const resolvedTarget = attendanceStatusIsResolved(targetStatus) ? targetStatus : 'attended';
    const operation = await beginSessionEnding({
      session,
      activity,
      actor,
      targetStatus: resolvedTarget,
    });
    if (operation.completed) {
      return {
        sessionId: session.id,
        status: 'completed',
        unchanged: true,
        unresolvedCount: 0,
        endOperationId: operation.operationId,
      };
    }
    try {
      const processedCount = await processSessionEnding({
        session,
        activity,
        actor,
        operationId: operation.operationId,
        targetStatus: resolvedTarget,
      });
      await finalizeSessionEnding({
        session,
        activity,
        actor,
        operationId: operation.operationId,
      });
      return {
        sessionId: session.id,
        status: 'completed',
        unchanged: false,
        resumed: operation.resumed,
        unresolvedCount: unresolvedBefore,
        processedCount,
        bulkAttendanceStatus: unresolvedBefore ? resolvedTarget : '',
        endOperationId: operation.operationId,
      };
    } catch (error) {
      await markOperationFailureIfCurrent({
        ref: session.ref,
        expectedStatus: 'ending',
        operationField: 'endOperationId',
        operationId: operation.operationId,
        failurePatch: {
          endingStatus: 'failed',
          endingErrorCode: safeErrorCode(error),
        },
      });
      throw error;
    }
  });

  const setEducationalAttendanceOpen = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data);
    const session = await getSession(data?.sessionId);
    const activity = await getActivity(session.data.activityId);
    await assertOperationalAccessSafe(actor, activity.data);
    const open = data?.open === true;
    await db.runTransaction(async (transaction) => {
      const [freshActivity, freshSession] = await Promise.all([
        transaction.get(activity.ref),
        transaction.get(session.ref),
      ]);
      const activityData = freshActivity.data() || {};
      const sessionData = freshSession.data() || {};
      if (['completing', 'completed', 'cancelled'].includes(activityData.status)
        || ['ending', 'completed', 'cancelled'].includes(sessionData.status)) {
        throw new HttpsError('failed-precondition', 'This session is read-only.');
      }
      if (sessionData.status !== 'in_progress' || !sessionData.actualStartedAt || sessionData.actualEndedAt) {
        throw new HttpsError('failed-precondition', 'Start Session before changing attendance access.');
      }
      transaction.set(session.ref, {
        attendanceOpen: open,
        status: 'in_progress',
        attendanceOpenedAt: open ? admin.firestore.FieldValue.serverTimestamp() : sessionData.attendanceOpenedAt || null,
        attendanceOpenedBy: open ? personStableKey(actor) : sessionData.attendanceOpenedBy || '',
        attendanceClosedAt: open ? null : admin.firestore.FieldValue.serverTimestamp(),
        hasRegularSeat: false,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
    });
    return { sessionId: session.id, attendanceOpen: open };
  });

  const getEducationalSessionQr = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data);
    const session = await getSession(data?.sessionId);
    const activity = await getActivity(session.data.activityId);
    await assertOperationalAccessSafe(actor, activity.data);
    if (!qrAccessAllowed(activity.data.status, session.data.status)) {
      throw new HttpsError('failed-precondition', 'QR is unavailable for this session.');
    }
    const secret = await ensureQrSecret(session, actor, false);
    return {
      qrPayload: qrPayload(session.id, secret.token, secret.version),
      qrTokenVersion: secret.version,
      activity: activityResponse(activity.id, activity.data),
      session: sessionResponse(session.id, session.data),
    };
  });

  const regenerateEducationalSessionQr = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data);
    const session = await getSession(data?.sessionId);
    const activity = await getActivity(session.data.activityId);
    await assertOperationalAccessSafe(actor, activity.data);
    if (!qrAccessAllowed(activity.data.status, session.data.status)) {
      throw new HttpsError('failed-precondition', 'QR is unavailable for this session.');
    }
    const secret = await ensureQrSecret(session, actor, true);
    return {
      qrPayload: qrPayload(session.id, secret.token, secret.version),
      qrTokenVersion: secret.version,
      activity: activityResponse(activity.id, activity.data),
      session: sessionResponse(session.id, session.data),
    };
  });

  const checkInEducationalSession = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data);
    const parsed = parseQrPayload(data?.qrPayload);
    if (!parsed) throw new HttpsError('invalid-argument', 'QR code is invalid.');
    const requestedActivityId = clean(data?.activityId, 200);
    const requestedSessionId = clean(data?.sessionId, 200);
    const requestedBookingId = clean(data?.bookingId, 200);
    if (requestedSessionId && parsed.sessionId !== requestedSessionId) {
      throw new HttpsError('failed-precondition', 'This QR belongs to another session.');
    }
    const session = await getSession(parsed.sessionId);
    const activityId = clean(session.data.activityId, 200);
    if (requestedActivityId && activityId !== requestedActivityId) {
      throw new HttpsError('failed-precondition', 'This QR belongs to another session.');
    }
    const activity = await getActivity(activityId);
    const secretRef = db.collection(COLLECTIONS.secrets).doc(session.id);
    const resolvedBooking = await resolveActorEducationalDocument({
      collectionName: COLLECTIONS.bookings,
      activityId: activity.id,
      actor,
      explicitDocumentId: requestedBookingId,
    });
    if (!resolvedBooking) {
      throw new HttpsError('failed-precondition', 'No booking found for this session.');
    }
    const bookingRef = resolvedBooking.ref;
    const resolvedBookingData = resolvedBooking.data() || {};
    const bookingIdentityVersion = Number(
      resolvedBookingData.identitySchemaVersion
        || resolvedBookingData.employeeIdentitySchemaVersion
        || 1,
    );
    const bookingLegacyOwner = bookingIdentityVersion < IDENTITY_SCHEMA_VERSION
      ? await resolveLegacyIdentityOwner(
        resolvedBookingData.employeeIdLegacyNormalized
          || resolvedBookingData.employeeIdNormalized
          || resolvedBookingData.employeeId,
      )
      : null;
    if (bookingIdentityVersion < IDENTITY_SCHEMA_VERSION && !bookingLegacyOwner) {
      throw new HttpsError('failed-precondition', 'This booking cannot be matched safely.');
    }
    if (requestedBookingId && requestedBookingId !== bookingRef.id) {
      throw new HttpsError('failed-precondition', 'No booking found for this session.');
    }
    const result = await db.runTransaction(async (transaction) => {
      const [freshActivity, freshSession, secretSnap, bookingSnap] = await Promise.all([
        transaction.get(activity.ref),
        transaction.get(session.ref),
        transaction.get(secretRef),
        transaction.get(bookingRef),
      ]);
      const activityData = freshActivity.data() || {};
      const sessionData = freshSession.data() || {};
      const secret = secretSnap.exists ? secretSnap.data() || {} : {};
      const booking = bookingSnap.exists ? bookingSnap.data() || {} : {};
      if (Number(secret.qrTokenVersion) !== parsed.version || Number(sessionData.qrTokenVersion) !== parsed.version) throw new HttpsError('failed-precondition', 'QR code has been replaced.');
      const suppliedHash = Buffer.from(hash(parsed.token));
      const storedHash = Buffer.from(clean(secret.tokenHash, 64));
      if (suppliedHash.length !== storedHash.length || !crypto.timingSafeEqual(suppliedHash, storedHash)) throw new HttpsError('invalid-argument', 'QR code is invalid.');
      const eligibility = qrCheckInEligibility({
        activity: activityData,
        session: sessionData,
        booking,
        bookingExists: bookingSnap.exists,
        actor,
        legacyOwner: bookingLegacyOwner,
        activityId: activity.id,
        sessionId: session.id,
        nowMs: Date.now(),
      });
      if (eligibility.error) {
        throw new HttpsError('failed-precondition', eligibility.error);
      }
      if (eligibility.alreadyPresent) {
        return {
          alreadyPresent: true,
          checkedInAt: timestampIso(booking.checkedInAt || booking.attendanceRecordedAt),
        };
      }
      const revision = Number(booking.attendanceRevision || 0) + 1;
      transaction.set(bookingRef, {
        ...attendanceEvidencePatch({
          status: 'attended',
          timestamp: admin.firestore.FieldValue.serverTimestamp(),
          actor: personStableKey(actor),
          method: 'qr',
        }),
        checkedInAt: admin.firestore.FieldValue.serverTimestamp(),
        attendanceRevision: revision,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      transaction.update(session.ref, {
        attendedCount: admin.firestore.FieldValue.increment(1),
        attendanceCount: admin.firestore.FieldValue.increment(1),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      const history = attendanceHistoryPayload({
        activityId: activity.id,
        sessionId: session.id,
        booking: { id: bookingRef.id, data: booking },
        previousStatus: normalizeAttendanceStatus(booking.attendanceStatus),
        nextStatus: 'attended',
        actor,
        method: 'qr',
        operationType: 'qr',
        operationId: deterministicOperationId(
          'educational_qr_attendance',
          session.id,
          bookingRef.id,
          parsed.version,
        ),
        revision,
      });
      transaction.set(
        activity.ref.collection('attendanceHistory').doc(history.historyId),
        history.data,
        { merge: false },
      );
      return {
        alreadyPresent: false,
        checkedInAt: new Date().toISOString(),
      };
    });
    console.log('educational_qr_check_in_completed', {
      activityId: activity.id,
      sessionId: session.id,
      bookingId: bookingRef.id,
      alreadyPresent: result.alreadyPresent,
    });
    return {
      activityId: activity.id,
      sessionId: session.id,
      bookingId: bookingRef.id,
      attendanceStatus: 'attended',
      alreadyPresent: result.alreadyPresent,
      checkedInAt: result.checkedInAt,
    };
  });

  const updateEducationalManualAttendance = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data);
    const bookingRef = db.collection(COLLECTIONS.bookings).doc(clean(data?.bookingId, 200));
    const rawStatus = clean(data?.attendanceStatus, 30);
    if (!ATTENDANCE_STATUSES.has(rawStatus)) throw new HttpsError('invalid-argument', 'Select an attendance status.');
    const status = normalizeAttendanceStatus(rawStatus);
    await applyManualAttendance({
      bookingRef,
      status,
      actor,
      reason: clean(data?.reason, 300),
    });
    return { bookingId: bookingRef.id, attendanceStatus: status };
  });

  const sendEducationalMandatoryAnnouncement = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data);
    assertManager(actor);
    const activityId = clean(data?.activityId, 200);
    if (!activityId) throw new HttpsError('invalid-argument', 'Activity unavailable.');
    const activityRef = db.collection(COLLECTIONS.activities).doc(activityId);
    const managerLegacyUnique = actor.role === 'line_manager'
      ? await legacyIdentityIsUnique(actor)
      : false;
    const campaignId = `mandatory_${activityId}`;
    const leaseExpiresAt = admin.firestore.Timestamp.fromMillis(Date.now() + 10 * 60 * 1000);
    const campaignActivityData = await db.runTransaction(async (transaction) => {
      const freshActivity = await transaction.get(activityRef);
      if (!freshActivity.exists) throw new HttpsError('not-found', 'Activity unavailable.');
      const activityData = freshActivity.data() || {};
      if (!canManageActivity(actor, activityData, managerLegacyUnique)) {
        throw new HttpsError('permission-denied', 'Access restricted.');
      }
      if (activityData.status === 'completing') {
        throw new HttpsError('failed-precondition', 'Activity completion is already in progress.');
      }
      if (activityData.activityType !== 'mandatory' || activityData.status !== 'published') {
        throw new HttpsError(
          'failed-precondition',
          'Only a published Mandatory activity can send this notification.',
        );
      }
      if (activityData.mandatoryNotificationSentAt
        || activityData.mandatoryNotificationCampaignStatus === 'completed') {
        throw new HttpsError('already-exists', 'Mandatory notification has already been sent.');
      }
      const activeLease = activityData.mandatoryNotificationCampaignStatus === 'processing'
        && (activityData.mandatoryNotificationLeaseExpiresAt?.toMillis?.() || 0) > Date.now();
      if (activeLease) {
        throw new HttpsError('aborted', 'Mandatory notification is already being sent.');
      }
      transaction.set(activityRef, {
        mandatoryNotificationCampaignId: campaignId,
        mandatoryNotificationCampaignStatus: 'processing',
        mandatoryNotificationStartedBy: personStableKey(actor),
        mandatoryNotificationStartedAt: activityData.mandatoryNotificationStartedAt
          || admin.firestore.FieldValue.serverTimestamp(),
        mandatoryNotificationLeaseExpiresAt: leaseExpiresAt,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      return activityData;
    });
    let cursor = null;
    let recipients = 0;
    do {
      let employeeQuery = db.collection('employees')
        .orderBy(admin.firestore.FieldPath.documentId())
        .limit(300);
      if (cursor) employeeQuery = employeeQuery.startAfter(cursor);
      const employeeSnap = await employeeQuery.get();
      if (employeeSnap.empty) break;
      const writer = db.bulkWriter();
      employeeSnap.docs.forEach((employeeDoc) => {
        const employee = employeeDoc.data() || {};
        const access = evaluateEmployeeAccess(employee, todayIsoRiyadh());
        if (!access.allowed || !audienceMatches(campaignActivityData.audienceKeys, employee)) return;
        const recipient = personIdentity({
          ...employee,
          employeeDocumentId: employeeDoc.id,
          employeeIdExact: employee.employeeIdExact || employee.employeeIdRaw || employee.employeeId,
        });
        const recipientKey = personDedupeKey(recipient);
        if (!recipientKey) return;
        const notificationRef = db.collection(COLLECTIONS.notifications).doc(
          deterministicId(campaignId, recipientKey),
        );
        writeNotification({
          ref: { set: (payload) => writer.set(notificationRef, payload, { merge: false }) },
          recipient,
          type: 'educational_activity',
          title: campaignActivityData.title,
          body: 'A mandatory educational activity is available.',
          activityId,
        });
        recipients += 1;
      });
      await writer.close();
      cursor = employeeSnap.docs[employeeSnap.docs.length - 1];
      if (employeeSnap.size < 300) break;
    } while (cursor);
    const finalized = await db.runTransaction(async (transaction) => {
      const freshActivity = await transaction.get(activityRef);
      if (!freshActivity.exists) return false;
      const activityData = freshActivity.data() || {};
      const currentCampaign = clean(activityData.mandatoryNotificationCampaignId, 200);
      if (activityData.status !== 'published'
        || activityData.activityType !== 'mandatory'
        || currentCampaign !== campaignId
        || activityData.mandatoryNotificationCampaignStatus !== 'processing') {
        if (currentCampaign === campaignId
          && activityData.mandatoryNotificationCampaignStatus === 'processing') {
          transaction.set(activityRef, {
            mandatoryNotificationCampaignStatus: 'interrupted',
            mandatoryNotificationLeaseExpiresAt: null,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          }, { merge: true });
        }
        return false;
      }
      transaction.set(activityRef, {
        mandatoryNotificationSentAt: admin.firestore.FieldValue.serverTimestamp(),
        mandatoryNotificationCampaignId: campaignId,
        mandatoryNotificationCampaignStatus: 'completed',
        mandatoryNotificationRecipientCount: recipients,
        mandatoryNotificationLeaseExpiresAt: null,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      return true;
    });
    if (!finalized) {
      throw new HttpsError(
        'failed-precondition',
        'The Activity changed while the mandatory announcement was being sent.',
      );
    }
    return { activityId, recipientCount: recipients, completed: true };
  });

  async function updateRelatedBookings({
    field,
    value,
    activityStatus,
    sessionStatus,
    cancellationReason,
    actor,
  }) {
    let cursor = null;
    let updated = 0;
    const writer = db.bulkWriter();
    do {
      let relatedQuery = db.collection(COLLECTIONS.bookings)
        .where(field, '==', value)
        .orderBy(admin.firestore.FieldPath.documentId())
        .limit(200);
      if (cursor) relatedQuery = relatedQuery.startAfter(cursor);
      const page = await relatedQuery.get();
      if (page.empty) break;
      page.docs.forEach((item) => {
        const booking = item.data() || {};
        if (!ACTIVE_BOOKING_STATUSES.has(booking.status)) return;
        const cancelling = Boolean(cancellationReason);
        writer.set(item.ref, {
          ...(cancelling ? {
            status: 'cancelled',
            cancellationReason,
            cancelledAt: admin.firestore.FieldValue.serverTimestamp(),
            cancelledBy: actor.employeeIdNormalized,
          } : {}),
          ...(activityStatus ? { activityStatus } : {}),
          ...(sessionStatus ? { sessionStatus } : {}),
          reminderVersion: Number(booking.reminderVersion || 1) + 1,
          reminderState: cancelling ? 'cancelled' : 'completed',
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
        if (cancelling && booking.bookingType === 'extra') {
          const attendanceRequestId = clean(booking.attendanceRequestId, 200);
          if (attendanceRequestId) {
            const requestRef = db.collection(COLLECTIONS.requests).doc(attendanceRequestId);
            writer.set(requestRef, {
              status: 'cancelled',
              cancelledReason: cancellationReason,
              updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            }, { merge: true });
          }
        }
        updated += 1;
      });
      cursor = page.docs[page.docs.length - 1];
      if (page.size < 200) break;
    } while (cursor);
    await writer.close();
    return updated;
  }

  async function loadAudienceSnapshotMembers(activity) {
    const expectedChunks = Math.max(Number(activity.data.audienceSnapshotChunkCount || 0), 0);
    if (!expectedChunks) return [];
    const snapshot = await activity.ref.collection('audienceSnapshots')
      .where('schemaVersion', '==', AUDIENCE_SNAPSHOT_SCHEMA_VERSION)
      .orderBy('chunkIndex', 'asc')
      .limit(expectedChunks)
      .get();
    return snapshot.docs.flatMap((item) => (
      Array.isArray(item.data()?.members) ? item.data().members : []
    ));
  }

  function reportPersonKey(value = {}) {
    const authUid = clean(value.employeeAuthUid || value.authUid, 200);
    if (authUid) return `employeeAuth:${authUid}`;
    const documentId = clean(value.employeeDocumentId, 200);
    if (documentId) return `employeeDoc:${documentId}`;
    const exact = exactEmployeeId(
      value.employeeIdExact || value.employeeIdRaw || value.employeeId,
    );
    return exact ? `employeeExact:${exact}` : '';
  }

  function buildEducationalReportData({
    activity,
    sessions,
    bookings,
    audienceMembers,
    final,
    generatedAt = new Date().toISOString(),
    completionOperationId = '',
  }) {
    const sessionById = new Map(sessions.map((session) => [session.id, session]));
    const audienceByKey = new Map();
    const people = new Map();
    const addPerson = (value, snapshotMember = false) => {
      const key = reportPersonKey(value);
      if (!key) return null;
      if (!people.has(key)) {
        people.set(key, {
          key,
          employeeDocumentId: clean(value.employeeDocumentId, 200),
          employeeId: exactEmployeeId(
            value.employeeIdExact || value.employeeIdRaw || value.employeeId,
          ),
          employeeName: clean(value.fullName || value.employeeName, 160),
          snapshotMember,
          targetReason: clean(value.targetReason, 120),
          bookings: [],
        });
      } else if (snapshotMember) {
        people.get(key).snapshotMember = true;
        people.get(key).targetReason = clean(value.targetReason, 120);
      }
      if (snapshotMember) audienceByKey.set(key, people.get(key));
      return people.get(key);
    };
    if (activity.data.activityType === 'mandatory') {
      audienceMembers.forEach((member) => addPerson(member, true));
    }
    bookings.forEach((booking) => {
      const person = addPerson(booking, false);
      if (person) person.bookings.push(booking);
    });
    const rows = Array.from(people.values()).map((person) => {
      const active = person.bookings.filter((booking) => ACTIVE_BOOKING_STATUSES.has(booking.status));
      const cancelled = person.bookings.filter((booking) => booking.status === 'cancelled');
      const outcome = reportOutcome(active.map((booking) => booking.attendanceStatus));
      const attendanceStatus = outcome !== 'not_recorded'
        ? outcome
        : active.length
          ? 'not_recorded'
          : cancelled.length
            ? 'cancelled_booking'
            : 'not_registered';
      const sessionIds = active.map((booking) => clean(booking.sessionId, 200)).filter(Boolean);
      const primaryBooking = active[0] || cancelled[0] || {};
      const primarySession = sessionById.get(clean(primaryBooking.sessionId, 200)) || {};
      return {
        employeeId: person.employeeId,
        employeeName: person.employeeName,
        attendanceStatus,
        targeted: person.snapshotMember,
        targetReason: person.targetReason,
        bookingType: active.some((booking) => booking.bookingType === 'extra')
          ? 'extra'
          : active.length
            ? 'regular'
            : '',
        bookingStatus: clean(primaryBooking.status, 30),
        sessionDateKey: clean(primarySession.sessionDateKey, 10),
        scheduledStart: timestampIso(primarySession.startsAt),
        scheduledEnd: timestampIso(primarySession.endsAt),
        actualStart: timestampIso(primarySession.actualStartedAt),
        actualEnd: timestampIso(primarySession.actualEndedAt),
        attendanceMethod: clean(primaryBooking.attendanceMethod, 40),
        checkedInAt: timestampIso(primaryBooking.checkedInAt),
        attendanceRecordedAt: timestampIso(primaryBooking.attendanceRecordedAt),
        attendanceRecordedBy: clean(primaryBooking.attendanceRecordedBy, 200),
        cancellationState: cancelled.length ? 'cancelled' : '',
        extraApprovalState: active.some((booking) => booking.status === 'extra_approved')
          ? 'approved'
          : '',
        organizerContext: clean(activity.data.organizer?.fullName, 160),
        rowSchemaVersion: REPORT_SCHEMA_VERSION,
        sessionIds,
        sessionLabels: sessionIds.map((id) => {
          const session = sessionById.get(id);
          return session ? `${clean(session.sessionDateKey, 10)} ${timestampIso(session.startsAt) || ''}`.trim() : '';
        }).filter(Boolean),
      };
    }).sort((left, right) => left.employeeName.localeCompare(right.employeeName)
      || left.employeeId.localeCompare(right.employeeId));
    const counts = {
      total: rows.length,
      attended: rows.filter((row) => row.attendanceStatus === 'attended').length,
      attendedHalf: rows.filter((row) => row.attendanceStatus === 'attended_half').length,
      noShow: rows.filter((row) => row.attendanceStatus === 'no_show').length,
      notRecorded: rows.filter((row) => row.attendanceStatus === 'not_recorded').length,
      notRegistered: rows.filter((row) => row.attendanceStatus === 'not_registered').length,
      cancelledBooking: rows.filter((row) => row.attendanceStatus === 'cancelled_booking').length,
      regularBookings: rows.filter((row) => row.bookingType === 'regular').length,
      extraBookings: rows.filter((row) => row.bookingType === 'extra').length,
      legacyReview: rows.filter((row) => row.attendanceStatus === 'excused_legacy').length,
    };
    const sessionRows = sessions.map((session) => {
      const activeBookings = bookings.filter((booking) =>
        clean(booking.sessionId, 200) === session.id && ACTIVE_BOOKING_STATUSES.has(booking.status));
      const statuses = activeBookings.map((booking) => normalizeAttendanceStatus(booking.attendanceStatus));
      return {
        sessionId: session.id,
        sessionDateKey: clean(session.sessionDateKey, 10),
        startsAt: timestampIso(session.startsAt),
        endsAt: timestampIso(session.endsAt),
        actualStartedAt: timestampIso(session.actualStartedAt),
        actualEndedAt: timestampIso(session.actualEndedAt),
        status: clean(session.status, 30),
        deliveryMode: clean(session.deliveryMode || activity.data.deliveryMode, 20),
        location: clean(session.location || activity.data.location, 300),
        organizerName: clean(
          session.organizer?.fullName || activity.data.organizer?.fullName,
          160,
        ),
        speakerNames: Array.isArray(session.speakerNames)
          ? session.speakerNames.map((value) => clean(value, 160)).filter(Boolean)
          : [],
        capacity: Math.max(Number(session.capacity || 0), 0),
        bookedCount: activeBookings.filter((booking) => booking.bookingType !== 'extra').length,
        extraCount: activeBookings.filter((booking) => booking.bookingType === 'extra').length,
        attendedCount: statuses.filter((status) => status === 'attended').length,
        attendedHalfCount: statuses.filter((status) => status === 'attended_half').length,
        noShowCount: statuses.filter((status) => status === 'no_show').length,
        notRecordedCount: statuses.filter((status) =>
          ['not_recorded', 'excused_legacy'].includes(status)).length,
        cancelledBookingCount: bookings.filter((booking) =>
          clean(booking.sessionId, 200) === session.id && booking.status === 'cancelled').length,
      };
    });
    const audienceSource = activity.data.activityType === 'mandatory'
      ? Array.from(audienceByKey.values())
      : Array.from(people.values()).filter((person) => person.bookings.length);
    const audienceRows = audienceSource.map((person) => {
      const row = rows.find((item) => item.employeeId === person.employeeId
        && item.employeeName === person.employeeName);
      return {
        employeeId: person.employeeId,
        employeeName: person.employeeName,
        targetReason: person.targetReason,
        registrationOutcome: row?.bookingStatus || 'not_registered',
        attendanceOutcome: row?.attendanceStatus || 'not_registered',
        sessionLabel: row?.sessionLabels?.[0] || '',
        bookingType: row?.bookingType || '',
      };
    });
    const participantDenominator = counts.attended + counts.attendedHalf + counts.noShow;
    const participantAttendancePercentage = attendancePercentage({
      attended: counts.attended,
      attendedHalf: counts.attendedHalf,
      denominator: participantDenominator,
    });
    const targetedRows = rows.filter((row) => row.targeted);
    const targetedAttended = targetedRows.filter((row) => row.attendanceStatus === 'attended').length;
    const targetedAttendedHalf = targetedRows
      .filter((row) => row.attendanceStatus === 'attended_half').length;
    const targetAudienceAttendancePercentage = activity.data.activityType === 'mandatory'
      ? attendancePercentage({
        attended: targetedAttended,
        attendedHalf: targetedAttendedHalf,
        denominator: targetedRows.length,
      })
      : null;
    return {
      schemaVersion: REPORT_SCHEMA_VERSION,
      activity: {
        id: activity.id,
        title: clean(activity.data.title, 120),
        activityType: clean(activity.data.activityType, 20),
        classification: clean(activity.data.classification || 'General Education', 120),
        status: final ? 'completed' : clean(activity.data.status, 30),
        deliveryMode: clean(activity.data.deliveryMode, 20),
        speakerType: clean(activity.data.speakerType, 20),
        internalSpeakerNames: normalizePeople(activity.data.speakers)
          .map((person) => person.fullName),
        externalSpeakers: normalizeExternalSpeakers(activity.data.externalSpeakers),
        organizerName: clean(activity.data.organizer?.fullName, 160),
        location: clean(activity.data.location, 300),
        meetingLinkPresent: !!clean(activity.data.meetingLink, 600),
        startDateKey: clean(activity.data.startDateKey, 10),
        endDateKey: clean(activity.data.endDateKey, 10),
        sessionCount: sessions.length,
        audienceSnapshotCount: Math.max(Number(activity.data.audienceSnapshotCount || 0), 0),
      },
      final,
      reportStatus: final ? 'final' : 'in_progress',
      completionOperationId: clean(completionOperationId, 200),
      generatedAt,
      completedAt: final ? timestampIso(activity.data.completedAt) : null,
      attendancePercentage: activity.data.activityType === 'mandatory'
        ? targetAudienceAttendancePercentage
        : participantAttendancePercentage,
      targetAudienceAttendancePercentage,
      participantAttendancePercentage,
      counts,
      attendanceRows: rows,
      sessionRows,
      audienceRows,
    };
  }

  async function buildEducationalReport(activity, options = {}) {
    const final = options.final === true;
    const [sessionsSnap, bookingsSnap, audienceMembers] = await Promise.all([
      db.collection(COLLECTIONS.sessions)
        .where('activityId', '==', activity.id)
        .orderBy('startsAt', 'asc')
        .limit(MAX_SESSIONS_PER_ACTIVITY + 1)
        .get(),
      db.collection(COLLECTIONS.bookings)
        .where('activityId', '==', activity.id)
        .limit(MAX_REPORT_BOOKINGS + 1)
        .get(),
      activity.data.activityType === 'mandatory'
        ? loadAudienceSnapshotMembers(activity)
        : Promise.resolve([]),
    ]);
    if (sessionsSnap.size > MAX_SESSIONS_PER_ACTIVITY || bookingsSnap.size > MAX_REPORT_BOOKINGS) {
      throw new HttpsError('resource-exhausted', 'This report is too large to load safely.');
    }
    const sessions = sessionsSnap.docs.map((item) => ({ id: item.id, ...(item.data() || {}) }));
    const bookings = bookingsSnap.docs.map((item) => ({ id: item.id, ...(item.data() || {}) }));
    return buildEducationalReportData({
      activity,
      sessions,
      bookings,
      audienceMembers,
      final,
      generatedAt: options.generatedAt || new Date().toISOString(),
      completionOperationId: options.completionOperationId || '',
    });
  }

  async function writeCompletionReport(activity, actor, completionOperationId) {
    const reportId = `final_${completionOperationId}`;
    const finalRef = activity.ref.collection('reports').doc(reportId);
    const operationRef = completionOperationRef(activity.ref, completionOperationId);
    const existing = await finalRef.get();
    if (existing.exists
      && existing.data()?.status === 'complete'
      && clean(existing.data()?.completionOperationId, 200) === completionOperationId
      && Array.isArray(existing.data()?.chunkManifest)
      && clean(existing.data()?.chunkManifestHash, 64)) {
      return { reportId, metadata: existing.data() || {} };
    }
    const freshActivity = await activity.ref.get();
    const activityData = freshActivity.data() || activity.data;
    assertCompletionOperationCurrent(activityData, completionOperationId);
    const generatedAt = timestampIso(activityData.completionStartedAt) || new Date().toISOString();
    const report = await buildEducationalReport(
      { ...activity, data: activityData },
      { final: true, generatedAt, completionOperationId },
    );
    const chunkCount = Math.max(
      Math.ceil(report.attendanceRows.length / REPORT_ROW_CHUNK_SIZE),
      Math.ceil(report.audienceRows.length / REPORT_ROW_CHUNK_SIZE),
      1,
    );
    const chunkIds = Array.from({ length: chunkCount }, (_, index) => reportChunkId(reportId, index));
    const chunkManifest = [];
    for (let offset = 0; offset < chunkCount; offset += 400) {
      const batch = db.batch();
      for (let index = offset; index < Math.min(offset + 400, chunkCount); index += 1) {
        const attendanceRows = report.attendanceRows.slice(
          index * REPORT_ROW_CHUNK_SIZE,
          (index + 1) * REPORT_ROW_CHUNK_SIZE,
        );
        const audienceRows = report.audienceRows.slice(
          index * REPORT_ROW_CHUNK_SIZE,
          (index + 1) * REPORT_ROW_CHUNK_SIZE,
        );
        const chunkFingerprint = hash(JSON.stringify({
          activityId: activity.id,
          reportId,
          completionOperationId,
          chunkIndex: index,
          attendanceRows,
          audienceRows,
        }));
        chunkManifest.push({ id: chunkIds[index], fingerprint: chunkFingerprint });
        batch.set(activity.ref.collection('reportChunks').doc(chunkIds[index]), {
          activityId: activity.id,
          reportId,
          completionOperationId,
          schemaVersion: REPORT_SCHEMA_VERSION,
          chunkIndex: index,
          chunkFingerprint,
          attendanceRows,
          audienceRows,
          generatedAt,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: false });
      }
      await batch.commit();
    }
    const chunkManifestHash = hash(JSON.stringify(chunkManifest));
    const fingerprint = hash(JSON.stringify({
      activity: report.activity,
      counts: report.counts,
      sessionRows: report.sessionRows,
      chunkManifestHash,
      completionOperationId,
    }));
    const metadata = {
      activityId: activity.id,
      reportId,
      completionOperationId,
      schemaVersion: REPORT_SCHEMA_VERSION,
      status: 'complete',
      activity: report.activity,
      counts: report.counts,
      attendancePercentage: report.attendancePercentage,
      targetAudienceAttendancePercentage: report.targetAudienceAttendancePercentage,
      participantAttendancePercentage: report.participantAttendancePercentage,
      sessionRows: report.sessionRows,
      chunkIds,
      chunkManifest,
      chunkManifestHash,
      chunkCount,
      rowCount: report.attendanceRows.length,
      audienceRowCount: report.audienceRows.length,
      generatedAt,
      sourceFingerprint: fingerprint,
      generatedBy: personStableKey(actor),
      completedAt: timestampIso(activityData.completedAt),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };
    await finalRef.set(metadata, { merge: false });
    await db.runTransaction(async (transaction) => {
      const [currentActivity, operationSnap] = await Promise.all([
        transaction.get(activity.ref),
        transaction.get(operationRef),
      ]);
      const currentData = currentActivity.data() || {};
      assertCompletionOperationCurrent(currentData, completionOperationId);
      if (!operationSnap.exists) {
        throw new HttpsError('failed-precondition', 'Activity completion must be resumed.');
      }
      transaction.set(operationRef, {
        status: 'report_written',
        reportId,
        reportChunkCount: chunkCount,
        reportManifestHash: chunkManifestHash,
        reportSourceFingerprint: fingerprint,
        reportWrittenAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      transaction.set(activity.ref, {
        completionStatus: 'report_written',
        completionErrorCode: null,
        reportStatus: 'ready',
        finalReportId: reportId,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
    });
    return { reportId, metadata };
  }

  async function scanActivityCompletionVerification(activity) {
    const sessionsSnap = await db.collection(COLLECTIONS.sessions)
      .where('activityId', '==', activity.id)
      .limit(MAX_SESSIONS_PER_ACTIVITY + 1)
      .get();
    if (sessionsSnap.size > MAX_SESSIONS_PER_ACTIVITY) {
      throw new HttpsError(
        'resource-exhausted',
        `Activities can contain up to ${MAX_SESSIONS_PER_ACTIVITY} sessions.`,
      );
    }
    const sessions = sessionsSnap.docs.map((item) => ({ id: item.id, ...(item.data() || {}) }));
    const completedSessionIds = new Set(
      sessions.filter((session) => session.status === 'completed').map((session) => session.id),
    );
    const sessionSummary = {
      total: sessions.length,
      completed: sessions.filter((session) => session.status === 'completed').length,
      cancelled: sessions.filter((session) => session.status === 'cancelled').length,
      inProgress: sessions.filter((session) => session.status === 'in_progress').length,
      ending: sessions.filter((session) => session.status === 'ending').length,
      attendanceOpen: sessions.filter((session) => session.attendanceOpen === true).length,
      unresolvedLifecycle: sessions.filter(
        (session) => !['completed', 'cancelled'].includes(session.status),
      ).length,
    };
    let bookingCursor = null;
    let bookingCount = 0;
    let unresolvedAttendanceCount = 0;
    let legacyReviewCount = 0;
    do {
      let query = db.collection(COLLECTIONS.bookings)
        .where('activityId', '==', activity.id)
        .orderBy(admin.firestore.FieldPath.documentId(), 'asc')
        .limit(SESSION_END_BATCH_SIZE);
      if (bookingCursor) query = query.startAfter(bookingCursor);
      const page = await query.get();
      if (page.empty) break;
      bookingCount += page.size;
      if (bookingCount > MAX_REPORT_BOOKINGS) {
        throw new HttpsError('resource-exhausted', 'This Activity is too large to complete safely.');
      }
      page.docs.forEach((item) => {
        const booking = item.data() || {};
        if (!ACTIVE_BOOKING_STATUSES.has(booking.status)
          || !completedSessionIds.has(clean(booking.sessionId, 200))) return;
        const attendanceStatus = normalizeAttendanceStatus(booking.attendanceStatus);
        if (!attendanceStatusIsResolved(attendanceStatus)) unresolvedAttendanceCount += 1;
        if (attendanceStatus === 'excused_legacy') legacyReviewCount += 1;
      });
      bookingCursor = page.docs[page.docs.length - 1];
      if (page.size < SESSION_END_BATCH_SIZE) break;
    } while (bookingCursor);
    let requestCursor = null;
    let requestCount = 0;
    let pendingRequestCount = 0;
    do {
      let query = db.collection(COLLECTIONS.requests)
        .where('activityId', '==', activity.id)
        .orderBy(admin.firestore.FieldPath.documentId(), 'asc')
        .limit(SESSION_END_BATCH_SIZE);
      if (requestCursor) query = query.startAfter(requestCursor);
      const page = await query.get();
      if (page.empty) break;
      requestCount += page.size;
      if (requestCount > 1000) {
        throw new HttpsError('resource-exhausted', 'This Activity has too many Attendance Requests.');
      }
      page.docs.forEach((item) => {
        if (clean(item.data()?.status, 30) === 'pending') pendingRequestCount += 1;
      });
      requestCursor = page.docs[page.docs.length - 1];
      if (page.size < SESSION_END_BATCH_SIZE) break;
    } while (requestCursor);
    const blockers = [];
    if (!sessions.length) blockers.push('A Session has not been ended.');
    if (sessionSummary.inProgress || sessionSummary.ending) blockers.push('A Session is still in progress.');
    if (sessionSummary.attendanceOpen) blockers.push('Attendance is still open.');
    if (sessionSummary.unresolvedLifecycle) blockers.push('A Session has not been ended.');
    if (unresolvedAttendanceCount) blockers.push('Attendance is not complete.');
    if (pendingRequestCount) blockers.push('Attendance Requests are still pending.');
    return {
      blockers: Array.from(new Set(blockers)),
      sessionSummary,
      bookingCount,
      unresolvedAttendanceCount,
      legacyReviewCount,
      requestCount,
      pendingRequestCount,
      verificationFingerprint: hash(JSON.stringify({
        sessionSummary,
        bookingCount,
        unresolvedAttendanceCount,
        legacyReviewCount,
        requestCount,
        pendingRequestCount,
      })),
    };
  }

  async function beginActivityCompletion(activity, actor) {
    const managerLegacyUnique = actor.role === 'line_manager'
      ? await legacyIdentityIsUnique(actor)
      : false;
    return db.runTransaction(async (transaction) => {
      const freshActivity = await transaction.get(activity.ref);
      if (!freshActivity.exists) throw new HttpsError('not-found', 'Activity unavailable.');
      const activityData = freshActivity.data() || {};
      if (!canManageActivity(actor, activityData, managerLegacyUnique)) {
        throw new HttpsError('permission-denied', 'Access restricted.');
      }
      if (activityData.status === 'completed') {
        return {
          operationId: clean(activityData.completionOperationId, 200),
          reportId: clean(activityData.finalReportId, 200),
          completed: true,
          resumed: true,
        };
      }
      if (activityData.status === 'completing') {
        const operationId = clean(activityData.completionOperationId, 200);
        if (!operationId) {
          throw new HttpsError('failed-precondition', 'Activity completion must be resumed.');
        }
        return {
          operationId,
          reportId: clean(activityData.finalReportId, 200),
          completed: false,
          resumed: true,
        };
      }
      if (!ACTIVE_ACTIVITY_STATUSES.has(activityData.status)) {
        throw new HttpsError('failed-precondition', 'Activity status cannot be completed.');
      }
      if (activityData.mandatoryNotificationCampaignStatus === 'processing') {
        throw new HttpsError(
          'failed-precondition',
          'Mandatory announcement is still being sent.',
        );
      }
      const sourceVersion = timestampIso(activityData.updatedAt)
        || timestampIso(activityData.publishedAt)
        || activity.id;
      const operationId = activityCompletionOperationId({
        activityId: activity.id,
        sourceVersion,
      });
      const reportId = `final_${operationId}`;
      const operationRef = completionOperationRef(activity.ref, operationId);
      transaction.set(operationRef, {
        activityId: activity.id,
        operationId,
        schemaVersion: 1,
        status: 'verifying',
        previousActivityStatus: activityData.status,
        previousReportStatus: clean(activityData.reportStatus, 30) || 'none',
        verificationComplete: false,
        bookingPropagationComplete: false,
        sessionPropagationComplete: false,
        reportVerified: false,
        reportId,
        startedAt: admin.firestore.FieldValue.serverTimestamp(),
        startedBy: personStableKey(actor),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      transaction.set(activity.ref, {
        status: 'completing',
        completionOperationId: operationId,
        completionStartedAt: admin.firestore.FieldValue.serverTimestamp(),
        completionStartedBy: personStableKey(actor),
        completionProcessedBookingCount: 0,
        completionLastBookingId: '',
        completionStatus: 'verifying',
        completionErrorCode: null,
        completionPreviousStatus: activityData.status,
        reportStatus: 'generating',
        finalReportId: reportId,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      return {
        operationId,
        reportId,
        completed: false,
        resumed: false,
      };
    });
  }

  async function verifyActivityCompletion(activity, actor, operationId) {
    const operationRef = completionOperationRef(activity.ref, operationId);
    const existingOperation = await operationRef.get();
    if (existingOperation.exists && existingOperation.data()?.verificationComplete === true) {
      return existingOperation.data() || {};
    }
    const currentActivity = await activity.ref.get();
    assertCompletionOperationCurrent(currentActivity.data() || {}, operationId);
    const verification = await scanActivityCompletionVerification(activity);
    if (verification.blockers.length) {
      await db.runTransaction(async (transaction) => {
        const [freshActivity, operationSnap] = await Promise.all([
          transaction.get(activity.ref),
          transaction.get(operationRef),
        ]);
        const activityData = freshActivity.data() || {};
        if (activityData.status !== 'completing'
          || clean(activityData.completionOperationId, 200) !== operationId) return;
        const operationData = operationSnap.data() || {};
        const previousStatus = ACTIVE_ACTIVITY_STATUSES.has(operationData.previousActivityStatus)
          ? operationData.previousActivityStatus
          : 'published';
        transaction.set(operationRef, {
          status: 'blocked',
          verificationComplete: false,
          blockers: verification.blockers,
          ...verification,
          failedAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
        transaction.set(activity.ref, {
          status: previousStatus,
          completionStatus: 'blocked',
          completionErrorCode: safeErrorCode(verification.blockers[0]),
          reportStatus: operationData.previousReportStatus || 'none',
          finalReportId: null,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
      });
      throw new HttpsError('failed-precondition', verification.blockers[0]);
    }
    await db.runTransaction(async (transaction) => {
      const [freshActivity, operationSnap] = await Promise.all([
        transaction.get(activity.ref),
        transaction.get(operationRef),
      ]);
      const activityData = freshActivity.data() || {};
      assertCompletionOperationCurrent(activityData, operationId);
      transaction.set(operationRef, {
        activityId: activity.id,
        operationId,
        schemaVersion: 1,
        reportId: clean(activityData.finalReportId, 200) || `final_${operationId}`,
        previousActivityStatus: clean(activityData.completionPreviousStatus, 30) || 'in_progress',
        previousReportStatus: 'none',
        startedAt: operationSnap.data()?.startedAt || activityData.completionStartedAt
          || admin.firestore.FieldValue.serverTimestamp(),
        startedBy: operationSnap.data()?.startedBy || activityData.completionStartedBy
          || personStableKey(actor),
        status: 'verified',
        verificationComplete: true,
        ...verification,
        verifiedAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      transaction.set(activity.ref, {
        completionStatus: 'verified',
        completionErrorCode: null,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
    });
    return verification;
  }

  async function processActivityCompletionBookings(activity, operationId) {
    const operationRef = completionOperationRef(activity.ref, operationId);
    const freshActivity = await activity.ref.get();
    const activityData = freshActivity.data() || {};
    if (activityData.status === 'completed') {
      return Number(activityData.completionProcessedBookingCount || 0);
    }
    assertCompletionOperationCurrent(activityData, operationId);
    let cursor = clean(activityData.completionLastBookingId, 200);
    let processed = Number(activityData.completionProcessedBookingCount || 0);
    do {
      let query = db.collection(COLLECTIONS.bookings)
        .where('activityId', '==', activity.id)
        .orderBy(admin.firestore.FieldPath.documentId(), 'asc')
        .limit(SESSION_END_BATCH_SIZE);
      if (cursor) query = query.startAfter(cursor);
      const pageResult = await db.runTransaction(async (transaction) => {
        const [currentActivity, operationSnap, page] = await Promise.all([
          transaction.get(activity.ref),
          transaction.get(operationRef),
          transaction.get(query),
        ]);
        const currentData = currentActivity.data() || {};
        if (currentData.status === 'completed') {
          return { done: true, cursor, processed, pageSize: 0 };
        }
        assertCompletionOperationCurrent(currentData, operationId);
        const operationData = operationSnap.data() || {};
        if (!operationSnap.exists || operationData.verificationComplete !== true) {
          throw new HttpsError('failed-precondition', 'Activity completion must be resumed.');
        }
        const storedCursor = clean(currentData.completionLastBookingId, 200);
        const storedProcessed = Number(currentData.completionProcessedBookingCount || 0);
        if (storedCursor !== cursor) {
          return {
            done: false,
            cursor: storedCursor,
            processed: storedProcessed,
            pageSize: 0,
          };
        }
        if (page.empty) {
          transaction.set(operationRef, {
            bookingPropagationComplete: true,
            bookingProcessedCount: storedProcessed,
            status: 'bookings_propagated',
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          }, { merge: true });
          return { done: true, cursor, processed: storedProcessed, pageSize: 0 };
        }
        if (storedProcessed + page.size > MAX_REPORT_BOOKINGS) {
          throw new HttpsError('resource-exhausted', 'This Activity is too large to complete safely.');
        }
        page.docs.forEach((item) => {
          transaction.set(item.ref, {
            activityStatus: 'completed',
            reminderState: 'completed',
            reminderVersion: Number(item.data()?.reminderVersion || 1) + 1,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          }, { merge: true });
        });
        const lastId = page.docs[page.docs.length - 1].id;
        const done = page.size < SESSION_END_BATCH_SIZE;
        transaction.set(activity.ref, {
          completionProcessedBookingCount: storedProcessed + page.size,
          completionLastBookingId: lastId,
          completionStatus: 'updating_bookings',
          completionErrorCode: null,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
        transaction.set(operationRef, {
          bookingProcessedCount: storedProcessed + page.size,
          bookingLastId: lastId,
          bookingPropagationComplete: done,
          status: done ? 'bookings_propagated' : 'updating_bookings',
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
        return {
          done,
          cursor: lastId,
          processed: storedProcessed + page.size,
          pageSize: page.size,
        };
      });
      cursor = pageResult.cursor;
      processed = pageResult.processed;
      if (pageResult.done) break;
    } while (cursor);
    return processed;
  }

  async function processActivityCompletionSessions(activity, operationId) {
    const operationRef = completionOperationRef(activity.ref, operationId);
    const sessionsQuery = db.collection(COLLECTIONS.sessions)
      .where('activityId', '==', activity.id)
      .limit(MAX_SESSIONS_PER_ACTIVITY + 1);
    return db.runTransaction(async (transaction) => {
      const [freshActivity, operationSnap, sessionsSnap] = await Promise.all([
        transaction.get(activity.ref),
        transaction.get(operationRef),
        transaction.get(sessionsQuery),
      ]);
      const activityData = freshActivity.data() || {};
      assertCompletionOperationCurrent(activityData, operationId);
      const operationData = operationSnap.data() || {};
      if (!operationSnap.exists || operationData.verificationComplete !== true) {
        throw new HttpsError('failed-precondition', 'Activity completion must be resumed.');
      }
      if (sessionsSnap.size > MAX_SESSIONS_PER_ACTIVITY) {
        throw new HttpsError('resource-exhausted', 'This Activity is too large to complete safely.');
      }
      if (sessionsSnap.docs.some((item) => {
        const session = item.data() || {};
        return !['completed', 'cancelled'].includes(session.status) || session.attendanceOpen === true;
      })) {
        throw new HttpsError('failed-precondition', 'A Session has not been ended.');
      }
      sessionsSnap.docs.forEach((item) => transaction.set(item.ref, {
        activityStatus: 'completed',
        hasRegularSeat: false,
        attendanceOpen: false,
        reminderVersion: Number(item.data()?.reminderVersion || 1) + 1,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true }));
      transaction.set(operationRef, {
        sessionPropagationComplete: true,
        sessionProcessedCount: sessionsSnap.size,
        status: 'sessions_propagated',
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      return sessionsSnap.size;
    });
  }

  async function verifyCompletionReportManifest(activity, operationId, reportId) {
    const operationRef = completionOperationRef(activity.ref, operationId);
    const reportRef = activity.ref.collection('reports').doc(reportId);
    const reportSnap = await reportRef.get();
    if (!reportSnap.exists
      || reportSnap.data()?.status !== 'complete'
      || clean(reportSnap.data()?.completionOperationId, 200) !== operationId) {
      throw new HttpsError('failed-precondition', 'Final report generation is incomplete.');
    }
    const reportData = reportSnap.data() || {};
    const chunkManifest = Array.isArray(reportData.chunkManifest)
      ? reportData.chunkManifest.map((item) => ({
        id: clean(item?.id, 200),
        fingerprint: clean(item?.fingerprint, 64),
      })).filter((item) => item.id && item.fingerprint)
      : [];
    if (!chunkManifest.length
      || chunkManifest.length !== Number(reportData.chunkCount || 0)
      || hash(JSON.stringify(chunkManifest)) !== clean(reportData.chunkManifestHash, 64)) {
      throw new HttpsError('failed-precondition', 'Final report generation is incomplete.');
    }
    for (let offset = 0; offset < chunkManifest.length; offset += 25) {
      const current = chunkManifest.slice(offset, offset + 25);
      const chunks = await Promise.all(current.map((item) => (
        activity.ref.collection('reportChunks').doc(item.id).get()
      )));
      chunks.forEach((chunk, index) => {
        const expected = current[index];
        const chunkData = chunk.data() || {};
        if (!chunk.exists
          || clean(chunkData.completionOperationId, 200) !== operationId
          || clean(chunkData.chunkFingerprint, 64) !== expected.fingerprint) {
          throw new HttpsError('failed-precondition', 'Final report generation is incomplete.');
        }
        const actualFingerprint = hash(JSON.stringify({
          activityId: activity.id,
          reportId,
          completionOperationId: operationId,
          chunkIndex: Number(chunkData.chunkIndex || 0),
          attendanceRows: Array.isArray(chunkData.attendanceRows) ? chunkData.attendanceRows : [],
          audienceRows: Array.isArray(chunkData.audienceRows) ? chunkData.audienceRows : [],
        }));
        if (actualFingerprint !== expected.fingerprint) {
          throw new HttpsError('failed-precondition', 'Final report generation is incomplete.');
        }
      });
    }
    await db.runTransaction(async (transaction) => {
      const [freshActivity, operationSnap, freshReport] = await Promise.all([
        transaction.get(activity.ref),
        transaction.get(operationRef),
        transaction.get(reportRef),
      ]);
      const activityData = freshActivity.data() || {};
      assertCompletionOperationCurrent(activityData, operationId);
      if (!operationSnap.exists
        || freshReport.data()?.status !== 'complete'
        || clean(freshReport.data()?.chunkManifestHash, 64)
          !== clean(reportData.chunkManifestHash, 64)) {
        throw new HttpsError('failed-precondition', 'Final report generation is incomplete.');
      }
      transaction.set(operationRef, {
        reportVerified: true,
        reportId,
        reportManifestHash: clean(reportData.chunkManifestHash, 64),
        reportChunkCount: chunkManifest.length,
        status: 'report_verified',
        reportVerifiedAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      transaction.set(activity.ref, {
        completionStatus: 'report_verified',
        reportStatus: 'ready',
        completionErrorCode: null,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
    });
    return clean(reportData.chunkManifestHash, 64);
  }

  async function finalizeActivityCompletion({
    activity,
    actor,
    operationId,
    reportId,
  }) {
    const managerLegacyUnique = actor.role === 'line_manager'
      ? await legacyIdentityIsUnique(actor)
      : false;
    const operationRef = completionOperationRef(activity.ref, operationId);
    const reportRef = activity.ref.collection('reports').doc(reportId);
    await db.runTransaction(async (transaction) => {
      const [freshActivity, operationSnap, reportSnap] = await Promise.all([
        transaction.get(activity.ref),
        transaction.get(operationRef),
        transaction.get(reportRef),
      ]);
      const activityData = freshActivity.data() || {};
      if (!canManageActivity(actor, activityData, managerLegacyUnique)) {
        throw new HttpsError('permission-denied', 'Access restricted.');
      }
      if (activityData.status === 'completed') return;
      assertCompletionOperationCurrent(activityData, operationId);
      const operationData = operationSnap.data() || {};
      const reportData = reportSnap.data() || {};
      if (!operationSnap.exists
        || operationData.verificationComplete !== true
        || Number(operationData.unresolvedAttendanceCount || 0) !== 0
        || Number(operationData.pendingRequestCount || 0) !== 0
        || Number(operationData.sessionSummary?.unresolvedLifecycle || 0) !== 0
        || Number(operationData.sessionSummary?.inProgress || 0) !== 0
        || Number(operationData.sessionSummary?.ending || 0) !== 0
        || Number(operationData.sessionSummary?.attendanceOpen || 0) !== 0
        || operationData.bookingPropagationComplete !== true
        || operationData.sessionPropagationComplete !== true
        || operationData.reportVerified !== true) {
        throw new HttpsError('failed-precondition', 'Activity completion must be resumed.');
      }
      if (!reportSnap.exists
        || reportData.status !== 'complete'
        || clean(reportData.completionOperationId, 200) !== operationId
        || clean(reportData.chunkManifestHash, 64)
          !== clean(operationData.reportManifestHash, 64)) {
        throw new HttpsError('failed-precondition', 'Final report generation is incomplete.');
      }
      transaction.set(activity.ref, {
        status: 'completed',
        completedAt: admin.firestore.FieldValue.serverTimestamp(),
        completionFinishedAt: admin.firestore.FieldValue.serverTimestamp(),
        completionStatus: 'completed',
        completionErrorCode: null,
        completionLastBookingId: null,
        reportStatus: 'frozen',
        finalReportId: reportId,
        statusChangedBy: personStableKey(actor),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      transaction.set(operationRef, {
        status: 'completed',
        completedAt: admin.firestore.FieldValue.serverTimestamp(),
        completedBy: personStableKey(actor),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
    });
  }

  async function markCompletionFailureIfCurrent(activity, operationId, error) {
    const operationRef = completionOperationRef(activity.ref, operationId);
    return db.runTransaction(async (transaction) => {
      const [activitySnap, operationSnap] = await Promise.all([
        transaction.get(activity.ref),
        transaction.get(operationRef),
      ]);
      const activityData = activitySnap.data() || {};
      if (activityData.status !== 'completing'
        || clean(activityData.completionOperationId, 200) !== operationId) return false;
      transaction.set(activity.ref, {
        completionStatus: 'failed',
        completionErrorCode: safeErrorCode(error),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      if (operationSnap.exists) {
        transaction.set(operationRef, {
          status: 'failed',
          errorCode: safeErrorCode(error),
          failedAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
      }
      return true;
    });
  }

  function isCompletionResumeSignal(error) {
    return clean(error?.code, 80) === 'failed-precondition'
      && clean(error?.message, 240) === 'Activity completion must be resumed.';
  }

  async function completedActivityResultIfCurrent(activity, operationId) {
    const [activitySnap, operationSnap] = await Promise.all([
      activity.ref.get(),
      completionOperationRef(activity.ref, operationId).get(),
    ]);
    if (!activitySnap.exists) return null;
    const activityData = activitySnap.data() || {};
    if (activityData.status !== 'completed'
      || clean(activityData.completionOperationId, 200) !== clean(operationId, 200)) {
      return null;
    }
    const operationData = operationSnap.exists ? (operationSnap.data() || {}) : {};
    return {
      activityId: activity.id,
      status: 'completed',
      unchanged: true,
      resumed: true,
      updatedBookings: Number(operationData.bookingProcessedCount || 0),
      updatedSessions: Number(operationData.sessionProcessedCount || 0),
      completionOperationId: clean(activityData.completionOperationId, 200),
      finalReportId: clean(activityData.finalReportId, 200),
    };
  }

  async function completeEducationalActivity(activity, actor) {
    const operation = await beginActivityCompletion(activity, actor);
    if (operation.completed) {
      return {
        activityId: activity.id,
        status: 'completed',
        unchanged: true,
        resumed: true,
        completionOperationId: operation.operationId,
        finalReportId: operation.reportId,
      };
    }

    const maxConcurrencyAttempts = 6;
    for (let attempt = 1; attempt <= maxConcurrencyAttempts; attempt += 1) {
      try {
        await verifyActivityCompletion(activity, actor, operation.operationId);
        await writeCompletionReport(activity, actor, operation.operationId);
        const updatedBookings = await processActivityCompletionBookings(
          activity,
          operation.operationId,
        );
        const updatedSessions = await processActivityCompletionSessions(
          activity,
          operation.operationId,
        );
        await verifyCompletionReportManifest(
          activity,
          operation.operationId,
          operation.reportId,
        );
        await finalizeActivityCompletion({
          activity,
          actor,
          operationId: operation.operationId,
          reportId: operation.reportId,
        });
        return {
          activityId: activity.id,
          status: 'completed',
          unchanged: false,
          resumed: operation.resumed || attempt > 1,
          updatedBookings,
          updatedSessions,
          completionOperationId: operation.operationId,
          finalReportId: operation.reportId,
        };
      } catch (error) {
        const completedResult = await completedActivityResultIfCurrent(
          activity,
          operation.operationId,
        );
        if (completedResult) return completedResult;

        if (isCompletionResumeSignal(error)) {
          const freshActivity = await activity.ref.get();
          const freshData = freshActivity.data() || {};
          const sameOperationId = clean(freshData.completionOperationId, 200)
            === clean(operation.operationId, 200);
          if (freshData.status === 'completed' && sameOperationId) {
            const convergedResult = await completedActivityResultIfCurrent(
              activity,
              operation.operationId,
            );
            if (convergedResult) return convergedResult;
          }
          const sameOperationStillRunning = freshData.status === 'completing'
            && sameOperationId;
          if (sameOperationStillRunning && attempt < maxConcurrencyAttempts) {
            await new Promise((resolve) => setTimeout(resolve, attempt * 25));
            continue;
          }
          if (sameOperationStillRunning) {
            throw new HttpsError(
              'aborted',
              'Activity completion is still in progress. Retry shortly.',
            );
          }
        }

        await markCompletionFailureIfCurrent(activity, operation.operationId, error);
        throw error;
      }
    }

    throw new HttpsError('aborted', 'Activity completion is still in progress. Retry shortly.');
  }

  async function loadFrozenEducationalReport(activity) {
    const reportId = clean(activity.data.finalReportId, 200);
    if (!reportId) return null;
    const finalRef = activity.ref.collection('reports').doc(reportId);
    const finalSnap = await finalRef.get();
    if (!finalSnap.exists || finalSnap.data()?.status !== 'complete') return null;
    const metadata = finalSnap.data() || {};
    const chunkIds = Array.isArray(metadata.chunkIds)
      ? metadata.chunkIds.map((value) => clean(value, 200)).filter(Boolean)
      : [];
    const chunks = await Promise.all(
      chunkIds.map((chunkId) => activity.ref.collection('reportChunks').doc(chunkId).get()),
    );
    if (chunks.some((item) => !item.exists
      || clean(item.data()?.completionOperationId, 200)
        !== clean(metadata.completionOperationId, 200))) {
      throw new HttpsError('failed-precondition', 'Final report generation is incomplete.');
    }
    return {
      schemaVersion: Number(metadata.schemaVersion || REPORT_SCHEMA_VERSION),
      activity: metadata.activity || {},
      final: true,
      reportStatus: 'final',
      completionOperationId: clean(metadata.completionOperationId, 200),
      generatedAt: clean(metadata.generatedAt, 80),
      completedAt: timestampIso(activity.data.completedAt),
      attendancePercentage: Number(metadata.attendancePercentage || 0),
      targetAudienceAttendancePercentage:
        metadata.targetAudienceAttendancePercentage == null
          ? null
          : Number(metadata.targetAudienceAttendancePercentage || 0),
      participantAttendancePercentage: Number(
        metadata.participantAttendancePercentage ?? metadata.attendancePercentage ?? 0,
      ),
      counts: metadata.counts || {},
      sessionRows: Array.isArray(metadata.sessionRows) ? metadata.sessionRows : [],
      attendanceRows: chunks.flatMap((item) => (
        Array.isArray(item.data()?.attendanceRows) ? item.data().attendanceRows : []
      )),
      audienceRows: chunks.flatMap((item) => (
        Array.isArray(item.data()?.audienceRows) ? item.data().audienceRows : []
      )),
    };
  }

  const loadEducationalActivityReport = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data);
    const activity = await getActivity(data?.activityId);
    if (!await canManageActivitySafe(actor, activity.data)) {
      throw new HttpsError('permission-denied', 'Reports are available to the Activity creator, Operation, and Owner.');
    }
    if (activity.data.status === 'completed') {
      const frozen = await loadFrozenEducationalReport(activity);
      if (frozen) return { report: frozen };
    }
    return { report: await buildEducationalReport(activity, { final: false }) };
  });

  const updateEducationalActivityStatus = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data);
    assertManager(actor);
    const activityId = clean(data?.activityId, 200);
    if (!activityId) throw new HttpsError('invalid-argument', 'Activity unavailable.');
    const activityRef = db.collection(COLLECTIONS.activities).doc(activityId);
    const status = clean(data?.status, 30);
    if (!['completed', 'cancelled'].includes(status)) {
      throw new HttpsError('invalid-argument', 'Select a valid activity status.');
    }
    if (status === 'completed') {
      const activity = await getActivity(activityId);
      if (!await canManageActivitySafe(actor, activity.data)) {
        throw new HttpsError('permission-denied', 'Access restricted.');
      }
      return completeEducationalActivity(activity, actor);
    }
    const managerLegacyUnique = actor.role === 'line_manager'
      ? await legacyIdentityIsUnique(actor)
      : false;
    const sessionsQuery = db.collection(COLLECTIONS.sessions)
      .where('activityId', '==', activityId)
      .limit(MAX_SESSIONS_PER_ACTIVITY + 1);
    const claim = await db.runTransaction(async (transaction) => {
      const [freshActivity, sessionsSnap] = await Promise.all([
        transaction.get(activityRef),
        transaction.get(sessionsQuery),
      ]);
      if (!freshActivity.exists) throw new HttpsError('not-found', 'Activity unavailable.');
      const activityData = freshActivity.data() || {};
      if (!canManageActivity(actor, activityData, managerLegacyUnique)) {
        throw new HttpsError('permission-denied', 'Access restricted.');
      }
      if (activityData.status === 'completing') {
        throw new HttpsError('failed-precondition', 'Activity completion is already in progress.');
      }
      if (activityData.status === 'completed') {
        throw new HttpsError('failed-precondition', 'Activity status cannot be changed.');
      }
      if (activityData.mandatoryNotificationCampaignStatus === 'processing') {
        throw new HttpsError(
          'failed-precondition',
          'Mandatory announcement is still being sent.',
        );
      }
      if (sessionsSnap.size > MAX_SESSIONS_PER_ACTIVITY) {
        throw new HttpsError(
          'resource-exhausted',
          `Activities can contain up to ${MAX_SESSIONS_PER_ACTIVITY} sessions.`,
        );
      }
      if (sessionsSnap.docs.some((item) => ['in_progress', 'ending'].includes(item.data()?.status))) {
        throw new HttpsError(
          'failed-precondition',
          'End active Sessions before cancelling this Activity.',
        );
      }
      const unchanged = activityData.status === 'cancelled';
      if (!unchanged && !ACTIVE_ACTIVITY_STATUSES.has(activityData.status)) {
        throw new HttpsError('failed-precondition', 'Activity status cannot be changed.');
      }
      const cancellationOperationId = clean(activityData.cancellationOperationId, 200)
        || deterministicOperationId(
          'educational_activity_cancellation',
          activityId,
          timestampIso(activityData.updatedAt) || activityId,
        );
      transaction.set(activityRef, {
        status: 'cancelled',
        cancelledAt: activityData.cancelledAt || admin.firestore.FieldValue.serverTimestamp(),
        cancellationOperationId,
        statusChangedBy: personStableKey(actor),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        reportStatus: activityData.reportStatus || 'none',
        finalReportId: activityData.finalReportId || null,
      }, { merge: true });
      sessionsSnap.docs.forEach((item) => transaction.set(item.ref, {
        status: 'cancelled',
        activityStatus: 'cancelled',
        hasRegularSeat: false,
        attendanceOpen: false,
        bookedCount: 0,
        extraAttendeeCount: 0,
        reminderVersion: Number(item.data()?.reminderVersion || 1) + 1,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true }));
      return {
        activityData,
        unchanged,
        cancellationOperationId,
        sessionCount: sessionsSnap.size,
      };
    });
    const activity = { ref: activityRef, id: activityId, data: claim.activityData };
    const cancellationRecipients = await notificationRecipients({
      ...claim.activityData,
      id: activityId,
    });
    const updatedBookings = await updateRelatedBookings({
      field: 'activityId',
      value: activityId,
      activityStatus: 'cancelled',
      sessionStatus: 'cancelled',
      cancellationReason: 'activity_cancelled',
      actor,
    });
    await Promise.all(cancellationRecipients.map((recipient) => writeNotification({
      ref: db.collection(COLLECTIONS.notifications).doc(deterministicId(
        'educational_activity_cancelled',
        activityId,
        personDedupeKey(recipient),
      )),
      recipient,
      type: 'educational_activity_cancelled',
      title: clean(claim.activityData.title, 120),
      body: 'This Educational Activity was cancelled.',
      activityId,
    })));
    return {
      activityId,
      status: 'cancelled',
      unchanged: claim.unchanged,
      updatedBookings,
      cancellationOperationId: claim.cancellationOperationId,
    };
  });

  const cancelEducationalSession = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data);
    const session = await getSession(data?.sessionId);
    const activity = await getActivity(session.data.activityId);
    const managerLegacyUnique = actor.role === 'line_manager'
      ? await legacyIdentityIsUnique(actor)
      : false;
    if (!canManageActivity(actor, activity.data, managerLegacyUnique)) {
      throw new HttpsError('permission-denied', 'Access restricted.');
    }
    const cancellationReason = clean(data?.reason, 500) || 'Cancelled by management.';
    const cancellationRecipients = await notificationRecipients(
      { ...activity.data, id: activity.id },
      session.id,
    );
    const attendedBookedQuery = db.collection(COLLECTIONS.bookings)
      .where('sessionId', '==', session.id)
      .where('status', '==', 'booked')
      .where('attendanceRecordedAt', '!=', null)
      .orderBy('attendanceRecordedAt', 'asc')
      .limit(1);
    const attendedExtraQuery = db.collection(COLLECTIONS.bookings)
      .where('sessionId', '==', session.id)
      .where('status', '==', 'extra_approved')
      .where('attendanceRecordedAt', '!=', null)
      .orderBy('attendanceRecordedAt', 'asc')
      .limit(1);
    const unchanged = await db.runTransaction(async (transaction) => {
      const [freshSession, freshActivity, attendedBooked, attendedExtra] = await Promise.all([
        transaction.get(session.ref),
        transaction.get(activity.ref),
        transaction.get(attendedBookedQuery),
        transaction.get(attendedExtraQuery),
      ]);
      if (!freshSession.exists || !freshActivity.exists) {
        throw new HttpsError('not-found', 'Session unavailable.');
      }
      const sessionData = freshSession.data() || {};
      const activityData = freshActivity.data() || {};
      if (!canManageActivity(actor, activityData, managerLegacyUnique)) {
        throw new HttpsError('permission-denied', 'Access restricted.');
      }
      if (sessionData.status === 'cancelled') return true;
      const blocked = sessionCancellationBlockReason({
        session: sessionData,
        activity: activityData,
        hasRecordedAttendance: !attendedBooked.empty || !attendedExtra.empty,
        nowMs: Date.now(),
      });
      if (blocked) throw new HttpsError('failed-precondition', blocked);
      transaction.set(session.ref, {
        status: 'cancelled',
        activityStatus: activityData.status,
        hasRegularSeat: false,
        attendanceOpen: false,
        bookedCount: 0,
        extraAttendeeCount: 0,
        reminderVersion: Number(sessionData.reminderVersion || 1) + 1,
        cancelledAt: admin.firestore.FieldValue.serverTimestamp(),
        cancelledBy: actor.employeeIdNormalized,
        cancellationReason,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      return false;
    });
    const updatedBookings = await updateRelatedBookings({
      field: 'sessionId',
      value: session.id,
      activityStatus: activity.data.status,
      sessionStatus: 'cancelled',
      cancellationReason: 'session_cancelled',
      actor,
    });
    if (!unchanged) {
      await Promise.all(cancellationRecipients.map((recipient) => writeNotification({
        ref: db.collection(COLLECTIONS.notifications).doc(deterministicId(
          'educational_session_cancelled',
          activity.id,
          session.id,
          personDedupeKey(recipient),
        )),
        recipient,
        type: 'educational_session_cancelled',
        title: clean(activity.data.title, 120),
        body: 'This Educational Activity Session was cancelled.',
        activityId: activity.id,
        sessionId: session.id,
      })));
    }
    return { sessionId: session.id, status: 'cancelled', unchanged, updatedBookings };
  });

  async function executeReminder(data) {
    const bookingId = clean(data?.bookingId, 200);
    const activityId = clean(data?.activityId, 200);
    const sessionId = clean(data?.sessionId, 200);
    const expectedSessionStartMs = Number(data?.expectedSessionStartMs);
    const reminderVersion = Number(data?.reminderVersion);
    if (!bookingId || !activityId || !sessionId || !Number.isFinite(expectedSessionStartMs) || !Number.isInteger(reminderVersion)) {
      return { sent: 0, reason: 'invalid_payload' };
    }
    const [bookingSnap, activitySnap, sessionSnap] = await Promise.all([
      db.collection(COLLECTIONS.bookings).doc(bookingId).get(),
      db.collection(COLLECTIONS.activities).doc(activityId).get(),
      db.collection(COLLECTIONS.sessions).doc(sessionId).get(),
    ]);
    if (!bookingSnap.exists || !activitySnap.exists || !sessionSnap.exists) return { sent: 0, reason: 'missing' };
    const booking = bookingSnap.data() || {};
    const activity = activitySnap.data() || {};
    const session = sessionSnap.data() || {};
    if (!ACTIVE_BOOKING_STATUSES.has(booking.status)) return { sent: 0, reason: 'booking_inactive' };
    if (!ACTIVE_ACTIVITY_STATUSES.has(activity.status)) return { sent: 0, reason: 'activity_inactive' };
    if (['cancelled', 'completed'].includes(session.status)) return { sent: 0, reason: 'session_inactive' };
    if (clean(booking.activityId, 200) !== activityId || clean(booking.sessionId, 200) !== sessionId) return { sent: 0, reason: 'stale_booking' };
    if (Number(booking.reminderVersion || 0) !== reminderVersion) return { sent: 0, reason: 'stale_version' };
    if ((session.startsAt?.toMillis?.() || 0) !== expectedSessionStartMs
      || (booking.startsAt?.toMillis?.() || 0) !== expectedSessionStartMs) {
      return { sent: 0, reason: 'stale_time' };
    }
    if (Date.now() >= expectedSessionStartMs) return { sent: 0, reason: 'late' };
    const recipientIdentity = personIdentity(booking, { forWrite: false });
    const recipient = Number(booking.identitySchemaVersion || 1) >= IDENTITY_SCHEMA_VERSION
      ? recipientIdentity
      : await resolveLegacyIdentityOwner(recipientIdentity.employeeIdLegacyNormalized);
    if (!personDedupeKey(recipient)) return { sent: 0, reason: 'missing_recipient' };
    const notificationRef = db.collection(COLLECTIONS.notifications).doc(
      deterministicId('educational_booking_reminder', bookingId, reminderVersion, expectedSessionStartMs),
    );
    await writeNotification({
      ref: notificationRef,
      recipient,
      type: 'educational_session_reminder',
      title: activity.title,
      body: 'Your booked session starts in 30 minutes.',
      activityId,
      sessionId,
      bookingId,
    });
    await bookingSnap.ref.set({
      reminderState: 'completed',
      reminderCompletedAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });
    return { sent: 1 };
  }

  const educationalSessionReminderTask = functionsV1.tasks.taskQueue({
    retryConfig: { maxAttempts: 5, minBackoffSeconds: 60 },
    rateLimits: { maxConcurrentDispatches: 10 },
  }).onDispatch(executeReminder);

  const stageEducationalSessionReminders = functionsV1.pubsub
    .schedule('every day 01:10')
    .timeZone('Asia/Riyadh')
    .onRun(async () => {
      const threshold = admin.firestore.Timestamp.fromMillis(Date.now() + MAX_TASK_SCHEDULE_MS);
      const snap = await db.collection(COLLECTIONS.bookings)
        .where('reminderState', '==', 'staged')
        .where('reminderAt', '<=', threshold)
        .orderBy('reminderAt', 'asc')
        .limit(200)
        .get();
      await Promise.all(snap.docs.map(async (item) => {
        const booking = item.data() || {};
        await scheduleBookingReminder({
          bookingId: item.id,
          activityId: clean(booking.activityId, 200),
          sessionId: clean(booking.sessionId, 200),
          expectedSessionStartMs: Number(booking.reminderExpectedSessionStartMs || booking.startsAt?.toMillis?.() || 0),
          reminderVersion: Number(booking.reminderVersion || 1),
        });
      }));
      return null;
    });

  return {
    saveEducationalActivityDraft,
    updatePublishedEducationalActivity,
    loadAvailableEducationalSessions,
    loadMyEducationalBookings,
    loadEducationalActivityBundle,
    loadManagedEducationalActivities,
    loadSpeakerEducationalActivities,
    loadEducationalSessionOperations,
    publishEducationalActivity,
    bookEducationalSession,
    cancelEducationalBooking,
    submitEducationalAttendanceRequest,
    withdrawEducationalAttendanceRequest,
    decideEducationalAttendanceRequest,
    startEducationalSession,
    endEducationalSession,
    setEducationalAttendanceOpen,
    getEducationalSessionQr,
    regenerateEducationalSessionQr,
    checkInEducationalSession,
    updateEducationalManualAttendance,
    sendEducationalMandatoryAnnouncement,
    updateEducationalActivityStatus,
    loadEducationalActivityReport,
    cancelEducationalSession,
    educationalSessionReminderTask,
    stageEducationalSessionReminders,
  };
}

module.exports = {
  ACTIVE_BOOKING_STATUSES,
  ATTENDANCE_STATUSES,
  COLLECTIONS,
  MAX_SESSIONS_PER_ACTIVITY,
  MAX_TASK_SCHEDULE_MS,
  PUBLISHED_IMMUTABLE_FIELDS,
  PUBLISHED_EDITABLE_FIELDS,
  PUBLISHED_SCHEDULE_FIELDS,
  TASK_QUEUE_NAME,
  audienceMatches,
  activityResponse,
  actorScopedDocumentIds,
  attendanceWindowContains,
  attendanceWindowState,
  attendanceRequestResponse,
  bookingCancellationBlockReason,
  bookingResponse,
  buildAudienceKeysForEmployee,
  createEducationalActorResolver,
  createEducationalV2Callable,
  createEducationalActivitiesFunctions,
  deterministicId,
  generateSessions,
  normalizeDraft,
  normalizeEmployeeId,
  parseEducationalQrPayload,
  qrAccessAllowed,
  qrCheckInEligibility,
  requestDecisionHistory,
  sessionCancellationBlockReason,
  sessionResponse,
  publishedAudienceChangeNarrows,
  publishedFieldsChanged,
  publishedImmutableFieldsChanged,
  normalizePublishedActivityChanges,
  timestampIso,
  parseQrPayloadForTest: parseEducationalQrPayload,
  validateDraft,
};
