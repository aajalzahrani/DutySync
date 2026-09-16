import AsyncStorage from '@react-native-async-storage/async-storage';
import { httpsCallable } from '../viewAs/guardedFunctions';
import { viewAsCacheSuffix } from '../viewAs/viewAsRuntime';
import { cloudFunctions } from '../firebaseConfig';
import type {
  EducatorDutyContext,
  EducatorHubHomeData,
  EducatorHubTraineeBundle,
  OrienteeHubRecord,
  MySpotCheckItem,
  SpotCheckDetails,
  SpotCheckHistoryItem,
  SubmitSpotCheckInput,
  TraineeReviewDetailsItem,
  TraineeReviewHomeAvailability,
  TraineeReviewListItem,
  TraineeSpotCheckSummary,
  SpotCheckProgressData,
  SaveTraineeEventInput,
  TraineeEventFormContext,
  TraineeEventHomeData,
  TraineeEventItem,
  TraineeEventReport,
  TraineeEventOverviewReport,
  TraineeEventReportPeriod,
} from './educatorHubTypes';

const API_NAME = 'educatorHubApi';
const EDUCATOR_HUB_HOME_CACHE_MS = 60 * 1000;
let educatorHomeCache: { key: string; cachedAt: number; value: EducatorHubHomeData } | null = null;
let educatorHomeInFlight: { key: string; promise: Promise<EducatorHubHomeData> } | null = null;

function educatorHubHomeCacheKey(cacheIdentity: string) {
  const identity = String(cacheIdentity || '').trim().toLowerCase();
  return identity ? `${identity}${viewAsCacheSuffix()}` : '';
}

async function callEducatorHub<T>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
  const fn = httpsCallable(cloudFunctions, API_NAME);
  const result: any = await fn({ action, ...payload });
  return result?.data as T;
}


const TRAINEE_REVIEW_HOME_HINT_PREFIX = 'dutysync:trainee-reviews-home-until:v1:';
const TRAINEE_REVIEW_HOME_CACHE_MS = 60 * 1000;
const educatorHubReadInFlight = new Map<string, Promise<unknown>>();
const traineeReviewHomeCache = new Map<string, { cachedAt: number; value: TraineeReviewHomeAvailability }>();

async function callEducatorHubRead<T>(key: string, action: string, payload: Record<string, unknown> = {}): Promise<T> {
  const existing = educatorHubReadInFlight.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const promise = callEducatorHub<T>(action, payload);
  educatorHubReadInFlight.set(key, promise);
  try { return await promise; }
  finally { if (educatorHubReadInFlight.get(key) === promise) educatorHubReadInFlight.delete(key); }
}
export async function verifyEducatorHubAccess() {
  return callEducatorHub<{ allowed: true; reason: string; todayDateKey: string }>('access');
}

export function peekEducatorHubHomeCache(cacheIdentity = '') {
  const key = educatorHubHomeCacheKey(cacheIdentity);
  if (!key || educatorHomeCache?.key !== key) return null;
  return {
    value: educatorHomeCache.value,
    stale: Date.now() - educatorHomeCache.cachedAt >= EDUCATOR_HUB_HOME_CACHE_MS,
  };
}

export async function loadEducatorHubHome(cacheIdentity = '', force = false) {
  const key = educatorHubHomeCacheKey(cacheIdentity);
  const now = Date.now();
  if (!force && key && educatorHomeCache?.key === key && now - educatorHomeCache.cachedAt < EDUCATOR_HUB_HOME_CACHE_MS) return educatorHomeCache.value;
  if (key && educatorHomeInFlight?.key === key) return educatorHomeInFlight.promise;
  const promise = callEducatorHub<EducatorHubHomeData>('home');
  if (key) educatorHomeInFlight = { key, promise };
  try {
    const value = await promise;
    if (key) educatorHomeCache = { key, cachedAt: Date.now(), value };
    return value;
  } finally {
    if (key && educatorHomeInFlight?.promise === promise) educatorHomeInFlight = null;
  }
}

export function invalidateEducatorHubHomeCache() { educatorHomeCache = null; }

export async function loadEducatorHubRecent() {
  return callEducatorHub<{ items: TraineeSpotCheckSummary[] }>('recent');
}

export async function loadSpotCheckProgress() {
  return callEducatorHubRead<SpotCheckProgressData>('spot_progress', 'spot_progress');
}

export async function searchEducatorHubOrientees(searchText: string) {
  return callEducatorHub<{ items: OrienteeHubRecord[] }>('search_orientee', { query: searchText });
}

export async function loadEducatorDutyContext(directoryId: string) {
  return callEducatorHub<{ context: EducatorDutyContext }>('duty_context', { directoryId });
}

export async function loadEducatorHubTrainee(directoryId: string) {
  return callEducatorHub<EducatorHubTraineeBundle>('trainee', { directoryId });
}

export async function loadEducatorHubHistory(directoryId: string, cursorKey?: string | null) {
  return callEducatorHub<{ items: SpotCheckHistoryItem[]; nextCursorKey: string | null }>('history', {
    directoryId,
    cursorKey: cursorKey || '',
  });
}

export async function loadEducatorSpotCheckDetails(directoryId: string, spotCheckId: string) {
  return callEducatorHub<{ item: SpotCheckDetails; canFinalize: boolean; canDelete: boolean }>('details', { directoryId, spotCheckId });
}

export async function submitEducatorSpotCheck(input: SubmitSpotCheckInput) {
  const result = await callEducatorHub<{ ok: true; spotCheckId: string; duplicate: boolean }>('submit', input as any);
  invalidateEducatorHubHomeCache();
  return result;
}

export async function finalizeEducatorSpotCheck(directoryId: string, spotCheckId: string) {
  const result = await callEducatorHub<{ ok: true; status: string }>('finalize_spot', { directoryId, spotCheckId });
  invalidateEducatorHubHomeCache();
  return result;
}

export async function deleteEducatorSpotCheck(directoryId: string, spotCheckId: string, reason: string) {
  const result = await callEducatorHub<{ ok: true; deleted: true }>('delete_spot', { directoryId, spotCheckId, reason });
  invalidateEducatorHubHomeCache();
  return result;
}

export async function loadTraineeEventHome(cacheIdentity = '', force = false) {
  const scope = `${String(cacheIdentity || '').trim().toLowerCase() || 'home'}${viewAsCacheSuffix()}`;
  return callEducatorHubRead<TraineeEventHomeData>(`trainee_event_home:${scope}:${force ? Date.now() : 'cached'}`, 'trainee_event_home');
}

export async function loadTraineeEventFormContext(directoryId: string, dateKey: string) {
  return callEducatorHub<TraineeEventFormContext>('trainee_event_form_context', { directoryId, dateKey });
}

export async function loadTraineeEvents(input: { directoryId: string; startDate?: string; endDate?: string; eventType?: string; status?: string }) {
  return callEducatorHub<{ trainee: OrienteeHubRecord; items: TraineeEventItem[] }>('trainee_event_list', input as any);
}

export async function loadTraineeEventDayStatus(dateKey: string) {
  return callEducatorHubRead<{ dateKey: string; items: TraineeEventItem[] }>(`trainee_event_day_status:${dateKey}${viewAsCacheSuffix()}`, 'trainee_event_day_status', { dateKey });
}

export async function saveTraineeEvent(input: SaveTraineeEventInput) {
  const result = await callEducatorHub<{ ok: true; eventId: string }>('trainee_event_save', input as any);
  invalidateEducatorHubHomeCache();
  educatorHubReadInFlight.clear();
  return result;
}

export async function cancelTraineeEvent(eventId: string, expectedRevision: number, reason: string) {
  const result = await callEducatorHub<{ ok: true; cancelled: true }>('trainee_event_cancel', { eventId, expectedRevision, reason });
  invalidateEducatorHubHomeCache();
  educatorHubReadInFlight.clear();
  return result;
}

export async function loadTraineeEventReport(input: { directoryId: string; periods: TraineeEventReportPeriod[]; eventType?: string; includeCancelled?: boolean }) {
  return callEducatorHub<TraineeEventReport>('trainee_event_report', input as any);
}

export async function loadTraineeEventOverviewReport(input: { periods: TraineeEventReportPeriod[] }) {
  return callEducatorHub<TraineeEventOverviewReport>('trainee_event_overview_report', input as any);
}

export async function loadMySpotChecks() {
  return callEducatorHubRead<{ items: MySpotCheckItem[] }>('my_spot_list', 'my_spot_list');
}

export async function loadMySpotCheckDetails(spotCheckId: string) {
  return callEducatorHubRead<{ item: MySpotCheckItem }>(`my_spot_details:${spotCheckId}`, 'my_spot_details', { spotCheckId });
}

export async function respondToMySpotCheck(spotCheckId: string, comment: string) {
  return callEducatorHub<{ ok: true; status: string }>('respond_spot', { spotCheckId, comment });
}

function traineeReviewScopeKey(cacheIdentity = '') {
  const identity = String(cacheIdentity || '').trim().toLowerCase() || 'trainer';
  return `${identity}${viewAsCacheSuffix()}`;
}

function traineeReviewHintKey(cacheIdentity: string) {
  const key = traineeReviewScopeKey(cacheIdentity);
  return key ? `${TRAINEE_REVIEW_HOME_HINT_PREFIX}${key}` : '';
}

export async function loadTraineeReviewHomeHint(cacheIdentity: string) {
  const key = traineeReviewHintKey(cacheIdentity);
  if (!key) return 0;
  const raw = await AsyncStorage.getItem(key).catch(() => null);
  const until = Number(raw || 0);
  if (!Number.isFinite(until) || until <= Date.now()) {
    if (raw) await AsyncStorage.removeItem(key).catch(() => null);
    return 0;
  }
  return until;
}

async function persistTraineeReviewHomeHint(cacheIdentity: string, items: TraineeReviewListItem[]) {
  const key = traineeReviewHintKey(cacheIdentity);
  if (!key) return;
  const maxExpiry = items.reduce((max, item) => Math.max(max, Number(item.expiresAtMs || 0)), 0);
  if (maxExpiry > Date.now()) await AsyncStorage.setItem(key, String(maxExpiry)).catch(() => null);
  else await AsyncStorage.removeItem(key).catch(() => null);
}

async function persistTraineeReviewHomeUntil(cacheIdentity: string, availableUntilMs: number) {
  const key = traineeReviewHintKey(cacheIdentity);
  if (!key) return;
  const until = Number(availableUntilMs || 0);
  if (Number.isFinite(until) && until > Date.now()) await AsyncStorage.setItem(key, String(until)).catch(() => null);
  else await AsyncStorage.removeItem(key).catch(() => null);
}

export async function loadTraineeReviewHomeAvailability(cacheIdentity: string, force = false) {
  const identity = String(cacheIdentity || '').trim().toLowerCase();
  if (!identity) return { hasReviews: false, availableUntilMs: 0 } as TraineeReviewHomeAvailability;
  const key = traineeReviewScopeKey(identity);
  const cached = traineeReviewHomeCache.get(key);
  if (!force && cached && Date.now() - cached.cachedAt < TRAINEE_REVIEW_HOME_CACHE_MS) return cached.value;
  const value = await callEducatorHubRead<TraineeReviewHomeAvailability>(`trainer_reviews_home:${key}`, 'trainer_reviews_home');
  const normalized = {
    hasReviews: value?.hasReviews === true,
    availableUntilMs: Math.max(0, Number(value?.availableUntilMs || 0)),
  };
  traineeReviewHomeCache.set(key, { cachedAt: Date.now(), value: normalized });
  await persistTraineeReviewHomeUntil(identity, normalized.hasReviews ? normalized.availableUntilMs : 0);
  return normalized;
}

export async function loadTraineeReviews(cacheIdentity = '') {
  const scope = traineeReviewScopeKey(cacheIdentity);
  const result = await callEducatorHubRead<{ items: TraineeReviewListItem[] }>(`trainer_reviews_list:${scope}`, 'trainer_reviews_list');
  const items = Array.isArray(result?.items) ? result.items : [];
  await persistTraineeReviewHomeHint(cacheIdentity, items);
  return { items };
}
export async function loadTraineeReviewDetails(trainerReviewId: string) { return callEducatorHubRead<{ item: TraineeReviewDetailsItem }>(`trainer_review_details:${trainerReviewId}${viewAsCacheSuffix()}`, 'trainer_review_details', { trainerReviewId }); }
export async function markTraineeReviewViewed(trainerReviewId: string) { return callEducatorHub<{ ok: true; viewedAtMs: number }>('trainer_review_view', { trainerReviewId }); }

