const crypto = require('crypto');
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
  attendanceCounterTransition,
  attendanceEvidencePatch,
  attendanceStatusIsResolved,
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
const viewAsConfig = require('./shared/viewAsConfig.json');
const {
  attendancePolicyWindowState,
  courseBookingId,
  courseCompletionResult,
  courseEnrollmentGroupId,
  normalizeEducationalActivityPolicies,
  requestTypeForCapacityPolicy,
  validateEducationalActivityPolicies,
} = require('./educationalActivityV2');

const COLLECTIONS = {
  activities: 'educationalActivities',
  sessions: 'educationalActivitySessions',
  bookings: 'educationalActivityBookings',
  requests: 'educationalActivityAttendanceRequests',
  secrets: 'educationalActivitySessionSecrets',
  notifications: 'notifications',
};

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
const ATTENDANCE_REQUEST_DECISION_LEASE_MS = 5 * 60 * 1000;
const TASK_QUEUE_NAME = 'educationalSessionReminderTask';
const AUTO_ENROLL_TASK_QUEUE_NAME = 'educationalAutoEnrollmentTask';
const MANDATORY_ANNOUNCEMENT_TASK_QUEUE_NAME = 'educationalMandatoryAnnouncementTask';
const MAX_TASK_SCHEDULE_MS = 29 * 24 * 60 * 60 * 1000;
const MAX_SESSIONS_PER_ACTIVITY = 100;
const AVAILABLE_PAGE_SIZE = 30;
const AVAILABLE_EXACT_CONCURRENCY = 4;
const MAX_AVAILABLE_SESSION_SCAN = 300;
const MAX_ACTIVE_BOOKINGS_SCAN = 500;
const SESSION_OPERATIONS_PAGE_SIZE = 100;
const STAGED_REMINDER_MAX_PER_RUN = 2000;
const STAGED_REMINDER_CONCURRENCY = 25;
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


function taskQueue(queueName) {
  const { getFunctions } = require('firebase-admin/functions');
  return getFunctions().taskQueue(queueName);
}

function clean(value, max = 1000) {
  return String(value ?? '').trim().slice(0, max);
}

function exactAvailabilityIsVisible(exact) {
  return ['available', 'all_full'].includes(exact?.availabilityState)
    && !!exact?.representative;
}

async function resolveAvailableCandidatesWithBoundedConcurrency({
  orderedCandidates,
  resultLimit,
  exactAvailability,
  concurrencyLimit = AVAILABLE_EXACT_CONCURRENCY,
}) {
  const safeResultLimit = Math.max(Number(resultLimit || 0), 0);
  const safeConcurrencyLimit = Math.min(
    Math.max(Number(concurrencyLimit || AVAILABLE_EXACT_CONCURRENCY), 1),
    AVAILABLE_EXACT_CONCURRENCY,
  );
  const selectedCandidates = [];
  const uncertainCheckLimit = safeResultLimit * 2;
  let uncertainChecks = 0;
  let candidateIndex = 0;

  while (candidateIndex < orderedCandidates.length
    && selectedCandidates.length < safeResultLimit) {
    const batchEntries = [];
    const exactCandidates = [];
    let optimisticSelectionCount = selectedCandidates.length;

    while (candidateIndex < orderedCandidates.length
      && optimisticSelectionCount < safeResultLimit
      && exactCandidates.length < safeConcurrencyLimit) {
      const candidate = orderedCandidates[candidateIndex];
      candidateIndex += 1;
      if (candidate.nextBookable) {
        batchEntries.push({ candidate, exactIndex: -1 });
        optimisticSelectionCount += 1;
        continue;
      }
      if (uncertainChecks >= uncertainCheckLimit) continue;
      uncertainChecks += 1;
      batchEntries.push({ candidate, exactIndex: exactCandidates.length });
      exactCandidates.push(candidate);
      optimisticSelectionCount += 1;
    }

    if (!batchEntries.length) continue;
    const exactOutcomes = await Promise.all(exactCandidates.map(async (candidate) => {
      try {
        return {
          status: 'fulfilled',
          value: await exactAvailability(candidate.activityId),
        };
      } catch (reason) {
        return { status: 'rejected', reason };
      }
    }));

    for (const entry of batchEntries) {
      if (selectedCandidates.length >= safeResultLimit) break;
      if (entry.exactIndex < 0) {
        selectedCandidates.push({ candidate: entry.candidate, exact: null });
        continue;
      }
      const outcome = exactOutcomes[entry.exactIndex];
      if (outcome.status === 'rejected') throw outcome.reason;
      if (exactAvailabilityIsVisible(outcome.value)) {
        selectedCandidates.push({ candidate: entry.candidate, exact: outcome.value });
      }
    }
  }

  return Promise.all(selectedCandidates.map(async (selection) => ({
    candidate: selection.candidate,
    exact: selection.exact
      || await exactAvailability(selection.candidate.activityId),
  })));
}

function educationalDraftDeletionBlockReason({ role, status, hasOperationalHistory = false }) {
  if (clean(role, 40).toLowerCase() !== 'owner') return 'Only the Owner can delete an Activity Draft.';
  if (clean(status, 40) !== 'draft') return 'Only Draft Activities can be deleted. Cancel published Activities instead.';
  if (hasOperationalHistory) return 'This Draft has operational history and cannot be deleted.';
  return '';
}

function normalizeEmployeeId(value) {
  return legacyEmployeeId(value);
}

function educationalIdentityAliases(value = {}) {
  const aliases = new Set();
  const authUid = clean(value.employeeAuthUid || value.authUid || value.firebaseAuthUid, 200);
  const documentId = clean(value.employeeDocumentId || value.documentId, 200);
  const exact = exactEmployeeId(
    value.employeeIdExact
    || value.employeeIdRaw
    || value.employeeId
    || value.employeeIdNormalized,
  );
  if (authUid) aliases.add(`employeeAuth:${authUid}`);
  if (documentId) aliases.add(`employeeDoc:${documentId}`);
  if (exact) aliases.add(`employeeExact:${exact}`);
  return Array.from(aliases);
}

function educationalLegacyIdentity(value = {}) {
  return legacyEmployeeId(
    value.employeeIdExact
    || value.employeeIdRaw
    || value.employeeId
    || value.employeeIdNormalized,
  );
}

function safeErrorCode(value) {
  return clean(value?.code || value?.message || value, 120)
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '_')
    .slice(0, 80);
}

function retryableAutoEnrollmentError(error) {
  const code = clean(error?.code || error?.message, 240).toLowerCase();
  return [
    'aborted',
    'unavailable',
    'deadline-exceeded',
    'deadline_exceeded',
    'internal',
    'unknown',
  ].some((value) => code === value
    || code.endsWith(`/${value}`)
    || code.includes(` ${value}`));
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
  const policies = normalizeEducationalActivityPolicies({ ...activity, ...session });
  const windowState = attendancePolicyWindowState({
    attendancePolicy: policies.attendancePolicy,
    startsAtMs: session.startsAt?.toMillis?.() || Number(session.startsAtMs || 0),
    attendanceOpenMinutesBefore: policies.attendanceOpenMinutesBefore,
    attendanceCloseMinutesAfter: policies.attendanceCloseMinutesAfter,
    nowMs,
    attendanceOpen: session.attendanceOpen === true,
    sessionStatus: session.status,
    actualEndedAt: session.actualEndedAt,
  });
  if (!session.actualStartedAt || session.actualEndedAt || windowState !== 'open') {
    return {
      error: windowState === 'too_early'
        ? 'Attendance is not available yet.'
        : windowState === 'closed' && policies.attendancePolicy === 'fixed_time_window'
          ? 'The attendance window has closed.'
          : 'Attendance is not open.',
      alreadyPresent: false,
    };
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
  cancellationType = 'cancelled',
}) {
  if (!ACTIVE_ACTIVITY_STATUSES.has(clean(activity.status, 30))) {
    return 'Only an active Activity Session can be cancelled.';
  }
  if (session.status !== 'scheduled') {
    return 'Only a scheduled Session can be cancelled.';
  }
  if (session.attendanceOpen === true || session.status === 'in_progress') {
    return 'Close Attendance before cancelling this session.';
  }
  if (Number(session.attendanceCount || 0) > 0 || hasRecordedAttendance) {
    return 'Recorded attendance prevents session cancellation.';
  }
  const startsAtMs = session.startsAt?.toMillis?.() || 0;
  const markingNotHeld = cancellationType === 'not_held';
  if (!startsAtMs) return 'Session start time is unavailable.';
  if (!markingNotHeld && nowMs >= startsAtMs) {
    return 'Use Mark Not Held for a past Session that never started.';
  }
  if (markingNotHeld && nowMs < startsAtMs) {
    return 'A future Session should be cancelled, not marked as Not Held.';
  }
  if (markingNotHeld && (session.actualStartedAt || session.actualEndedAt)) {
    return 'A started Session cannot be marked as Not Held.';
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
  const policies = normalizeEducationalActivityPolicies(data);
  const response = {
    id,
    ...policies,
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
    requiredSessionCount: Math.max(Number(data.requiredSessionCount || 0), 0),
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
    audienceSnapshotRevision: Math.max(Number(data.audienceSnapshotRevision || 0), 0),
    audienceSnapshotCount: Math.max(Number(data.audienceSnapshotCount || 0), 0),
    audienceSnapshotCreatedAt: timestampIso(data.audienceSnapshotCreatedAt),
    registeredEmployeeCount: Math.max(Number(data.registeredEmployeeCount || 0), 0),
    registrationBookingCount: Math.max(Number(data.registrationBookingCount || 0), 0),
    autoEnrollmentState: clean(data.autoEnrollmentState, 30),
    autoEnrollmentOperationVersion: Number(data.autoEnrollmentOperationVersion || 0),
    autoEnrollmentProcessedEmployeeCount: Math.max(
      Number(data.autoEnrollmentProcessedEmployeeCount || 0),
      0,
    ),
    autoEnrollmentFailedEmployeeCount: Math.max(
      Number(data.autoEnrollmentFailedEmployeeCount || 0),
      0,
    ),
    autoEnrollmentStartedAt: timestampIso(data.autoEnrollmentStartedAt),
    autoEnrollmentCompletedAt: timestampIso(data.autoEnrollmentCompletedAt),
    autoEnrollmentUpdatedAt: timestampIso(data.autoEnrollmentUpdatedAt),
    audienceRevisionState: clean(data.audienceRevisionState, 40),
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
      mandatoryNotificationAudienceRevision: Math.max(
        Number(data.mandatoryNotificationAudienceRevision || 0),
        0,
      ),
      mandatoryNotificationRecipientCount: Math.max(
        Number(data.mandatoryNotificationRecipientCount || 0),
        0,
      ),
      mandatoryNotificationRecipientCountLatest: Math.max(
        Number(data.mandatoryNotificationRecipientCountLatest || 0),
        0,
      ),
      mandatoryNotificationCampaignStatus: clean(data.mandatoryNotificationCampaignStatus, 40),
      mandatoryNotificationCampaignAudienceRevision: Math.max(
        Number(data.mandatoryNotificationCampaignAudienceRevision || 0),
        0,
      ),
      mandatoryNotificationStartedAt: timestampIso(data.mandatoryNotificationStartedAt),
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
    structureMode: normalizeEducationalActivityPolicies(data).structureMode,
    registrationMode: normalizeEducationalActivityPolicies(data).registrationMode,
    attendancePolicy: normalizeEducationalActivityPolicies(data).attendancePolicy,
    attendanceOpenMinutesBefore: normalizeEducationalActivityPolicies(data).attendanceOpenMinutesBefore,
    attendanceCloseMinutesAfter: normalizeEducationalActivityPolicies(data).attendanceCloseMinutesAfter,
    capacityPolicy: normalizeEducationalActivityPolicies(data).capacityPolicy,
    maxExtraAttendees: normalizeEducationalActivityPolicies(data).maxExtraAttendees,
    required: data.required === true,
    requiredSessionCount: Math.max(Number(data.requiredSessionCount || 0), 0),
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
    cancellationType: clean(data.cancellationType, 30),
    cancellationReason: clean(data.cancellationReason, 500),
    cancelledAt: timestampIso(data.cancelledAt),
    cancelledBy: clean(data.cancelledBy, 200),
    availabilityState: clean(data.availabilityState, 40),
    bookableSessionCount: Math.max(Number(data.bookableSessionCount || 0), 0),
    futureSessionCount: Math.max(Number(data.futureSessionCount || 0), 0),
    totalAvailableSeats: Math.max(Number(data.totalAvailableSeats || 0), 0),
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
    enrollmentGroupId: clean(data.enrollmentGroupId, 200),
    enrollmentMode: clean(data.enrollmentMode || data.registrationMode, 40),
    structureMode: clean(data.structureMode, 40),
    requiredSession: data.requiredSession === true,
    courseSessionCount: Math.max(Number(data.courseSessionCount || 0), 0),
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
    requestType: clean(data.requestType || 'extra_capacity', 40),
    queuePosition: Math.max(Number(data.queuePosition || 0), 0),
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
    ...normalizeEducationalActivityPolicies(raw),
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
  const errors = [...validateEducationalActivityPolicies(draft)];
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
  const viewAsOwnerEmail = clean(viewAsConfig?.ownerEmail, 320).toLowerCase();
  const viewAsRoles = new Set(['employee', 'orientee', 'supervisor', 'line_manager', 'operation', 'owner']);

  function actorFromEmployeeDoc(employeeDoc, authUid = '') {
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
    const resolvedAuthUid = clean(authUid || employee.authUid, 200);
    const employeeIdentity = personIdentity({
      ...employee,
      authUid: resolvedAuthUid,
      employeeDocumentId: employeeDoc.id,
      employeeIdExact: employeeId,
      employeeIdLegacyNormalized,
    });
    return {
      uid: resolvedAuthUid,
      authUid: resolvedAuthUid,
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
  }

  return async function actorFor(context, payload = {}, options = {}) {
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
    const realActor = actorFromEmployeeDoc(snap.docs[0], uid);
    const preview = payload?.viewAsPreview && typeof payload.viewAsPreview === 'object'
      ? payload.viewAsPreview
      : null;
    if (!preview) return realActor;
    if (!options.allowViewAs) {
      throw new HttpsError('failed-precondition', 'View As is read-only.');
    }
    if (!viewAsOwnerEmail || tokenEmail !== viewAsOwnerEmail || realActor.role !== 'owner') {
      throw new HttpsError('permission-denied', 'View As is restricted to the configured Owner account.');
    }
    const mode = clean(preview.mode, 30);
    if (mode === 'role') {
      const role = clean(preview.role, 40).toLowerCase();
      if (!viewAsRoles.has(role)) throw new HttpsError('invalid-argument', 'Select a valid View As role.');
      return {
        ...realActor,
        employee: {
          ...realActor.employee,
          role,
        },
        role,
        viewAsPreview: true,
      };
    }
    if (mode === 'employee') {
      const employeeDocumentId = clean(preview.employeeDocumentId, 200);
      if (!employeeDocumentId) throw new HttpsError('invalid-argument', 'Select an employee to preview.');
      const employeeDoc = await db.collection('employees').doc(employeeDocumentId).get();
      if (!employeeDoc.exists) throw new HttpsError('not-found', 'Employee profile unavailable.');
      return { ...actorFromEmployeeDoc(employeeDoc), viewAsPreview: true };
    }
    throw new HttpsError('invalid-argument', 'Select a valid View As mode.');
  };
}

function createEducationalActivitiesFunctions({
  functions,
  functionsV1,
  admin,
  db,
  evaluateEmployeeAccess,
  todayIsoRiyadh,
  resolveEducatorHubAccess,
}) {
  const HttpsError = functions.https.HttpsError;
  const onEducationalCall = (handler) => createEducationalV2Callable(functions, handler);
  const resolveActorFor = createEducationalActorResolver({
    admin,
    db,
    evaluateEmployeeAccess,
    todayIsoRiyadh,
    HttpsError,
  });
  const EDUCATION_MANAGEMENT_ACCESS_REASONS = new Set(['owner', 'employee_8994', 'education_9d']);
  async function actorFor(context, payload = {}, options = {}) {
    const actor = await resolveActorFor(context, payload, options);
    let managementAccessPromise = null;
    Object.defineProperty(actor, 'resolveEducationalManagementAccess', {
      enumerable: false,
      configurable: false,
      value: async () => {
        if (!managementAccessPromise) {
          managementAccessPromise = (async () => {
            if (typeof resolveEducatorHubAccess !== 'function') {
              return {
                allowed: actor.role === 'owner' && actor.viewAsPreview !== true,
                reason: actor.role === 'owner' && actor.viewAsPreview !== true ? 'owner' : 'not_authorized',
              };
            }
            try {
              const result = await resolveEducatorHubAccess(context, {
                ...(payload?.viewAsPreview ? { viewAsPreview: payload.viewAsPreview } : {}),
              });
              const reason = clean(result?.reason, 40);
              return {
                allowed: result?.allowed === true && EDUCATION_MANAGEMENT_ACCESS_REASONS.has(reason),
                reason: EDUCATION_MANAGEMENT_ACCESS_REASONS.has(reason) ? reason : 'not_authorized',
                readOnly: result?.readOnly === true || actor.viewAsPreview === true,
              };
            } catch (error) {
              const code = clean(error?.code, 120).toLowerCase();
              if (code.includes('permission-denied')) {
                return { allowed: false, reason: 'not_authorized', readOnly: actor.viewAsPreview === true };
              }
              throw error;
            }
          })();
        }
        return managementAccessPromise;
      },
    });
    return actor;
  }
  const legacyIdentityCache = new Map();
  const operationalCoverageCache = new Map();
  const OPERATIONAL_COVERAGE_CACHE_MS = 60 * 1000;

  async function aggregateQueryCount(query) {
    const snapshot = await query.count().get();
    return Math.max(Number(snapshot.data()?.count || 0), 0);
  }

  function educationalIndexUnavailable(error) {
    const value = clean(error?.code || error?.message, 300).toLowerCase();
    return value.includes('failed-precondition') || value.includes('index');
  }

  async function loadCoverageActiveBookings(activityId) {
    try {
      return await db.collection(COLLECTIONS.bookings)
        .where('activityId', '==', activityId)
        .where('status', 'in', Array.from(ACTIVE_BOOKING_STATUSES))
        .select(
          'employeeAuthUid',
          'employeeDocumentId',
          'employeeIdExact',
          'employeeId',
          'employeeIdNormalized',
        )
        .get();
    } catch (error) {
      if (!educationalIndexUnavailable(error)) throw error;
      const fallback = await db.collection(COLLECTIONS.bookings)
        .where('activityId', '==', activityId)
        .select(
          'status',
          'employeeAuthUid',
          'employeeDocumentId',
          'employeeIdExact',
          'employeeId',
          'employeeIdNormalized',
        )
        .get();
      return { docs: fallback.docs.filter((item) => ACTIVE_BOOKING_STATUSES.has(item.data()?.status)) };
    }
  }

  async function loadPendingWaitlistRequests(activityId) {
    try {
      return await db.collection(COLLECTIONS.requests)
        .where('activityId', '==', activityId)
        .where('requestType', '==', 'waitlist')
        .where('status', '==', 'pending')
        .select(
          'employeeAuthUid',
          'employeeDocumentId',
          'employeeIdExact',
          'employeeId',
          'employeeIdNormalized',
        )
        .get();
    } catch (error) {
      if (!educationalIndexUnavailable(error)) throw error;
      const fallback = await db.collection(COLLECTIONS.requests)
        .where('activityId', '==', activityId)
        .select(
          'requestType',
          'status',
          'employeeAuthUid',
          'employeeDocumentId',
          'employeeIdExact',
          'employeeId',
          'employeeIdNormalized',
        )
        .get();
      return { docs: fallback.docs.filter((item) => (
        item.data()?.requestType === 'waitlist' && item.data()?.status === 'pending'
      )) };
    }
  }

  async function loadOperationalWaitlistCount(activityId) {
    try {
      return await aggregateQueryCount(
        db.collection(COLLECTIONS.requests)
          .where('activityId', '==', activityId)
          .where('requestType', '==', 'waitlist')
          .where('status', '==', 'pending'),
      );
    } catch (error) {
      if (!educationalIndexUnavailable(error)) throw error;
      const fallback = await loadPendingWaitlistRequests(activityId);
      return fallback.docs.length;
    }
  }

  async function loadOperationalReminderCounts(activityId) {
    const states = ['scheduling', 'enqueued', 'staged', 'completed', 'cancelled', 'expired'];
    try {
      const counts = await Promise.all(states.map((state) => aggregateQueryCount(
        db.collection(COLLECTIONS.bookings)
          .where('activityId', '==', activityId)
          .where('reminderState', '==', state),
      )));
      return Object.fromEntries(states.map((state, index) => [state, counts[index] || 0]));
    } catch (error) {
      if (!educationalIndexUnavailable(error)) throw error;
      const fallback = await db.collection(COLLECTIONS.bookings)
        .where('activityId', '==', activityId)
        .select('reminderState')
        .get();
      const result = Object.fromEntries(states.map((state) => [state, 0]));
      fallback.docs.forEach((item) => {
        const state = clean(item.data()?.reminderState, 40);
        if (Object.prototype.hasOwnProperty.call(result, state)) result[state] += 1;
      });
      return result;
    }
  }

  function cachedOperationalCoverage(key) {
    const value = operationalCoverageCache.get(key);
    if (!value || value.expiresAt <= Date.now()) {
      operationalCoverageCache.delete(key);
      return null;
    }
    return value.value;
  }

  function storeOperationalCoverage(key, value) {
    if (operationalCoverageCache.size > 30) {
      const oldest = operationalCoverageCache.keys().next().value;
      if (oldest) operationalCoverageCache.delete(oldest);
    }
    operationalCoverageCache.set(key, {
      expiresAt: Date.now() + OPERATIONAL_COVERAGE_CACHE_MS,
      value,
    });
    return value;
  }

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

  async function resolveEducationalManagementAccess(actor) {
    if (actor.educationalManagementAccess) return actor.educationalManagementAccess;
    const resolver = actor?.resolveEducationalManagementAccess;
    const decision = typeof resolver === 'function'
      ? await resolver()
      : { allowed: false, reason: 'not_authorized', readOnly: actor?.viewAsPreview === true };
    const normalized = {
      allowed: decision?.allowed === true,
      reason: clean(decision?.reason, 40) || 'not_authorized',
      readOnly: decision?.readOnly === true || actor?.viewAsPreview === true,
    };
    Object.defineProperty(actor, 'educationalManagementAccess', {
      enumerable: false,
      configurable: false,
      writable: false,
      value: normalized,
    });
    Object.defineProperty(actor, 'educationalManagementAllowed', {
      enumerable: false,
      configurable: false,
      writable: false,
      value: normalized.allowed,
    });
    return normalized;
  }

  async function assertManager(actor) {
    const access = await resolveEducationalManagementAccess(actor);
    if (!access.allowed) throw new HttpsError('permission-denied', 'You do not have access to manage Education Activities.');
    return access;
  }

  async function assertDraftCreator(actor) {
    return assertManager(actor);
  }

  function canManageActivity(actor) {
    return actor?.educationalManagementAllowed === true;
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
    if (!canManageActivity(actor)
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

  function regularSessionAvailability(sessionData = {}, nowMs = Date.now()) {
    const startsAtMs = sessionData.startsAt?.toMillis?.() || 0;
    if (sessionData.status !== 'scheduled' || !startsAtMs || startsAtMs <= nowMs) {
      return { state: 'unavailable', availableSeats: 0 };
    }
    const deadlineMs = sessionData.bookingDeadlineAt?.toMillis?.() || startsAtMs;
    if (deadlineMs && nowMs >= deadlineMs) {
      return { state: 'registration_closed', availableSeats: 0 };
    }
    const availableSeats = Math.max(
      Number(sessionData.capacity || 0) - Number(sessionData.bookedCount || 0),
      0,
    );
    return {
      state: availableSeats > 0 ? 'available' : 'full',
      availableSeats,
    };
  }

  async function exactFutureActivityAvailability(activityId, nowMs = Date.now()) {
    const normalizedActivityId = clean(activityId, 200);
    const [activitySnap, snap] = await Promise.all([
      db.collection(COLLECTIONS.activities).doc(normalizedActivityId).get(),
      db.collection(COLLECTIONS.sessions)
        .where('activityId', '==', normalizedActivityId)
        .where('status', '==', 'scheduled')
        .where('startsAt', '>', admin.firestore.Timestamp.fromMillis(nowMs))
        .orderBy('startsAt', 'asc')
        .limit(MAX_SESSIONS_PER_ACTIVITY + 1)
        .get(),
    ]);
    if (snap.size > MAX_SESSIONS_PER_ACTIVITY) {
      throw new HttpsError(
        'resource-exhausted',
        `Activities can contain up to ${MAX_SESSIONS_PER_ACTIVITY} sessions.`,
      );
    }
    let nextBookable = null;
    let nextFull = null;
    let bookableSessionCount = 0;
    let fullSessionCount = 0;
    let registrationClosedCount = 0;
    let totalAvailableSeats = 0;
    snap.docs.forEach((item) => {
      const value = item.data() || {};
      const availability = regularSessionAvailability(value, nowMs);
      if (availability.state === 'available') {
        bookableSessionCount += 1;
        totalAvailableSeats += availability.availableSeats;
        if (!nextBookable) nextBookable = item;
      } else if (availability.state === 'full') {
        fullSessionCount += 1;
        if (!nextFull) nextFull = item;
      } else if (availability.state === 'registration_closed') {
        registrationClosedCount += 1;
      }
    });
    const activityData = activitySnap.exists ? activitySnap.data() || {} : {};
    const policies = normalizeEducationalActivityPolicies(
      Object.keys(activityData).length ? activityData : snap.docs[0]?.data() || {},
    );
    const requiredSessionCount = snap.docs.filter((item) => item.data()?.required !== false).length;
    const expectedRequiredSessionCount = Math.max(
      Number(activityData.requiredSessionCount || 0),
      requiredSessionCount,
    );
    const fullCourseStillRegisterable = requiredSessionCount > 0
      && requiredSessionCount === expectedRequiredSessionCount;
    const availabilityState = policies.registrationMode !== 'self_booking'
      ? 'registration_unavailable'
      : policies.structureMode === 'multi_session_course'
        ? !fullCourseStillRegisterable
          ? 'registration_closed'
          : bookableSessionCount === requiredSessionCount
            ? 'available'
            : fullSessionCount > 0
              ? 'all_full'
              : registrationClosedCount > 0
                ? 'registration_closed'
                : 'no_future_sessions'
        : bookableSessionCount > 0
          ? 'available'
          : fullSessionCount > 0
            ? 'all_full'
            : registrationClosedCount > 0
              ? 'registration_closed'
              : 'no_future_sessions';
    return {
      availabilityState,
      representative: nextBookable || nextFull || snap.docs[0] || null,
      bookableSessionCount,
      futureSessionCount: snap.size,
      totalAvailableSeats,
    };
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

  async function canManageActivitySafe(actor) {
    return (await resolveEducationalManagementAccess(actor)).allowed;
  }

  async function operationalLegacyUnique(actor, activity) {
    if (isAssignedSpeaker(actor, activity, false)
      || isAssignedOrganizer(actor, activity, false)
      || await canManageActivitySafe(actor)) {
      return false;
    }
    return legacyIdentityIsUnique(actor);
  }

  async function assertOperationalAccessSafe(actor, activity) {
    if (isAssignedSpeaker(actor, activity, false)
      || isAssignedOrganizer(actor, activity, false)
      || await canManageActivitySafe(actor)) {
      return;
    }
    const legacyUnique = await legacyIdentityIsUnique(actor);
    assertOperationalAccess(actor, activity, legacyUnique);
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
    const nowMs = Date.now();
    if (expectedSessionStartMs <= nowMs) return { state: 'expired' };
    const preferredScheduleTimeMs = expectedSessionStartMs - 30 * 60 * 1000;
    if (preferredScheduleTimeMs - nowMs > MAX_TASK_SCHEDULE_MS) return { state: 'staged' };
    const immediate = preferredScheduleTimeMs <= nowMs;
    const scheduleTimeMs = immediate ? nowMs + 1000 : preferredScheduleTimeMs;
    try {
      await taskQueue(TASK_QUEUE_NAME).enqueue(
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
    return { state: 'enqueued', immediate };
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
        || clean(booking.sessionId, 200) !== reminder.sessionId
        || booking.reminderState === 'completed') {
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

  function educationalIdentityKey(value = {}) {
    const identity = personIdentity(value, { forWrite: false });
    return personStableKey(identity);
  }

  function courseRequiredSessions(docs = []) {
    return docs.filter((item) => {
      const value = item.data() || {};
      const policies = normalizeEducationalActivityPolicies(value);
      return policies.structureMode === 'multi_session_course'
        && value.required !== false
        && value.status !== 'cancelled';
    });
  }

  async function loadCourseSessions(activityId) {
    const snapshot = await db.collection(COLLECTIONS.sessions)
      .where('activityId', '==', clean(activityId, 200))
      .orderBy('startsAt', 'asc')
      .limit(MAX_SESSIONS_PER_ACTIVITY + 1)
      .get();
    if (snapshot.size > MAX_SESSIONS_PER_ACTIVITY) {
      throw new HttpsError(
        'resource-exhausted',
        `Activities can contain up to ${MAX_SESSIONS_PER_ACTIVITY} sessions.`,
      );
    }
    return snapshot.docs;
  }

  async function createCourseEnrollment({
    activity,
    sessionDocs,
    participant,
    enrollmentMode,
    requireAudienceMatch = false,
    allowApprovedExtra = false,
  }) {
    const identity = personIdentity(participant, { forWrite: false });
    const identityKey = educationalIdentityKey(identity);
    if (!identityKey) throw new HttpsError('failed-precondition', 'Employee identity is unavailable.');
    const policies = normalizeEducationalActivityPolicies(activity.data);
    if (policies.structureMode !== 'multi_session_course') {
      throw new HttpsError('failed-precondition', 'This Activity is not a Multi-session Course.');
    }
    if (policies.registrationMode !== enrollmentMode) {
      throw new HttpsError('failed-precondition', 'This registration method is unavailable.');
    }
    if (requireAudienceMatch) {
      const allowed = new Set(Array.isArray(activity.data.audienceKeys) ? activity.data.audienceKeys : []);
      const snapshotReason = clean(participant?.targetReason, 120);
      const eligible = (snapshotReason && allowed.has(snapshotReason))
        || buildAudienceKeysForEmployee(participant).some((key) => allowed.has(key));
      if (!eligible) throw new HttpsError('permission-denied', 'Employee is not eligible for this course.');
    }
    const requiredSessions = courseRequiredSessions(sessionDocs);
    const expectedRequiredSessionCount = Math.max(
      Number(activity.data.requiredSessionCount || 0),
      requiredSessions.length,
    );
    if (!requiredSessions.length || requiredSessions.length !== expectedRequiredSessionCount) {
      throw new HttpsError('failed-precondition', 'Full course registration is no longer available.');
    }
    const enrollmentGroupId = courseEnrollmentGroupId(activity.id, identityKey);
    const bookingRefs = requiredSessions.map((session) => db.collection(COLLECTIONS.bookings).doc(
      courseBookingId(activity.id, session.id, identityKey),
    ));
    const result = await db.runTransaction(async (transaction) => {
      const pendingReminders = [];
      const [freshActivity, freshSessions, existingBookings] = await Promise.all([
        transaction.get(activity.ref),
        Promise.all(requiredSessions.map((item) => transaction.get(item.ref))),
        Promise.all(bookingRefs.map((ref) => transaction.get(ref))),
      ]);
      if (!freshActivity.exists) throw new HttpsError('not-found', 'Activity unavailable.');
      const activityData = freshActivity.data() || {};
      const freshPolicies = normalizeEducationalActivityPolicies(activityData);
      if (!ACTIVE_ACTIVITY_STATUSES.has(activityData.status)
        || freshPolicies.structureMode !== 'multi_session_course'
        || freshPolicies.registrationMode !== enrollmentMode) {
        throw new HttpsError('failed-precondition', 'Course registration is unavailable.');
      }
      const currentExpectedRequiredSessionCount = Math.max(
        Number(activityData.requiredSessionCount || 0),
        freshSessions.length,
      );
      if (freshSessions.length !== currentExpectedRequiredSessionCount) {
        throw new HttpsError('failed-precondition', 'Full course registration is no longer available.');
      }
      const nowMs = Date.now();
      let newBookingCount = 0;
      let regularCount = 0;
      let extraCount = 0;
      let enrollmentVersion = 0;
      for (let index = 0; index < freshSessions.length; index += 1) {
        const sessionSnap = freshSessions[index];
        const sessionData = sessionSnap.data() || {};
        const bookingSnap = existingBookings[index];
        const bookingRef = bookingRefs[index];
        if (!sessionSnap.exists || sessionData.status !== 'scheduled' || sessionData.required === false) {
          throw new HttpsError('failed-precondition', 'A required Session is unavailable.');
        }
        const startsAtMs = sessionData.startsAt?.toMillis?.() || 0;
        const deadlineMs = sessionData.bookingDeadlineAt?.toMillis?.() || startsAtMs;
        if (!startsAtMs || startsAtMs <= nowMs || (deadlineMs && nowMs >= deadlineMs)) {
          throw new HttpsError('failed-precondition', 'Registration has closed for a required Session.');
        }
        const existing = bookingSnap.exists ? bookingSnap.data() || {} : {};
        if (bookingSnap.exists && ACTIVE_BOOKING_STATUSES.has(existing.status)) continue;
        if (bookingSnap.exists && normalizeAttendanceStatus(existing.attendanceStatus) !== 'not_recorded') {
          throw new HttpsError('failed-precondition', 'Recorded attendance prevents re-registration.');
        }
        const bookedCount = Number(sessionData.bookedCount || 0);
        const extraAttendeeCount = Number(sessionData.extraAttendeeCount || 0);
        const capacity = Number(sessionData.capacity || 0);
        let bookingType = 'regular';
        let bookingStatus = 'booked';
        if (bookedCount >= capacity) {
          if (!allowApprovedExtra
            || freshPolicies.capacityPolicy !== 'approved_overbooking'
            || extraAttendeeCount >= freshPolicies.maxExtraAttendees) {
            throw new HttpsError(
              freshPolicies.capacityPolicy === 'waitlist' ? 'resource-exhausted' : 'failed-precondition',
              freshPolicies.capacityPolicy === 'waitlist'
                ? 'A required Session is full. Join the course waitlist.'
                : 'A required Session has reached capacity.',
            );
          }
          bookingType = 'extra';
          bookingStatus = 'extra_approved';
        }
        const reminderVersion = Math.max(
          Number(sessionData.reminderVersion || 1),
          Number(existing.reminderVersion || 0) + 1,
        );
        enrollmentVersion = Math.max(enrollmentVersion, reminderVersion);
        transaction.set(bookingRef, {
          activityId: activity.id,
          sessionId: sessionSnap.id,
          activityTitle: activityData.title,
          activityType: activityData.activityType,
          activityStatus: activityData.status,
          sessionStatus: sessionData.status,
          sessionDateKey: sessionData.sessionDateKey,
          startsAt: sessionData.startsAt,
          endsAt: sessionData.endsAt,
          employeeId: identity.employeeId,
          employeeIdExact: identity.employeeIdExact,
          employeeIdNormalized: identity.employeeIdExact,
          employeeIdLegacyNormalized: identity.employeeIdLegacyNormalized,
          employeeDocumentId: identity.employeeDocumentId,
          employeeName: identity.fullName,
          employeeAuthUid: identity.authUid,
          identitySchemaVersion: IDENTITY_SCHEMA_VERSION,
          status: bookingStatus,
          bookingType,
          attendanceStatus: 'not_recorded',
          enrollmentGroupId,
          enrollmentMode,
          structureMode: 'multi_session_course',
          requiredSession: true,
          courseSessionCount: freshSessions.length,
          bookedAt: admin.firestore.FieldValue.serverTimestamp(),
          cancelledAt: null,
          cancellationReason: null,
          reminderVersion,
          reminderExpectedSessionStartMs: startsAtMs,
          reminderAt: admin.firestore.Timestamp.fromMillis(startsAtMs - 30 * 60 * 1000),
          reminderState: 'scheduling',
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
        transaction.set(sessionSnap.ref, {
          ...(bookingType === 'regular'
            ? {
              bookedCount: bookedCount + 1,
              hasRegularSeat: bookedCount + 1 < capacity,
            }
            : { extraAttendeeCount: extraAttendeeCount + 1 }),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
        pendingReminders.push({
          bookingId: bookingRef.id,
          activityId: activity.id,
          sessionId: sessionSnap.id,
          expectedSessionStartMs: startsAtMs,
          reminderVersion,
        });
        newBookingCount += 1;
        if (bookingType === 'regular') regularCount += 1;
        else extraCount += 1;
      }
      if (newBookingCount > 0) {
        transaction.set(activity.ref, {
          registeredEmployeeCount: admin.firestore.FieldValue.increment(1),
          registrationBookingCount: admin.firestore.FieldValue.increment(newBookingCount),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
      }
      return {
        enrollmentGroupId,
        createdBookingCount: newBookingCount,
        regularCount,
        extraCount,
        enrollmentVersion,
        reminders: pendingReminders,
      };
    });
    await Promise.all(result.reminders.map((reminder) => scheduleBookingReminder(reminder)));
    const response = { ...result };
    delete response.reminders;
    return response;
  }

  async function writeCourseEnrollmentNotification({
    activity,
    participant,
    enrollmentMode,
    enrollmentGroupId,
    enrollmentVersion,
  }) {
    const recipient = personIdentity(participant, { forWrite: false });
    const recipientKey = personDedupeKey(recipient);
    if (!recipientKey) return false;
    const notificationRef = db.collection(COLLECTIONS.notifications).doc(deterministicId(
      'educational_course_enrollment',
      activity.id,
      enrollmentGroupId,
      recipientKey,
      Math.max(Number(enrollmentVersion || 1), 1),
    ));
    await writeNotification({
      ref: notificationRef,
      recipient,
      type: 'educational_course_enrollment',
      title: clean(activity.data.title, 120),
      body: enrollmentMode === 'auto_enroll'
        ? 'You were automatically enrolled in this multi-session course.'
        : 'You were assigned to this multi-session course.',
      activityId: activity.id,
    });
    return true;
  }

  async function enqueueAutoEnrollmentTask(payload) {
    await taskQueue(AUTO_ENROLL_TASK_QUEUE_NAME).enqueue(payload, {
      id: deterministicId(
        'educational_auto_enrollment_task',
        payload.activityId,
        payload.chunkIndex,
        payload.memberOffset,
        payload.operationVersion || 1,
      ),
    }).catch((error) => {
      const code = clean(error?.code || error?.message, 300).toLowerCase();
      if (!code.includes('task-already-exists') && !code.includes('already exists')) throw error;
    });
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

  async function collectAudienceSnapshotMembers(activityData) {
    const members = [];
    let cursor = null;
    let scanned = 0;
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
        const reason = snapshotMatchReason(activityData, {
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
      scanned += page.size;
      if (scanned > 10000) {
        throw new HttpsError('resource-exhausted', 'Target Audience is too large to publish safely.');
      }
      cursor = page.docs[page.docs.length - 1];
      if (page.size < 300) break;
    } while (cursor);
    return members;
  }

  function personIdentityAliases(value = {}) {
    return educationalIdentityAliases(value);
  }

  function audienceSnapshotMemberKey(member = {}) {
    return personIdentityAliases(member)[0] || '';
  }

  function audienceSnapshotRevisionMeta(activityData = {}, revision = 0) {
    const normalizedRevision = Math.max(Number(revision || 0), 0);
    const effectiveCurrentRevision = Math.max(
      Number(activityData.audienceSnapshotRevision || 0),
      Number(activityData.audienceSnapshotVersion || 0) > 0 ? 1 : 0,
    );
    const history = activityData.audienceSnapshotRevisions;
    const stored = history && typeof history === 'object'
      ? history[String(normalizedRevision)]
      : null;
    if (stored && typeof stored === 'object') {
      return {
        revision: normalizedRevision,
        docPrefix: clean(stored.docPrefix, 40),
        chunkCount: Math.max(Number(stored.chunkCount || 0), 0),
        count: Math.max(Number(stored.count || 0), 0),
      };
    }
    if (normalizedRevision === effectiveCurrentRevision) {
      return {
        revision: normalizedRevision,
        docPrefix: clean(activityData.audienceSnapshotDocPrefix, 40) || 'v1_',
        chunkCount: Math.max(Number(activityData.audienceSnapshotChunkCount || 0), 0),
        count: Math.max(Number(activityData.audienceSnapshotCount || 0), 0),
      };
    }
    return { revision: normalizedRevision, docPrefix: '', chunkCount: 0, count: 0 };
  }

  async function loadAudienceSnapshotMembersByMeta(activityRef, meta = {}) {
    const expectedChunks = Math.max(Number(meta.chunkCount || 0), 0);
    const prefix = clean(meta.docPrefix, 40);
    if (!expectedChunks || !prefix) return [];
    const refs = Array.from({ length: expectedChunks }, (_, index) => (
      activityRef.collection('audienceSnapshots').doc(`${prefix}${String(index).padStart(4, '0')}`)
    ));
    const snapshots = await db.getAll(...refs);
    return snapshots.flatMap((item) => (
      item.exists && Array.isArray(item.data()?.members) ? item.data().members : []
    ));
  }

  async function writeAudienceSnapshotChunks({
    activity,
    actor,
    members,
    revision,
    docPrefix,
    snapshotKind,
  }) {
    const chunkSize = 200;
    const chunkCount = members.length ? Math.ceil(members.length / chunkSize) : 0;
    for (let offset = 0; offset < chunkCount; offset += 400) {
      const batch = db.batch();
      for (let index = offset; index < Math.min(offset + 400, chunkCount); index += 1) {
        batch.set(activity.ref.collection('audienceSnapshots').doc(`${docPrefix}${String(index).padStart(4, '0')}`), {
          activityId: activity.id,
          schemaVersion: AUDIENCE_SNAPSHOT_SCHEMA_VERSION,
          audienceRevision: revision,
          snapshotKind,
          chunkIndex: index,
          memberCount: members.slice(index * chunkSize, (index + 1) * chunkSize).length,
          members: members.slice(index * chunkSize, (index + 1) * chunkSize),
          createdBy: personStableKey(actor),
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: false });
      }
      await batch.commit();
    }
    return chunkCount;
  }

  async function createAudienceSnapshot(activity, actor, options = {}) {
    const force = options.force === true;
    const currentRevision = Math.max(Number(activity.data.audienceSnapshotRevision || 0), 0);
    if (!force && Number(activity.data.audienceSnapshotVersion || 0) >= AUDIENCE_SNAPSHOT_SCHEMA_VERSION) {
      return {
        count: Number(activity.data.audienceSnapshotCount || 0),
        revision: Math.max(currentRevision, 1),
        chunkCount: Number(activity.data.audienceSnapshotChunkCount || 0),
        docPrefix: clean(activity.data.audienceSnapshotDocPrefix, 40) || 'v1_',
        addedCount: Number(activity.data.audienceSnapshotDeltaCount || 0),
        deltaChunkCount: Number(activity.data.audienceSnapshotDeltaChunkCount || 0),
        deltaDocPrefix: clean(activity.data.audienceSnapshotDeltaDocPrefix, 40),
      };
    }
    const previousMeta = audienceSnapshotRevisionMeta(activity.data, currentRevision);
    const previousMembers = force && currentRevision > 0
      ? await loadAudienceSnapshotMembersByMeta(activity.ref, previousMeta)
      : [];
    const previousKeys = new Set(previousMembers.map(audienceSnapshotMemberKey).filter(Boolean));
    const members = await collectAudienceSnapshotMembers(activity.data);
    const addedMembers = members.filter((member) => {
      const key = audienceSnapshotMemberKey(member);
      return Boolean(key && !previousKeys.has(key));
    });
    const revision = force ? Math.max(currentRevision + 1, 2) : Math.max(currentRevision, 1);
    const docPrefix = `r${String(revision).padStart(4, '0')}_`;
    const deltaDocPrefix = `d${String(revision).padStart(4, '0')}_`;
    const chunkCount = await writeAudienceSnapshotChunks({
      activity,
      actor,
      members,
      revision,
      docPrefix,
      snapshotKind: 'full',
    });
    const deltaChunkCount = await writeAudienceSnapshotChunks({
      activity,
      actor,
      members: addedMembers,
      revision,
      docPrefix: deltaDocPrefix,
      snapshotKind: 'added',
    });
    const existingHistory = activity.data.audienceSnapshotRevisions
      && typeof activity.data.audienceSnapshotRevisions === 'object'
      ? activity.data.audienceSnapshotRevisions
      : {};
    const historyEntries = Object.entries({
      ...existingHistory,
      [String(revision)]: {
        docPrefix,
        chunkCount,
        count: members.length,
      },
    }).sort(([a], [b]) => Number(a) - Number(b)).slice(-10);
    const audienceSnapshotRevisions = Object.fromEntries(historyEntries);
    await activity.ref.set({
      audienceSnapshotVersion: AUDIENCE_SNAPSHOT_SCHEMA_VERSION,
      audienceSnapshotRevision: revision,
      audienceSnapshotDocPrefix: docPrefix,
      audienceSnapshotCount: members.length,
      audienceSnapshotChunkCount: chunkCount,
      audienceSnapshotDeltaDocPrefix: deltaDocPrefix,
      audienceSnapshotDeltaCount: addedMembers.length,
      audienceSnapshotDeltaChunkCount: deltaChunkCount,
      audienceSnapshotRevisions,
      audienceSnapshotCreatedAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });
    return {
      count: members.length,
      revision,
      chunkCount,
      docPrefix,
      addedCount: addedMembers.length,
      deltaChunkCount,
      deltaDocPrefix,
    };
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
    await assertDraftCreator(actor);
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
      if (!await canManageActivitySafe(actor)) {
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
      requiredSessionCount: draft.structureMode === 'multi_session_course' ? generated.length : 0,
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
          schemaVersion: draft.schemaVersion,
          structureMode: draft.structureMode,
          registrationMode: draft.registrationMode,
          attendancePolicy: draft.attendancePolicy,
          attendanceOpenMinutesBefore: draft.attendanceOpenMinutesBefore,
          attendanceCloseMinutesAfter: draft.attendanceCloseMinutesAfter,
          capacityPolicy: draft.capacityPolicy,
          maxExtraAttendees: draft.maxExtraAttendees,
          audiencePolicy: draft.audiencePolicy,
          completionRule: draft.completionRule,
          minimumAttendancePercentage: draft.minimumAttendancePercentage,
          halfAttendanceCreditPercentage: draft.halfAttendanceCreditPercentage,
          required: draft.structureMode === 'multi_session_course',
          requiredSessionCount: draft.structureMode === 'multi_session_course' ? generated.length : 0,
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
    await assertManager(actor);
    const activityId = clean(data?.activityId, 200);
    if (!activityId) throw new HttpsError('invalid-argument', 'Activity unavailable.');
    const activityRef = db.collection(COLLECTIONS.activities).doc(activityId);
    const sessionsQuery = db.collection(COLLECTIONS.sessions)
      .where('activityId', '==', activityId)
      .limit(MAX_SESSIONS_PER_ACTIVITY + 1);
    const bookingHistoryQuery = db.collection(COLLECTIONS.bookings)
      .where('activityId', '==', activityId)
      .limit(1);
    const nowMs = Date.now();
    const audienceUpdateOperationId = deterministicId(
      'educational_audience_update',
      activityId,
      personStableKey(actor),
      nowMs,
    );
    const result = await db.runTransaction(async (transaction) => {
      const freshActivity = await transaction.get(activityRef);
      if (!freshActivity.exists) throw new HttpsError('not-found', 'Activity unavailable.');
      const activityData = freshActivity.data() || {};
      if (!canManageActivity(actor)) {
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
      if (audienceChanged) {
        const currentPolicies = normalizeEducationalActivityPolicies(activityData);
        if (currentPolicies.audiencePolicy !== 'live_until_registration_close') {
          throw new HttpsError(
            'failed-precondition',
            'Target Audience is locked after publication for this Activity.',
          );
        }
        if (activityData.status !== 'published') {
          throw new HttpsError(
            'failed-precondition',
            'Target Audience can change only before the Activity starts.',
          );
        }
        if (activityData.mandatoryNotificationCampaignStatus === 'processing') {
          throw new HttpsError(
            'aborted',
            'Wait for the mandatory notification campaign to finish before changing the audience.',
          );
        }
        const registrationStillOpen = sessionsSnap.docs.some((item) => {
          const sessionData = item.data() || {};
          if (sessionData.status !== 'scheduled') return false;
          const startsAtMs = sessionData.startsAt?.toMillis?.() || 0;
          const deadlineMs = sessionData.bookingDeadlineAt?.toMillis?.() || startsAtMs;
          return deadlineMs > nowMs;
        });
        if (!registrationStillOpen && !scheduleChanged) {
          throw new HttpsError(
            'failed-precondition',
            'Target Audience is locked because registration has closed.',
          );
        }
      }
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
      if (audienceChanged && scheduleChanged) {
        const configuredDeadlineMs = normalized.changes.bookingDeadline
          ? Date.parse(normalized.changes.bookingDeadline)
          : 0;
        const registrationStillOpen = generatedSessions.some((item) => (
          (configuredDeadlineMs || item.startsAtMs) > nowMs
        ));
        if (!registrationStillOpen) {
          throw new HttpsError(
            'failed-precondition',
            'Target Audience is locked because registration has closed.',
          );
        }
      }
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
        requiredSessionCount: normalized.changes.structureMode === 'multi_session_course'
          ? (scheduleChanged ? generatedSessions.length : Math.max(
            Number(activityData.requiredSessionCount || 0),
            sessionsSnap.docs.filter((item) => item.data()?.required !== false
              && item.data()?.status !== 'cancelled').length,
          ))
          : 0,
        ...(audienceChanged ? {
          audienceRevisionState: 'refreshing_snapshot',
          audienceRevisionOperationId: audienceUpdateOperationId,
          audienceRevisionStartedAt: admin.firestore.FieldValue.serverTimestamp(),
          audienceRevisionErrorCode: null,
        } : {}),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      const sessionPatch = {
        identitySchemaVersion: IDENTITY_SCHEMA_VERSION,
        schemaVersion: normalized.changes.schemaVersion,
        structureMode: normalized.changes.structureMode,
        registrationMode: normalized.changes.registrationMode,
        attendancePolicy: normalized.changes.attendancePolicy,
        attendanceOpenMinutesBefore: normalized.changes.attendanceOpenMinutesBefore,
        attendanceCloseMinutesAfter: normalized.changes.attendanceCloseMinutesAfter,
        capacityPolicy: normalized.changes.capacityPolicy,
        maxExtraAttendees: normalized.changes.maxExtraAttendees,
        audiencePolicy: normalized.changes.audiencePolicy,
        completionRule: normalized.changes.completionRule,
        minimumAttendancePercentage: normalized.changes.minimumAttendancePercentage,
        halfAttendanceCreditPercentage: normalized.changes.halfAttendanceCreditPercentage,
        required: normalized.changes.structureMode === 'multi_session_course',
        requiredSessionCount: normalized.changes.structureMode === 'multi_session_course'
          ? (scheduleChanged ? generatedSessions.length : Math.max(
            Number(activityData.requiredSessionCount || 0),
            sessionsSnap.docs.filter((item) => item.data()?.required !== false
              && item.data()?.status !== 'cancelled').length,
          ))
          : 0,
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
        const descriptiveSessionPatch = {
          identitySchemaVersion: sessionPatch.identitySchemaVersion,
          schemaVersion: sessionPatch.schemaVersion,
          structureMode: sessionPatch.structureMode,
          registrationMode: sessionPatch.registrationMode,
          attendancePolicy: sessionPatch.attendancePolicy,
          attendanceOpenMinutesBefore: sessionPatch.attendanceOpenMinutesBefore,
          attendanceCloseMinutesAfter: sessionPatch.attendanceCloseMinutesAfter,
          capacityPolicy: sessionPatch.capacityPolicy,
          maxExtraAttendees: sessionPatch.maxExtraAttendees,
          audiencePolicy: sessionPatch.audiencePolicy,
          completionRule: sessionPatch.completionRule,
          minimumAttendancePercentage: sessionPatch.minimumAttendancePercentage,
          halfAttendanceCreditPercentage: sessionPatch.halfAttendanceCreditPercentage,
          required: sessionPatch.required,
          requiredSessionCount: sessionPatch.requiredSessionCount,
          activityTitle: sessionPatch.activityTitle,
          activityType: sessionPatch.activityType,
          classification: sessionPatch.classification,
          activityStartDateKey: sessionPatch.activityStartDateKey,
          activityEndDateKey: sessionPatch.activityEndDateKey,
          speakerNames: sessionPatch.speakerNames,
          speakerEmployeeIdsNormalized: sessionPatch.speakerEmployeeIdsNormalized,
          speakerEmployeeIdsExact: sessionPatch.speakerEmployeeIdsExact,
          speakerAuthUids: sessionPatch.speakerAuthUids,
          speakerEmployeeDocumentIds: sessionPatch.speakerEmployeeDocumentIds,
          organizer: sessionPatch.organizer,
          organizerEmployeeDocumentId: sessionPatch.organizerEmployeeDocumentId,
          organizerAuthUid: sessionPatch.organizerAuthUid,
          deliveryMode: sessionPatch.deliveryMode,
          location: sessionPatch.location,
          meetingLink: sessionPatch.meetingLink,
          audienceKeys: sessionPatch.audienceKeys,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        };
        sessionsSnap.docs.forEach((item) => {
          const value = item.data() || {};
          const futureScheduled = value.status === 'scheduled'
            && (value.startsAt?.toMillis?.() || 0) > nowMs;
          const descriptiveEditable = ['scheduled', 'in_progress', 'ending'].includes(value.status);
          const bookedCount = Number(value.bookedCount || 0);
          if (!descriptiveEditable && !futureScheduled) return;
          transaction.set(item.ref, {
            ...(descriptiveEditable ? descriptiveSessionPatch : {}),
            ...(futureScheduled ? {
              capacity: normalized.changes.capacity,
              bookingDeadlineAt,
              hasRegularSeat: bookedCount < normalized.changes.capacity,
            } : {}),
          }, { merge: true });
        });
      }
      return {
        activityData,
        changes: normalized.changes,
        deliveryChanged,
        audienceChanged,
        audienceUpdateOperationId,
        previousAudienceKeys: Array.isArray(activityData.audienceKeys) ? activityData.audienceKeys : [],
        previousSpecificEmployees: Array.isArray(activityData.specificEmployees)
          ? activityData.specificEmployees
          : [],
        sessionCount: scheduleChanged ? generatedSessions.length : sessionsSnap.size,
      };
    });
    if (result.audienceChanged) {
      let audienceSnapshot;
      try {
        const freshSnapshot = await activityRef.get();
        const freshActivity = { ref: activityRef, id: activityId, data: freshSnapshot.data() || {} };
        audienceSnapshot = await createAudienceSnapshot(freshActivity, actor, { force: true });
        await activityRef.set({
          audienceRevisionState: 'complete',
          audienceRevisionOperationId: null,
          audienceRevisionCompletedAt: admin.firestore.FieldValue.serverTimestamp(),
          audienceRevisionErrorCode: null,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
      } catch (error) {
        await db.runTransaction(async (transaction) => {
          const [currentActivity, currentSessions] = await Promise.all([
            transaction.get(activityRef),
            transaction.get(sessionsQuery),
          ]);
          const value = currentActivity.data() || {};
          if (!currentActivity.exists
            || clean(value.audienceRevisionOperationId, 200)
              !== result.audienceUpdateOperationId) return;
          transaction.set(activityRef, {
            audienceKeys: result.previousAudienceKeys,
            specificEmployees: result.previousSpecificEmployees,
            audienceRevisionState: 'failed_rolled_back',
            audienceRevisionOperationId: null,
            audienceRevisionErrorCode: safeErrorCode(error),
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          }, { merge: true });
          currentSessions.docs.forEach((item) => {
            const sessionData = item.data() || {};
            if (['completed', 'cancelled'].includes(sessionData.status)) return;
            transaction.set(item.ref, {
              audienceKeys: result.previousAudienceKeys,
              updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            }, { merge: true });
          });
        });
        throw error;
      }
      const currentActivity = await activityRef.get();
      const currentActivityData = currentActivity.data() || {};
      const policies = normalizeEducationalActivityPolicies(currentActivityData);
      const autoEnrollment = policies.structureMode === 'multi_session_course'
        && policies.registrationMode === 'auto_enroll';
      if (autoEnrollment && audienceSnapshot.addedCount > 0) {
        const operationVersion = Date.now();
        await activityRef.set({
          autoEnrollmentState: 'pending',
          autoEnrollmentOperationVersion: operationVersion,
          autoEnrollmentChunkIndex: 0,
          autoEnrollmentMemberOffset: 0,
          autoEnrollmentSnapshotPrefix: audienceSnapshot.deltaDocPrefix,
          autoEnrollmentSnapshotChunkCount: audienceSnapshot.deltaChunkCount,
          autoEnrollmentAudienceRevision: audienceSnapshot.revision,
          autoEnrollmentProcessedEmployeeCount: 0,
          autoEnrollmentFailedEmployeeCount: 0,
          autoEnrollmentStartedAt: admin.firestore.FieldValue.serverTimestamp(),
          autoEnrollmentCompletedAt: null,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
        await enqueueAutoEnrollmentTask({
          activityId,
          operationVersion,
          chunkIndex: 0,
          memberOffset: 0,
        });
      }
      if (currentActivityData.activityType === 'mandatory' && audienceSnapshot.addedCount > 0) {
        await enqueueMandatoryAnnouncementTask({
          activityId,
          audienceRevision: audienceSnapshot.revision,
        });
      }
    }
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
    const actor = await actorFor(context, data, { allowViewAs: true });
    const nowMs = Date.now();
    const audienceKeys = buildAudienceKeysForEmployee(actor.employee);
    if (await legacyIdentityIsUnique(actor)) {
      audienceKeys.push(`employee:${actor.employeeIdLegacyNormalized}`);
    }
    const home = data?.home === true;
    const requestedPageSize = Math.min(
      Math.max(Number(data?.pageSize || AVAILABLE_PAGE_SIZE), 1),
      AVAILABLE_PAGE_SIZE,
    );
    const cursorStartsAtMillis = Number(data?.cursorStartsAtMillis || 0);
    const cursorId = clean(data?.cursorId, 200);
    const excludedActivityIds = new Set(
      (Array.isArray(data?.excludedActivityIds) ? data.excludedActivityIds : [])
        .map((value) => clean(value, 200))
        .filter(Boolean)
        .slice(0, 300),
    );
    const bookingScanCap = home ? 120 : MAX_ACTIVE_BOOKINGS_SCAN;
    const scanLimit = home ? 100 : MAX_AVAILABLE_SESSION_SCAN;
    const resultLimit = home ? 10 : requestedPageSize;
    const activeBookingsPromise = (async () => {
      const bookedActivityIds = new Set();
      let nextBookingDoc = null;
      let bookingCursor = null;
      let bookingScanned = 0;
      do {
        const bookingPageLimit = Math.min(100, bookingScanCap - bookingScanned);
        let bookingQuery = db.collection(COLLECTIONS.bookings)
          .where('employeeAuthUid', '==', actor.uid)
          .where('status', 'in', ['booked', 'extra_approved'])
          .orderBy('startsAt', 'asc')
          .limit(bookingPageLimit);
        if (bookingCursor) bookingQuery = bookingQuery.startAfter(bookingCursor);
        const bookingPage = await bookingQuery.get();
        if (bookingPage.empty) break;
        bookingPage.docs.forEach((item) => {
          const bookingData = item.data() || {};
          const activityId = clean(bookingData.activityId, 200);
          if (activityId) bookedActivityIds.add(activityId);
          if (!nextBookingDoc && (bookingData.startsAt?.toMillis?.() || 0) > nowMs) {
            nextBookingDoc = item;
          }
        });
        bookingScanned += bookingPage.size;
        bookingCursor = bookingPage.docs[bookingPage.docs.length - 1];
        if (bookingPage.size < bookingPageLimit) break;
      } while (bookingScanned < bookingScanCap);
      return { bookedActivityIds, nextBookingDoc };
    })();

    const candidateSessionsPromise = (async () => {
      const candidates = new Map();
      let scanned = 0;
      let cursor = cursorStartsAtMillis > 0 && cursorId
        ? {
          startsAt: admin.firestore.Timestamp.fromMillis(cursorStartsAtMillis),
          id: cursorId,
        }
        : null;
      let lastScanned = null;
      let exhausted = false;
      do {
        let sessionQuery = db.collection(COLLECTIONS.sessions)
          .where('audienceKeys', 'array-contains-any', audienceKeys)
          .where('activityStatus', '==', 'published')
          .where('status', '==', 'scheduled')
          .where('startsAt', '>', admin.firestore.Timestamp.fromMillis(nowMs))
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
          const value = item.data() || {};
          const activityId = clean(value.activityId, 200);
          if (!activityId || excludedActivityIds.has(activityId)) return;
          const availability = regularSessionAvailability(value, nowMs);
          const current = candidates.get(activityId) || {
            activityId,
            first: item,
            nextBookable: null,
            observedBookableSessionCount: 0,
            observedAvailableSeats: 0,
          };
          if (availability.state === 'available') {
            current.observedBookableSessionCount += 1;
            current.observedAvailableSeats += availability.availableSeats;
            if (!current.nextBookable) current.nextBookable = item;
          }
          candidates.set(activityId, current);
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
      } while (scanned < scanLimit);
      return { candidates, exhausted, lastScanned };
    })();

    const [activeBookingsResult, candidateSessionsResult] = await Promise.allSettled([
      activeBookingsPromise,
      candidateSessionsPromise,
    ]);
    if (activeBookingsResult.status === 'rejected') throw activeBookingsResult.reason;
    if (candidateSessionsResult.status === 'rejected') throw candidateSessionsResult.reason;
    const { bookedActivityIds, nextBookingDoc } = activeBookingsResult.value;
    const { candidates, exhausted, lastScanned } = candidateSessionsResult.value;
    bookedActivityIds.forEach((activityId) => candidates.delete(activityId));

    const candidatePriority = (candidate) => {
      const value = candidate.first.data() || {};
      const selfBooking = clean(value.registrationMode, 40) === 'self_booking';
      const mandatory = clean(value.activityType, 20) === 'mandatory';
      if (mandatory && selfBooking) return 0;
      if (selfBooking) return 1;
      if (mandatory) return 2;
      return 3;
    };
    const orderedCandidates = Array.from(candidates.values()).sort((left, right) => (
      candidatePriority(left) - candidatePriority(right)
      || (left.first.data()?.startsAt?.toMillis?.() || 0)
        - (right.first.data()?.startsAt?.toMillis?.() || 0)
    ));
    const resolvedCandidates = await resolveAvailableCandidatesWithBoundedConcurrency({
      orderedCandidates,
      resultLimit,
      exactAvailability: (activityId) => exactFutureActivityAvailability(activityId, nowMs),
    });
    const sessions = resolvedCandidates
      .filter(({ exact }) => ['available', 'all_full'].includes(exact.availabilityState)
        && exact.representative)
      .map(({ exact }) => sessionResponse(exact.representative.id, {
        ...(exact.representative.data() || {}),
        availabilityState: exact.availabilityState,
        bookableSessionCount: exact.bookableSessionCount,
        futureSessionCount: exact.futureSessionCount,
        totalAvailableSeats: exact.totalAvailableSeats,
      }))
      .slice(0, resultLimit);
    const nextCursor = !exhausted && lastScanned
      ? {
        cursorStartsAtMillis: lastScanned.data()?.startsAt?.toMillis?.() || 0,
        cursorId: lastScanned.id,
      }
      : null;
    const summary = home ? (() => {
      const selfBookableSessions = sessions.filter((item) => item.registrationMode === 'self_booking');
      const mandatoryActionCount = selfBookableSessions.filter((item) => (
        item.activityType === 'mandatory'
        && (item.availabilityState === 'available'
          || item.capacityPolicy === 'waitlist'
          || item.capacityPolicy === 'approved_overbooking')
      )).length;
      return {
        visibleActivityCount: sessions.length,
        hasMoreAvailable: !!nextCursor,
        mandatoryActionCount,
        selfBookableCount: selfBookableSessions.length,
        managedActivityCount: sessions.length - selfBookableSessions.length,
        nextBooking: nextBookingDoc
          ? bookingResponse(nextBookingDoc.id, nextBookingDoc.data() || {})
          : null,
        recommendedTab: selfBookableSessions.length
          ? 'available'
          : nextBookingDoc ? 'bookings' : 'available',
      };
    })() : null;
    return {
      sessions,
      nextCursor,
      ...(summary ? { summary } : {}),
    };
  });

  const loadMyEducationalBookings = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data, { allowViewAs: true });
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
    await assertDraftCreator(actor);
    if (!await canManageActivitySafe(actor)) {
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
    let audienceRevision = Math.max(
      Number(activity.data.audienceSnapshotRevision || 0),
      Number(activity.data.audienceSnapshotVersion || 0) > 0 ? 1 : 0,
    );
    if (!alreadyPublished) {
      const audienceSnapshot = await createAudienceSnapshot(activity, actor);
      const audienceCount = audienceSnapshot.count;
      audienceRevision = audienceSnapshot.revision;
      const policies = normalizeEducationalActivityPolicies(activity.data);
      const autoEnrollment = policies.structureMode === 'multi_session_course'
        && policies.registrationMode === 'auto_enroll';
      const autoEnrollmentOperationVersion = Date.now();
      const batch = db.batch();
      batch.set(activity.ref, {
        status: 'published',
        publishedAt: admin.firestore.FieldValue.serverTimestamp(),
        publishedBy: actor.employeeIdNormalized,
        ...(autoEnrollment ? {
          autoEnrollmentState: audienceCount > 0 ? 'pending' : 'completed',
          autoEnrollmentOperationVersion,
          autoEnrollmentChunkIndex: 0,
          autoEnrollmentMemberOffset: 0,
          autoEnrollmentSnapshotPrefix: audienceSnapshot.deltaDocPrefix || audienceSnapshot.docPrefix,
          autoEnrollmentSnapshotChunkCount: audienceSnapshot.deltaChunkCount || audienceSnapshot.chunkCount,
          autoEnrollmentAudienceRevision: audienceSnapshot.revision,
          autoEnrollmentProcessedEmployeeCount: 0,
          autoEnrollmentFailedEmployeeCount: 0,
          autoEnrollmentStartedAt: admin.firestore.FieldValue.serverTimestamp(),
          autoEnrollmentCompletedAt: audienceCount > 0
            ? null
            : admin.firestore.FieldValue.serverTimestamp(),
        } : {}),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      sessionsSnap.docs.forEach((item) => batch.set(item.ref, {
        status: 'scheduled',
        activityStatus: 'published',
        hasRegularSeat: Number(item.data()?.bookedCount || 0) < Number(item.data()?.capacity || 0),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true }));
      await batch.commit();
      if (autoEnrollment && audienceCount > 0) {
        await enqueueAutoEnrollmentTask({
          activityId: activity.id,
          operationVersion: autoEnrollmentOperationVersion,
          chunkIndex: 0,
          memberOffset: 0,
        });
      }
    }
    const notifiedRevision = Math.max(Number(activity.data.mandatoryNotificationAudienceRevision || 0), 0);
    if (activity.data.activityType === 'mandatory'
      && audienceRevision > notifiedRevision) {
      await enqueueMandatoryAnnouncementTask({
        activityId: activity.id,
        audienceRevision,
      });
    }
    console.log('educational_activity_published', { activityId: activity.id, actor: actor.employeeIdNormalized });
    return { activityId: activity.id, published: true, unchanged: alreadyPublished };
  });

  const bookEducationalSession = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data);
    const activity = await getActivity(data?.activityId);
    const session = await getSession(data?.sessionId);
    await assertSessionActivity(session, activity.id);
    const policies = normalizeEducationalActivityPolicies(activity.data);
    if (policies.structureMode !== 'repeated_offering'
      || policies.registrationMode !== 'self_booking') {
      throw new HttpsError(
        'failed-precondition',
        policies.structureMode === 'multi_session_course'
          ? 'Register for the full course instead of one Session.'
          : 'Self booking is unavailable for this Activity.',
      );
    }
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

  const registerEducationalCourse = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data);
    const activity = await getActivity(data?.activityId);
    const policies = normalizeEducationalActivityPolicies(activity.data);
    if (policies.structureMode !== 'multi_session_course'
      || policies.registrationMode !== 'self_booking') {
      throw new HttpsError('failed-precondition', 'Self registration is unavailable for this Activity.');
    }
    if (!ACTIVE_ACTIVITY_STATUSES.has(activity.data.status)
      || !await actorAudienceMatches(activity.data.audienceKeys, actor)) {
      throw new HttpsError('permission-denied', 'You are not eligible for this course.');
    }
    const sessionDocs = await loadCourseSessions(activity.id);
    const result = await createCourseEnrollment({
      activity,
      sessionDocs,
      participant: {
        authUid: actor.uid,
        employeeDocumentId: actor.employeeDocId,
        employeeId: actor.employeeId,
        employeeIdExact: actor.employeeIdExact,
        employeeIdLegacyNormalized: actor.employeeIdLegacyNormalized,
        fullName: actor.fullName,
        role: actor.role,
      },
      enrollmentMode: 'self_booking',
      allowApprovedExtra: false,
    });
    return { activityId: activity.id, status: 'registered', ...result };
  });

  const cancelEducationalEnrollment = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data);
    const enrollmentGroupId = clean(data?.enrollmentGroupId, 200);
    if (!enrollmentGroupId) throw new HttpsError('invalid-argument', 'Course registration unavailable.');
    const bookingsSnap = await db.collection(COLLECTIONS.bookings)
      .where('enrollmentGroupId', '==', enrollmentGroupId)
      .limit(MAX_SESSIONS_PER_ACTIVITY + 1)
      .get();
    if (bookingsSnap.empty) throw new HttpsError('not-found', 'Course registration unavailable.');
    if (bookingsSnap.size > MAX_SESSIONS_PER_ACTIVITY) {
      throw new HttpsError('resource-exhausted', 'Course registration is too large to cancel safely.');
    }
    const first = bookingsSnap.docs[0].data() || {};
    const activity = await getActivity(first.activityId);
    const legacyUnique = await legacyIdentityIsUnique(actor);
    const actorOwnsEnrollment = bookingsSnap.docs.every((item) => personMatches(
      item.data() || {},
      actor,
      { allowLegacy: true, legacyUnique },
    ));
    const managerAccess = await canManageActivitySafe(actor);
    if (!actorOwnsEnrollment && !managerAccess) {
      throw new HttpsError('permission-denied', 'Access restricted.');
    }
    if (actorOwnsEnrollment
      && !managerAccess
      && clean(first.enrollmentMode, 40) !== 'self_booking') {
      throw new HttpsError(
        'failed-precondition',
        'This course registration is managed by the Activity manager.',
      );
    }
    const cancellationReason = managerAccess && !actorOwnsEnrollment
      ? 'manager_removed_course_enrollment'
      : 'employee_cancelled_course';
    const cancelledCount = await db.runTransaction(async (transaction) => {
      const [freshActivity, freshBookings, freshSessions] = await Promise.all([
        transaction.get(activity.ref),
        Promise.all(bookingsSnap.docs.map((item) => transaction.get(item.ref))),
        Promise.all(bookingsSnap.docs.map((item) => transaction.get(
          db.collection(COLLECTIONS.sessions).doc(clean(item.data()?.sessionId, 200)),
        ))),
      ]);
      if (!freshActivity.exists) throw new HttpsError('not-found', 'Activity unavailable.');
      let cancelled = 0;
      for (let index = 0; index < freshBookings.length; index += 1) {
        const bookingSnap = freshBookings[index];
        const sessionSnap = freshSessions[index];
        if (!bookingSnap.exists || !sessionSnap.exists) continue;
        const booking = bookingSnap.data() || {};
        const session = sessionSnap.data() || {};
        if (!ACTIVE_BOOKING_STATUSES.has(booking.status)) continue;
        const block = bookingCancellationBlockReason({
          booking,
          session,
          activity: freshActivity.data() || {},
          nowMs: Date.now(),
        });
        if (block) throw new HttpsError('failed-precondition', block);
        const counter = booking.bookingType === 'extra' ? 'extraAttendeeCount' : 'bookedCount';
        transaction.set(bookingSnap.ref, {
          status: 'cancelled',
          cancelledAt: admin.firestore.FieldValue.serverTimestamp(),
          cancelledBy: personStableKey(actor),
          cancellationReason,
          reminderVersion: Number(booking.reminderVersion || 1) + 1,
          reminderState: 'cancelled',
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
        transaction.set(sessionSnap.ref, {
          [counter]: Math.max(Number(session[counter] || 0) - 1, 0),
          ...(counter === 'bookedCount'
            ? { hasRegularSeat: Number(session.bookedCount || 0) - 1 < Number(session.capacity || 0) }
            : {}),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
        cancelled += 1;
      }
      if (cancelled > 0) {
        const activityData = freshActivity.data() || {};
        transaction.set(activity.ref, {
          registeredEmployeeCount: Math.max(Number(activityData.registeredEmployeeCount || 0) - 1, 0),
          registrationBookingCount: Math.max(
            Number(activityData.registrationBookingCount || 0) - cancelled,
            0,
          ),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
      }
      return cancelled;
    });
    return { enrollmentGroupId, status: 'cancelled', cancelledBookingCount: cancelledCount };
  });

  const assignEducationalParticipants = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data);
    await assertManager(actor);
    const activity = await getActivity(data?.activityId);
    if (!await canManageActivitySafe(actor)) {
      throw new HttpsError('permission-denied', 'Access restricted.');
    }
    const policies = normalizeEducationalActivityPolicies(activity.data);
    if (policies.structureMode !== 'multi_session_course'
      || policies.registrationMode !== 'manager_assignment') {
      throw new HttpsError('failed-precondition', 'Manager Assignment is unavailable for this Activity.');
    }
    const people = normalizePeople(data?.people).slice(0, 25);
    if (!people.length) throw new HttpsError('invalid-argument', 'Select at least one employee.');
    const sessionDocs = await loadCourseSessions(activity.id);
    const results = [];
    for (const participant of people) {
      try {
        const enrollment = await createCourseEnrollment({
          activity,
          sessionDocs,
          participant,
          enrollmentMode: 'manager_assignment',
          requireAudienceMatch: true,
          allowApprovedExtra: true,
        });
        let notificationWarning = '';
        if (enrollment.createdBookingCount > 0) {
          try {
            await writeCourseEnrollmentNotification({
              activity,
              participant,
              enrollmentMode: 'manager_assignment',
              enrollmentGroupId: enrollment.enrollmentGroupId,
              enrollmentVersion: enrollment.enrollmentVersion,
            });
          } catch (notificationError) {
            notificationWarning = 'Enrollment was created, but its notification could not be delivered.';
            console.error('educational_course_assignment_notification_failed', {
              activityId: activity.id,
              employeeIdExact: participant.employeeIdExact,
              message: clean(notificationError?.message, 240),
            });
          }
        }
        results.push({
          employeeIdExact: participant.employeeIdExact,
          employeeName: participant.fullName,
          status: enrollment.createdBookingCount > 0 ? 'assigned' : 'unchanged',
          enrollmentGroupId: enrollment.enrollmentGroupId,
          ...(notificationWarning ? { message: notificationWarning } : {}),
        });
      } catch (error) {
        results.push({
          employeeIdExact: participant.employeeIdExact,
          employeeName: participant.fullName,
          status: 'failed',
          message: clean(error?.message, 240),
        });
      }
    }
    return {
      activityId: activity.id,
      assigned: results.filter((item) => item.status === 'assigned').length,
      unchanged: results.filter((item) => item.status === 'unchanged').length,
      failed: results.filter((item) => item.status === 'failed').length,
      results,
    };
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
    const policies = normalizeEducationalActivityPolicies(activity.data);
    if (policies.capacityPolicy === 'strict_capacity') {
      throw new HttpsError('failed-precondition', 'This Activity uses strict capacity and does not accept requests.');
    }
    const requestType = requestTypeForCapacityPolicy(policies.capacityPolicy);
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
    const actorCourseBookingsQuery = db.collection(COLLECTIONS.bookings)
      .where('employeeAuthUid', '==', actor.uid)
      .where('activityId', '==', activity.id)
      .orderBy('startsAt', 'asc')
      .limit(MAX_SESSIONS_PER_ACTIVITY);
    await db.runTransaction(async (transaction) => {
      const [freshActivity, futureSessionsSnap, requestSnaps, bookingSnaps, actorCourseBookings] = await Promise.all([
        transaction.get(activity.ref),
        transaction.get(futureSessionsQuery),
        Promise.all(requestRefs.map((ref) => transaction.get(ref))),
        Promise.all(bookingRefs.map((ref) => transaction.get(ref))),
        transaction.get(actorCourseBookingsQuery),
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
      const requiredSessions = futureSessionsSnap.docs.filter((item) => item.data()?.required !== false);
      const availableRequiredCount = requiredSessions.filter((item) => (
        regularSessionAvailability(item.data() || {}, nowMs).state === 'available'
      )).length;
      const hasAvailableRegularSeat = policies.structureMode === 'multi_session_course'
        ? requiredSessions.length > 0 && availableRequiredCount === requiredSessions.length
        : availableRequiredCount > 0;
      if (hasAvailableRegularSeat) {
        throw new HttpsError(
          'failed-precondition',
          policies.structureMode === 'multi_session_course'
            ? 'Register for the available course instead.'
            : 'Book an available session instead.',
        );
      }
      const requestedSessionData = requestedSessionSnap.data() || {};
      if (policies.structureMode === 'multi_session_course') {
        const expectedRequiredSessionCount = Math.max(
          Number(activityData.requiredSessionCount || 0),
          requiredSessions.length,
        );
        if (!requiredSessions.length || requiredSessions.length !== expectedRequiredSessionCount) {
          throw new HttpsError('failed-precondition', 'Full course registration has closed.');
        }
      }
      if (clean(requestedSessionData.activityId, 200) !== activity.id
        || requestedSessionData.status !== 'scheduled'
        || (requestedSessionData.startsAt?.toMillis?.() || 0) <= nowMs) {
        throw new HttpsError('failed-precondition', 'Session unavailable.');
      }
      const requestedAvailability = regularSessionAvailability(requestedSessionData, nowMs);
      if (requestedAvailability.state !== 'full') {
        throw new HttpsError(
          'failed-precondition',
          requestedAvailability.state === 'registration_closed'
            ? 'Registration is closed for the selected Session.'
            : 'Attendance Requests are available only for a full Session.',
        );
      }
      const existingRequest = requestSnap?.exists ? requestSnap.data() || {} : {};
      if (['pending', 'approved'].includes(existingRequest.status)) {
        throw new HttpsError('already-exists', 'Attendance request already exists.');
      }
      const hasActiveCourseBooking = actorCourseBookings.docs.some((item) => (
        ACTIVE_BOOKING_STATUSES.has(item.data()?.status)
      ));
      if ((bookingSnap?.exists && ACTIVE_BOOKING_STATUSES.has(bookingSnap.data()?.status))
        || hasActiveCourseBooking) {
        throw new HttpsError('already-exists', 'You already have a booking for this activity.');
      }
      const queuePosition = requestType === 'waitlist'
        ? Number(requestedSessionData.waitlistSequence || 0) + 1
        : 0;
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
        requestType,
        queuePosition,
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
      if (requestType === 'waitlist') {
        transaction.set(requestedSessionSnap.ref, {
          waitlistSequence: queuePosition,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
      }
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

  async function loadActorActivityBookings(activityId, actor) {
    try {
      return await db.collection(COLLECTIONS.bookings)
        .where('employeeAuthUid', '==', actor.uid)
        .where('activityId', '==', activityId)
        .orderBy('startsAt', 'asc')
        .limit(MAX_SESSIONS_PER_ACTIVITY)
        .get();
    } catch (error) {
      const code = clean(error?.code || error?.message, 300).toLowerCase();
      if (!code.includes('failed-precondition') && !code.includes('index')) throw error;
      const fallback = await db.collection(COLLECTIONS.bookings)
        .where('employeeAuthUid', '==', actor.uid)
        .orderBy('startsAt', 'desc')
        .limit(MAX_ACTIVE_BOOKINGS_SCAN)
        .get();
      return {
        docs: fallback.docs
          .filter((item) => clean(item.data()?.activityId, 200) === activityId)
          .sort((left, right) => (left.data()?.startsAt?.toMillis?.() || 0)
            - (right.data()?.startsAt?.toMillis?.() || 0)),
      };
    }
  }

  const loadEducationalActivityBundle = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data, { allowViewAs: true });
    const activity = await getActivity(data?.activityId);
    const mode = clean(data?.mode, 30) === 'management' ? 'management' : 'employee';
    const stableScopedAssignment = isAssignedSpeaker(actor, activity.data, false)
      || isAssignedOrganizer(actor, activity.data, false);
    const managerAccess = mode === 'management'
      ? await canManageActivitySafe(actor)
      : false;
    const assignmentLegacyUnique = stableScopedAssignment || managerAccess
      ? false
      : await legacyIdentityIsUnique(actor);
    const speakerVisible = !['draft', 'cancelled'].includes(activity.data.status)
      && isAssignedSpeaker(actor, activity.data, assignmentLegacyUnique);
    const organizerVisible = !['draft', 'cancelled'].includes(activity.data.status)
      && isAssignedOrganizer(actor, activity.data, assignmentLegacyUnique);

    let bookingSnap = null;
    let requestSnap = null;
    let actorBookingDocs = [];
    if (mode !== 'management') {
      const [resolvedBooking, resolvedRequest, actorBookingsPage] = await Promise.all([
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
        loadActorActivityBookings(activity.id, actor),
      ]);
      bookingSnap = resolvedBooking;
      requestSnap = resolvedRequest;
      actorBookingDocs = actorBookingsPage.docs.length
        ? actorBookingsPage.docs
        : bookingSnap?.exists ? [bookingSnap] : [];
      const enrollmentGroupId = clean(bookingSnap?.data()?.enrollmentGroupId, 200);
      if (actorBookingDocs.length <= 1 && enrollmentGroupId) {
        const enrollmentBookings = await db.collection(COLLECTIONS.bookings)
          .where('enrollmentGroupId', '==', enrollmentGroupId)
          .limit(MAX_SESSIONS_PER_ACTIVITY + 1)
          .get();
        if (enrollmentBookings.size > MAX_SESSIONS_PER_ACTIVITY) {
          throw new HttpsError('resource-exhausted', 'Course registration is too large to load safely.');
        }
        actorBookingDocs = enrollmentBookings.docs.sort((left, right) => (
          (left.data()?.startsAt?.toMillis?.() || 0) - (right.data()?.startsAt?.toMillis?.() || 0)
        ));
      }
    }

    const employeeVisible = mode === 'management'
      ? false
      : activity.data.status !== 'draft'
        && ((activity.data.status !== 'cancelled' && await actorAudienceMatches(activity.data.audienceKeys, actor))
          || actorBookingDocs.length > 0);
    if (!employeeVisible && !managerAccess && !speakerVisible && !organizerVisible) {
      throw new HttpsError('permission-denied', 'Activity unavailable.');
    }
    if (mode === 'management' && !managerAccess && !speakerVisible && !organizerVisible) {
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
      myBooking: actorBookingDocs.length
        ? bookingResponse(actorBookingDocs[0].id, actorBookingDocs[0].data() || {})
        : null,
      myBookings: actorBookingDocs.map((item) => bookingResponse(item.id, item.data() || {})),
      myAttendanceRequest: requestSnap?.exists
        ? attendanceRequestResponse(requestSnap.id, requestSnap.data() || {})
        : null,
      permissions: {
        canManage: managerAccess,
        isSpeaker: speakerVisible,
        isOrganizer: organizerVisible,
        canCreateDraft: managerAccess && actor.viewAsPreview !== true,
        canPublish: managerAccess && actor.viewAsPreview !== true,
        canOperate: managerAccess || speakerVisible || organizerVisible,
        canViewReport: managerAccess,
      },
    };
  });

  const loadManagedEducationalActivities = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data, { allowViewAs: true });
    const access = await assertManager(actor);
    const pageSize = 20;
    const cursorMillis = Number(data?.cursorUpdatedAtMillis || 0);
    const cursorId = clean(data?.cursorId, 200);
    let query = db.collection(COLLECTIONS.activities)
      .orderBy('updatedAt', 'desc')
      .orderBy(admin.firestore.FieldPath.documentId(), 'desc');
    if (cursorMillis > 0 && cursorId) {
      query = query.startAfter(admin.firestore.Timestamp.fromMillis(cursorMillis), cursorId);
    }
    const snap = await query.limit(pageSize + 1).get();
    const docs = snap.docs.slice(0, pageSize);
    const hasMore = snap.size > pageSize;
    const last = docs[docs.length - 1];
    return {
      activities: docs.map((item) => activityResponse(
        item.id,
        item.data() || {},
        { management: true },
      )),
      nextCursor: hasMore && last
        ? {
          cursorUpdatedAtMillis: last.data()?.updatedAt?.toMillis?.() || 0,
          cursorId: last.id,
        }
        : null,
      accessReason: access.reason,
      readOnly: access.readOnly === true,
    };
  });

  const loadSpeakerEducationalActivities = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data, { allowViewAs: true });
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

  async function buildOperationalRegistrationCoverage(activity, options = {}) {
    const revision = Math.max(
      Number(activity.data.audienceSnapshotRevision || 0),
      Number(activity.data.audienceSnapshotVersion || 0) > 0 ? 1 : 0,
    );
    const coverageToken = clean(options.coverageToken, 80) || 'shared';
    const cacheKey = `${activity.id}:${revision}:${coverageToken}`;
    if (options.force !== true) {
      const cached = cachedOperationalCoverage(cacheKey);
      if (cached) return cached;
    }
    const [audienceMembers, activeBookingsSnap, waitlistSnap] = await Promise.all([
      loadAudienceSnapshotMembers(activity, revision),
      loadCoverageActiveBookings(activity.id),
      loadPendingWaitlistRequests(activity.id),
    ]);
    const registeredAliases = new Set();
    const registeredLegacyIds = new Set();
    activeBookingsSnap.docs.forEach((item) => {
      const value = item.data() || {};
      personIdentityAliases(value).forEach((alias) => registeredAliases.add(alias));
      const legacyId = educationalLegacyIdentity(value);
      if (legacyId) registeredLegacyIds.add(legacyId);
    });
    const waitlistedAliases = new Set();
    const waitlistedLegacyIds = new Set();
    waitlistSnap.docs.forEach((item) => {
      const value = item.data() || {};
      personIdentityAliases(value).forEach((alias) => waitlistedAliases.add(alias));
      const legacyId = educationalLegacyIdentity(value);
      if (legacyId) waitlistedLegacyIds.add(legacyId);
    });
    const targetMembers = [];
    const seenTargetAliases = new Set();
    const targetLegacyCounts = new Map();
    audienceMembers.forEach((member) => {
      const aliases = personIdentityAliases(member);
      if (!aliases.length || aliases.some((alias) => seenTargetAliases.has(alias))) return;
      aliases.forEach((alias) => seenTargetAliases.add(alias));
      const legacyId = educationalLegacyIdentity(member);
      if (legacyId) targetLegacyCounts.set(legacyId, Number(targetLegacyCounts.get(legacyId) || 0) + 1);
      targetMembers.push({ member, aliases, legacyId });
    });
    const hasUniqueLegacyMatch = (legacyId, candidates) => (
      !!legacyId && targetLegacyCounts.get(legacyId) === 1 && candidates.has(legacyId)
    );
    const isRegisteredTarget = ({ aliases, legacyId }) => (
      aliases.some((alias) => registeredAliases.has(alias))
      || hasUniqueLegacyMatch(legacyId, registeredLegacyIds)
    );
    const isWaitlistedTarget = ({ aliases, legacyId }) => (
      aliases.some((alias) => waitlistedAliases.has(alias))
      || hasUniqueLegacyMatch(legacyId, waitlistedLegacyIds)
    );
    const registeredTargetMembers = targetMembers.filter(isRegisteredTarget);
    const employees = targetMembers
      .filter((target) => !isRegisteredTarget(target))
      .map(({ member, aliases, legacyId }) => ({
        employeeDocumentId: clean(member.employeeDocumentId, 200),
        employeeAuthUid: clean(member.employeeAuthUid || member.authUid, 200),
        employeeId: exactEmployeeId(
          member.employeeIdExact || member.employeeIdRaw || member.employeeId,
        ),
        employeeIdExact: exactEmployeeId(
          member.employeeIdExact || member.employeeIdRaw || member.employeeId,
        ),
        fullName: clean(member.fullName || member.employeeName, 160),
        targetReason: clean(member.targetReason, 120),
        waitlisted: isWaitlistedTarget({ aliases, legacyId }),
      }))
      .sort((left, right) => (
        left.fullName.localeCompare(right.fullName, 'en', { sensitivity: 'base' })
        || left.employeeId.localeCompare(right.employeeId)
      ));
    return storeOperationalCoverage(cacheKey, {
      audienceRevision: revision,
      targetAudienceCount: targetMembers.length,
      registeredCount: registeredTargetMembers.length,
      notRegisteredCount: employees.length,
      waitlistedCount: employees.filter((item) => item.waitlisted).length,
      employees,
    });
  }

  const loadEducationalOperationalOverview = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data, { allowViewAs: true });
    const activity = await getActivity(data?.activityId);
    if (!await canManageActivitySafe(actor)) {
      throw new HttpsError('permission-denied', 'Operational metrics are available to the Activity manager.');
    }
    const policies = normalizeEducationalActivityPolicies(activity.data);
    const reminderStates = ['scheduling', 'enqueued', 'staged', 'completed', 'cancelled', 'expired'];
    const [waitlistedCount, reminderByState] = await Promise.all([
      loadOperationalWaitlistCount(activity.id),
      loadOperationalReminderCounts(activity.id),
    ]);
    const currentRevision = Math.max(
      Number(activity.data.audienceSnapshotRevision || 0),
      Number(activity.data.audienceSnapshotVersion || 0) > 0 ? 1 : 0,
    );
    const completedRevision = Math.max(
      Number(activity.data.mandatoryNotificationAudienceRevision || 0),
      0,
    );
    return {
      activityId: activity.id,
      audienceRevision: currentRevision,
      audienceCount: Math.max(Number(activity.data.audienceSnapshotCount || 0), 0),
      waitlistedCount,
      mandatoryCampaign: {
        applicable: activity.data.activityType === 'mandatory',
        status: clean(
          activity.data.mandatoryNotificationCampaignStatus
            || (completedRevision >= currentRevision && currentRevision > 0 ? 'completed' : 'pending'),
          40,
        ),
        completedRevision,
        currentRevision,
        latestRecipientCount: Math.max(
          Number(activity.data.mandatoryNotificationRecipientCountLatest || 0),
          0,
        ),
        totalRecipientCount: Math.max(
          Number(activity.data.mandatoryNotificationRecipientCount || 0),
          0,
        ),
        startedAt: timestampIso(activity.data.mandatoryNotificationStartedAt),
        sentAt: timestampIso(activity.data.mandatoryNotificationSentAt),
      },
      autoEnrollment: {
        applicable: policies.registrationMode === 'auto_enroll',
        status: clean(activity.data.autoEnrollmentState || 'pending', 40),
        processed: Math.max(Number(activity.data.autoEnrollmentProcessedEmployeeCount || 0), 0),
        failed: Math.max(Number(activity.data.autoEnrollmentFailedEmployeeCount || 0), 0),
        target: Math.max(Number(activity.data.audienceSnapshotCount || 0), 0),
      },
      reminders: {
        total: reminderStates.reduce((sum, state) => sum + Number(reminderByState[state] || 0), 0),
        pending: Number(reminderByState.scheduling || 0),
        enqueued: Number(reminderByState.enqueued || 0),
        staged: Number(reminderByState.staged || 0),
        completed: Number(reminderByState.completed || 0),
        cancelled: Number(reminderByState.cancelled || 0),
        expired: Number(reminderByState.expired || 0),
      },
      generatedAt: new Date().toISOString(),
    };
  });

  const loadEducationalNotRegisteredEmployees = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data, { allowViewAs: true });
    const activity = await getActivity(data?.activityId);
    if (!await canManageActivitySafe(actor)) {
      throw new HttpsError('permission-denied', 'Registration coverage is available to the Activity manager.');
    }
    const offset = Math.max(Number(data?.offset || 0), 0);
    const pageSize = Math.min(Math.max(Number(data?.pageSize || 50), 1), 100);
    const search = clean(data?.search, 160).toLowerCase();
    const coverageToken = clean(data?.coverageToken, 80);
    const coverage = await buildOperationalRegistrationCoverage(activity, {
      coverageToken,
      force: data?.refreshCoverage === true,
    });
    const filtered = search
      ? coverage.employees.filter((item) => (
        `${item.fullName} ${item.employeeId}`.toLowerCase().includes(search)
      ))
      : coverage.employees;
    return {
      activityId: activity.id,
      audienceRevision: coverage.audienceRevision,
      targetAudienceCount: coverage.targetAudienceCount,
      registeredCount: coverage.registeredCount,
      notRegisteredCount: coverage.notRegisteredCount,
      waitlistedCount: coverage.waitlistedCount,
      employees: filtered.slice(offset, offset + pageSize),
      nextOffset: offset + pageSize < filtered.length ? offset + pageSize : null,
    };
  });

  const loadEducationalSessionOperations = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data, { allowViewAs: true });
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
    const includeBookings = scope === 'both' || scope === 'bookings';
    const includeRequests = scope === 'both' || scope === 'requests';
    const includeBookingTotals = includeBookings
      && !(bookingsBookedAtMillis > 0 && bookingsCursorId);
    const includeRequestTotals = includeRequests
      && !(requestsRequestedAtMillis > 0 && requestsCursorId);
    const [bookingsSnap, requestsSnap, bookingTotals, requestTotals] = await Promise.all([
      includeBookings ? bookingsQuery.get() : Promise.resolve(null),
      includeRequests ? requestsQuery.get() : Promise.resolve(null),
      includeBookingTotals ? sessionAttendanceSummary(session.id) : Promise.resolve(null),
      includeRequestTotals ? sessionRequestSummary(session.id) : Promise.resolve(null),
    ]);
    const lastBooking = bookingsSnap?.docs?.[bookingsSnap.docs.length - 1];
    const lastRequest = requestsSnap?.docs?.[requestsSnap.docs.length - 1];
    return {
      bookings: bookingsSnap
        ? bookingsSnap.docs.map((item) => bookingResponse(
          item.id,
          item.data() || {},
          { includeEmployee: true },
        ))
        : [],
      bookingTotals,
      bookingsNextCursor: bookingsSnap?.size === SESSION_OPERATIONS_PAGE_SIZE && lastBooking
        ? {
          bookingsBookedAtMillis: lastBooking.data()?.bookedAt?.toMillis?.() || 0,
          bookingsCursorId: lastBooking.id,
        }
        : null,
      requests: requestsSnap
        ? requestsSnap.docs.map((item) => attendanceRequestResponse(
          item.id,
          item.data() || {},
          { includeEmployee: true },
        ))
        : [],
      requestTotals,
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
    const policies = normalizeEducationalActivityPolicies(activity.data);
    const requestType = clean(request.requestType, 40)
      || requestTypeForCapacityPolicy(policies.capacityPolicy);

    if (policies.structureMode === 'multi_session_course') {
      const policyMatchesRequest = (requestType === 'waitlist' && policies.capacityPolicy === 'waitlist')
        || (requestType === 'extra_capacity' && policies.capacityPolicy === 'approved_overbooking');
      if (!policyMatchesRequest || policies.registrationMode !== 'self_booking') {
        throw new HttpsError('failed-precondition', 'This capacity request is no longer valid.');
      }
      let enrollment = null;
      if (decision === 'rejected') {
        await db.runTransaction(async (transaction) => {
          const freshRequest = await transaction.get(requestRef);
          const requestData = freshRequest.data() || {};
          if (!freshRequest.exists || requestData.status !== 'pending') {
            throw new HttpsError('failed-precondition', 'Attendance request has already been decided.');
          }
          const processingAtMs = requestData.decisionProcessingAt?.toMillis?.() || 0;
          const processingIsActive = clean(requestData.decisionOperationId, 200)
            && processingAtMs > Date.now() - ATTENDANCE_REQUEST_DECISION_LEASE_MS;
          if (processingIsActive) {
            throw new HttpsError('aborted', 'This Attendance Request is already being processed.');
          }
          transaction.set(requestRef, {
            status: 'rejected',
            approvedSessionId: null,
            enrollmentGroupId: null,
            decisionOperationId: admin.firestore.FieldValue.delete(),
            decisionProcessingAt: admin.firestore.FieldValue.delete(),
            decisionProcessingBy: admin.firestore.FieldValue.delete(),
            decidedAt: admin.firestore.FieldValue.serverTimestamp(),
            decidedBy: actor.employeeIdNormalized,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          }, { merge: true });
        });
      } else {
        const decisionOperationId = deterministicId(
          'educational_course_request_decision',
          requestRef.id,
          randomToken(),
        );
        await db.runTransaction(async (transaction) => {
          const freshRequest = await transaction.get(requestRef);
          const requestData = freshRequest.data() || {};
          if (!freshRequest.exists || requestData.status !== 'pending') {
            throw new HttpsError('failed-precondition', 'Attendance request has already been decided.');
          }
          const processingAtMs = requestData.decisionProcessingAt?.toMillis?.() || 0;
          const processingIsActive = clean(requestData.decisionOperationId, 200)
            && processingAtMs > Date.now() - ATTENDANCE_REQUEST_DECISION_LEASE_MS;
          if (processingIsActive) {
            throw new HttpsError('aborted', 'This Attendance Request is already being processed.');
          }
          transaction.set(requestRef, {
            decisionOperationId,
            decisionProcessingAt: admin.firestore.FieldValue.serverTimestamp(),
            decisionProcessingBy: actor.employeeIdNormalized,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          }, { merge: true });
        });
        try {
          const sessionDocs = await loadCourseSessions(activity.id);
          enrollment = await createCourseEnrollment({
            activity,
            sessionDocs,
            participant: {
              ...requestPerson,
              fullName: clean(request.employeeName, 160),
            },
            enrollmentMode: 'self_booking',
            requireAudienceMatch: true,
            allowApprovedExtra: requestType === 'extra_capacity',
          });
          await db.runTransaction(async (transaction) => {
            const freshRequest = await transaction.get(requestRef);
            const requestData = freshRequest.data() || {};
            if (!freshRequest.exists
              || requestData.status !== 'pending'
              || clean(requestData.decisionOperationId, 200) !== decisionOperationId) {
              throw new HttpsError('aborted', 'Attendance request decision ownership was lost.');
            }
            transaction.set(requestRef, {
              status: 'approved',
              approvedSessionId: requestedSessionId,
              enrollmentGroupId: enrollment.enrollmentGroupId,
              decisionOperationId: admin.firestore.FieldValue.delete(),
              decisionProcessingAt: admin.firestore.FieldValue.delete(),
              decisionProcessingBy: admin.firestore.FieldValue.delete(),
              decidedAt: admin.firestore.FieldValue.serverTimestamp(),
              decidedBy: actor.employeeIdNormalized,
              updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            }, { merge: true });
          });
        } catch (error) {
          await db.runTransaction(async (transaction) => {
            const freshRequest = await transaction.get(requestRef);
            const requestData = freshRequest.data() || {};
            if (freshRequest.exists
              && requestData.status === 'pending'
              && clean(requestData.decisionOperationId, 200) === decisionOperationId) {
              transaction.set(requestRef, {
                decisionOperationId: admin.firestore.FieldValue.delete(),
                decisionProcessingAt: admin.firestore.FieldValue.delete(),
                decisionProcessingBy: admin.firestore.FieldValue.delete(),
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
              }, { merge: true });
            }
          }).catch((rollbackError) => {
            console.error('educational_course_request_decision_rollback_failed', {
              requestId: requestRef.id,
              decisionOperationId,
              message: clean(rollbackError?.message, 300),
            });
          });
          throw error;
        }
      }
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
            ? (requestType === 'waitlist'
              ? 'A course seat became available. Your full course registration is confirmed.'
              : 'Your approved extra attendance covers every required course session.')
            : (requestType === 'waitlist'
              ? 'Your course waitlist request was not approved.'
              : 'Your course extra-attendance request was not approved.'),
          activityId: activity.id,
          sessionId: requestedSessionId,
          bookingId: '',
        });
      }
      return {
        requestId: requestRef.id,
        status: decision,
        enrollmentGroupId: enrollment?.enrollmentGroupId || '',
      };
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
      const freshPolicies = normalizeEducationalActivityPolicies(activityData);
      const freshRequestType = clean(requestData.requestType, 40)
        || requestTypeForCapacityPolicy(freshPolicies.capacityPolicy);
      const bookedCount = Number(sessionData.bookedCount || 0);
      const extraAttendeeCount = Number(sessionData.extraAttendeeCount || 0);
      const capacity = Number(sessionData.capacity || 0);
      if (freshRequestType === 'waitlist') {
        if (freshPolicies.capacityPolicy !== 'waitlist') {
          throw new HttpsError('failed-precondition', 'This waitlist request is no longer valid.');
        }
        if (bookedCount >= capacity) {
          throw new HttpsError('failed-precondition', 'No regular seat is available yet.');
        }
      } else {
        if (freshPolicies.capacityPolicy !== 'approved_overbooking') {
          throw new HttpsError('failed-precondition', 'Approved extra attendance is unavailable.');
        }
        if (bookedCount < capacity) {
          throw new HttpsError('failed-precondition', 'A regular seat is available for this session.');
        }
        if (extraAttendeeCount >= freshPolicies.maxExtraAttendees) {
          throw new HttpsError('resource-exhausted', 'The approved extra-attendance limit has been reached.');
        }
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
        status: freshRequestType === 'waitlist' ? 'booked' : 'extra_approved',
        bookingType: freshRequestType === 'waitlist' ? 'regular' : 'extra',
        structureMode: freshPolicies.structureMode,
        enrollmentMode: freshPolicies.registrationMode,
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
        ...(freshRequestType === 'waitlist'
          ? {
            bookedCount: admin.firestore.FieldValue.increment(1),
            hasRegularSeat: bookedCount + 1 < capacity,
          }
          : { extraAttendeeCount: admin.firestore.FieldValue.increment(1) }),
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
          ? (requestType === 'waitlist'
            ? 'A seat became available. Your registration is confirmed.'
            : 'Your Attendance Request was approved.')
          : (requestType === 'waitlist'
            ? 'Your waitlist request was not approved.'
            : 'Your Attendance Request was not approved.'),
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
      const attendancePolicies = normalizeEducationalActivityPolicies({
        ...activityData,
        ...sessionData,
      });
      const startMinutesBefore = attendancePolicies.attendancePolicy === 'fixed_time_window'
        ? attendancePolicies.attendanceOpenMinutesBefore
        : 15;
      if (!startsAtMs || Date.now() < startsAtMs - startMinutesBefore * 60 * 1000) {
        throw new HttpsError(
          'failed-precondition',
          `Session can be started ${startMinutesBefore} minutes before its scheduled time.`,
        );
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
    const managerAccess = await canManageActivitySafe(actor);
    const actorLegacyUnique = managerAccess ? false : await legacyIdentityIsUnique(actor);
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
      if (!ACTIVE_ACTIVITY_STATUSES.has(activityData.status)) {
        throw new HttpsError('failed-precondition', 'Attendance is available only for an active Activity.');
      }
      if (sessionData.status === 'ending') {
        throw new HttpsError('failed-precondition', 'Session closure is already in progress.');
      }
      const endedAtMs = sessionData.actualEndedAt?.toMillis?.() || 0;
      const isActiveSession = sessionData.status === 'in_progress' && !endedAtMs;
      const isCompletedSession = sessionData.status === 'completed' && endedAtMs > 0;
      if (!isActiveSession && !isCompletedSession) {
        throw new HttpsError('failed-precondition', 'Attendance is unavailable until the Session starts.');
      }
      const fullManager = managerAccess;
      if (!fullManager && endedAtMs && Date.now() > endedAtMs + ATTENDANCE_CORRECTION_MS) {
        throw new HttpsError('failed-precondition', 'The attendance correction window has closed.');
      }
      const oldStatus = normalizeAttendanceStatus(booking.attendanceStatus);
      if (oldStatus === status) return;
      const revision = Number(booking.attendanceRevision || 0) + 1;
      const counts = attendanceCounterTransition(sessionData, oldStatus, status);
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
      total: 0,
      active: 0,
      cancelled: 0,
      unresolved: 0,
      attended: 0,
      attendedHalf: 0,
      noShow: 0,
    };
    await scanSessionBookings(sessionId, async (docs) => {
      docs.forEach((item) => {
        const booking = item.data() || {};
        summary.total += 1;
        if (!ACTIVE_BOOKING_STATUSES.has(booking.status)) {
          summary.cancelled += 1;
          return;
        }
        summary.active += 1;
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

  async function sessionRequestSummary(sessionId) {
    const summary = {
      total: 0,
      pending: 0,
      approved: 0,
      rejected: 0,
      cancelled: 0,
    };
    let cursor = null;
    let scanned = 0;
    do {
      let query = db.collection(COLLECTIONS.requests)
        .where('requestedSessionId', '==', sessionId)
        .orderBy('requestedAt', 'desc')
        .orderBy(admin.firestore.FieldPath.documentId(), 'desc')
        .limit(SESSION_END_BATCH_SIZE);
      if (cursor) query = query.startAfter(cursor);
      const page = await query.get();
      if (page.empty) break;
      page.docs.forEach((item) => {
        const status = clean(item.data()?.status, 30);
        summary.total += 1;
        if (status === 'pending') summary.pending += 1;
        else if (status === 'approved') summary.approved += 1;
        else if (status === 'rejected') summary.rejected += 1;
        else if (status === 'cancelled') summary.cancelled += 1;
      });
      scanned += page.size;
      if (scanned > MAX_REPORT_BOOKINGS) {
        throw new HttpsError('resource-exhausted', 'This Session has too many attendance requests.');
      }
      cursor = page.docs[page.docs.length - 1];
      if (page.size < SESSION_END_BATCH_SIZE) break;
    } while (cursor);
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
      const policies = normalizeEducationalActivityPolicies({ ...activityData, ...sessionData });
      if (policies.attendancePolicy === 'fixed_time_window') {
        throw new HttpsError(
          'failed-precondition',
          'This Session uses an automatic fixed attendance window.',
        );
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
      const counts = attendanceCounterTransition(
        sessionData,
        normalizeAttendanceStatus(booking.attendanceStatus),
        'attended',
      );
      transaction.set(session.ref, {
        ...counts,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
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

  function mandatoryAnnouncementBody(activityData = {}, newlyAdded = false) {
    const policies = normalizeEducationalActivityPolicies(activityData);
    if (newlyAdded) {
      if (policies.registrationMode === 'auto_enroll') {
        return 'You were added to a mandatory course. Your automatic enrollment is being processed.';
      }
      if (policies.registrationMode === 'manager_assignment') {
        return 'You were added to a mandatory course. Participant assignment is managed by the activity organizer.';
      }
      return 'You were added to a mandatory educational activity. Open it to choose a session and register.';
    }
    if (policies.registrationMode === 'auto_enroll') {
      return 'A mandatory course was published. Your automatic enrollment is being processed.';
    }
    if (policies.registrationMode === 'manager_assignment') {
      return 'A mandatory course was published. Participant assignment is managed by the activity organizer.';
    }
    return 'A mandatory educational activity is available. Open it to choose a session and register.';
  }

  // Mandatory announcements must not advance the notified revision if any
  // expected audience chunk is unavailable or incomplete. Other snapshot
  // readers keep their existing behavior.
  async function loadCompleteMandatoryAudience(activity, revision) {
    const data = activity.data || {};
    const history = data.audienceSnapshotRevisions;
    const stored = history && typeof history === 'object'
      ? history[String(revision)] : null;
    const current = Math.max(Number(data.audienceSnapshotRevision || 0),
      Number(data.audienceSnapshotVersion || 0) > 0 ? 1 : 0);
    const rawCount = stored ? stored.count : (revision === current ? data.audienceSnapshotCount : undefined);
    const rawChunks = stored ? stored.chunkCount : (revision === current ? data.audienceSnapshotChunkCount : undefined);
    const meta = audienceSnapshotRevisionMeta(data, revision);
    const count = Number(rawCount);
    const chunks = Number(rawChunks);
    const incomplete = () => new HttpsError('failed-precondition', 'Mandatory announcement audience snapshot is incomplete.');
    const validInteger = (raw, n) => (typeof raw === 'number' || (typeof raw === 'string' && /^\d+$/.test(raw)))
      && Number.isSafeInteger(n) && n >= 0;
    if (!validInteger(rawCount, count) || !validInteger(rawChunks, chunks)
      || !/^[A-Za-z0-9_-]{1,40}$/.test(meta.docPrefix)
      || count > 10000 || (count === 0) !== (chunks === 0) || chunks > count) {
      throw incomplete();
    }
    if (!chunks) return [];
    const refs = Array.from({ length: chunks }, (_, index) => (
      activity.ref.collection('audienceSnapshots').doc(`${meta.docPrefix}${String(index).padStart(4, '0')}`)
    ));
    const snapshots = await db.getAll(...refs);
    if (snapshots.length !== chunks || snapshots.some((snapshot) => {
      const members = snapshot.data()?.members;
      return !snapshot.exists || !Array.isArray(members) || !members.length;
    })) throw incomplete();
    const members = snapshots.flatMap((snapshot) => snapshot.data().members);
    const keys = members.map((member) => {
      if (!member || typeof member !== 'object') return '';
      const identity = personIdentity(member);
      return identity.employeeIdExact ? personDedupeKey(identity) : '';
    });
    if (members.length !== count || keys.some((key) => !key)
      || new Set(keys).size !== count) throw incomplete();
    return members;
  }

  async function runMandatoryAnnouncement({
    activityId,
    actor = null,
    expectedRevision = 0,
    automatic = false,
  }) {
    const id = clean(activityId, 200);
    if (!id || id.includes('/') || id === '.' || id === '..') {
      throw new HttpsError('invalid-argument', 'Activity unavailable.');
    }
    const activityRef = db.collection(COLLECTIONS.activities).doc(id);
    if (actor) {
      await assertManager(actor);
    }
    const leaseExpiresAt = admin.firestore.Timestamp.fromMillis(Date.now() + 10 * 60 * 1000);
    const campaignActivityData = await db.runTransaction(async (transaction) => {
      const freshActivity = await transaction.get(activityRef);
      if (!freshActivity.exists) throw new HttpsError('not-found', 'Activity unavailable.');
      const activityData = freshActivity.data() || {};
      if (actor && !canManageActivity(actor)) {
        throw new HttpsError('permission-denied', 'Access restricted.');
      }
      if (activityData.status === 'completing') {
        throw new HttpsError('failed-precondition', 'Activity completion is already in progress.');
      }
      if (activityData.activityType !== 'mandatory' || activityData.status !== 'published') {
        if (automatic) return { skipped: true, reason: 'activity_inactive' };
        throw new HttpsError(
          'failed-precondition',
          'Only a published Mandatory activity can send this notification.',
        );
      }
      const currentRevision = Math.max(Number(activityData.audienceSnapshotRevision || 1), 1);
      if (expectedRevision > 0 && currentRevision !== expectedRevision) {
        return { skipped: true, reason: 'stale_revision' };
      }
      const notifiedRevision = Math.max(
        Number(activityData.mandatoryNotificationAudienceRevision || 0),
        0,
      );
      if (notifiedRevision >= currentRevision) {
        if (automatic) return { skipped: true, reason: 'already_completed' };
        throw new HttpsError(
          'already-exists',
          'Mandatory notification has already been sent to the current audience.',
        );
      }
      const activeLease = activityData.mandatoryNotificationCampaignStatus === 'processing'
        && (activityData.mandatoryNotificationLeaseExpiresAt?.toMillis?.() || 0) > Date.now();
      if (activeLease && !automatic) {
        throw new HttpsError('aborted', 'Mandatory notification is already being sent.');
      }
      const campaignId = `mandatory_${activityRef.id}_r${currentRevision}`;
      transaction.set(activityRef, {
        mandatoryNotificationCampaignId: campaignId,
        mandatoryNotificationCampaignStatus: 'processing',
        mandatoryNotificationCampaignAudienceRevision: currentRevision,
        mandatoryNotificationStartedBy: actor ? personStableKey(actor) : 'system:mandatory-publish',
        mandatoryNotificationStartedAt: admin.firestore.FieldValue.serverTimestamp(),
        mandatoryNotificationLeaseExpiresAt: leaseExpiresAt,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      return {
        activityData,
        campaignId,
        currentRevision,
        notifiedRevision,
      };
    });
    if (campaignActivityData?.skipped) {
      return {
        activityId: activityRef.id,
        recipientCount: 0,
        completed: false,
        skipped: true,
        reason: campaignActivityData.reason,
      };
    }
    const campaign = campaignActivityData;
    const activity = { ref: activityRef, id: activityRef.id, data: campaign.activityData };
    const currentMembers = await loadCompleteMandatoryAudience(activity, campaign.currentRevision);
    const previousMembers = campaign.notifiedRevision > 0
      ? await loadCompleteMandatoryAudience(activity, campaign.notifiedRevision)
      : [];
    const previouslyNotified = new Set(
      previousMembers.map(audienceSnapshotMemberKey).filter(Boolean),
    );
    const recipientsToNotify = currentMembers.filter((member) => {
      const key = audienceSnapshotMemberKey(member);
      return Boolean(key && !previouslyNotified.has(key));
    });
    let recipients = 0;
    for (let offset = 0; offset < recipientsToNotify.length; offset += 400) {
      const writer = db.bulkWriter();
      const writes = recipientsToNotify.slice(offset, offset + 400).map(async (member) => {
        const recipient = personIdentity(member);
        const recipientKey = personDedupeKey(recipient);
        if (!recipientKey) throw new HttpsError('failed-precondition', 'Mandatory announcement recipient is invalid.');
        const notificationRef = db.collection(COLLECTIONS.notifications).doc(
          deterministicId(campaign.campaignId, recipientKey),
        );
        await writeNotification({
          ref: { set: async (payload) => {
            try {
              await writer.create(notificationRef, payload);
            } catch (error) {
              const code = String(error?.code || '').toLowerCase();
              if (code !== '6' && code !== 'already-exists') throw error;
              // A partially completed retry must not overwrite an existing
              // notification, its read status, or its delivery state.
              const existing = await notificationRef.get();
              const actual = existing.data() || {};
              const identityFields = ['type', 'activityId', 'recipientAuthUid',
                'recipientEmployeeDocumentId', 'recipientEmployeeIdExact'];
              if (!existing.exists || identityFields.some((key) => actual[key] !== payload[key])) {
                throw new HttpsError('failed-precondition', 'Mandatory announcement notification identity mismatch.');
              }
            }
          } },
          recipient,
          type: 'educational_activity',
          title: campaign.activityData.title,
          body: mandatoryAnnouncementBody(
            campaign.activityData,
            campaign.notifiedRevision > 0,
          ),
          activityId: activityRef.id,
        });
        return 1;
      });
      // BulkWriter.close() does not establish the success of each write.
      // Attach rejection handlers before closing, and finalize only on success.
      const settled = Promise.allSettled(writes);
      await writer.close();
      const outcomes = await settled;
      const failure = outcomes.find((outcome) => outcome.status === 'rejected');
      if (failure) throw failure.reason;
      recipients += outcomes.length;
    }
    const finalized = await db.runTransaction(async (transaction) => {
      const freshActivity = await transaction.get(activityRef);
      if (!freshActivity.exists) return false;
      const activityData = freshActivity.data() || {};
      const currentCampaign = clean(activityData.mandatoryNotificationCampaignId, 200);
      if (activityData.status !== 'published'
        || activityData.activityType !== 'mandatory'
        || currentCampaign !== campaign.campaignId
        || Number(activityData.mandatoryNotificationCampaignAudienceRevision || 0)
          !== campaign.currentRevision
        || activityData.mandatoryNotificationCampaignStatus !== 'processing') {
        if (currentCampaign === campaign.campaignId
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
        mandatoryNotificationAudienceRevision: campaign.currentRevision,
        mandatoryNotificationCampaignId: campaign.campaignId,
        mandatoryNotificationCampaignStatus: 'completed',
        mandatoryNotificationRecipientCountLatest: recipients,
        mandatoryNotificationRecipientCount: admin.firestore.FieldValue.increment(recipients),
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
    return {
      activityId: activityRef.id,
      recipientCount: recipients,
      audienceRevision: campaign.currentRevision,
      completed: true,
    };
  }

  async function enqueueMandatoryAnnouncementTask({ activityId, audienceRevision }) {
    try {
      await taskQueue(MANDATORY_ANNOUNCEMENT_TASK_QUEUE_NAME).enqueue(
        { activityId, audienceRevision },
        {
          id: deterministicId(
            'educational_mandatory_announcement_task',
            activityId,
            audienceRevision,
          ),
        },
      );
      return { queued: true };
    } catch (error) {
      const code = clean(error?.code || error?.message, 300).toLowerCase();
      if (code.includes('task-already-exists') || code.includes('already exists')) {
        return { queued: true, duplicate: true };
      }
      console.error('educational_mandatory_announcement_enqueue_failed', {
        activityId,
        audienceRevision,
        message: clean(error?.message, 300),
      });
      return runMandatoryAnnouncement({
        activityId,
        expectedRevision: audienceRevision,
        automatic: true,
      });
    }
  }

  const educationalMandatoryAnnouncementTask = functionsV1.tasks.taskQueue({
    retryConfig: { maxAttempts: 5, minBackoffSeconds: 60 },
    rateLimits: { maxConcurrentDispatches: 1 },
  }).onDispatch(async (data) => {
    // The only producer queues a concrete activity and positive audience
    // revision. Malformed tasks must not become unrestricted announcements.
    const id = typeof data?.activityId === 'string' ? data.activityId.trim() : '';
    const revision = data?.audienceRevision;
    if (!id || id.length > 200 || id.includes('/') || id === '.' || id === '..'
      || !Number.isSafeInteger(revision) || revision <= 0) {
      throw new HttpsError('invalid-argument', 'Invalid mandatory announcement task.');
    }
    return runMandatoryAnnouncement({ activityId: id, expectedRevision: revision, automatic: true });
  });

  const sendEducationalMandatoryAnnouncement = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data);
    return runMandatoryAnnouncement({
      activityId: clean(data?.activityId, 200),
      actor,
      automatic: false,
    });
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

  async function loadAudienceSnapshotMembers(activity, revision = null) {
    const targetRevision = revision == null
      ? Math.max(
        Number(activity.data.audienceSnapshotRevision || 0),
        Number(activity.data.audienceSnapshotVersion || 0) > 0 ? 1 : 0,
      )
      : Math.max(Number(revision || 0), 0);
    const meta = audienceSnapshotRevisionMeta(activity.data, targetRevision);
    return loadAudienceSnapshotMembersByMeta(activity.ref, meta);
  }

  function reportPersonKey(value = {}) {
    return personIdentityAliases(value)[0] || '';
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
    const policies = normalizeEducationalActivityPolicies(activity.data);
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
      const requiredCourseSessions = sessions.filter((session) => (
        session.required !== false && session.status !== 'cancelled'
      ));
      const courseResult = policies.structureMode === 'multi_session_course'
        ? courseCompletionResult({
          attendanceStatuses: requiredCourseSessions.map((session) => {
            const booking = active.find((item) => clean(item.sessionId, 200) === session.id);
            return booking
              ? normalizeAttendanceStatus(booking.attendanceStatus)
              : 'not_recorded';
          }),
          completionRule: policies.completionRule,
          minimumAttendancePercentage: policies.minimumAttendancePercentage,
          halfAttendanceCreditPercentage: policies.halfAttendanceCreditPercentage,
        })
        : null;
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
        structureMode: policies.structureMode,
        courseCompleted: courseResult?.completed ?? null,
        courseAttendancePercentage: courseResult?.percentage ?? null,
        requiredSessionCount: courseResult?.total ?? 0,
        attendedSessionCredits: courseResult?.attendedCredits ?? 0,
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
      courseCompleted: policies.structureMode === 'multi_session_course'
        ? rows.filter((row) => row.courseCompleted === true).length
        : 0,
      courseIncomplete: policies.structureMode === 'multi_session_course'
        ? rows.filter((row) => row.courseCompleted === false && row.bookingStatus).length
        : 0,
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
        structureMode: policies.structureMode,
        registrationMode: policies.registrationMode,
        completionRule: policies.completionRule,
        minimumAttendancePercentage: policies.minimumAttendancePercentage,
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
    await canManageActivitySafe(actor);
    return db.runTransaction(async (transaction) => {
      const freshActivity = await transaction.get(activity.ref);
      if (!freshActivity.exists) throw new HttpsError('not-found', 'Activity unavailable.');
      const activityData = freshActivity.data() || {};
      if (!canManageActivity(actor)) {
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
    await canManageActivitySafe(actor);
    const operationRef = completionOperationRef(activity.ref, operationId);
    const reportRef = activity.ref.collection('reports').doc(reportId);
    await db.runTransaction(async (transaction) => {
      const [freshActivity, operationSnap, reportSnap] = await Promise.all([
        transaction.get(activity.ref),
        transaction.get(operationRef),
        transaction.get(reportRef),
      ]);
      const activityData = freshActivity.data() || {};
      if (!canManageActivity(actor)) {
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
    const actor = await actorFor(context, data, { allowViewAs: true });
    const activity = await getActivity(data?.activityId);
    if (!await canManageActivitySafe(actor)) {
      throw new HttpsError('permission-denied', 'You do not have access to this report.');
    }
    if (activity.data.status === 'completed') {
      const frozen = await loadFrozenEducationalReport(activity);
      if (frozen) return { report: frozen };
    }
    return { report: await buildEducationalReport(activity, { final: false }) };
  });

  const deleteEducationalActivityDraft = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data);
    const activityId = clean(data?.activityId, 200);
    if (!activityId) throw new HttpsError('invalid-argument', 'Activity unavailable.');
    const roleBlock = educationalDraftDeletionBlockReason({ role: actor.role, status: 'draft' });
    if (roleBlock) throw new HttpsError('permission-denied', roleBlock);

    const activityRef = db.collection(COLLECTIONS.activities).doc(activityId);
    const sessionsQuery = db.collection(COLLECTIONS.sessions)
      .where('activityId', '==', activityId)
      .limit(MAX_SESSIONS_PER_ACTIVITY + 1);
    const sessionsForHistory = await sessionsQuery.get();
    if (sessionsForHistory.size > MAX_SESSIONS_PER_ACTIVITY) {
      throw new HttpsError(
        'resource-exhausted',
        `Activities can contain up to ${MAX_SESSIONS_PER_ACTIVITY} sessions.`,
      );
    }
    const relatedChecks = [
      db.collection(COLLECTIONS.bookings).where('activityId', '==', activityId).limit(1).get(),
      db.collection(COLLECTIONS.requests).where('activityId', '==', activityId).limit(1).get(),
      db.collection(COLLECTIONS.secrets).where('activityId', '==', activityId).limit(1).get(),
      db.collection(COLLECTIONS.notifications).where('activityId', '==', activityId).limit(1).get(),
      activityRef.collection('audienceSnapshots').limit(1).get(),
      activityRef.collection('attendanceHistory').limit(1).get(),
      activityRef.collection('completionOperations').limit(1).get(),
      activityRef.collection('reports').limit(1).get(),
      activityRef.collection('reportChunks').limit(1).get(),
      ...sessionsForHistory.docs.map((item) => item.ref.collection('endingOperations').limit(1).get()),
    ];
    const relatedSnapshots = await Promise.all(relatedChecks);
    const hasUnexpectedSessionState = sessionsForHistory.docs.some((item) => {
      const session = item.data() || {};
      const status = clean(session.status, 40);
      return (status && status !== 'scheduled')
        || Number(session.bookedCount || 0) > 0
        || Number(session.attendedCount || 0) > 0;
    });
    const hasOperationalHistory = hasUnexpectedSessionState
      || relatedSnapshots.some((snapshot) => !snapshot.empty);
    const historyBlock = educationalDraftDeletionBlockReason({
      role: actor.role,
      status: 'draft',
      hasOperationalHistory,
    });
    if (historyBlock) throw new HttpsError('failed-precondition', historyBlock);

    const deletedSessionCount = await db.runTransaction(async (transaction) => {
      const [freshActivity, sessionsSnap] = await Promise.all([
        transaction.get(activityRef),
        transaction.get(sessionsQuery),
      ]);
      if (!freshActivity.exists) throw new HttpsError('not-found', 'Activity unavailable.');
      const activityData = freshActivity.data() || {};
      const blockReason = educationalDraftDeletionBlockReason({
        role: actor.role,
        status: activityData.status,
        hasOperationalHistory: false,
      });
      if (blockReason) {
        const code = actor.role !== 'owner' ? 'permission-denied' : 'failed-precondition';
        throw new HttpsError(code, blockReason);
      }
      if (sessionsSnap.size > MAX_SESSIONS_PER_ACTIVITY) {
        throw new HttpsError(
          'resource-exhausted',
          `Activities can contain up to ${MAX_SESSIONS_PER_ACTIVITY} sessions.`,
        );
      }
      sessionsSnap.docs.forEach((item) => transaction.delete(item.ref));
      transaction.delete(activityRef);
      return sessionsSnap.size;
    });

    console.log('educational_activity_draft_deleted', {
      activityId,
      actor: actor.employeeIdNormalized,
      deletedSessionCount,
    });
    return { activityId, deleted: true, deletedSessionCount };
  });

  const updateEducationalActivityStatus = onEducationalCall(async (data, context) => {
    const actor = await actorFor(context, data);
    await assertManager(actor);
    const activityId = clean(data?.activityId, 200);
    if (!activityId) throw new HttpsError('invalid-argument', 'Activity unavailable.');
    const activityRef = db.collection(COLLECTIONS.activities).doc(activityId);
    const status = clean(data?.status, 30);
    if (!['completed', 'cancelled'].includes(status)) {
      throw new HttpsError('invalid-argument', 'Select a valid activity status.');
    }
    if (status === 'completed') {
      const activity = await getActivity(activityId);
      if (!await canManageActivitySafe(actor)) {
        throw new HttpsError('permission-denied', 'Access restricted.');
      }
      return completeEducationalActivity(activity, actor);
    }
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
      if (!canManageActivity(actor)) {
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
    if (!await canManageActivitySafe(actor)) {
      throw new HttpsError('permission-denied', 'Access restricted.');
    }
    const cancellationType = clean(data?.cancellationType, 30) === 'not_held'
      ? 'not_held'
      : 'cancelled';
    const cancellationReason = clean(data?.reason, 500)
      || (cancellationType === 'not_held' ? 'Session was not held.' : 'Cancelled by management.');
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
    const cancellationResult = await db.runTransaction(async (transaction) => {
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
      if (!canManageActivity(actor)) {
        throw new HttpsError('permission-denied', 'Access restricted.');
      }
      if (sessionData.status === 'cancelled') {
        return {
          unchanged: true,
          cancellationType: clean(sessionData.cancellationType, 30) === 'not_held'
            ? 'not_held'
            : 'cancelled',
        };
      }
      const blocked = sessionCancellationBlockReason({
        session: sessionData,
        activity: activityData,
        hasRecordedAttendance: !attendedBooked.empty || !attendedExtra.empty,
        nowMs: Date.now(),
        cancellationType,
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
        cancellationType,
        cancellationReason,
        notHeldAt: cancellationType === 'not_held'
          ? admin.firestore.FieldValue.serverTimestamp()
          : null,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      if (sessionData.required === true
        && normalizeEducationalActivityPolicies(activityData).structureMode === 'multi_session_course') {
        transaction.set(activity.ref, {
          requiredSessionCount: Math.max(
            Number(activityData.requiredSessionCount || activityData.sessionCount || 0) - 1,
            0,
          ),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
      }
      return { unchanged: false, cancellationType };
    });
    const effectiveCancellationType = cancellationResult.cancellationType;
    const updatedBookings = await updateRelatedBookings({
      field: 'sessionId',
      value: session.id,
      activityStatus: activity.data.status,
      sessionStatus: 'cancelled',
      cancellationReason: effectiveCancellationType === 'not_held'
        ? 'session_not_held'
        : 'session_cancelled',
      actor,
    });
    if (!cancellationResult.unchanged) {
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
        body: effectiveCancellationType === 'not_held'
          ? 'This Educational Activity Session was marked as Not Held.'
          : 'This Educational Activity Session was cancelled.',
        activityId: activity.id,
        sessionId: session.id,
      })));
    }
    return {
      sessionId: session.id,
      status: 'cancelled',
      cancellationType: effectiveCancellationType,
      unchanged: cancellationResult.unchanged,
      updatedBookings,
    };
  });

  async function executeAutoEnrollment(data) {
    const activityId = clean(data?.activityId, 200);
    const operationVersion = Number(data?.operationVersion || 0);
    const chunkIndex = Math.max(Number(data?.chunkIndex || 0), 0);
    const memberOffset = Math.max(Number(data?.memberOffset || 0), 0);
    if (!activityId || !Number.isSafeInteger(operationVersion) || operationVersion < 1
      || !Number.isInteger(chunkIndex) || !Number.isInteger(memberOffset)) {
      return { processed: 0, failed: 0, reason: 'invalid_payload' };
    }
    const activity = await getActivity(activityId);
    const policies = normalizeEducationalActivityPolicies(activity.data);
    if (policies.structureMode !== 'multi_session_course'
      || policies.registrationMode !== 'auto_enroll') {
      return { processed: 0, failed: 0, reason: 'policy_changed' };
    }
    const expectedVersion = Number(activity.data.autoEnrollmentOperationVersion || 0);
    const expectedChunk = Number(activity.data.autoEnrollmentChunkIndex || 0);
    const expectedOffset = Number(activity.data.autoEnrollmentMemberOffset || 0);
    if (expectedVersion !== operationVersion
      || expectedChunk !== chunkIndex
      || expectedOffset !== memberOffset
      || activity.data.autoEnrollmentState === 'completed') {
      return { processed: 0, failed: 0, reason: 'stale_task' };
    }
    const snapshotPrefix = clean(
      activity.data.autoEnrollmentSnapshotPrefix
        || activity.data.audienceSnapshotDeltaDocPrefix
        || activity.data.audienceSnapshotDocPrefix,
      40,
    ) || 'v1_';
    const snapshotRef = activity.ref.collection('audienceSnapshots')
      .doc(`${snapshotPrefix}${String(chunkIndex).padStart(4, '0')}`);
    const snapshot = await snapshotRef.get();
    const members = snapshot.exists && Array.isArray(snapshot.data()?.members)
      ? snapshot.data().members
      : [];
    const sessionDocs = members.length > memberOffset ? await loadCourseSessions(activity.id) : [];
    const requiredSessionCount = courseRequiredSessions(sessionDocs).length;
    const batchSize = Math.max(
      1,
      Math.min(10, Math.floor(180 / Math.max(requiredSessionCount, 1))),
    );
    const selected = members.slice(memberOffset, memberOffset + batchSize);
    let processed = 0;
    let failed = 0;
    const failures = [];
    for (const member of selected) {
      try {
        const enrollment = await createCourseEnrollment({
          activity,
          sessionDocs,
          participant: member,
          enrollmentMode: 'auto_enroll',
          requireAudienceMatch: true,
          allowApprovedExtra: false,
        });
        if (enrollment.createdBookingCount > 0) {
          try {
            await writeCourseEnrollmentNotification({
              activity,
              participant: member,
              enrollmentMode: 'auto_enroll',
              enrollmentGroupId: enrollment.enrollmentGroupId,
              enrollmentVersion: enrollment.enrollmentVersion,
            });
          } catch (notificationError) {
            console.error('educational_auto_enrollment_notification_failed', {
              activityId,
              employeeDocumentId: clean(member?.employeeDocumentId, 200),
              message: clean(notificationError?.message, 240),
            });
          }
        }
        processed += 1;
      } catch (error) {
        if (retryableAutoEnrollmentError(error)) {
          throw error;
        }
        failed += 1;
        failures.push({
          employeeDocumentId: clean(member?.employeeDocumentId, 200),
          employeeIdExact: exactEmployeeId(member?.employeeIdExact || member?.employeeId),
          message: clean(error?.message, 240),
        });
      }
    }
    let nextChunk = chunkIndex;
    let nextOffset = memberOffset + selected.length;
    const chunkCount = Math.max(Number(
      activity.data.autoEnrollmentSnapshotChunkCount
        || activity.data.audienceSnapshotDeltaChunkCount
        || activity.data.audienceSnapshotChunkCount
        || 0,
    ), 0);
    if (!snapshot.exists || nextOffset >= members.length) {
      nextChunk += 1;
      nextOffset = 0;
    }
    const completed = nextChunk >= chunkCount;
    const advanced = await db.runTransaction(async (transaction) => {
      const fresh = await transaction.get(activity.ref);
      const value = fresh.data() || {};
      if (!fresh.exists
        || Number(value.autoEnrollmentOperationVersion || 0) !== operationVersion
        || Number(value.autoEnrollmentChunkIndex || 0) !== chunkIndex
        || Number(value.autoEnrollmentMemberOffset || 0) !== memberOffset) {
        return false;
      }
      transaction.set(activity.ref, {
        autoEnrollmentState: completed ? 'completed' : 'processing',
        autoEnrollmentChunkIndex: nextChunk,
        autoEnrollmentMemberOffset: nextOffset,
        autoEnrollmentProcessedEmployeeCount: admin.firestore.FieldValue.increment(processed),
        autoEnrollmentFailedEmployeeCount: admin.firestore.FieldValue.increment(failed),
        autoEnrollmentLastFailures: failures.slice(0, 10),
        autoEnrollmentUpdatedAt: admin.firestore.FieldValue.serverTimestamp(),
        ...(completed ? { autoEnrollmentCompletedAt: admin.firestore.FieldValue.serverTimestamp() } : {}),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      return true;
    });
    if (advanced && !completed) {
      await enqueueAutoEnrollmentTask({
        activityId,
        operationVersion,
        chunkIndex: nextChunk,
        memberOffset: nextOffset,
      });
    }
    return { processed, failed, completed, advanced };
  }

  const educationalAutoEnrollmentTask = functionsV1.tasks.taskQueue({
    retryConfig: { maxAttempts: 5, minBackoffSeconds: 60 },
    rateLimits: { maxConcurrentDispatches: 1 },
  }).onDispatch(executeAutoEnrollment);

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
    const remainingMinutes = Math.max(
      1,
      Math.ceil((expectedSessionStartMs - Date.now()) / (60 * 1000)),
    );
    const reminderBody = remainingMinutes >= 29
      ? 'Your booked session starts in 30 minutes.'
      : `Your booked session starts in ${remainingMinutes} minute${remainingMinutes === 1 ? '' : 's'}.`;
    await writeNotification({
      ref: notificationRef,
      recipient,
      type: 'educational_session_reminder',
      title: activity.title,
      body: reminderBody,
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

  const stageEducationalSessionReminders = functionsV1
    .runWith({ timeoutSeconds: 540, memory: '512MB' })
    .pubsub.schedule('every day 01:10')
    .timeZone('Asia/Riyadh')
    .onRun(async () => {
      const threshold = admin.firestore.Timestamp.fromMillis(Date.now() + MAX_TASK_SCHEDULE_MS);
      const snap = await db.collection(COLLECTIONS.bookings)
        .where('reminderState', '==', 'staged')
        .where('reminderAt', '<=', threshold)
        .orderBy('reminderAt', 'asc')
        .limit(STAGED_REMINDER_MAX_PER_RUN)
        .get();
      for (let index = 0; index < snap.docs.length; index += STAGED_REMINDER_CONCURRENCY) {
        const slice = snap.docs.slice(index, index + STAGED_REMINDER_CONCURRENCY);
        await Promise.all(slice.map(async (item) => {
          const booking = item.data() || {};
          await scheduleBookingReminder({
            bookingId: item.id,
            activityId: clean(booking.activityId, 200),
            sessionId: clean(booking.sessionId, 200),
            expectedSessionStartMs: Number(
              booking.reminderExpectedSessionStartMs
                || booking.startsAt?.toMillis?.()
                || 0,
            ),
            reminderVersion: Number(booking.reminderVersion || 1),
          });
        }));
      }
      console.log('educational_staged_reminders_processed', { processed: snap.size });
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
    loadEducationalOperationalOverview,
    loadEducationalNotRegisteredEmployees,
    loadEducationalSessionOperations,
    publishEducationalActivity,
    bookEducationalSession,
    registerEducationalCourse,
    cancelEducationalEnrollment,
    assignEducationalParticipants,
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
    deleteEducationalActivityDraft,
    updateEducationalActivityStatus,
    loadEducationalActivityReport,
    cancelEducationalSession,
    educationalAutoEnrollmentTask,
    educationalMandatoryAnnouncementTask,
    educationalSessionReminderTask,
    stageEducationalSessionReminders,
  };
}

module.exports = {
  ACTIVE_BOOKING_STATUSES,
  ATTENDANCE_STATUSES,
  AVAILABLE_EXACT_CONCURRENCY,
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
  educationalDraftDeletionBlockReason,
  educationalIdentityAliases,
  generateSessions,
  normalizeDraft,
  normalizeEmployeeId,
  parseEducationalQrPayload,
  qrAccessAllowed,
  qrCheckInEligibility,
  requestDecisionHistory,
  resolveAvailableCandidatesWithBoundedConcurrency,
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
