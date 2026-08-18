import { doc, getDoc } from 'firebase/firestore';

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

let cachedAt = 0;
let cachedValue: Record<CurrentRosterType, CurrentRosterUploadMeta | null> | null = null;
let cachedPromise: Promise<Record<CurrentRosterType, CurrentRosterUploadMeta | null>> | null = null;

function toIsoDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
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

async function loadCurrentRosterUploadsInternal(now: Date) {
  const todayIso = toIsoDate(now);
  const currentPeriod = getPeriodForDate(todayIso);
  const nextPeriod = getPeriodForDate(new Date(currentPeriod.endDate.getTime() + 24 * 60 * 60 * 1000));
  const previousPeriod = getPeriodForDate(new Date(currentPeriod.startDate.getTime() - 24 * 60 * 60 * 1000));

  const topLevelRefs = ROSTER_TYPES.map((rosterType) => doc(db, 'rosterUploads', rosterType));
  const periodKeys = [currentPeriod, nextPeriod, previousPeriod];
  const historicalRefs = ROSTER_TYPES.flatMap((rosterType) =>
    periodKeys.map((periodInfo) => doc(db, 'rosterUploads', `${rosterType}_${periodInfo.year}_p${periodInfo.period}`)),
  );
  const topLevelPromise = Promise.all(topLevelRefs.map((ref) => getDoc(ref)));
  const historicalPromise = Promise.all(historicalRefs.map((ref) => getDoc(ref)));
  const topLevelAndLatestPromise = topLevelPromise.then(async (topLevelSnaps) => {
    const latestRefs = topLevelSnaps
      .map((snap, index) => {
        if (!snap.exists()) return null;
        const rosterType = ROSTER_TYPES[index];
        const uploadKey = String(snap.data()?.latestUploadKey || snap.data()?.uploadKey || '').trim();
        const parsed = parseUploadKey(uploadKey);
        if (!uploadKey || !parsed || parsed.rosterType !== rosterType) return null;
        return doc(db, 'rosterUploads', uploadKey);
      })
      .filter(Boolean) as Array<ReturnType<typeof doc>>;
    const latestSnaps = latestRefs.length ? await Promise.all(latestRefs.map((ref) => getDoc(ref))) : [];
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

export async function loadCurrentRosterUploads(now = new Date(), force = false) {
  const currentTime = Date.now();
  if (!force && cachedValue && currentTime - cachedAt < CACHE_TTL_MS) return cachedValue;
  if (!force && cachedPromise) return cachedPromise;

  cachedPromise = loadCurrentRosterUploadsInternal(now)
    .then((value) => {
      cachedValue = value;
      cachedAt = Date.now();
      cachedPromise = null;
      return value;
    })
    .catch((error) => {
      cachedPromise = null;
      throw error;
    });

  return cachedPromise;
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
