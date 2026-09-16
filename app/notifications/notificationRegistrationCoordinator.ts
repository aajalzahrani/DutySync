export const NOTIFICATION_REGISTRATION_SUCCESS_COOLDOWN_MS = 6 * 60 * 60 * 1000;
export const NOTIFICATION_PERMISSION_RECHECK_MS = 5 * 60 * 1000;
export const NOTIFICATION_REGISTRATION_RETRY_BACKOFF_MS = [
  60 * 1000,
  5 * 60 * 1000,
  15 * 60 * 1000,
  60 * 60 * 1000,
  6 * 60 * 60 * 1000,
] as const;

export type NotificationPermissionStatus = 'granted' | 'denied' | 'undetermined';

export type NotificationDeviceState = {
  deviceId: string;
  enabled: boolean;
  permissionStatus: NotificationPermissionStatus;
  registrationStatus: 'active' | 'disabled' | 'error' | 'unavailable';
  expoPushTokenAvailable: boolean;
  lastError?: string;
};

export type NotificationRegistrationSource = 'startup' | 'foreground' | 'token' | 'permission' | 'preference';
export type NotificationRegistrationFailureCategory =
  | 'unauthenticated'
  | 'permission-denied'
  | 'invalid-argument'
  | 'failed-precondition'
  | 'auth-refresh-retryable'
  | 'retryable';

export type NotificationRegistrationContext = {
  accountId: string;
  deviceId: string;
  employeeId: string;
};

export type NotificationRegistrationRequest = NotificationRegistrationContext & {
  source: NotificationRegistrationSource;
  desiredEnabled: boolean;
  requestPermission?: boolean;
  force?: boolean;
  suppliedExpoPushToken?: string;
  tokenChangeKey?: string;
  deferUndetermined?: boolean;
  platform: 'ios' | 'android';
  appVersion: string;
  buildNumber: string;
  runtimeVersion: string;
  updateId: string;
};

export type NotificationRegistrationPayload = {
  deviceId: string;
  expoPushToken: string | null;
  platform: 'ios' | 'android';
  permissionStatus: NotificationPermissionStatus;
  enabled: boolean;
  appVersion: string;
  buildNumber: string;
  runtimeVersion: string;
  updateId: string;
};

type PersistedSuccess = {
  signature: string;
  expoPushToken: string;
  tokenChangeKey: string;
  desiredEnabled: boolean;
  permissionStatus: NotificationPermissionStatus;
  permissionCheckedAt: number;
  state: NotificationDeviceState;
  syncedAt: number;
};

type PersistedFailure = {
  preparationKey: string;
  signature: string;
  count: number;
  lastAttemptAt: number;
  nextEligibleRetryAt: number | null;
  category: NotificationRegistrationFailureCategory;
  state: NotificationDeviceState;
};

export type PersistedNotificationRegistration = {
  version: 2;
  accountId: string;
  deviceId: string;
  success?: PersistedSuccess;
  failure?: PersistedFailure;
};

type RegistrationResponse = {
  enabled?: boolean;
  registrationStatus?: NotificationDeviceState['registrationStatus'];
};

export type NotificationRegistrationCoordinatorDependencies = {
  now: () => number;
  load: (context: NotificationRegistrationContext) => Promise<PersistedNotificationRegistration | null>;
  save: (context: NotificationRegistrationContext, value: PersistedNotificationRegistration) => Promise<void>;
  getCurrentAccountId: () => string;
  getPermission: () => Promise<NotificationPermissionStatus>;
  requestPermission: () => Promise<NotificationPermissionStatus>;
  getExpoPushToken: () => Promise<string>;
  refreshIdToken: () => Promise<void>;
  invoke: (payload: NotificationRegistrationPayload) => Promise<RegistrationResponse>;
};

type InternalRequest = NotificationRegistrationRequest & { generation: number; globalGeneration: number };

type InFlightEntry = {
  current: InternalRequest;
  pending: InternalRequest | null;
  promise: Promise<NotificationDeviceState>;
};

function normalizeToken(value: unknown) {
  return String(value || '').trim();
}

function requestReleaseIdentity(request: NotificationRegistrationRequest) {
  return JSON.stringify({
    appVersion: normalizeToken(request.appVersion),
    buildNumber: normalizeToken(request.buildNumber),
    runtimeVersion: normalizeToken(request.runtimeVersion),
    updateId: normalizeToken(request.updateId).toLowerCase(),
  });
}

function successMatchesReleaseIdentity(success: PersistedSuccess | undefined, request: NotificationRegistrationRequest) {
  if (!success) return false;
  try {
    const signature = JSON.parse(String(success.signature || '{}')) as Record<string, unknown>;
    return normalizeToken(signature.appVersion) === normalizeToken(request.appVersion)
      && normalizeToken(signature.buildNumber) === normalizeToken(request.buildNumber)
      && normalizeToken(signature.runtimeVersion) === normalizeToken(request.runtimeVersion)
      && normalizeToken(signature.updateId).toLowerCase() === normalizeToken(request.updateId).toLowerCase();
  } catch {
    return false;
  }
}

function contextKey(context: NotificationRegistrationContext) {
  return `${context.accountId}\u0000${context.deviceId}`;
}

function requestPreparationKey(request: NotificationRegistrationRequest) {
  const tokenInput = request.suppliedExpoPushToken !== undefined
    ? `expo:${normalizeToken(request.suppliedExpoPushToken)}`
    : request.tokenChangeKey
      ? `change:${request.tokenChangeKey}`
      : 'ordinary';
  return JSON.stringify({
    tokenInput,
    desiredEnabled: request.desiredEnabled,
    releaseIdentity: requestReleaseIdentity(request),
  });
}

function requestIdentity(request: NotificationRegistrationRequest) {
  return JSON.stringify({
    preparationKey: requestPreparationKey(request),
    requestPermission: request.requestPermission === true,
    force: request.force === true,
    source: request.source,
    deferUndetermined: request.deferUndetermined === true,
  });
}

function payloadSignature(request: NotificationRegistrationRequest, payload: NotificationRegistrationPayload) {
  return JSON.stringify({ ...payload, employeeId: request.employeeId });
}

function stateForUnavailable(deviceId: string, permissionStatus: NotificationPermissionStatus): NotificationDeviceState {
  return {
    deviceId,
    enabled: false,
    permissionStatus,
    registrationStatus: 'unavailable',
    expoPushTokenAvailable: false,
  };
}

function normalizeErrorCode(error: any) {
  return String(error?.code || '').trim().toLowerCase().replace(/^functions\//, '');
}

export function classifyNotificationRegistrationError(error: any): NotificationRegistrationFailureCategory {
  if (error?.notificationRegistrationCategory === 'auth-refresh-retryable') return 'auth-refresh-retryable';
  const code = normalizeErrorCode(error);
  if (code === 'unauthenticated') return 'unauthenticated';
  if (code === 'permission-denied') return 'permission-denied';
  if (code === 'invalid-argument') return 'invalid-argument';
  if (code === 'failed-precondition') return 'failed-precondition';
  return 'retryable';
}

function isTerminalFailure(category: NotificationRegistrationFailureCategory) {
  return category !== 'retryable' && category !== 'auth-refresh-retryable';
}

function normalizePersisted(
  value: PersistedNotificationRegistration | null,
  context: NotificationRegistrationContext,
): PersistedNotificationRegistration {
  if (!value || value.version !== 2 || value.accountId !== context.accountId || value.deviceId !== context.deviceId) {
    return { version: 2, accountId: context.accountId, deviceId: context.deviceId };
  }
  const success = value.success;
  const failure = value.failure;
  return {
    version: 2,
    accountId: context.accountId,
    deviceId: context.deviceId,
    ...(success && typeof success.signature === 'string' && Number.isFinite(success.syncedAt) ? { success } : {}),
    ...(failure && typeof failure.preparationKey === 'string' && Number.isFinite(failure.count) ? { failure } : {}),
  };
}

function mayReturnSuccessBeforePermission(
  request: NotificationRegistrationRequest,
  success: PersistedSuccess | undefined,
  now: number,
) {
  if (!success || request.force || success.desiredEnabled !== request.desiredEnabled) return false;
  if (now - success.syncedAt >= NOTIFICATION_REGISTRATION_SUCCESS_COOLDOWN_MS) return false;
  if (!request.desiredEnabled && success.state.enabled === false) return true;
  if (!successMatchesReleaseIdentity(success, request)) return false;

  if (request.suppliedExpoPushToken !== undefined) {
    return success.expoPushToken === normalizeToken(request.suppliedExpoPushToken);
  }
  if (request.tokenChangeKey) return success.tokenChangeKey === request.tokenChangeKey;
  return now - success.permissionCheckedAt < NOTIFICATION_PERMISSION_RECHECK_MS;
}

function failureSuppressesRequest(
  request: NotificationRegistrationRequest,
  failure: PersistedFailure | undefined,
  now: number,
) {
  if (!failure || request.force || request.source === 'permission' || request.source === 'preference') return false;
  if (failure.preparationKey !== requestPreparationKey(request)) return false;
  return isTerminalFailure(failure.category) || Number(failure.nextEligibleRetryAt || 0) > now;
}

function makeFailureState(
  request: NotificationRegistrationRequest,
  permissionStatus: NotificationPermissionStatus,
  expoPushToken: string,
  category: NotificationRegistrationFailureCategory,
): NotificationDeviceState {
  return {
    deviceId: request.deviceId,
    enabled: false,
    permissionStatus,
    registrationStatus: 'error',
    expoPushTokenAvailable: !!expoPushToken,
    lastError: category,
  };
}

function isTokenRequest(request: NotificationRegistrationRequest) {
  return request.suppliedExpoPushToken !== undefined || !!request.tokenChangeKey || request.source === 'token';
}

export function createNotificationRegistrationCoordinator(
  dependencies: NotificationRegistrationCoordinatorDependencies,
) {
  const inFlight = new Map<string, InFlightEntry>();
  const accountGenerations = new Map<string, number>();
  let globalGeneration = 0;

  const generationFor = (accountId: string) => accountGenerations.get(accountId) || 0;

  function sessionIsCurrent(request: InternalRequest) {
    return request.globalGeneration === globalGeneration
      && request.generation === generationFor(request.accountId)
      && dependencies.getCurrentAccountId() === request.accountId;
  }

  async function saveIfCurrent(
    request: InternalRequest,
    value: PersistedNotificationRegistration,
  ) {
    if (!sessionIsCurrent(request)) return false;
    await dependencies.save(request, value);
    return sessionIsCurrent(request);
  }

  async function executeOne(request: InternalRequest): Promise<NotificationDeviceState> {
    if (!sessionIsCurrent(request)) return stateForUnavailable(request.deviceId, 'denied');
    const now = dependencies.now();
    let persisted = normalizePersisted(await dependencies.load(request), request);
    if (!sessionIsCurrent(request)) return stateForUnavailable(request.deviceId, 'denied');

    if (mayReturnSuccessBeforePermission(request, persisted.success, now)) return persisted.success!.state;
    if (failureSuppressesRequest(request, persisted.failure, now)) return persisted.failure!.state;

    const persistFailure = async (
      signature: string,
      permissionStatus: NotificationPermissionStatus,
      expoPushToken: string,
      error: any,
    ) => {
      const category = classifyNotificationRegistrationError(error);
      const previousFailure = persisted.failure;
      const count = previousFailure?.signature === signature ? Math.max(1, Number(previousFailure.count || 0) + 1) : 1;
      const backoffIndex = Math.min(count - 1, NOTIFICATION_REGISTRATION_RETRY_BACKOFF_MS.length - 1);
      const state = makeFailureState(request, permissionStatus, expoPushToken, category);
      const failure: PersistedFailure = {
        preparationKey: requestPreparationKey(request),
        signature,
        count,
        lastAttemptAt: now,
        nextEligibleRetryAt: isTerminalFailure(category) ? null : now + NOTIFICATION_REGISTRATION_RETRY_BACKOFF_MS[backoffIndex],
        category,
        state,
      };
      await saveIfCurrent(request, { ...persisted, failure });
      return state;
    };

    let permissionStatus: NotificationPermissionStatus;
    try {
      permissionStatus = await dependencies.getPermission();
      if (permissionStatus !== 'granted' && request.requestPermission) {
        permissionStatus = await dependencies.requestPermission();
      }
    } catch (error: any) {
      return persistFailure(`permission:${requestPreparationKey(request)}`, 'undetermined', '', error);
    }
    if (!sessionIsCurrent(request)) return stateForUnavailable(request.deviceId, permissionStatus);

    if (request.deferUndetermined && permissionStatus === 'undetermined') {
      return stateForUnavailable(request.deviceId, permissionStatus);
    }

    const success = persisted.success;
    if (
      success
      && !request.force
      && success.desiredEnabled === request.desiredEnabled
      && successMatchesReleaseIdentity(success, request)
      && !request.suppliedExpoPushToken
      && !request.tokenChangeKey
      && permissionStatus === success.permissionStatus
      && now - success.syncedAt < NOTIFICATION_REGISTRATION_SUCCESS_COOLDOWN_MS
    ) {
      const refreshed = { ...persisted, success: { ...success, permissionCheckedAt: now } };
      await saveIfCurrent(request, refreshed);
      return success.state;
    }

    let expoPushToken = '';
    try {
      if (permissionStatus === 'granted') {
        expoPushToken = request.suppliedExpoPushToken !== undefined
          ? normalizeToken(request.suppliedExpoPushToken)
          : normalizeToken(await dependencies.getExpoPushToken());
      }
    } catch (error: any) {
      return persistFailure(`token:${requestPreparationKey(request)}`, permissionStatus, '', error);
    }
    const enabled = request.desiredEnabled && permissionStatus === 'granted' && !!expoPushToken;
    const payload: NotificationRegistrationPayload = {
      deviceId: request.deviceId,
      expoPushToken: expoPushToken || null,
      platform: request.platform,
      permissionStatus,
      enabled,
      appVersion: request.appVersion,
      buildNumber: request.buildNumber,
      runtimeVersion: request.runtimeVersion,
      updateId: request.updateId,
    };
    const signature = payloadSignature(request, payload);
    if (
      !request.force
      && persisted.success?.signature === signature
      && now - persisted.success.syncedAt < NOTIFICATION_REGISTRATION_SUCCESS_COOLDOWN_MS
    ) {
      const refreshed = { ...persisted, success: { ...persisted.success, permissionCheckedAt: now, tokenChangeKey: request.tokenChangeKey || persisted.success.tokenChangeKey } };
      await saveIfCurrent(request, refreshed);
      return persisted.success.state;
    }

    if (
      !request.force
      && request.source !== 'permission'
      && request.source !== 'preference'
      && persisted.failure?.signature === signature
      && (isTerminalFailure(persisted.failure.category) || Number(persisted.failure.nextEligibleRetryAt || 0) > now)
    ) {
      return persisted.failure.state;
    }

    try {
      if (permissionStatus === 'granted' && !expoPushToken) {
        const tokenError: any = new Error('notification_token_unavailable');
        tokenError.code = 'functions/unavailable';
        throw tokenError;
      }
      let response: RegistrationResponse;
      try {
        response = await dependencies.invoke(payload);
      } catch (initialError: any) {
        if (classifyNotificationRegistrationError(initialError) !== 'unauthenticated') throw initialError;
        if (!sessionIsCurrent(request)) throw initialError;
        try {
          await dependencies.refreshIdToken();
        } catch (refreshError: any) {
          const retryableError: any = refreshError instanceof Error ? refreshError : new Error('notification_auth_refresh_failed');
          retryableError.notificationRegistrationCategory = 'auth-refresh-retryable';
          throw retryableError;
        }
        if (!sessionIsCurrent(request)) {
          const staleError: any = new Error('notification_session_changed_during_auth_refresh');
          staleError.notificationRegistrationCategory = 'auth-refresh-retryable';
          throw staleError;
        }
        try {
          response = await dependencies.invoke(payload);
        } catch (retryError: any) {
          if (classifyNotificationRegistrationError(retryError) !== 'unauthenticated') throw retryError;
          const retryableError: any = retryError instanceof Error ? retryError : new Error('notification_auth_refresh_rejected');
          retryableError.notificationRegistrationCategory = 'auth-refresh-retryable';
          throw retryableError;
        }
      }
      const state: NotificationDeviceState = {
        deviceId: request.deviceId,
        enabled: response?.enabled === true,
        permissionStatus,
        registrationStatus: response?.registrationStatus || (enabled ? 'active' : 'disabled'),
        expoPushTokenAvailable: !!expoPushToken,
      };
      persisted = {
        version: 2,
        accountId: request.accountId,
        deviceId: request.deviceId,
        success: {
          signature,
          expoPushToken,
          tokenChangeKey: request.tokenChangeKey || persisted.success?.tokenChangeKey || '',
          desiredEnabled: request.desiredEnabled,
          permissionStatus,
          permissionCheckedAt: now,
          state,
          syncedAt: now,
        },
      };
      await saveIfCurrent(request, persisted);
      return state;
    } catch (error: any) {
      return persistFailure(signature, permissionStatus, expoPushToken, error);
    }
  }

  async function drain(entry: InFlightEntry) {
    let result = stateForUnavailable(entry.current.deviceId, 'denied');
    while (entry.current) {
      result = await executeOne(entry.current);
      const pending = entry.pending;
      entry.pending = null;
      if (!pending) break;
      entry.current = pending;
    }
    return result;
  }

  function queueLatest(entry: InFlightEntry, request: InternalRequest) {
    const incomingIdentity = requestIdentity(request);
    if (isTokenRequest(request)) {
      if (entry.pending && requestIdentity(entry.pending) === incomingIdentity) return;
      if (requestIdentity(entry.current) === incomingIdentity) {
        entry.pending = null;
        return;
      }
      entry.pending = request;
      return;
    }
    if (request.source === 'permission' || request.source === 'preference' || request.force) {
      if (!entry.pending || requestIdentity(entry.pending) !== incomingIdentity) entry.pending = request;
    }
  }

  async function request(rawRequest: NotificationRegistrationRequest): Promise<NotificationDeviceState> {
    const accountId = normalizeToken(rawRequest.accountId);
    const normalized: InternalRequest = {
      ...rawRequest,
      accountId,
      deviceId: normalizeToken(rawRequest.deviceId),
      employeeId: normalizeToken(rawRequest.employeeId),
      appVersion: normalizeToken(rawRequest.appVersion),
      buildNumber: normalizeToken(rawRequest.buildNumber),
      runtimeVersion: normalizeToken(rawRequest.runtimeVersion),
      updateId: normalizeToken(rawRequest.updateId),
      suppliedExpoPushToken: rawRequest.suppliedExpoPushToken === undefined ? undefined : normalizeToken(rawRequest.suppliedExpoPushToken),
      tokenChangeKey: normalizeToken(rawRequest.tokenChangeKey),
      generation: generationFor(accountId),
      globalGeneration,
    };
    const key = contextKey(normalized);
    const existing = inFlight.get(key);
    if (
      existing
      && existing.current.generation === normalized.generation
      && existing.current.globalGeneration === normalized.globalGeneration
    ) {
      queueLatest(existing, normalized);
      return existing.promise;
    }

    const entry = { current: normalized, pending: null, promise: Promise.resolve(stateForUnavailable(normalized.deviceId, 'denied')) } as InFlightEntry;
    entry.promise = drain(entry).finally(() => {
      if (inFlight.get(key) === entry) inFlight.delete(key);
    });
    inFlight.set(key, entry);
    return entry.promise;
  }

  async function rememberDisabled(
    context: NotificationRegistrationContext,
    state: NotificationDeviceState,
    permissionStatus: NotificationPermissionStatus,
  ) {
    const now = dependencies.now();
    const persisted = normalizePersisted(await dependencies.load(context), context);
    if (dependencies.getCurrentAccountId() !== context.accountId) return;
    await dependencies.save(context, {
      version: 2,
      accountId: context.accountId,
      deviceId: context.deviceId,
      success: {
        signature: `disabled:${context.employeeId}`,
        expoPushToken: persisted.success?.expoPushToken || '',
        tokenChangeKey: persisted.success?.tokenChangeKey || '',
        desiredEnabled: false,
        permissionStatus,
        permissionCheckedAt: now,
        state,
        syncedAt: now,
      },
    });
  }

  function invalidateAccount(accountId: string) {
    const clean = normalizeToken(accountId);
    accountGenerations.set(clean, generationFor(clean) + 1);
  }

  function invalidateAll() {
    globalGeneration += 1;
  }

  async function waitForIdle(context: NotificationRegistrationContext) {
    await inFlight.get(contextKey(context))?.promise.catch(() => null);
  }

  return { request, rememberDisabled, invalidateAccount, invalidateAll, waitForIdle };
}

export function fingerprintNotificationTokenChange(value: unknown) {
  let serialized = '';
  try {
    serialized = typeof value === 'string' ? value : JSON.stringify(value);
  } catch {
    serialized = String(value || '');
  }
  return `native-token-v1:${serialized}`;
}
