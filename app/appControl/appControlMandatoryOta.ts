import { extractTargetUpdateId, type UpdateCheckResultLike, type UpdateFetchResultLike, type UpdateManagerStorage } from '../updates/updateManagerCore';

export const APP_CONTROL_OTA_STORAGE_KEY = 'dutysync:app-control-ota:v1';

export type MandatoryOtaResult = Readonly<{
  category: 'already_current' | 'unavailable' | 'wrong_update' | 'reload_requested' | 'reload_failed' | 'loop_guarded';
  targetUpdateId?: string;
}>;

export type MandatoryOtaDependencies = Readonly<{
  policyRevision: number;
  requiredUpdateId: string;
  currentUpdateId: string;
  updatesEnabled: boolean;
  emergencyLaunch: boolean;
  storage: UpdateManagerStorage;
  checkForUpdate: () => Promise<UpdateCheckResultLike>;
  fetchUpdate: () => Promise<UpdateFetchResultLike>;
  reload: () => Promise<void>;
}>;

type PersistedAttempt = {
  version: 1;
  policyRevision: number;
  requiredUpdateId: string;
  runningUpdateId: string;
};

function updateId(value: unknown) {
  return String(value ?? '').trim().toLowerCase();
}
function parseAttempt(raw: string | null): PersistedAttempt | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    const policyRevision = Number(value.policyRevision);
    const requiredUpdateId = updateId(value.requiredUpdateId);
    if (value.version !== 1 || !Number.isSafeInteger(policyRevision) || policyRevision < 1 || !requiredUpdateId) return null;
    return { version: 1, policyRevision, requiredUpdateId, runningUpdateId: updateId(value.runningUpdateId) };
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
  const requiredUpdateId = updateId(dependencies.requiredUpdateId);
  const currentUpdateId = updateId(dependencies.currentUpdateId);
  if (requiredUpdateId && currentUpdateId === requiredUpdateId) return { category: 'already_current', targetUpdateId: requiredUpdateId };
  if (!requiredUpdateId || !dependencies.updatesEnabled || dependencies.emergencyLaunch) return { category: 'unavailable' };

  const previous = await readAttempt(dependencies.storage);
  if (
    previous?.policyRevision === dependencies.policyRevision
    && previous.requiredUpdateId === requiredUpdateId
    && previous.runningUpdateId === currentUpdateId
  ) {
    return { category: 'loop_guarded', targetUpdateId: requiredUpdateId };
  }

  let checked: UpdateCheckResultLike;
  try {
    checked = await dependencies.checkForUpdate();
  } catch {
    return { category: 'unavailable', targetUpdateId: requiredUpdateId };
  }
  if (!checked.isAvailable) return { category: 'unavailable', targetUpdateId: requiredUpdateId };
  const checkedId = extractTargetUpdateId(checked);
  if (checkedId && checkedId !== requiredUpdateId) return { category: 'wrong_update', targetUpdateId: checkedId };

  let fetched: UpdateFetchResultLike;
  try {
    fetched = await dependencies.fetchUpdate();
  } catch {
    return { category: 'unavailable', targetUpdateId: requiredUpdateId };
  }
  const fetchedId = extractTargetUpdateId(fetched) || checkedId;
  if (!fetched.isNew || fetchedId !== requiredUpdateId) return { category: 'wrong_update', targetUpdateId: fetchedId };

  const markerSaved = await writeAttempt(dependencies.storage, {
    version: 1,
    policyRevision: dependencies.policyRevision,
    requiredUpdateId,
    runningUpdateId: currentUpdateId,
  });
  if (!markerSaved) return { category: 'unavailable', targetUpdateId: requiredUpdateId };

  try {
    await dependencies.reload();
    return { category: 'reload_requested', targetUpdateId: requiredUpdateId };
  } catch {
    return { category: 'reload_failed', targetUpdateId: requiredUpdateId };
  }
}

export function createMandatoryAppControlOtaSingleFlight() {
  let activeKey = '';
  let active: Promise<MandatoryOtaResult> | null = null;

  return {
    run(dependencies: MandatoryOtaDependencies) {
      const key = `${dependencies.policyRevision}:${updateId(dependencies.requiredUpdateId)}:${updateId(dependencies.currentUpdateId)}`;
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
