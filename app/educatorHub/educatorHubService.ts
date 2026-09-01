import { httpsCallable } from '../viewAs/guardedFunctions';
import { viewAsCacheSuffix } from '../viewAs/viewAsRuntime';
import { cloudFunctions } from '../firebaseConfig';
import type {
  EducatorDutyContext,
  EducatorHubHomeData,
  EducatorHubTraineeBundle,
  OrienteeHubRecord,
  SpotCheckDetails,
  SpotCheckHistoryItem,
  SubmitSpotCheckInput,
  TraineeSpotCheckSummary,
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

export async function verifyEducatorHubAccess() {
  return callEducatorHub<{ allowed: true; reason: string; todayDateKey: string }>('access');
}

export async function loadEducatorHubHome(cacheIdentity = '') {
  const key = educatorHubHomeCacheKey(cacheIdentity);
  const now = Date.now();
  if (key && educatorHomeCache?.key === key && now - educatorHomeCache.cachedAt < EDUCATOR_HUB_HOME_CACHE_MS) return educatorHomeCache.value;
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
  return callEducatorHub<{ item: SpotCheckDetails }>('details', { directoryId, spotCheckId });
}

export async function submitEducatorSpotCheck(input: SubmitSpotCheckInput) {
  const result = await callEducatorHub<{ ok: true; spotCheckId: string; duplicate: boolean }>('submit', input as any);
  invalidateEducatorHubHomeCache();
  return result;
}
