import AsyncStorage from '@react-native-async-storage/async-storage';
import { doc, getDocFromCache, getDocFromServer } from 'firebase/firestore';
import { httpsCallable } from '../viewAs/guardedFunctions';

import { auth, cloudFunctions, db } from '../firebaseConfig';
import { normalizePublishedAppControlPolicy } from './appControlRuntimeCore';
import type { AppControlAdvertisement, AppControlAdsSettings, AppControlPolicy, AppControlSnapshot, PolicyValidation } from './appControlTypes';

const snapshotCache = new Map<string, AppControlSnapshot>();
const advertisementCache = new Map<string, AppControlAdvertisement[]>();
const inFlight = new Map<string, Promise<any>>();
const APP_CONTROL_RUNTIME_CACHE_PREFIX = 'dutysync:app-control-runtime:v1';

function singleFlight<T>(key: string, loader: () => Promise<T>) {
  const current = inFlight.get(key) as Promise<T> | undefined;
  if (current) return current;
  const promise = loader().finally(() => {
    if (inFlight.get(key) === promise) inFlight.delete(key);
  });
  inFlight.set(key, promise);
  return promise;
}

async function call<T>(name: string, payload: Record<string, unknown> = {}) {
  const idToken = await auth.currentUser?.getIdToken().catch(() => '') || '';
  const requestPayload = idToken ? { ...payload, idToken } : payload;
  const callable = httpsCallable<Record<string, unknown>, T>(cloudFunctions, name);
  const result = await callable(requestPayload);
  return result.data;
}

export function cachedAppControlSnapshot(accountKey: string) {
  return snapshotCache.get(accountKey) || null;
}

export async function loadAppControl(accountKey: string, force = false) {
  const cached = snapshotCache.get(accountKey);
  if (!force && cached?.adsSettings) return cached;
  return singleFlight(`load:${accountKey}`, async () => {
    const data = await call<AppControlSnapshot & { ok: boolean }>('loadAppControl');
    const snapshot: AppControlSnapshot = {
      runtime: data.runtime || null,
      draft: data.draft || null,
      runtimeSource: data.runtimeSource || 'none',
      legacyVersionControl: data.legacyVersionControl || null,
      adsSettings: data.adsSettings || { enabled: true, revision: 0, source: 'default' },
      history: data.history || [],
      advertisementDrafts: data.advertisementDrafts || [],
      advertisements: data.advertisements || [],
      advertisementHistory: data.advertisementHistory || [],
      knownReleases: data.knownReleases || [],
    };
    snapshotCache.set(accountKey, snapshot);
    return snapshot;
  });
}

export function clearAppControlCache(accountKey?: string) {
  if (accountKey) {
    snapshotCache.delete(accountKey);
    for (const key of advertisementCache.keys()) {
      if (key.startsWith(`${accountKey}:`)) advertisementCache.delete(key);
    }
  } else {
    snapshotCache.clear();
    advertisementCache.clear();
  }
}

function runtimeCacheKey(accountKey: string) {
  return `${APP_CONTROL_RUNTIME_CACHE_PREFIX}:${String(accountKey || '').trim()}`;
}

export type CachedAppControlPolicy = Readonly<{
  policy: AppControlPolicy;
  cachedAt: number;
}>;

function parseCachedPolicy(raw: string | null): CachedAppControlPolicy | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    const policy = normalizePublishedAppControlPolicy(value.policy);
    const cachedAt = Number(value.cachedAt);
    if (!policy || !Number.isFinite(cachedAt) || cachedAt <= 0) return null;
    return { policy, cachedAt };
  } catch {
    return null;
  }
}

export async function loadCachedPublishedAppControlPolicy(accountKey: string) {
  const stored = parseCachedPolicy(await AsyncStorage.getItem(runtimeCacheKey(accountKey)).catch(() => null));
  if (stored) return stored;

  const reference = doc(db, 'appControlRuntime', 'current');
  const cached = await getDocFromCache(reference).catch(() => null);
  const policy = cached?.exists() ? normalizePublishedAppControlPolicy(cached.data()) : null;
  return policy ? { policy, cachedAt: Date.now() } : null;
}

export async function persistPublishedAppControlPolicy(accountKey: string, policy: AppControlPolicy) {
  const normalized = normalizePublishedAppControlPolicy(policy);
  if (!normalized) return null;
  const cached: CachedAppControlPolicy = { policy: normalized, cachedAt: Date.now() };
  await AsyncStorage.setItem(runtimeCacheKey(accountKey), JSON.stringify(cached)).catch(() => null);
  return cached;
}

export async function clearPublishedAppControlPolicyCache(accountKey: string) {
  clearAppControlCache(accountKey);
  await AsyncStorage.removeItem(runtimeCacheKey(accountKey)).catch(() => null);
}

export async function loadPublishedAppControlPolicy(accountKey: string) {
  return singleFlight(`runtime:${accountKey}`, async () => {
    const reference = doc(db, 'appControlRuntime', 'current');
    const snapshot = await getDocFromServer(reference);
    const policy = snapshot.exists() ? normalizePublishedAppControlPolicy(snapshot.data()) : null;
    if (!policy) {
      await clearPublishedAppControlPolicyCache(accountKey);
      return null;
    }
    await persistPublishedAppControlPolicy(accountKey, policy);
    return policy;
  });
}

export async function loadPublishedRuntimeAdvertisements(input: Readonly<{
  accountKey: string;
  role: string;
  platform: string;
  routingRevision: number;
  advertisementIds: readonly string[];
}>) {
  const ids = Array.from(new Set(input.advertisementIds.map((id) => String(id || '').trim()).filter(Boolean))).slice(0, 20);
  if (!ids.length) return [];
  const key = `${input.accountKey}:${input.role}:${input.platform}:${input.routingRevision}:${ids.join(',')}`;
  const cached = advertisementCache.get(key);
  if (cached) return cached;
  return singleFlight(`ads:${key}`, async () => {
    const rows = (await Promise.all(ids.map(async (id) => {
      try {
        const snapshot = await getDocFromServer(doc(db, 'appControlAdvertisements', id));
        if (!snapshot.exists()) return null;
        return { id: snapshot.id, ...snapshot.data() } as AppControlAdvertisement;
      } catch {
        return null;
      }
    }))).filter((row): row is AppControlAdvertisement => !!row);
    advertisementCache.set(key, rows);
    return rows;
  });
}

export async function saveAppControlDraft(draft: AppControlPolicy) {
  return call<{ ok: boolean; revision: number }>('saveAppControlDraft', { draft, expectedRevision: draft.revision || 0 });
}

export async function validateAppControlDraft(draft: AppControlPolicy) {
  return call<PolicyValidation & { ok: boolean }>('validateAppControlDraft', { draft });
}

export async function previewAppControlImpact(draft: AppControlPolicy) {
  return call<PolicyValidation & { ok: boolean }>('previewAppControlImpact', { draft });
}

export async function publishAppControlPolicy(draft: AppControlPolicy, confirmation: string) {
  return call<{ ok: boolean; revision: number; warnings: string[] }>('publishAppControlPolicy', {
    expectedDraftRevision: draft.revision,
    confirmation,
  });
}

export async function rollbackAppControlPolicy(currentRevision: number, targetRevision: number) {
  return call<{ ok: boolean; revision: number }>('rollbackAppControlPolicy', { expectedRevision: currentRevision, targetRevision });
}

export async function registerKnownAppRelease(input: Record<string, unknown>) {
  return call<{ ok: boolean; id: string }>('registerKnownAppRelease', input);
}

export async function saveAdvertisementDraft(advertisement: Partial<AppControlAdvertisement>) {
  return call<{ ok: boolean; advertisementId: string; revision: number }>('saveAdvertisementDraft', {
    advertisementId: advertisement.id || null,
    advertisement,
    expectedRevision: advertisement.revision || 0,
  });
}

export async function publishAdvertisement(advertisement: AppControlAdvertisement) {
  return call<{ ok: boolean; advertisementId: string; revision: number }>('publishAdvertisement', {
    advertisementId: advertisement.id,
    expectedRevision: advertisement.revision,
  });
}

export async function setAdvertisementStatus(action: 'pause' | 'resume' | 'archive', advertisement: AppControlAdvertisement) {
  const callable = action === 'pause' ? 'pauseAdvertisement' : action === 'resume' ? 'resumeAdvertisement' : 'archiveAdvertisement';
  return call<{ ok: boolean; advertisementId: string; revision: number; status: string }>(callable, {
    advertisementId: advertisement.id,
    expectedRevision: advertisement.revision,
  });
}

export async function rollbackAdvertisement(advertisement: AppControlAdvertisement, targetRevision: number) {
  return call<{ ok: boolean; advertisementId: string; revision: number }>('rollbackAdvertisement', {
    advertisementId: advertisement.id,
    expectedRevision: advertisement.revision,
    targetRevision,
  });
}

export async function updateAdsSettings(enabled: boolean, expectedRevision: number) {
  return call<{ ok: boolean; settings: AppControlAdsSettings }>('updateAdsSettings', {
    enabled,
    expectedRevision,
  });
}
