import { openScheduleReadForCurrentMode } from './versionedScheduleReader';

import { db } from './firebaseConfig';
import { buildRosterCacheScope } from './rosterCacheScope';
import { getPeriodForDate, getPeriodsForYear } from './usePeriodCalculation';

export type CurrentRosterType = 'admin' | 'cc' | 'gc' | 'ambulatory';

export type CurrentRosterUploadMeta = {
  rosterType: CurrentRosterType;
  docId: string;
  uploadKey: string;
  period: number;
  year: number;
  startDate: string;
  endDate: string;
  uploadedAtMs: number;
  isActive?: boolean;
  isCurrent?: boolean;
  current?: boolean;
};

const ROSTER_TYPES: CurrentRosterType[] = ['admin', 'cc', 'gc', 'ambulatory'];
const CACHE_TTL_MS = 60 * 1000;

type ScheduleReadOperation = Awaited<ReturnType<typeof openScheduleReadForCurrentMode>>;

type CurrentRosterUploads = Record<CurrentRosterType, CurrentRosterUploadMeta | null>;

type CurrentRosterUploadsCacheEntry = {
  cachedAt: number;
  cachedValue: CurrentRosterUploads | null;
  cachedPromise: Promise<CurrentRosterUploads> | null;
};

function toIsoDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getCurrentRosterSelectionContextKey(now: Date) {
  const todayIso = toIsoDate(now);
  const currentPeriod = getPeriodForDate(todayIso);
  const nextPeriod = getPeriodForDate(new Date(currentPeriod.endDate.getTime() + 24 * 60 * 60 * 1000));
  const previousPeriod = getPeriodForDate(new Date(currentPeriod.startDate.getTime() - 24 * 60 * 60 * 1000));

  return [
    todayIso,
    `${currentPeriod.year}_p${currentPeriod.period}`,
    `${nextPeriod.year}_p${nextPeriod.period}`,
    `${previousPeriod.year}_p${previousPeriod.period}`,
  ].join('|');
}

export function createCurrentRosterUploadsCache(
  loader: (now: Date, reads?: ScheduleReadOperation) => Promise<CurrentRosterUploads>,
  getCurrentTime = () => Date.now(),
  ttlMs = CACHE_TTL_MS,
) {
  const entries = new Map<string, CurrentRosterUploadsCacheEntry>();

  return async (now = new Date(), force = false, reads?: ScheduleReadOperation) => {
    const contextKey = getCurrentRosterSelectionContextKey(now);
    const currentTime = getCurrentTime();
    let entry = entries.get(contextKey);

    if (!force && entry?.cachedValue && currentTime - entry.cachedAt < ttlMs) return entry.cachedValue;
    if (!force && entry?.cachedPromise) return entry.cachedPromise;

    if (!entry) {
      entry = { cachedAt: 0, cachedValue: null, cachedPromise: null };
      entries.set(contextKey, entry);
    }

    const promise = loader(now, reads)
      .then((value) => {
        const currentEntry = entries.get(contextKey);
        if (currentEntry?.cachedPromise === promise) {
          currentEntry.cachedValue = value;
          currentEntry.cachedAt = getCurrentTime();
          currentEntry.cachedPromise = null;
        }
        return value;
      })
      .catch((error) => {
        const currentEntry = entries.get(contextKey);
        if (currentEntry?.cachedPromise === promise) currentEntry.cachedPromise = null;
        throw error;
      });

    entry.cachedPromise = promise;
    return promise;
  };
}

function readMillis(value: any) {
  return Number(
    value?.toMillis?.()
    || Date.parse(value || '')
    || 0,
  );
}

function parseUploadKey(uploadKey: string) {
  const match = String(uploadKey || '').trim().match(/^(admin|cc|gc|ambulatory)_(\d{4})_p(\d+)$/i);
  if (!match) return null;
  return {
    rosterType: match[1].toLowerCase() as CurrentRosterType,
    year: Number(match[2]),
    period: Number(match[3]),
  };
}

function inferPeriodRange(period: number, year: number) {
  if (!Number.isFinite(period) || !Number.isFinite(year) || period <= 0 || year <= 0) return null;
  const match = getPeriodsForYear(year).find((item) => item.period === period);
  if (!match) return null;
  return {
    startDate: toIsoDate(match.startDate),
    endDate: toIsoDate(match.endDate),
  };
}

function buildUploadMeta(
  rosterType: CurrentRosterType,
  raw: any,
  fallbackDocId = '',
): CurrentRosterUploadMeta | null {
  if (!raw) return null;

  const uploadKey = String(raw.latestUploadKey || raw.uploadKey || fallbackDocId || '').trim();
  const parsedFromKey = parseUploadKey(uploadKey);
  const period = Number(raw.period || parsedFromKey?.period || 0);
  const year = Number(raw.year || parsedFromKey?.year || 0);
  const range = inferPeriodRange(period, year);
  const startDate = String(raw.startDate || raw.periodStartDate || range?.startDate || '').trim();
  const endDate = String(raw.endDate || raw.periodEndDate || range?.endDate || startDate).trim();
  const docId = uploadKey || (period && year ? `${rosterType}_${year}_p${period}` : '');

  if (!docId || !period || !year || !startDate || !endDate) return null;

  return {
    rosterType,
    docId,
    uploadKey: uploadKey || docId,
    period,
    year,
    startDate,
    endDate,
    uploadedAtMs: Math.max(readMillis(raw.uploadedAt), readMillis(raw.updatedAt), readMillis(raw.createdAt)),
    isActive: raw.isActive === true,
    isCurrent: raw.isCurrent === true,
    current: raw.current === true,
  };
}

function containsToday(meta: CurrentRosterUploadMeta, todayIso: string) {
  return meta.startDate <= todayIso && meta.endDate >= todayIso;
}

function isUpcoming(meta: CurrentRosterUploadMeta, todayIso: string) {
  return meta.startDate > todayIso;
}

function pickBestMeta(
  rosterType: CurrentRosterType,
  candidates: CurrentRosterUploadMeta[],
  todayIso: string,
) {
  if (!candidates.length) return null;

  const deduped = Array.from(
    candidates.reduce((map, item) => {
      map.set(item.docId, item);
      return map;
    }, new Map<string, CurrentRosterUploadMeta>()),
  ).map(([, item]) => item);

  const active = deduped.find((item) => item.isActive === true || item.isCurrent === true || item.current === true);
  if (active) return active;

  const current = deduped
    .filter((item) => containsToday(item, todayIso))
    .sort((a, b) => b.uploadedAtMs - a.uploadedAtMs || b.year - a.year || b.period - a.period)[0];
  if (current) return current;

  const upcoming = deduped
    .filter((item) => isUpcoming(item, todayIso))
    .sort((a, b) => a.startDate.localeCompare(b.startDate) || b.uploadedAtMs - a.uploadedAtMs)[0];
  if (upcoming) return upcoming;

  return deduped.sort(
    (a, b) => b.uploadedAtMs - a.uploadedAtMs
      || b.startDate.localeCompare(a.startDate)
      || b.year - a.year
      || b.period - a.period,
  )[0] || null;
}

async function loadCurrentRosterUploadsInternal(now: Date, reads: ScheduleReadOperation) {
  const todayIso = toIsoDate(now);
  const currentPeriod = getPeriodForDate(todayIso);
  const nextPeriod = getPeriodForDate(new Date(currentPeriod.endDate.getTime() + 24 * 60 * 60 * 1000));
  const previousPeriod = getPeriodForDate(new Date(currentPeriod.startDate.getTime() - 24 * 60 * 60 * 1000));

  const topLevelIds = ROSTER_TYPES;
  const periodKeys = [currentPeriod, nextPeriod, previousPeriod];
  const historicalIds = ROSTER_TYPES.flatMap((rosterType) =>
    periodKeys.map((periodInfo) => `${rosterType}_${periodInfo.year}_p${periodInfo.period}`),
  );
  const topLevelPromise = Promise.all(topLevelIds.map((id) => reads.readDocument('rosterUploads', id)));
  const historicalPromise = Promise.all(historicalIds.map((id) => reads.readDocument('rosterUploads', id)));
  const topLevelAndLatestPromise = topLevelPromise.then(async (topLevelSnaps) => {
    const latestIds = topLevelSnaps
      .map((snap, index) => {
        if (!snap.exists()) return null;
        const rosterType = ROSTER_TYPES[index];
        const uploadKey = String(snap.data()?.latestUploadKey || snap.data()?.uploadKey || '').trim();
        const parsed = parseUploadKey(uploadKey);
        if (!uploadKey || !parsed || parsed.rosterType !== rosterType) return null;
        return uploadKey;
      })
      .filter((id): id is string => id !== null);
    const latestSnaps = latestIds.length ? await Promise.all(latestIds.map((id) => reads.readDocument('rosterUploads', id))) : [];
    return { topLevelSnaps, latestSnaps };
  });
  const [{ topLevelSnaps, latestSnaps }, historicalSnaps] = await Promise.all([
    topLevelAndLatestPromise,
    historicalPromise,
  ]);

  const byType = new Map<CurrentRosterType, CurrentRosterUploadMeta[]>();
  const pushMeta = (rosterType: CurrentRosterType, raw: any, fallbackDocId = '') => {
    const meta = buildUploadMeta(rosterType, raw, fallbackDocId);
    if (!meta) return;
    const list = byType.get(rosterType) || [];
    list.push(meta);
    byType.set(rosterType, list);
  };

  topLevelSnaps.forEach((snap, index) => {
    if (!snap.exists()) return;
    pushMeta(ROSTER_TYPES[index], snap.data(), snap.id);
  });
  historicalSnaps.forEach((snap) => {
    if (!snap.exists()) return;
    const parsed = parseUploadKey(snap.id);
    if (!parsed) return;
    pushMeta(parsed.rosterType, snap.data(), snap.id);
  });
  latestSnaps.forEach((snap) => {
    if (!snap.exists()) return;
    const parsed = parseUploadKey(snap.id);
    if (!parsed) return;
    pushMeta(parsed.rosterType, snap.data(), snap.id);
  });

  return ROSTER_TYPES.reduce<Record<CurrentRosterType, CurrentRosterUploadMeta | null>>((acc, rosterType) => {
    acc[rosterType] = pickBestMeta(rosterType, byType.get(rosterType) || [], todayIso);
    return acc;
  }, {
    admin: null,
    cc: null,
    gc: null,
    ambulatory: null,
  });
}

const loadCurrentRosterUploadsCached = createCurrentRosterUploadsCache(async (now, reads) => loadCurrentRosterUploadsInternal(now, reads ?? await openScheduleReadForCurrentMode(db)));

export async function loadCurrentRosterUploads(now = new Date(), force = false, pinned?: ScheduleReadOperation) {
  const reads = pinned ?? await openScheduleReadForCurrentMode(db);
  if (reads.pin) return loadCurrentRosterUploadsInternal(now, reads);
  return loadCurrentRosterUploadsCached(now, force, reads);
}

export function buildRosterDocIdsForEmployee(
  employeeIdNormalized: string,
  uploads: Record<CurrentRosterType, CurrentRosterUploadMeta | null>,
) {
  return ROSTER_TYPES.flatMap((rosterType) => {
    const meta = uploads[rosterType];
    if (!meta?.period || !meta?.year) return [];
    return `${rosterType}_${employeeIdNormalized}_${meta.year}_p${meta.period}`;
  });
}

export function buildRosterUploadScope(
  uploads: Record<CurrentRosterType, CurrentRosterUploadMeta | null>,
) {
  return buildRosterCacheScope(ROSTER_TYPES, uploads);
}

export function getCurrentRosterUploadKeys(
  uploads: Record<CurrentRosterType, CurrentRosterUploadMeta | null>,
) {
  return Array.from(new Set(
    ROSTER_TYPES
      .map((rosterType) => uploads[rosterType]?.uploadKey || uploads[rosterType]?.docId || '')
      .filter(Boolean),
  ));
}
