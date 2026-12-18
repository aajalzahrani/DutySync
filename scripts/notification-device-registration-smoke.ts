import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  createNotificationRegistrationCoordinator,
  NOTIFICATION_REGISTRATION_RETRY_BACKOFF_MS,
  NOTIFICATION_REGISTRATION_SUCCESS_COOLDOWN_MS,
  type NotificationPermissionStatus,
  type NotificationRegistrationPayload,
  type NotificationRegistrationRequest,
  type PersistedNotificationRegistration,
} from '../app/notifications/notificationRegistrationCoordinator';

const ROOT = path.resolve(__dirname, '..');

function read(relativePath: string) {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

async function waitFor(check: () => boolean) {
  for (let index = 0; index < 100 && !check(); index += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(check(), true, 'Timed out waiting for coordinator operation.');
}

function storageKey(accountId: string, deviceId: string) {
  return `${accountId}\u0000${deviceId}`;
}

function createHarness(options: {
  now?: number;
  currentAccountId?: string;
  permission?: NotificationPermissionStatus;
  token?: string;
} = {}) {
  let now = options.now ?? 1_000_000;
  let currentAccountId = options.currentAccountId ?? 'account-a';
  let permission = options.permission ?? 'granted';
  let token = options.token ?? 'ExpoPushToken[token-a]';
  let permissionReads = 0;
  let permissionRequests = 0;
  let tokenReads = 0;
  let callableCount = 0;
  let tokenRefreshCount = 0;
  let saves = 0;
  let invokeGate: ReturnType<typeof deferred> | null = null;
  let tokenRefreshGate: ReturnType<typeof deferred> | null = null;
  const invokeResults: Array<{ error?: any; enabled?: boolean }> = [];
  const payloads: NotificationRegistrationPayload[] = [];
  const store = new Map<string, PersistedNotificationRegistration>();

  const coordinator = createNotificationRegistrationCoordinator({
    now: () => now,
    load: async (context) => store.get(storageKey(context.accountId, context.deviceId)) || null,
    save: async (context, value) => {
      saves += 1;
      store.set(storageKey(context.accountId, context.deviceId), JSON.parse(JSON.stringify(value)));
    },
    getCurrentAccountId: () => currentAccountId,
    getPermission: async () => { permissionReads += 1; return permission; },
    requestPermission: async () => { permissionRequests += 1; return permission; },
    getExpoPushToken: async () => { tokenReads += 1; return token; },
    refreshIdToken: async () => {
      tokenRefreshCount += 1;
      const gate = tokenRefreshGate;
      if (gate) await gate.promise;
    },
    invoke: async (payload) => {
      callableCount += 1;
      payloads.push({ ...payload });
      const gate = invokeGate;
      if (gate) await gate.promise;
      const result = invokeResults.shift();
      if (result?.error) throw result.error;
      return { enabled: result?.enabled ?? payload.enabled, registrationStatus: payload.enabled ? 'active' : 'disabled' };
    },
  });

  function request(overrides: Partial<NotificationRegistrationRequest> = {}) {
    return coordinator.request({
      accountId: 'account-a',
      deviceId: 'device-a',
      employeeId: '001306',
      source: 'startup',
      desiredEnabled: true,
      platform: 'ios',
      appVersion: '1.28.83',
      buildNumber: '133',
      runtimeVersion: '1.28.83',
      updateId: 'update-a',
      ...overrides,
    });
  }

  return {
    coordinator,
    request,
    store,
    payloads,
    counts: () => ({ callableCount, tokenRefreshCount, permissionReads, permissionRequests, tokenReads, saves }),
    setNow: (value: number) => { now = value; },
    advance: (value: number) => { now += value; },
    setCurrentAccount: (value: string) => { currentAccountId = value; },
    setPermission: (value: NotificationPermissionStatus) => { permission = value; },
    setToken: (value: string) => { token = value; },
    gateInvoke: () => { invokeGate = deferred(); return invokeGate; },
    clearGate: () => { invokeGate = null; },
    gateTokenRefresh: () => { tokenRefreshGate = deferred(); return tokenRefreshGate; },
    clearTokenRefreshGate: () => { tokenRefreshGate = null; },
    enqueueError: (code: string) => invokeResults.push({ error: { code } }),
    enqueueSuccess: (enabled = true) => invokeResults.push({ enabled }),
  };
}

let passed = 0;
async function test(name: string, run: () => void | Promise<void>) {
  await run();
  passed += 1;
  console.log(`PASS: ${name}`);
}

async function main() {
  await test('100 simultaneous same-context startup requests invoke the callable once', async () => {
    const harness = createHarness();
    const results = await Promise.all(Array.from({ length: 100 }, () => harness.request()));
    assert.equal(harness.counts().callableCount, 1);
    assert(results.every((state) => state.registrationStatus === 'active'));
  });

  await test('startup AppState and same-token callback share one flight', async () => {
    const harness = createHarness();
    const gate = harness.gateInvoke();
    const startup = harness.request({ source: 'startup' });
    await waitFor(() => harness.counts().callableCount === 1);
    const foreground = harness.request({ source: 'foreground' });
    const token = harness.request({ source: 'token', suppliedExpoPushToken: 'ExpoPushToken[token-a]' });
    gate.resolve();
    harness.clearGate();
    await Promise.all([startup, foreground, token]);
    assert.equal(harness.counts().callableCount, 1);
  });

  await test('100 same-token callbacks collapse into one operation', async () => {
    const harness = createHarness();
    await Promise.all(Array.from({ length: 100 }, () => harness.request({ source: 'token', suppliedExpoPushToken: 'ExpoPushToken[token-a]' })));
    assert.equal(harness.counts().callableCount, 1);
  });

  await test('same-release foreground events stay cooled down and a new OTA update ID bypasses cooldown once', async () => {
    const harness = createHarness();
    await harness.request();
    await harness.request({ source: 'foreground' });
    await harness.request({ source: 'foreground' });
    assert.equal(harness.counts().callableCount, 1);

    await harness.request({ source: 'foreground', updateId: 'update-b' });
    await harness.request({ source: 'foreground', updateId: 'update-b' });
    assert.equal(harness.counts().callableCount, 2);
    assert.deepEqual(harness.payloads.map((payload) => payload.updateId), ['update-a', 'update-b']);
  });

  await test('a pre-telemetry persisted success bypasses cooldown once after the P0-B OTA', async () => {
    const harness = createHarness();
    await harness.request();
    const key = storageKey('account-a', 'device-a');
    const persisted = harness.store.get(key)!;
    const legacySignature = JSON.parse(persisted.success!.signature);
    delete legacySignature.runtimeVersion;
    delete legacySignature.updateId;
    persisted.success!.signature = JSON.stringify(legacySignature);
    harness.store.set(key, persisted);

    await harness.request({ source: 'foreground' });
    await harness.request({ source: 'foreground' });
    assert.equal(harness.counts().callableCount, 2);
    assert.equal(JSON.parse(harness.store.get(key)!.success!.signature).updateId, 'update-a');
  });

  await test('fresh success skips permission and token acquisition', async () => {
    const harness = createHarness();
    await harness.request();
    const before = harness.counts();
    await harness.request({ source: 'foreground' });
    const after = harness.counts();
    assert.equal(after.permissionReads, before.permissionReads);
    assert.equal(after.tokenReads, before.tokenReads);
    assert.equal(after.callableCount, before.callableCount);
  });

  await test('one attempt is allowed after the six-hour success cooldown', async () => {
    const harness = createHarness();
    await harness.request();
    harness.advance(NOTIFICATION_REGISTRATION_SUCCESS_COOLDOWN_MS + 1);
    await harness.request({ source: 'foreground' });
    assert.equal(harness.counts().callableCount, 2);
  });

  await test('a genuinely new Expo token bypasses success cooldown exactly once', async () => {
    const harness = createHarness();
    await harness.request({ source: 'token', suppliedExpoPushToken: 'ExpoPushToken[token-a]' });
    await harness.request({ source: 'token', suppliedExpoPushToken: 'ExpoPushToken[token-b]' });
    await harness.request({ source: 'token', suppliedExpoPushToken: 'ExpoPushToken[token-b]' });
    assert.equal(harness.counts().callableCount, 2);
    assert.deepEqual(harness.payloads.map((payload) => payload.expoPushToken), ['ExpoPushToken[token-a]', 'ExpoPushToken[token-b]']);
  });

  await test('new token during an old-token flight creates at most one follow-up', async () => {
    const harness = createHarness();
    const gate = harness.gateInvoke();
    const first = harness.request({ source: 'token', suppliedExpoPushToken: 'ExpoPushToken[token-a]' });
    await waitFor(() => harness.counts().callableCount === 1);
    const newer = harness.request({ source: 'token', suppliedExpoPushToken: 'ExpoPushToken[token-b]' });
    gate.resolve();
    harness.clearGate();
    await Promise.all([first, newer]);
    assert.equal(harness.counts().callableCount, 2);
    assert.equal(harness.payloads.at(-1)?.expoPushToken, 'ExpoPushToken[token-b]');
  });

  await test('A A A B B C events retain only final token C after A', async () => {
    const harness = createHarness();
    const gate = harness.gateInvoke();
    const requests = [
      harness.request({ source: 'token', suppliedExpoPushToken: 'ExpoPushToken[A]' }),
      harness.request({ source: 'token', suppliedExpoPushToken: 'ExpoPushToken[A]' }),
      harness.request({ source: 'token', suppliedExpoPushToken: 'ExpoPushToken[A]' }),
    ];
    await waitFor(() => harness.counts().callableCount === 1);
    requests.push(harness.request({ source: 'token', suppliedExpoPushToken: 'ExpoPushToken[B]' }));
    requests.push(harness.request({ source: 'token', suppliedExpoPushToken: 'ExpoPushToken[B]' }));
    requests.push(harness.request({ source: 'token', suppliedExpoPushToken: 'ExpoPushToken[C]' }));
    gate.resolve();
    harness.clearGate();
    await Promise.all(requests);
    assert.deepEqual(harness.payloads.map((payload) => payload.expoPushToken), ['ExpoPushToken[A]', 'ExpoPushToken[C]']);
  });

  await test('older token completion cannot overwrite newer success state', async () => {
    const harness = createHarness();
    const gate = harness.gateInvoke();
    const old = harness.request({ source: 'token', suppliedExpoPushToken: 'ExpoPushToken[old]' });
    await waitFor(() => harness.counts().callableCount === 1);
    const latest = harness.request({ source: 'token', suppliedExpoPushToken: 'ExpoPushToken[new]' });
    gate.resolve();
    harness.clearGate();
    await Promise.all([old, latest]);
    const persisted = harness.store.get(storageKey('account-a', 'device-a'));
    assert.equal(persisted?.success?.expoPushToken, 'ExpoPushToken[new]');
  });

  await test('100 concurrent failures invoke the callable once', async () => {
    const harness = createHarness();
    harness.enqueueError('functions/unavailable');
    const states = await Promise.all(Array.from({ length: 100 }, () => harness.request()));
    assert.equal(harness.counts().callableCount, 1);
    assert(states.every((state) => state.lastError === 'retryable'));
  });

  await test('missing Expo token is backed off locally without an invalid callable request', async () => {
    const harness = createHarness({ token: '' });
    const first = await harness.request();
    const afterFirst = harness.counts();
    const second = await harness.request({ source: 'foreground' });
    assert.equal(first.lastError, 'retryable');
    assert.equal(second.lastError, 'retryable');
    assert.equal(afterFirst.callableCount, 0);
    assert.equal(harness.counts().callableCount, 0);
    assert.equal(harness.counts().tokenReads, 1);
  });

  await test('retryable failure suppresses attempts during persisted backoff', async () => {
    const harness = createHarness();
    harness.enqueueError('functions/unavailable');
    await harness.request();
    await harness.request({ source: 'foreground' });
    await harness.request({ source: 'foreground' });
    assert.equal(harness.counts().callableCount, 1);
  });

  await test('retry is allowed once after first backoff expires', async () => {
    const harness = createHarness();
    harness.enqueueError('functions/deadline-exceeded');
    harness.enqueueError('functions/deadline-exceeded');
    await harness.request();
    harness.advance(NOTIFICATION_REGISTRATION_RETRY_BACKOFF_MS[0] + 1);
    await harness.request({ source: 'foreground' });
    assert.equal(harness.counts().callableCount, 2);
  });

  await test('successful retry clears failure count and backoff', async () => {
    const harness = createHarness();
    harness.enqueueError('functions/internal');
    harness.enqueueSuccess();
    await harness.request();
    harness.advance(NOTIFICATION_REGISTRATION_RETRY_BACKOFF_MS[0] + 1);
    await harness.request({ source: 'foreground' });
    const persisted = harness.store.get(storageKey('account-a', 'device-a'));
    assert.equal(persisted?.failure, undefined);
    assert.equal(persisted?.success?.state.registrationStatus, 'active');
  });

  await test('missing current auth user performs no callable and persists no failure', async () => {
    const harness = createHarness({ currentAccountId: '' });
    const state = await harness.request();
    assert.equal(state.registrationStatus, 'unavailable');
    assert.equal(harness.counts().callableCount, 0);
    assert.equal(harness.counts().tokenRefreshCount, 0);
    assert.equal(harness.counts().saves, 0);
  });

  await test('initial unauthenticated response refreshes ID token once and succeeds', async () => {
    const harness = createHarness();
    harness.enqueueError('functions/unauthenticated');
    harness.enqueueSuccess();
    const state = await harness.request();
    assert.equal(state.registrationStatus, 'active');
    assert.equal(harness.counts().callableCount, 2);
    assert.equal(harness.counts().tokenRefreshCount, 1);
    assert.equal(harness.store.get(storageKey('account-a', 'device-a'))?.failure, undefined);
  });

  await test('100 concurrent 401 callers share one initial call and one auth retry', async () => {
    const harness = createHarness();
    harness.enqueueError('functions/unauthenticated');
    harness.enqueueSuccess();
    const states = await Promise.all(Array.from({ length: 100 }, () => harness.request()));
    assert(states.every((state) => state.registrationStatus === 'active'));
    assert.equal(harness.counts().callableCount, 2);
    assert.equal(harness.counts().tokenRefreshCount, 1);
  });

  await test('two unauthenticated responses enter bounded auth-refresh backoff', async () => {
    const harness = createHarness();
    harness.enqueueError('functions/unauthenticated');
    harness.enqueueError('functions/unauthenticated');
    const state = await harness.request();
    assert.equal(state.lastError, 'auth-refresh-retryable');
    assert.equal(harness.counts().callableCount, 2);
    assert.equal(harness.counts().tokenRefreshCount, 1);
    await harness.request({ source: 'foreground' });
    assert.equal(harness.counts().callableCount, 2);
    harness.advance(NOTIFICATION_REGISTRATION_RETRY_BACKOFF_MS[0] + 1);
    harness.enqueueSuccess();
    await harness.request({ source: 'foreground' });
    assert.equal(harness.counts().callableCount, 3);
    assert.equal(harness.store.get(storageKey('account-a', 'device-a'))?.failure, undefined);
  });

  await test('logout during forced token refresh prevents retry and stale persistence', async () => {
    const harness = createHarness();
    const refreshGate = harness.gateTokenRefresh();
    harness.enqueueError('functions/unauthenticated');
    const request = harness.request();
    await waitFor(() => harness.counts().tokenRefreshCount === 1);
    harness.coordinator.invalidateAccount('account-a');
    harness.setCurrentAccount('');
    refreshGate.resolve();
    harness.clearTokenRefreshGate();
    await request;
    assert.equal(harness.counts().callableCount, 1);
    assert.equal(harness.store.has(storageKey('account-a', 'device-a')), false);
  });

  await test('another UID is independent from auth-refresh backoff', async () => {
    const harness = createHarness();
    harness.enqueueError('functions/unauthenticated');
    harness.enqueueError('functions/unauthenticated');
    harness.enqueueSuccess();
    await harness.request();
    harness.setCurrentAccount('account-b');
    const state = await harness.request({ accountId: 'account-b', employeeId: '002407' });
    assert.equal(state.registrationStatus, 'active');
    assert.equal(harness.counts().callableCount, 3);
  });

  await test('invalid argument waits for relevant token input change', async () => {
    const harness = createHarness();
    harness.enqueueError('functions/invalid-argument');
    harness.enqueueSuccess();
    await harness.request({ source: 'token', suppliedExpoPushToken: 'ExpoPushToken[bad]' });
    await harness.request({ source: 'token', suppliedExpoPushToken: 'ExpoPushToken[bad]' });
    assert.equal(harness.counts().callableCount, 1);
    await harness.request({ source: 'token', suppliedExpoPushToken: 'ExpoPushToken[good]' });
    assert.equal(harness.counts().callableCount, 2);
  });

  await test('permission-denied callable failure waits for explicit state action', async () => {
    const harness = createHarness();
    harness.enqueueError('functions/permission-denied');
    harness.enqueueSuccess();
    await harness.request();
    await harness.request({ source: 'foreground' });
    assert.equal(harness.counts().callableCount, 1);
    await harness.request({ source: 'permission', requestPermission: true });
    assert.equal(harness.counts().callableCount, 2);
  });

  await test('changed token escapes a token-specific terminal failure', async () => {
    const harness = createHarness();
    harness.enqueueError('functions/failed-precondition');
    harness.enqueueSuccess();
    await harness.request({ source: 'token', suppliedExpoPushToken: 'ExpoPushToken[A]' });
    await harness.request({ source: 'token', suppliedExpoPushToken: 'ExpoPushToken[B]' });
    assert.equal(harness.counts().callableCount, 2);
  });

  await test('native token signal is never used as the backend Expo token', async () => {
    const harness = createHarness({ token: 'ExpoPushToken[acquired]' });
    await harness.request({ source: 'token', tokenChangeKey: 'native-token-value' });
    const persisted = harness.store.get(storageKey('account-a', 'device-a'));
    assert.equal(harness.payloads[0].expoPushToken, 'ExpoPushToken[acquired]');
    assert.notEqual(harness.payloads[0].expoPushToken, 'native-token-value');
    assert.equal(persisted?.success?.expoPushToken, 'ExpoPushToken[acquired]');
    assert.notEqual(persisted?.success?.expoPushToken, 'native-token-value');
  });

  await test('different native signals with unchanged acquired Expo token add no backend call', async () => {
    const harness = createHarness({ token: 'ExpoPushToken[same]' });
    await harness.request({ source: 'token', tokenChangeKey: 'native-A' });
    await harness.request({ source: 'token', tokenChangeKey: 'native-B' });
    await harness.request({ source: 'token', tokenChangeKey: 'native-C' });
    assert.equal(harness.counts().callableCount, 1);
    assert.equal(harness.counts().tokenReads, 3);
  });

  await test('native signal resolving to changed Expo token registers exactly once', async () => {
    const harness = createHarness({ token: 'ExpoPushToken[old]' });
    await harness.request({ source: 'token', tokenChangeKey: 'native-A' });
    harness.setToken('ExpoPushToken[new]');
    await harness.request({ source: 'token', tokenChangeKey: 'native-B' });
    assert.equal(harness.counts().callableCount, 2);
    assert.equal(harness.payloads.at(-1)?.expoPushToken, 'ExpoPushToken[new]');
  });

  await test('A B C native signals during active work keep only latest follow-up', async () => {
    const harness = createHarness({ token: 'ExpoPushToken[old]' });
    const gate = harness.gateInvoke();
    const initial = harness.request({ source: 'startup' });
    await waitFor(() => harness.counts().callableCount === 1);
    harness.setToken('ExpoPushToken[new]');
    const a = harness.request({ source: 'token', tokenChangeKey: 'native-A' });
    const b = harness.request({ source: 'token', tokenChangeKey: 'native-B' });
    const c = harness.request({ source: 'token', tokenChangeKey: 'native-C' });
    gate.resolve();
    harness.clearGate();
    await Promise.all([initial, a, b, c]);
    assert.deepEqual(harness.payloads.map((payload) => payload.expoPushToken), ['ExpoPushToken[old]', 'ExpoPushToken[new]']);
    assert.equal(harness.store.get(storageKey('account-a', 'device-a'))?.success?.tokenChangeKey, 'native-C');
  });

  await test('logout invalidation prevents in-flight completion from persisting', async () => {
    const harness = createHarness();
    const gate = harness.gateInvoke();
    const request = harness.request();
    await waitFor(() => harness.counts().callableCount === 1);
    harness.coordinator.invalidateAccount('account-a');
    harness.setCurrentAccount('');
    gate.resolve();
    harness.clearGate();
    await request;
    assert.equal(harness.store.has(storageKey('account-a', 'device-a')), false);
  });

  await test('another account and device context is independent', async () => {
    const harness = createHarness();
    await harness.request();
    harness.setCurrentAccount('account-b');
    await harness.request({ accountId: 'account-b', deviceId: 'device-a', employeeId: '002407' });
    assert.equal(harness.counts().callableCount, 2);
    assert(harness.store.has(storageKey('account-a', 'device-a')));
    assert(harness.store.has(storageKey('account-b', 'device-a')));
  });

  await test('disabled preference is remembered and enable performs one required call', async () => {
    const harness = createHarness();
    await harness.coordinator.rememberDisabled(
      { accountId: 'account-a', deviceId: 'device-a', employeeId: '001306' },
      { deviceId: 'device-a', enabled: false, permissionStatus: 'granted', registrationStatus: 'disabled', expoPushTokenAvailable: true },
      'granted',
    );
    await harness.request({ desiredEnabled: false, source: 'foreground' });
    assert.equal(harness.counts().callableCount, 0);
    await harness.request({ desiredEnabled: true, source: 'preference', force: true, requestPermission: true });
    assert.equal(harness.counts().callableCount, 1);
  });

  await test('corrupt persisted state is ignored and recovered safely', async () => {
    const harness = createHarness();
    harness.store.set(storageKey('account-a', 'device-a'), { version: 99 } as any);
    await harness.request();
    assert.equal(harness.counts().callableCount, 1);
    assert.equal(harness.store.get(storageKey('account-a', 'device-a'))?.version, 2);
  });

  await test('production storage keeps v1 compatibility and adds keyed v2 state', () => {
    const source = read('app/notifications/deviceRegistration.ts');
    assert.match(source, /DEVICE_SYNC_KEY = 'dutysync:notifications:device-sync:v1'/);
    assert.match(source, /DEVICE_SYNC_PREFIX = 'dutysync:notifications:device-sync:v2'/);
    assert.match(source, /JSON\.parse\(String\(legacy\?\.signature/);
    assert.match(source, /registrationStorageKey\(context\)/);
  });

  await test('production dependencies force ID token refresh, preserve push-token safety, and carry exact release identity', () => {
    const registration = read('app/notifications/deviceRegistration.ts');
    const provider = read('app/notifications/NotificationProvider.tsx');
    const backend = read('functions/notificationReliability.js');
    assert.match(registration, /await currentUser\.getIdToken\(true\)/);
    assert.match(registration, /getExpoPushToken: getExpoToken/);
    assert.match(registration, /import \* as Updates from 'expo-updates'/);
    assert.match(registration, /runtimeVersion:\s*String\(Updates\.runtimeVersion/);
    assert.match(registration, /updateId:\s*String\(Updates\.updateId/);
    assert.match(backend, /runtimeVersion:\s*String\(payload\?\.runtimeVersion/);
    assert.match(backend, /updateId:\s*String\(payload\?\.updateId/);
    assert.match(provider, /notificationTokenChangeKey\(token\?\.data\)/);
    assert.doesNotMatch(provider, /suppliedExpoPushToken:\s*token/);
  });

  await test('provider retains one AppState and one token subscription', () => {
    const source = read('app/notifications/NotificationProvider.tsx');
    assert.equal((source.match(/AppState\.addEventListener\('change'/g) || []).length, 1);
    assert.equal((source.match(/Notifications\.addPushTokenListener\(/g) || []).length, 1);
    assert.match(source, /subscription\.remove\(\); tokenSubscription\.remove\(\)/);
  });

  await test('provider retains a verified server-only inbox, not a direct Firestore listener', () => {
    const source = read('app/notifications/NotificationProvider.tsx');
    const history = read('app/notifications/notificationHistoryService.ts');
    assert.equal((source.match(/onSnapshot\(/g) || []).length, 0);
    assert.match(source, /createServerNotificationHistoryPager/);
    assert.match(source, /notificationHasIdentityConflict\(row, notificationIdentity\)/);
    assert.match(history, /getMyNotificationHistory/);
    assert.doesNotMatch(source, /buildCanonicalNotificationQuery\(/);
    require('./notification-history-client-smoke.cjs');
  });

  await test('startup notification refresh still avoids canonical getDocs', () => {
    const source = read('app/notifications/NotificationProvider.tsx');
    assert.match(source, /refresh\(\{ includeCanonical: false \}\)/);
    assert.doesNotMatch(source, /getDocs\(/);
    require('./notification-history-client-smoke.cjs');
  });

  await test('coordinator adds no Firebase or listener operation', () => {
    const source = read('app/notifications/notificationRegistrationCoordinator.ts');
    assert.doesNotMatch(source, /from ['"]firebase|onSnapshot|getDoc|getDocs|setDoc|updateDoc|addDoc|setInterval/);
  });

  await test('notification routing remains outside registration correction', () => {
    const source = read('app/notifications/notificationRegistrationCoordinator.ts');
    assert.doesNotMatch(source, /navigation|targetRoute|notificationRouting|markNotificationRead/);
  });

  await test('server-only inbox remains newest-first and isolated from registration', () => {
    const provider = read('app/notifications/NotificationProvider.tsx');
    const query = read('app/notifications/notificationQuery.ts');
    assert.match(provider, /createServerNotificationHistoryPager/);
    assert.match(provider, /compareNotificationsNewestFirst/);
    assert.doesNotMatch(provider, /buildCanonicalNotificationQuery\(/);
    assert.match(query, /CANONICAL_NOTIFICATION_TIMESTAMP_FIELD = 'createdAt'/);
    assert.match(query, /function compareNotificationsNewestFirst\(/);
    assert.match(query, /Retired raw query APIs/);
    assert.doesNotMatch(provider, /onSnapshot\(|getDocs\(/);
    assert.match(query, /compareNotificationsNewestFirst/);
    assert.doesNotMatch(read('app/notifications/notificationRegistrationCoordinator.ts'), /createdAt|orderBy|compareNotifications/);
  });

  await test('callable payload contract remains exact, carries release identity, and employee ID stays a string', async () => {
    const harness = createHarness();
    await harness.request();
    assert.deepEqual(Object.keys(harness.payloads[0]).sort(), [
      'appVersion', 'buildNumber', 'deviceId', 'enabled', 'expoPushToken', 'permissionStatus', 'platform', 'runtimeVersion', 'updateId',
    ]);
    assert.equal(harness.payloads[0].runtimeVersion, '1.28.83');
    assert.equal(harness.payloads[0].updateId, 'update-a');
    const signature = JSON.parse(harness.store.get(storageKey('account-a', 'device-a'))!.success!.signature);
    assert.equal(typeof signature.employeeId, 'string');
    assert.equal(signature.employeeId, '001306');
    assert.equal(signature.runtimeVersion, '1.28.83');
    assert.equal(signature.updateId, 'update-a');
  });

  console.log(`Notification device registration smoke passed: ${passed}/${passed}`);
}

main().catch((error) => {
  console.error(error?.stack || error);
  process.exitCode = 1;
});
