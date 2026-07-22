export const OTA_MANAGER_STORAGE_KEY = 'dutysync:ota-manager:v1';
export const DEFAULT_CHECK_TIMEOUT_MS = 5_000;
export const DEFAULT_FETCH_TIMEOUT_MS = 45_000;
export const DEFAULT_RELOAD_GUARD_MS = 30 * 60 * 1_000;

export type UpdateManagerCategory =
  | 'web'
  | 'development'
  | 'disabled'
  | 'emergency-launch'
  | 'no-update'
  | 'check-timeout'
  | 'check-failed'
  | 'fetch-timeout'
  | 'fetch-failed'
  | 'reload-requested'
  | 'loop-guarded';

export type UpdateManagerResult = {
  category: UpdateManagerCategory;
  targetUpdateId?: string;
};

export type UpdateManifestLike = {
  id?: unknown;
  updateId?: unknown;
};

export type UpdateCheckResultLike = {
  isAvailable: boolean;
  manifest?: UpdateManifestLike;
};

export type UpdateFetchResultLike = {
  isNew: boolean;
  manifest?: UpdateManifestLike;
};

export type UpdateManagerStorage = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
};

export type UpdateManagerScheduler = {
  setTimeout: (callback: () => void, delayMs: number) => ReturnType<typeof setTimeout>;
  clearTimeout: (timer: ReturnType<typeof setTimeout>) => void;
};

export type UpdateManagerDependencies = {
  platform: string;
  development: boolean;
  updatesEnabled: boolean;
  emergencyLaunch: boolean;
  currentUpdateId: string | null;
  storage: UpdateManagerStorage;
  checkForUpdate: () => Promise<UpdateCheckResultLike>;
  fetchUpdate: () => Promise<UpdateFetchResultLike>;
  reload: () => Promise<void>;
  onOverlayChange?: (visible: boolean) => void;
  now?: () => number;
  scheduler?: UpdateManagerScheduler;
  checkTimeoutMs?: number;
  fetchTimeoutMs?: number;
  reloadGuardMs?: number;
};

type PersistedUpdateManagerState = {
  version: 1;
  pendingTargetUpdateId?: string;
  attemptedAt?: number;
  runningUpdateId?: string;
  lastSuccessfulManagerBootAt?: number;
  lastFailureCategory?: UpdateManagerCategory;
};

type BoundedResult<T> =
  | { status: 'resolved'; value: T }
  | { status: 'rejected' }
  | { status: 'timeout' };

const defaultScheduler: UpdateManagerScheduler = {
  setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimeout: (timer) => clearTimeout(timer),
};

function normalizedUpdateId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim().toLowerCase();
  return normalized || undefined;
}

export function extractTargetUpdateId(value: unknown): string | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  const manifest = record.manifest;
  if (!manifest || typeof manifest !== 'object') return undefined;
  const manifestRecord = manifest as Record<string, unknown>;
  return normalizedUpdateId(manifestRecord.id) || normalizedUpdateId(manifestRecord.updateId);
}

function isCategory(value: unknown): value is UpdateManagerCategory {
  return [
    'web',
    'development',
    'disabled',
    'emergency-launch',
    'no-update',
    'check-timeout',
    'check-failed',
    'fetch-timeout',
    'fetch-failed',
    'reload-requested',
    'loop-guarded',
  ].includes(String(value));
}

function parsePersistedState(raw: string | null): PersistedUpdateManagerState {
  if (!raw) return { version: 1 };
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    if (!value || typeof value !== 'object' || value.version !== 1) return { version: 1 };
    return {
      version: 1,
      pendingTargetUpdateId: normalizedUpdateId(value.pendingTargetUpdateId),
      attemptedAt: typeof value.attemptedAt === 'number' && Number.isFinite(value.attemptedAt)
        ? value.attemptedAt
        : undefined,
      runningUpdateId: normalizedUpdateId(value.runningUpdateId),
      lastSuccessfulManagerBootAt:
        typeof value.lastSuccessfulManagerBootAt === 'number' && Number.isFinite(value.lastSuccessfulManagerBootAt)
          ? value.lastSuccessfulManagerBootAt
          : undefined,
      lastFailureCategory: isCategory(value.lastFailureCategory) ? value.lastFailureCategory : undefined,
    };
  } catch {
    return { version: 1 };
  }
}

async function readPersistedState(storage: UpdateManagerStorage): Promise<PersistedUpdateManagerState> {
  try {
    return parsePersistedState(await storage.getItem(OTA_MANAGER_STORAGE_KEY));
  } catch {
    return { version: 1 };
  }
}

async function writePersistedState(
  storage: UpdateManagerStorage,
  state: PersistedUpdateManagerState,
): Promise<boolean> {
  try {
    await storage.setItem(OTA_MANAGER_STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

async function runBounded<T>(
  operation: Promise<T>,
  timeoutMs: number,
  scheduler: UpdateManagerScheduler,
): Promise<BoundedResult<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<BoundedResult<T>>((resolve) => {
    timer = scheduler.setTimeout(() => resolve({ status: 'timeout' }), timeoutMs);
  });
  const settled = operation.then<BoundedResult<T>, BoundedResult<T>>(
    (value) => ({ status: 'resolved', value }),
    () => ({ status: 'rejected' }),
  );
  const result = await Promise.race([settled, timeout]);
  if (timer !== undefined) scheduler.clearTimeout(timer);
  return result;
}

function withBootMetadata(
  state: PersistedUpdateManagerState,
  currentUpdateId: string | undefined,
  now: number,
): PersistedUpdateManagerState {
  const activatedPendingTarget = Boolean(
    currentUpdateId && state.pendingTargetUpdateId === currentUpdateId,
  );
  return {
    ...state,
    pendingTargetUpdateId: activatedPendingTarget ? undefined : state.pendingTargetUpdateId,
    attemptedAt: activatedPendingTarget ? undefined : state.attemptedAt,
    runningUpdateId: currentUpdateId,
    lastSuccessfulManagerBootAt: now,
    lastFailureCategory: activatedPendingTarget ? undefined : state.lastFailureCategory,
  };
}

function isRecentPendingTarget(
  state: PersistedUpdateManagerState,
  targetUpdateId: string | undefined,
  now: number,
  guardMs: number,
): boolean {
  return Boolean(
    targetUpdateId &&
      state.pendingTargetUpdateId === targetUpdateId &&
      typeof state.attemptedAt === 'number' &&
      now - state.attemptedAt >= 0 &&
      now - state.attemptedAt < guardMs,
  );
}

async function persistCategory(
  storage: UpdateManagerStorage,
  state: PersistedUpdateManagerState,
  category: UpdateManagerCategory,
): Promise<PersistedUpdateManagerState> {
  const next = { ...state, lastFailureCategory: category };
  await writePersistedState(storage, next);
  return next;
}

export async function runStartupUpdateManager(
  dependencies: UpdateManagerDependencies,
): Promise<UpdateManagerResult> {
  if (dependencies.platform === 'web') return { category: 'web' };
  if (dependencies.development) return { category: 'development' };
  if (!dependencies.updatesEnabled) return { category: 'disabled' };
  if (dependencies.emergencyLaunch) return { category: 'emergency-launch' };

  const now = dependencies.now ?? Date.now;
  const scheduler = dependencies.scheduler ?? defaultScheduler;
  const checkTimeoutMs = dependencies.checkTimeoutMs ?? DEFAULT_CHECK_TIMEOUT_MS;
  const fetchTimeoutMs = dependencies.fetchTimeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;
  const reloadGuardMs = dependencies.reloadGuardMs ?? DEFAULT_RELOAD_GUARD_MS;
  const currentUpdateId = normalizedUpdateId(dependencies.currentUpdateId);
  const bootTime = now();
  let state = withBootMetadata(
    await readPersistedState(dependencies.storage),
    currentUpdateId,
    bootTime,
  );
  await writePersistedState(dependencies.storage, state);

  const checkAttempt = { active: true };
  const check = await runBounded(
    dependencies.checkForUpdate(),
    checkTimeoutMs,
    scheduler,
  );
  if (check.status === 'timeout') {
    checkAttempt.active = false;
    await persistCategory(dependencies.storage, state, 'check-timeout');
    return { category: 'check-timeout' };
  }
  if (check.status === 'rejected') {
    checkAttempt.active = false;
    await persistCategory(dependencies.storage, state, 'check-failed');
    return { category: 'check-failed' };
  }
  if (!checkAttempt.active || !check.value.isAvailable) {
    await persistCategory(dependencies.storage, state, 'no-update');
    return { category: 'no-update' };
  }

  const checkedTargetUpdateId = extractTargetUpdateId(check.value);
  if (isRecentPendingTarget(state, checkedTargetUpdateId, now(), reloadGuardMs)) {
    await persistCategory(dependencies.storage, state, 'loop-guarded');
    return { category: 'loop-guarded', targetUpdateId: checkedTargetUpdateId };
  }

  dependencies.onOverlayChange?.(true);
  let reloadRequested = false;
  try {
    const fetchAttempt = { active: true };
    const fetch = await runBounded(
      dependencies.fetchUpdate(),
      fetchTimeoutMs,
      scheduler,
    );
    if (fetch.status === 'timeout') {
      fetchAttempt.active = false;
      await persistCategory(dependencies.storage, state, 'fetch-timeout');
      return { category: 'fetch-timeout', targetUpdateId: checkedTargetUpdateId };
    }
    if (fetch.status === 'rejected' || !fetch.value.isNew) {
      fetchAttempt.active = false;
      await persistCategory(dependencies.storage, state, 'fetch-failed');
      return { category: 'fetch-failed', targetUpdateId: checkedTargetUpdateId };
    }
    if (!fetchAttempt.active) {
      return { category: 'fetch-timeout', targetUpdateId: checkedTargetUpdateId };
    }

    const targetUpdateId = extractTargetUpdateId(fetch.value) || checkedTargetUpdateId;
    if (!targetUpdateId) {
      await persistCategory(dependencies.storage, state, 'fetch-failed');
      return { category: 'fetch-failed' };
    }
    if (isRecentPendingTarget(state, targetUpdateId, now(), reloadGuardMs)) {
      await persistCategory(dependencies.storage, state, 'loop-guarded');
      return { category: 'loop-guarded', targetUpdateId };
    }

    state = {
      ...state,
      pendingTargetUpdateId: targetUpdateId,
      attemptedAt: now(),
      runningUpdateId: currentUpdateId,
      lastFailureCategory: 'reload-requested',
    };
    const markerPersisted = await writePersistedState(dependencies.storage, state);
    if (!markerPersisted) {
      return { category: 'fetch-failed', targetUpdateId };
    }

    reloadRequested = true;
    const result: UpdateManagerResult = { category: 'reload-requested', targetUpdateId };
    try {
      await dependencies.reload();
      return result;
    } catch {
      reloadRequested = false;
      await persistCategory(dependencies.storage, state, 'fetch-failed');
      return { category: 'fetch-failed', targetUpdateId };
    }
  } finally {
    if (!reloadRequested) dependencies.onOverlayChange?.(false);
  }
}

export type StartupUpdateSingleFlight = {
  run: (dependencies: UpdateManagerDependencies) => Promise<UpdateManagerResult>;
  resetForTests: () => void;
};

export function createStartupUpdateSingleFlight(): StartupUpdateSingleFlight {
  let inFlight: Promise<UpdateManagerResult> | null = null;
  let completed: UpdateManagerResult | null = null;

  return {
    run(dependencies) {
      if (completed) return Promise.resolve(completed);
      if (inFlight) return inFlight;

      inFlight = runStartupUpdateManager(dependencies)
        .then((result) => {
          completed = result;
          return result;
        })
        .finally(() => {
          inFlight = null;
        });
      return inFlight;
    },
    resetForTests() {
      inFlight = null;
      completed = null;
    },
  };
}
