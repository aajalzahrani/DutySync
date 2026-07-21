export const HOME_ROSTER_UPLOAD_TYPES = ['cc', 'gc', 'ambulatory', 'admin'] as const;

export type HomeRosterUploadType = typeof HOME_ROSTER_UPLOAD_TYPES[number];

export type HomeRosterShift = {
  uploadKey?: string | null;
} | null | undefined;

export type HomeTopLevelRosterUpload = {
  id?: string;
  latestUploadKey?: string;
  uploadKey?: string;
  uploadedAtMs?: number;
  updatedAtMs?: number;
} | null;

function normalizeTrustedRosterUploadKey(value: unknown) {
  const key = String(value || '').trim();
  return /^(admin|cc|gc|ambulatory)_\d{4}_p\d+$/i.test(key) ? key : '';
}

export function selectTrustedHomeRosterUploadId(todayShift: HomeRosterShift, nextShift: HomeRosterShift) {
  return normalizeTrustedRosterUploadKey(todayShift?.uploadKey)
    || normalizeTrustedRosterUploadKey(nextShift?.uploadKey);
}

export function selectLatestTopLevelRosterUploadId(rows: HomeTopLevelRosterUpload[]) {
  const latest = rows
    .filter((row): row is NonNullable<HomeTopLevelRosterUpload> => !!row)
    .map((row) => ({
      key: normalizeTrustedRosterUploadKey(row.latestUploadKey)
        || normalizeTrustedRosterUploadKey(row.uploadKey),
      uploadedAtMs: row.uploadedAtMs,
      updatedAtMs: row.updatedAtMs,
    }))
    .filter((row) => !!row.key)
    .sort((a, b) => {
      const aTime = Math.max(Number(a.uploadedAtMs || 0), Number(a.updatedAtMs || 0));
      const bTime = Math.max(Number(b.uploadedAtMs || 0), Number(b.updatedAtMs || 0));
      return bTime - aTime;
    })[0];
  return latest?.key || '';
}

export function createBoundedHomeRosterUploadLookup({
  readTopLevel,
  ttlMs = 60 * 1000,
  now = () => Date.now(),
}: {
  readTopLevel: (rosterType: HomeRosterUploadType) => Promise<HomeTopLevelRosterUpload>;
  ttlMs?: number;
  now?: () => number;
}) {
  let cachedAt = 0;
  let cachedValue = '';
  let inFlight: Promise<string> | null = null;

  return async function loadBoundedHomeRosterUploadId() {
    const currentTime = now();
    if (cachedAt > 0 && currentTime - cachedAt < ttlMs) return cachedValue;
    if (inFlight) return inFlight;

    inFlight = Promise.all(HOME_ROSTER_UPLOAD_TYPES.map((rosterType) => readTopLevel(rosterType)))
      .then((rows) => {
        cachedValue = selectLatestTopLevelRosterUploadId(rows);
        cachedAt = now();
        inFlight = null;
        return cachedValue;
      })
      .catch((error) => {
        inFlight = null;
        throw error;
      });
    return inFlight;
  };
}
