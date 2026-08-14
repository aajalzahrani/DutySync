import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { httpsCallable } from '../viewAs/guardedFunctions';

import { auth, cloudFunctions } from '../firebaseConfig';
import {
  educationalActivityFallbackMessage,
  invokeAuthenticatedEducationalCallable,
  normalizeEducationalActivityError,
} from './educationalActivityAuth';
import {
  buildEducationalAudienceKeys,
  normalizeEducationalEmployeeId,
} from './educationalActivityDomain';
import {
  EducationalActivity,
  EducationalActivityBundle,
  EducationalActivityDraft,
  EducationalActivityReport,
  EducationalAvailableCursor,
  EducationalAvailablePage,
  EducationalAttendanceRequest,
  EducationalAttendanceStatus,
  EducationalBookingsCursor,
  EducationalBooking,
  EducationalCheckInResult,
  EducationalQrBundle,
  EducationalPerson,
  EducationalRequestsCursor,
  EducationalOperationalOverview,
  EducationalNotRegisteredPage,
  EducationalSession,
  EducationalSessionOperationsPage,
} from './educationalActivityTypes';
import { PublishedEducationalActivityChanges } from './educationalActivityPublishedEdit';
import { startPerformancePhase } from '../performance/performanceLogger';
import { viewAsCacheSuffix } from '../viewAs/viewAsRuntime';
export {
  educationalDateMillis as toMillis,
  formatEducationalDate,
  formatEducationalDateTime,
  formatEducationalTime,
  formatEducationalTimeRange,
} from './educationalActivityDateTime';
import { buildEducationalQrMatrix } from './educationalQrEncoder';
import {
  bookDemoEducationalSession,
  cancelDemoEducationalBooking,
  cancelDemoEducationalSession,
  checkInDemoEducationalSession,
  getDemoEducationalSessionQr,
  isEducationalDemoUser,
  loadDemoAvailableEducationalSessions,
  loadDemoEducationalActivityBundle,
  loadDemoEducationalActivityReport,
  loadDemoEducationalBookings,
  loadDemoEducationalSessionOperations,
  loadDemoManagedEducationalActivities,
  loadDemoSpeakerEducationalActivities,
  recordDemoEducationalAction,
  regenerateDemoEducationalSessionQr,
  saveDemoEducationalActivityDraft,
  startDemoEducationalSession,
  endDemoEducationalSession,
  setDemoEducationalAttendanceOpen,
  setDemoEducationalManualAttendance,
  updateDemoEducationalActivityStatus,
  updateDemoPublishedEducationalActivity,
} from './educationalActivityDemoRepository';

const AVAILABLE_LIMIT = 30;
const LIST_LIMIT = 100;
const SPEAKER_LIMIT = 40;
const CACHE_TTL_MS = 60 * 1000;

type CachedValue<T> = { expiresAt: number; value: T };
const memoryCache = new Map<string, CachedValue<any>>();
const inFlight = new Map<string, Promise<any>>();
let cacheEpoch = 0;

function malformedEducationalResponse(callableName: string): never {
  const error: any = new Error(`Malformed response from ${callableName}.`);
  error.code = 'educational/malformed-response';
  throw error;
}

export function requireEducationalResponseObject(
  callableName: string,
  value: unknown,
): Record<string, any> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return malformedEducationalResponse(callableName);
  }
  return value as Record<string, any>;
}

export function requireEducationalResponseArray<T>(
  callableName: string,
  response: Record<string, any>,
  field: string,
): T[] {
  if (!Array.isArray(response[field])) return malformedEducationalResponse(callableName);
  return response[field] as T[];
}

function educationalRequestContext(payload: Record<string, any>) {
  return {
    activityId: String(payload.activityId || '').trim() || undefined,
    sessionId: String(payload.sessionId || '').trim() || undefined,
    bookingId: String(payload.bookingId || '').trim() || undefined,
    requestId: String(payload.requestId || '').trim() || undefined,
    pageSize: Number(payload.pageSize || 0) || undefined,
    scope: String(payload.scope || '').trim() || undefined,
    status: String(payload.status || '').trim() || undefined,
    payloadKeys: Object.keys(payload).filter((key) => !['draft', 'changes', 'reason', 'idToken', 'authToken'].includes(key)),
  };
}

function educationalUserCacheKey(user: any): string {
  const authUid = String(user?.authUid || auth.currentUser?.uid || '').trim();
  if (authUid) return `auth:${authUid}`;
  const documentId = String(user?.employeeDocumentId || user?.documentId || '').trim();
  if (documentId) return `doc:${documentId}`;
  const exactId = normalizeEducationalEmployeeId(
    user?.employeeIdExact
      || user?.employeeIdRaw
      || user?.employeeId
      || user?.employeeIdNormalized
      || user?.id,
  );
  return exactId ? `exact:${exactId}` : '';
}

function readCache<T>(key: string): T | null {
  const cached = memoryCache.get(key);
  if (!cached || cached.expiresAt <= Date.now()) {
    memoryCache.delete(key);
    return null;
  }
  return cached.value as T;
}

async function singleFlight<T>(
  key: string,
  loader: () => Promise<T>,
  force = false,
  cacheResult = true,
): Promise<T> {
  const active = inFlight.get(key);
  if (active) return active;
  if (!force) {
    if (cacheResult) {
      const cached = readCache<T>(key);
      if (cached) return cached;
    }
  }
  const requestEpoch = cacheEpoch;
  const promise = loader().then((value) => {
    if (cacheResult && requestEpoch === cacheEpoch) {
      memoryCache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
    }
    return value;
  }).finally(() => {
    if (inFlight.get(key) === promise) inFlight.delete(key);
  });
  inFlight.set(key, promise);
  return promise;
}

export function clearEducationalActivitiesCache() {
  cacheEpoch += 1;
  memoryCache.clear();
  inFlight.clear();
}

function invalidateEducationalCacheKeys(match: (key: string) => boolean) {
  cacheEpoch += 1;
  Array.from(memoryCache.keys()).forEach((key) => {
    if (match(key)) memoryCache.delete(key);
  });
}

function invalidateEducationalActivityCaches({
  activityId,
  user,
  available = false,
  bookings = false,
  managed = false,
  speaker = false,
  operational = false,
}: {
  activityId?: string;
  user?: any;
  available?: boolean;
  bookings?: boolean;
  managed?: boolean;
  speaker?: boolean;
  operational?: boolean;
}) {
  const cleanActivityId = String(activityId || '').trim();
  const identityKey = educationalUserCacheKey(user);
  const authUid = String(user?.authUid || auth.currentUser?.uid || '').trim();
  invalidateEducationalCacheKeys((key) => (
    (!!cleanActivityId && key.startsWith(`activity:${authUid}:${cleanActivityId}:`))
    || (!!cleanActivityId && operational && key === `operational-overview:${authUid}:${cleanActivityId}`)
    || (available && key.startsWith('available:'))
    || (bookings && !!identityKey && key === `bookings:${identityKey}`)
    || (managed && key.startsWith('managed:'))
    || (speaker && !!identityKey && key === `speaker:${identityKey}`)
  ));
}

function availableEducationalCacheKey(
  user: any,
  options: {
    home?: boolean;
    cursor?: EducationalAvailableCursor | null;
    excludedActivityIds?: string[];
  } = {},
) {
  const identityKey = educationalUserCacheKey(user);
  const audienceKeys = buildEducationalAudienceKeys(user);
  const cursorKey = options.cursor
    ? `${options.cursor.cursorStartsAtMillis}:${options.cursor.cursorId}`
    : 'first';
  const excludedKey = (options.excludedActivityIds || []).join(',');
  return `available:${identityKey}:${audienceKeys.sort().join(',')}:${options.home ? 'home' : 'list'}:${cursorKey}:${excludedKey}`;
}

export function peekEducationalActivitiesCache(user: any) {
  const identityKey = educationalUserCacheKey(user);
  const available = readCache<EducationalAvailablePage>(availableEducationalCacheKey(user))
    || readCache<EducationalAvailablePage>(availableEducationalCacheKey(user, { home: true }));
  return {
    available: available || null,
    bookings: identityKey ? readCache<EducationalBooking[]>(`bookings:${identityKey}`) : null,
    speakerActivities: identityKey
      ? readCache<EducationalActivity[]>(`speaker:${identityKey}`)
      : null,
  };
}

export async function loadAvailableEducationalSessions(
  user: any,
  options: {
    home?: boolean;
    force?: boolean;
    cursor?: EducationalAvailableCursor | null;
    excludedActivityIds?: string[];
  } = {},
): Promise<EducationalAvailablePage> {
  if (isEducationalDemoUser(user)) return loadDemoAvailableEducationalSessions(user);
  const max = options.home ? 10 : AVAILABLE_LIMIT;
  const key = availableEducationalCacheKey(user, options);
  return singleFlight(key, async () => {
    const callableName = 'loadAvailableEducationalSessions';
    const result = requireEducationalResponseObject(callableName, await callEducational(callableName, {
      pageSize: max,
      home: options.home === true,
      ...(options.cursor || {}),
      excludedActivityIds: options.excludedActivityIds || [],
    }));
    const sessions = requireEducationalResponseArray<EducationalSession>(callableName, result, 'sessions');
    const nextCursor = result.nextCursor && typeof result.nextCursor === 'object'
      ? result.nextCursor as EducationalAvailableCursor
      : null;
    const rawSummary = result.summary && typeof result.summary === 'object'
      ? result.summary as Record<string, any>
      : null;
    return {
      sessions,
      nextCursor,
      summary: rawSummary ? {
        visibleActivityCount: Math.max(Number(rawSummary.visibleActivityCount || 0), 0),
        hasMoreAvailable: rawSummary.hasMoreAvailable === true,
        mandatoryActionCount: Math.max(Number(rawSummary.mandatoryActionCount || 0), 0),
        selfBookableCount: Math.max(Number(rawSummary.selfBookableCount || 0), 0),
        managedActivityCount: Math.max(Number(rawSummary.managedActivityCount || 0), 0),
        nextBooking: rawSummary.nextBooking && typeof rawSummary.nextBooking === 'object'
          ? rawSummary.nextBooking as EducationalBooking
          : null,
        recommendedTab: rawSummary.recommendedTab === 'bookings' ? 'bookings' : 'available',
      } : null,
    };
  }, options.force);
}

export async function loadMyEducationalBookings(
  user: any,
  force = false,
): Promise<EducationalBooking[]> {
  if (isEducationalDemoUser(user)) return loadDemoEducationalBookings(user);
  const identityKey = educationalUserCacheKey(user);
  if (!identityKey) {
    const error: any = new Error('Session expired. Please sign in again.');
    error.code = 'educational/auth-required';
    throw normalizeEducationalActivityError(error);
  }
  return singleFlight(`bookings:${identityKey}`, async () => {
    const callableName = 'loadMyEducationalBookings';
    const result = requireEducationalResponseObject(callableName, await callEducational(
      callableName,
      { pageSize: LIST_LIMIT },
    ));
    return requireEducationalResponseArray<EducationalBooking>(callableName, result, 'bookings');
  }, force);
}

export async function loadSpeakerEducationalActivities(
  user: any,
  force = false,
): Promise<EducationalActivity[]> {
  if (isEducationalDemoUser(user)) return loadDemoSpeakerEducationalActivities(user);
  const identityKey = educationalUserCacheKey(user);
  if (!identityKey) {
    const error: any = new Error('Session expired. Please sign in again.');
    error.code = 'educational/auth-required';
    throw normalizeEducationalActivityError(error);
  }
  return singleFlight(`speaker:${identityKey}`, async () => {
    const callableName = 'loadSpeakerEducationalActivities';
    const result = requireEducationalResponseObject(callableName, await callEducational(callableName, {
      pageSize: SPEAKER_LIMIT,
    }));
    return requireEducationalResponseArray<EducationalActivity>(callableName, result, 'activities');
  }, force);
}

export async function loadManagedEducationalActivities(
  user: any,
  force = false,
  cursor?: { cursorUpdatedAtMillis: number; cursorId: string } | null,
): Promise<{ activities: EducationalActivity[]; nextCursor: { cursorUpdatedAtMillis: number; cursorId: string } | null }> {
  if (isEducationalDemoUser(user)) return loadDemoManagedEducationalActivities(user);
  const role = String(user?.role || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  const identityKey = educationalUserCacheKey(user);
  const cursorKey = cursor ? `${cursor.cursorUpdatedAtMillis}:${cursor.cursorId}` : 'first';
  return singleFlight(`managed:${role}:${identityKey}:${cursorKey}`, async () => {
    const callableName = 'loadManagedEducationalActivities';
    const result = requireEducationalResponseObject(
      callableName,
      await callEducational(callableName, cursor || {}),
    );
    return {
      activities: requireEducationalResponseArray<EducationalActivity>(callableName, result, 'activities'),
      nextCursor: result.nextCursor && typeof result.nextCursor === 'object'
        ? result.nextCursor
        : null,
    };
  }, force);
}

export async function loadEducationalActivityBundle(
  activityId: string,
  user?: any,
  options: { mode?: 'employee' | 'management'; force?: boolean } = {},
) {
  const cleanId = String(activityId || '').trim();
  if (!cleanId) throw new Error('Activity unavailable.');
  if (isEducationalDemoUser(user)) return loadDemoEducationalActivityBundle(cleanId, user);
  const authUid = String(auth.currentUser?.uid || '').trim();
  const mode = options.mode === 'management' ? 'management' : 'employee';
  const previewCacheSuffix = viewAsCacheSuffix();
  return singleFlight(`activity:${authUid}:${cleanId}:${mode}${previewCacheSuffix}`, async () => {
    const callableName = 'loadEducationalActivityBundle';
    const result = requireEducationalResponseObject(callableName, await callEducational(
      'loadEducationalActivityBundle',
      { activityId: cleanId, mode },
    ));
    if (!result.activity || typeof result.activity !== 'object' || Array.isArray(result.activity)) {
      return malformedEducationalResponse(callableName);
    }
    requireEducationalResponseArray<EducationalSession>(callableName, result, 'sessions');
    return result as EducationalActivityBundle;
  }, options.force === true, true);
}

export async function loadEducationalOperationalOverview(
  activityId: string,
  user?: any,
  force = false,
): Promise<EducationalOperationalOverview> {
  const cleanId = String(activityId || '').trim();
  if (!cleanId) throw new Error('Activity unavailable.');
  if (isEducationalDemoUser(user)) {
    const bundle = await loadDemoEducationalActivityBundle(cleanId, user);
    const report = await loadDemoEducationalActivityReport(cleanId);
    const activeBookings = Math.max(Number(report?.counts?.total || 0) - Number(report?.counts?.cancelledBooking || 0), 0);
    return {
      activityId: cleanId,
      audienceRevision: Number(bundle.activity.audienceSnapshotRevision || 1),
      audienceCount: Number(bundle.activity.audienceSnapshotCount || report?.activity?.audienceSnapshotCount || 0),
      waitlistedCount: 0,
      mandatoryCampaign: {
        applicable: bundle.activity.activityType === 'mandatory',
        status: bundle.activity.mandatoryNotificationSentAt ? 'completed' : 'pending',
        completedRevision: Number(bundle.activity.mandatoryNotificationAudienceRevision || 0),
        currentRevision: Number(bundle.activity.audienceSnapshotRevision || 1),
        latestRecipientCount: Number(bundle.activity.mandatoryNotificationRecipientCountLatest || 0),
        totalRecipientCount: Number(bundle.activity.mandatoryNotificationRecipientCount || 0),
        sentAt: bundle.activity.mandatoryNotificationSentAt,
      },
      autoEnrollment: {
        applicable: bundle.activity.registrationMode === 'auto_enroll',
        status: bundle.activity.autoEnrollmentState || 'pending',
        processed: Number(bundle.activity.autoEnrollmentProcessedEmployeeCount || 0),
        failed: Number(bundle.activity.autoEnrollmentFailedEmployeeCount || 0),
        target: Number(bundle.activity.audienceSnapshotCount || 0),
      },
      reminders: {
        total: activeBookings,
        pending: 0,
        enqueued: activeBookings,
        staged: 0,
        completed: 0,
        cancelled: 0,
        expired: 0,
      },
      generatedAt: new Date().toISOString(),
    };
  }
  const authUid = String(auth.currentUser?.uid || '').trim();
  const previewCacheSuffix = viewAsCacheSuffix();
  return singleFlight(`operational-overview:${authUid}:${cleanId}${previewCacheSuffix}`, async () => {
    const callableName = 'loadEducationalOperationalOverview';
    return requireEducationalResponseObject(
      callableName,
      await callEducational(callableName, { activityId: cleanId }),
    ) as EducationalOperationalOverview;
  }, force);
}

export async function loadEducationalNotRegisteredEmployees(
  activityId: string,
  options: { offset?: number; pageSize?: number; search?: string; coverageToken?: string; refreshCoverage?: boolean } = {},
  user?: any,
): Promise<EducationalNotRegisteredPage> {
  const cleanId = String(activityId || '').trim();
  if (!cleanId) throw new Error('Activity unavailable.');
  const pageSize = Math.min(Math.max(Number(options.pageSize || 50), 1), 100);
  const offset = Math.max(Number(options.offset || 0), 0);
  const search = String(options.search || '').trim();
  const coverageToken = String(options.coverageToken || '').trim();
  if (isEducationalDemoUser(user)) {
    const report = await loadDemoEducationalActivityReport(cleanId);
    const all = (report.audienceRows || [])
      .filter((row) => row.registrationOutcome === 'not_registered')
      .filter((row) => !search || `${row.employeeName} ${row.employeeId}`.toLowerCase().includes(search.toLowerCase()))
      .map((row) => ({
        employeeId: row.employeeId,
        employeeIdExact: row.employeeId,
        fullName: row.employeeName,
        targetReason: row.targetReason,
        waitlisted: false,
      }));
    return {
      activityId: cleanId,
      audienceRevision: 1,
      targetAudienceCount: Number(report.activity.audienceSnapshotCount || 0),
      registeredCount: Math.max(Number(report.activity.audienceSnapshotCount || 0) - all.length, 0),
      notRegisteredCount: all.length,
      waitlistedCount: 0,
      employees: all.slice(offset, offset + pageSize),
      nextOffset: offset + pageSize < all.length ? offset + pageSize : null,
    };
  }
  const callableName = 'loadEducationalNotRegisteredEmployees';
  const result = requireEducationalResponseObject(callableName, await callEducational(callableName, {
    activityId: cleanId,
    offset,
    pageSize,
    search,
    coverageToken,
    refreshCoverage: options.refreshCoverage === true,
  }));
  requireEducationalResponseArray(callableName, result, 'employees');
  return result as EducationalNotRegisteredPage;
}

export async function loadEducationalSessionOperations(
  sessionId: string,
  options: {
    scope?: 'both' | 'bookings' | 'requests';
    bookingsCursor?: EducationalBookingsCursor | null;
    requestsCursor?: EducationalRequestsCursor | null;
  } = {},
  user?: any,
) {
  const cleanId = String(sessionId || '').trim();
  if (isEducationalDemoUser(user)) return loadDemoEducationalSessionOperations(cleanId);
  return callEducational<EducationalSessionOperationsPage>(
    'loadEducationalSessionOperations',
    {
      sessionId: cleanId,
      scope: options.scope || 'both',
      ...(options.bookingsCursor || {}),
      ...(options.requestsCursor || {}),
    },
  );
}

async function callEducational<T = any>(name: string, payload: Record<string, any>): Promise<T> {
  const callable = httpsCallable(cloudFunctions, name);
  const performance = startPerformancePhase('educational-activities', `callable-${name}`);
  try {
    const result = await invokeAuthenticatedEducationalCallable({
      auth,
      invoke: async () => {
        const response: any = await callable(payload);
        return response?.data as T;
      },
    });
    performance.success();
    return result;
  } catch (error) {
    performance.failure(error);
    if (typeof __DEV__ !== 'undefined' && __DEV__) {
      console.warn('educational_callable_failed', {
        callableName: name,
        code: String((error as any)?.code || ''),
        message: String((error as any)?.message || ''),
        requestContext: educationalRequestContext(payload),
      });
    }
    throw normalizeEducationalActivityError(
      error,
      educationalActivityFallbackMessage(name),
    );
  }
}

export async function saveEducationalActivityDraft(
  draft: EducationalActivityDraft,
  activityId?: string,
  user?: any,
) {
  if (isEducationalDemoUser(user)) return saveDemoEducationalActivityDraft(draft, activityId);
  const result = await callEducational<{ activityId: string }>('saveEducationalActivityDraft', {
    activityId: String(activityId || '').trim(),
    draft,
  });
  invalidateEducationalActivityCaches({ activityId: result.activityId, user, managed: true });
  return result;
}

export async function publishEducationalActivity(activityId: string, user?: any) {
  if (isEducationalDemoUser(user)) {
    const result = await updateDemoEducationalActivityStatus(activityId, 'published');
    return result;
  }
  const result = await callEducational('publishEducationalActivity', { activityId });
  invalidateEducationalActivityCaches({ activityId, user, available: true, managed: true, speaker: true, operational: true });
  return result;
}

export async function updatePublishedEducationalActivity(
  activityId: string,
  changes: PublishedEducationalActivityChanges,
  user?: any,
) {
  if (isEducationalDemoUser(user)) return updateDemoPublishedEducationalActivity(activityId, changes);
  const result = await callEducational<{ activityId: string; updated: boolean }>(
    'updatePublishedEducationalActivity',
    { activityId, changes },
  );
  invalidateEducationalActivityCaches({ activityId, user, available: true, managed: true, speaker: true, operational: true });
  return result;
}

export async function bookEducationalSession(activityId: string, sessionId: string, user?: any) {
  if (isEducationalDemoUser(user)) return bookDemoEducationalSession(activityId, sessionId, user);
  const result = await callEducational('bookEducationalSession', { activityId, sessionId });
  invalidateEducationalActivityCaches({ activityId, user, available: true, bookings: true, operational: true });
  return result;
}

export async function registerEducationalCourse(
  activityId: string,
  user?: any,
): Promise<{
  activityId: string;
  enrollmentGroupId: string;
  createdBookingCount: number;
  status: string;
}> {
  if (isEducationalDemoUser(user)) {
    await recordDemoEducationalAction(`Demo course registration: ${activityId}`);
    return {
      activityId,
      enrollmentGroupId: `demo-course-${activityId}`,
      createdBookingCount: 0,
      status: 'registered',
    };
  }
  const result = await callEducational<{
    activityId: string;
    enrollmentGroupId: string;
    createdBookingCount: number;
    status: string;
  }>('registerEducationalCourse', { activityId });
  invalidateEducationalActivityCaches({ activityId, user, available: true, bookings: true, operational: true });
  return result;
}

export async function cancelEducationalEnrollment(enrollmentGroupId: string, user?: any, activityId?: string) {
  if (isEducationalDemoUser(user)) {
    return recordDemoEducationalAction(`Demo course registration cancelled: ${enrollmentGroupId}`);
  }
  const result = await callEducational('cancelEducationalEnrollment', { enrollmentGroupId });
  invalidateEducationalActivityCaches({ activityId, user, available: true, bookings: true, operational: true });
  return result;
}

export async function assignEducationalParticipants(
  activityId: string,
  people: EducationalPerson[],
  user?: any,
): Promise<{
  activityId: string;
  assigned: number;
  unchanged: number;
  failed: number;
  results: Array<{ employeeName?: string; status: string; message?: string }>;
}> {
  if (isEducationalDemoUser(user)) {
    await recordDemoEducationalAction(`Demo course participants assigned: ${activityId}:${people.length}`);
    return {
      activityId,
      assigned: people.length,
      unchanged: 0,
      failed: 0,
      results: people.map((person) => ({
        employeeName: person.fullName,
        status: 'assigned',
      })),
    };
  }
  const result = await callEducational<{
    activityId: string;
    assigned: number;
    unchanged: number;
    failed: number;
    results: Array<{ employeeName?: string; status: string; message?: string }>;
  }>('assignEducationalParticipants', { activityId, people });
  invalidateEducationalActivityCaches({ activityId, user, available: true, bookings: true, operational: true });
  return result;
}

export async function cancelEducationalBooking(bookingId: string, user?: any, activityId?: string) {
  if (isEducationalDemoUser(user)) return cancelDemoEducationalBooking(bookingId);
  const result = await callEducational('cancelEducationalBooking', { bookingId });
  invalidateEducationalActivityCaches({ activityId, user, available: true, bookings: true, operational: true });
  return result;
}

export async function submitEducationalAttendanceRequest(
  activityId: string,
  requestedSessionId: string,
  reason = '',
  user?: any,
) {
  if (isEducationalDemoUser(user)) return recordDemoEducationalAction(`Demo attendance request sent: ${activityId}:${requestedSessionId}`);
  const result = await callEducational('submitEducationalAttendanceRequest', {
    activityId,
    requestedSessionId,
    reason,
  });
  invalidateEducationalActivityCaches({ activityId, user, available: true, operational: true });
  return result;
}

export async function withdrawEducationalAttendanceRequest(requestId: string, user?: any, activityId?: string) {
  if (isEducationalDemoUser(user)) return recordDemoEducationalAction(`Demo attendance request withdrawn: ${requestId}`);
  const result = await callEducational('withdrawEducationalAttendanceRequest', { requestId });
  invalidateEducationalActivityCaches({ activityId, user, available: true, operational: true });
  return result;
}

export async function decideEducationalAttendanceRequest(
  requestId: string,
  decision: 'approved' | 'rejected',
  sessionId?: string,
  user?: any,
) {
  if (isEducationalDemoUser(user)) return recordDemoEducationalAction(`Demo attendance request ${decision}: ${requestId}`);
  const result = await callEducational('decideEducationalAttendanceRequest', { requestId, decision, sessionId });
  invalidateEducationalActivityCaches({ user, available: true, bookings: true, operational: true });
  return result;
}

export async function setEducationalAttendanceOpen(sessionId: string, open: boolean, user?: any) {
  if (isEducationalDemoUser(user)) return setDemoEducationalAttendanceOpen(sessionId, open);
  const result = await callEducational('setEducationalAttendanceOpen', { sessionId, open });
  invalidateEducationalActivityCaches({ user });
  return result;
}

export async function startEducationalSession(sessionId: string, user?: any) {
  if (isEducationalDemoUser(user)) return startDemoEducationalSession(sessionId);
  const result = await callEducational('startEducationalSession', { sessionId });
  invalidateEducationalActivityCaches({ user, available: true, managed: true, speaker: true });
  return result;
}

export async function endEducationalSession(
  sessionId: string,
  bulkAttendanceStatus?: EducationalAttendanceStatus,
  user?: any,
) {
  if (isEducationalDemoUser(user)) {
    return endDemoEducationalSession(sessionId, bulkAttendanceStatus);
  }
  const result = await callEducational('endEducationalSession', {
    sessionId,
    bulkAttendanceStatus: bulkAttendanceStatus || '',
  });
  invalidateEducationalActivityCaches({ user, bookings: true, managed: true, speaker: true, operational: true });
  return result;
}

export async function getEducationalSessionQr(sessionId: string, user?: any) {
  if (isEducationalDemoUser(user)) return getDemoEducationalSessionQr(sessionId);
  return callEducational<EducationalQrBundle>('getEducationalSessionQr', { sessionId });
}

export async function regenerateEducationalSessionQr(sessionId: string, user?: any) {
  if (isEducationalDemoUser(user)) {
    return regenerateDemoEducationalSessionQr(sessionId);
  }
  return callEducational<EducationalQrBundle>('regenerateEducationalSessionQr', { sessionId });
}

type EducationalQrShareMetadata = {
  activityTitle: string;
  sessionLabel: string;
};

function escapeSvgText(value: unknown): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildEducationalQrSvg(
  qrPayload: string,
  metadata?: EducationalQrShareMetadata,
): string {
  const matrix = buildEducationalQrMatrix(qrPayload);
  const quietZone = 4;
  const size = matrix.length + quietZone * 2;
  const cells = matrix.flatMap((row, rowIndex) =>
    row.flatMap((dark, columnIndex) => dark
      ? [`<rect x="${columnIndex + quietZone}" y="${rowIndex + quietZone}" width="1" height="1"/>`]
      : []),
  ).join('');
  if (metadata) {
    const title = escapeSvgText(String(metadata.activityTitle || '').trim().slice(0, 70));
    const sessionLabel = escapeSvgText(String(metadata.sessionLabel || '').trim().slice(0, 100));
    const scale = 448 / size;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 650"><rect width="512" height="650" fill="#fff"/><g transform="translate(32 28) scale(${scale})" fill="#061B35">${cells}</g><text x="256" y="520" fill="#10213D" font-family="Arial,sans-serif" font-size="24" font-weight="700" text-anchor="middle">${title}</text><text x="256" y="555" fill="#667085" font-family="Arial,sans-serif" font-size="18" text-anchor="middle">${sessionLabel}</text><text x="256" y="600" fill="#10213D" font-family="Arial,sans-serif" font-size="17" font-weight="700" text-anchor="middle">Open DutySync and scan from your booked session.</text></svg>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><g fill="#061B35">${cells}</g></svg>`;
}

export async function shareEducationalSessionQr(
  qrPayload: string,
  metadata: EducationalQrShareMetadata,
): Promise<boolean> {
  if (!qrPayload || !FileSystem.cacheDirectory || !(await Sharing.isAvailableAsync())) return false;
  const fileUri = `${FileSystem.cacheDirectory}educational-session-qr-${Date.now()}.svg`;
  try {
    await FileSystem.writeAsStringAsync(fileUri, buildEducationalQrSvg(qrPayload, metadata), {
      encoding: FileSystem.EncodingType.UTF8,
    });
    await Sharing.shareAsync(fileUri, {
      mimeType: 'image/svg+xml',
      dialogTitle: 'Share Session QR',
      UTI: 'public.svg-image',
    });
    return true;
  } finally {
    await FileSystem.deleteAsync(fileUri, { idempotent: true }).catch(() => null);
  }
}

export async function checkInEducationalSession({
  qrPayload,
  activityId,
  sessionId,
  bookingId,
  user,
}: {
  qrPayload: string;
  activityId: string;
  sessionId: string;
  bookingId?: string;
  user?: any;
}) {
  if (isEducationalDemoUser(user)) {
    return checkInDemoEducationalSession({ qrPayload, activityId, sessionId, bookingId, user });
  }
  const result = await callEducational<EducationalCheckInResult>('checkInEducationalSession', {
    qrPayload,
    activityId,
    sessionId,
    bookingId: String(bookingId || '').trim(),
  });
  invalidateEducationalActivityCaches({ activityId, user, bookings: true, operational: true });
  return result;
}

export async function updateEducationalManualAttendance(
  bookingId: string,
  attendanceStatus: EducationalAttendanceStatus,
  user?: any,
) {
  if (isEducationalDemoUser(user)) return setDemoEducationalManualAttendance(bookingId, attendanceStatus);
  const result = await callEducational('updateEducationalManualAttendance', { bookingId, attendanceStatus });
  invalidateEducationalActivityCaches({ user });
  return result;
}

export async function sendEducationalMandatoryAnnouncement(activityId: string, user?: any) {
  if (isEducationalDemoUser(user)) return recordDemoEducationalAction(`Demo mandatory announcement sent: ${activityId}`);
  return callEducational('sendEducationalMandatoryAnnouncement', { activityId });
}

export async function updateEducationalActivityStatus(
  activityId: string,
  status: 'completed' | 'cancelled',
  user?: any,
) {
  if (isEducationalDemoUser(user)) return updateDemoEducationalActivityStatus(activityId, status);
  const result = await callEducational('updateEducationalActivityStatus', { activityId, status });
  invalidateEducationalActivityCaches({ activityId, user, available: true, bookings: true, managed: true, speaker: true, operational: true });
  return result;
}

export async function deleteEducationalActivityDraft(activityId: string, user?: any) {
  if (isEducationalDemoUser(user)) {
    return recordDemoEducationalAction(`Demo educational Draft deleted: ${activityId}`);
  }
  const result = await callEducational<{ activityId: string; deleted: boolean; deletedSessionCount: number }>(
    'deleteEducationalActivityDraft',
    { activityId },
  );
  invalidateEducationalActivityCaches({
    activityId,
    user,
    available: true,
    bookings: true,
    managed: true,
    speaker: true,
    operational: true,
  });
  return result;
}

export async function cancelEducationalSession(
  sessionId: string,
  options: { cancellationType?: 'cancelled' | 'not_held'; reason?: string } = {},
  user?: any,
) {
  if (isEducationalDemoUser(user)) {
    return cancelDemoEducationalSession(sessionId, options.cancellationType || 'cancelled');
  }
  const result = await callEducational('cancelEducationalSession', {
    sessionId,
    cancellationType: options.cancellationType || 'cancelled',
    reason: String(options.reason || '').trim(),
  });
  invalidateEducationalActivityCaches({ user, available: true, bookings: true, managed: true, speaker: true, operational: true });
  return result;
}

export async function loadEducationalActivityReport(
  activityId: string,
  user?: any,
): Promise<EducationalActivityReport> {
  if (isEducationalDemoUser(user)) return loadDemoEducationalActivityReport(activityId);
  const result = await callEducational<{ report: EducationalActivityReport }>(
    'loadEducationalActivityReport',
    { activityId },
  );
  return result.report;
}
