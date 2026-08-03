import { doc, getDoc, getDocFromCache } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';

import { cloudFunctions, db } from '../firebaseConfig';
import type { AppControlAdvertisement, AppControlPolicy, AppControlSnapshot, PolicyValidation } from './appControlTypes';

const snapshotCache = new Map<string, AppControlSnapshot>();
const inFlight = new Map<string, Promise<any>>();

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
  const callable = httpsCallable<Record<string, unknown>, T>(cloudFunctions, name);
  const result = await callable(payload);
  return result.data;
}

export function cachedAppControlSnapshot(accountKey: string) {
  return snapshotCache.get(accountKey) || null;
}

export async function loadAppControl(accountKey: string, force = false) {
  if (!force && snapshotCache.has(accountKey)) return snapshotCache.get(accountKey)!;
  return singleFlight(`load:${accountKey}`, async () => {
    const data = await call<AppControlSnapshot & { ok: boolean }>('loadAppControl');
    const snapshot: AppControlSnapshot = {
      runtime: data.runtime || null,
      draft: data.draft || null,
      history: data.history || [],
      advertisementDrafts: data.advertisementDrafts || [],
      advertisements: data.advertisements || [],
      knownReleases: data.knownReleases || [],
    };
    snapshotCache.set(accountKey, snapshot);
    return snapshot;
  });
}

export function clearAppControlCache(accountKey?: string) {
  if (accountKey) snapshotCache.delete(accountKey);
  else snapshotCache.clear();
}

export async function loadPublishedAppControlPolicy() {
  const reference = doc(db, 'appControlRuntime', 'current');
  const cached = await getDocFromCache(reference).catch(() => null);
  if (cached?.exists()) return cached.data() as AppControlPolicy;
  const snapshot = await getDoc(reference);
  return snapshot.exists() ? snapshot.data() as AppControlPolicy : null;
}

export async function saveAppControlDraft(draft: AppControlPolicy) {
  return call<{ ok: boolean; revision: number }>('saveAppControlDraft', { draft, expectedRevision: draft.revision || 0 });
}

export async function validateAppControlDraft(draft: AppControlPolicy) {
  return call<PolicyValidation & { ok: boolean }>('validateAppControlDraft', { draft });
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
