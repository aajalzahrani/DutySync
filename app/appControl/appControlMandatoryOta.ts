import { extractTargetUpdateId, type UpdateCheckResultLike, type UpdateFetchResultLike, type UpdateManagerStorage } from '../updates/updateManagerCore';

export const APP_CONTROL_OTA_STORAGE_KEY = 'dutysync:app-control-ota:v2';

export type MandatoryOtaResult = Readonly<{
  category: 'already_current' | 'unavailable' | 'ineligible_update' | 'reload_requested' | 'reload_failed' | 'loop_guarded';
  targetUpdateId?: string;
}>;

export type MandatoryOtaDependencies = Readonly<{
  policyRevision: number;
  minimumOtaCreatedAt: number | null;
  blockedUpdateIds: readonly string[];
  currentUpdateId: string;
  currentUpdateCreatedAt: number | null;
  updatesEnabled: boolean;
  emergencyLaunch: boolean;
  storage: UpdateManagerStorage;
  checkForUpdate: () => Promise<UpdateCheckResultLike>;
  fetchUpdate: () => Promise<UpdateFetchResultLike>;
  reload: () => Promise<void>;
}>;

type PersistedAttempt = {
  version: 2;
  policyRevision: number;
  requirementKey: string;
  runningUpdateId: string;
};

function updateId(value: unknown) {
  return String(value ?? '').trim().toLowerCase();
}

function timestampMillis(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) {
    const millis = value.getTime();
    return Number.isFinite(millis) ? millis : null;
  }
  if (typeof (value as any)?.toMillis === 'function') {
    const millis = Number((value as any).toMillis());
    return Number.isFinite(millis) ? millis : null;
  }
  const parsed = typeof value === 'number' ? value : Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizedBlockedIds(values: readonly string[]) {
  return Array.from(new Set((values || []).map((value) => updateId(value)).filter(Boolean))).sort();
}

function requirementKey(minimumOtaCreatedAt: number | null, blockedUpdateIds: readonly string[]) {
  const minimum = Number(minimumOtaCreatedAt || 0);
  return `${Number.isFinite(minimum) && minimum > 0 ? Math.floor(minimum) : 0}:${normalizedBlockedIds(blockedUpdateIds).join(',')}`;
}

function extractCreatedAt(value: unknown): number | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const manifest = record.manifest;
  if (manifest && typeof manifest === 'object') {
    const manifestRecord = manifest as Record<string, unknown>;
    const createdAt = timestampMillis(manifestRecord.createdAt);
    if (createdAt) return createdAt;
  }
  return timestampMillis(record.createdAt);
}

function qualifies(
  candidateId: string,
  candidateCreatedAt: number | null,
  minimumOtaCreatedAt: number | null,
  blockedUpdateIds: readonly string[],
) {
  const normalizedId = updateId(candidateId);
  const blocked = new Set(normalizedBlockedIds(blockedUpdateIds));
  if (normalizedId && blocked.has(normalizedId)) return false;

  const minimum = Number(minimumOtaCreatedAt || 0);
  if (Number.isFinite(minimum) && minimum > 0) {
    const createdAt = Number(candidateCreatedAt || 0);
    if (!Number.isFinite(createdAt) || createdAt <= 0 || createdAt < minimum) return false;
  }

  return true;
}

function parseAttempt(raw: string | null): PersistedAttempt | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    const policyRevision = Number(value.policyRevision);
    const key = String(value.requirementKey || '').trim();
    if (value.version !== 2 || !Number.isSafeInteger(policyRevision) || policyRevision < 1 || !key) return null;
    return {
      version: 2,
      policyRevision,
      requirementKey: key,
      runningUpdateId: updateId(value.runningUpdateId),
    };
  } catch {
    return null;
  }
}

async function readAttempt(storage: UpdateManagerStorage) {
  try {
    return parseAttempt(await storage.getItem(APP_CONTROL_OTA_STORAGE_KEY));
  } catch {
    return null;
  }
}

async function writeAttempt(storage: UpdateManagerStorage, attempt: PersistedAttempt) {
  try {
    await storage.setItem(APP_CONTROL_OTA_STORAGE_KEY, JSON.stringify(attempt));
    return true;
  } catch {
    return false;
  }
}

export async function runMandatoryAppControlOta(dependencies: MandatoryOtaDependencies): Promise<MandatoryOtaResult> {
  const currentUpdateId = updateId(dependencies.currentUpdateId);
  const key = requirementKey(dependencies.minimumOtaCreatedAt, dependencies.blockedUpdateIds);

  if (
    qualifies(
      currentUpdateId,
      dependencies.currentUpdateCreatedAt,
      dependencies.minimumOtaCreatedAt,
      dependencies.blockedUpdateIds,
    )
  ) {
    return { category: 'already_current', targetUpdateId: currentUpdateId || undefined };
  }

  if (!dependencies.updatesEnabled || dependencies.emergencyLaunch) return { category: 'unavailable' };

  const previous = await readAttempt(dependencies.storage);
  if (
    previous?.policyRevision === dependencies.policyRevision
    && previous.requirementKey === key
    && previous.runningUpdateId === currentUpdateId
  ) {
    return { category: 'loop_guarded' };
  }

  let checked: UpdateCheckResultLike;
  try {
    checked = await dependencies.checkForUpdate();
  } catch {
    return { category: 'unavailable' };
  }
  if (!checked.isAvailable) return { category: 'unavailable' };

  const checkedId = extractTargetUpdateId(checked) || '';
  const checkedCreatedAt = extractCreatedAt(checked);
  const minimum = Number(dependencies.minimumOtaCreatedAt || 0);
  const blocked = new Set(normalizedBlockedIds(dependencies.blockedUpdateIds));

  // Reject a check result only when it is provably ineligible. Missing
  // metadata is allowed to continue to fetch so the fetched manifest gets a
  // second chance to provide complete information.
  if (checkedId && blocked.has(updateId(checkedId))) {
    return { category: 'ineligible_update', targetUpdateId: checkedId };
  }
  if (minimum > 0 && checkedCreatedAt && checkedCreatedAt < minimum) {
    return { category: 'ineligible_update', targetUpdateId: checkedId || undefined };
  }

  let fetched: UpdateFetchResultLike;
  try {
    fetched = await dependencies.fetchUpdate();
  } catch {
    return { category: 'unavailable', targetUpdateId: checkedId || undefined };
  }

  const fetchedId = extractTargetUpdateId(fetched) || checkedId;
  const fetchedCreatedAt = extractCreatedAt(fetched) || checkedCreatedAt;
  if (
    !fetched.isNew
    || !qualifies(
      fetchedId,
      fetchedCreatedAt,
      dependencies.minimumOtaCreatedAt,
      dependencies.blockedUpdateIds,
    )
  ) {
    return { category: 'ineligible_update', targetUpdateId: fetchedId || undefined };
  }

  const markerSaved = await writeAttempt(dependencies.storage, {
    version: 2,
    policyRevision: dependencies.policyRevision,
    requirementKey: key,
    runningUpdateId: currentUpdateId,
  });
  if (!markerSaved) return { category: 'unavailable', targetUpdateId: fetchedId || undefined };

  try {
    await dependencies.reload();
    return { category: 'reload_requested', targetUpdateId: fetchedId || undefined };
  } catch {
    return { category: 'reload_failed', targetUpdateId: fetchedId || undefined };
  }
}

export function createMandatoryAppControlOtaSingleFlight() {
  let activeKey = '';
  let active: Promise<MandatoryOtaResult> | null = null;

  return {
    run(dependencies: MandatoryOtaDependencies) {
      const key = `${dependencies.policyRevision}:${requirementKey(dependencies.minimumOtaCreatedAt, dependencies.blockedUpdateIds)}:${updateId(dependencies.currentUpdateId)}`;
      if (active && activeKey === key) return active;
      activeKey = key;
      active = runMandatoryAppControlOta(dependencies).finally(() => {
        if (activeKey === key) {
          active = null;
          activeKey = '';
        }
      });
      return active;
    },
    resetForTests() {
      active = null;
      activeKey = '';
    },
  };
}
