import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import {
  DEFAULT_RELOAD_GUARD_MS,
  OTA_MANAGER_STORAGE_KEY,
  createStartupUpdateSingleFlight,
  runStartupUpdateManager,
  type UpdateManagerDependencies,
  type UpdateManagerStorage,
} from '../app/updates/updateManagerCore';

const root = process.cwd();
const tests: Array<{ name: string; run: () => void | Promise<void> }> = [];

function test(name: string, run: () => void | Promise<void>) {
  tests.push({ name, run });
}

function source(relativePath: string): string {
  return readFileSync(path.join(root, relativePath), 'utf8');
}

function sha256(relativePath: string): string {
  return createHash('sha256').update(readFileSync(path.join(root, relativePath))).digest('hex').toUpperCase();
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function memoryStorage(initial?: unknown): UpdateManagerStorage & { value: string | null; writes: string[] } {
  const storage = {
    value: initial === undefined ? null : typeof initial === 'string' ? initial : JSON.stringify(initial),
    writes: [] as string[],
    async getItem() {
      return storage.value;
    },
    async setItem(_key: string, value: string) {
      storage.value = value;
      storage.writes.push(value);
    },
  };
  return storage;
}

function makeDependencies(overrides: Partial<UpdateManagerDependencies> = {}) {
  const counts = { checks: 0, fetches: 0, reloads: 0 };
  const overlays: boolean[] = [];
  const storage = memoryStorage();
  const dependencies: UpdateManagerDependencies = {
    platform: 'android',
    development: false,
    updatesEnabled: true,
    emergencyLaunch: false,
    currentUpdateId: 'current-update',
    storage,
    async checkForUpdate() {
      counts.checks += 1;
      return { isAvailable: false };
    },
    async fetchUpdate() {
      counts.fetches += 1;
      return { isNew: true, manifest: { id: 'target-update' } };
    },
    async reload() {
      counts.reloads += 1;
    },
    onOverlayChange(visible) {
      overlays.push(visible);
    },
    ...overrides,
  };
  return { dependencies, counts, overlays, storage };
}

function availableCheck(id = 'target-update') {
  return { isAvailable: true, manifest: { id } };
}

test('web performs zero update operations', async () => {
  const fixture = makeDependencies({ platform: 'web' });
  const result = await runStartupUpdateManager(fixture.dependencies);
  assert.equal(result.category, 'web');
  assert.deepEqual(fixture.counts, { checks: 0, fetches: 0, reloads: 0 });
});

test('development performs zero update operations', async () => {
  const fixture = makeDependencies({ development: true });
  const result = await runStartupUpdateManager(fixture.dependencies);
  assert.equal(result.category, 'development');
  assert.deepEqual(fixture.counts, { checks: 0, fetches: 0, reloads: 0 });
});

test('disabled updates perform zero update operations', async () => {
  const fixture = makeDependencies({ updatesEnabled: false });
  const result = await runStartupUpdateManager(fixture.dependencies);
  assert.equal(result.category, 'disabled');
  assert.deepEqual(fixture.counts, { checks: 0, fetches: 0, reloads: 0 });
});

test('emergency launch performs zero checks and reloads', async () => {
  const fixture = makeDependencies({ emergencyLaunch: true });
  const result = await runStartupUpdateManager(fixture.dependencies);
  assert.equal(result.category, 'emergency-launch');
  assert.deepEqual(fixture.counts, { checks: 0, fetches: 0, reloads: 0 });
});

test('no update performs one check and no fetch or reload', async () => {
  const fixture = makeDependencies();
  const result = await runStartupUpdateManager(fixture.dependencies);
  assert.equal(result.category, 'no-update');
  assert.deepEqual(fixture.counts, { checks: 1, fetches: 0, reloads: 0 });
  assert.deepEqual(fixture.overlays, []);
});

test('available update performs one check fetch and reload', async () => {
  const fixture = makeDependencies();
  fixture.dependencies.checkForUpdate = async () => {
    fixture.counts.checks += 1;
    return availableCheck();
  };
  const result = await runStartupUpdateManager(fixture.dependencies);
  assert.equal(result.category, 'reload-requested');
  assert.deepEqual(fixture.counts, { checks: 1, fetches: 1, reloads: 1 });
  assert.deepEqual(fixture.overlays, [true]);
});

test('100 concurrent startup calls share one complete operation', async () => {
  const fixture = makeDependencies();
  const gate = deferred<ReturnType<typeof availableCheck>>();
  fixture.dependencies.checkForUpdate = async () => {
    fixture.counts.checks += 1;
    return gate.promise;
  };
  const coordinator = createStartupUpdateSingleFlight();
  const operations = Array.from({ length: 100 }, () => coordinator.run(fixture.dependencies));
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(fixture.counts.checks, 1);
  gate.resolve(availableCheck());
  const results = await Promise.all(operations);
  assert.ok(results.every((result) => result.category === 'reload-requested'));
  assert.deepEqual(fixture.counts, { checks: 1, fetches: 1, reloads: 1 });
});

test('check failure resolves the gate without fetch or reload', async () => {
  const fixture = makeDependencies();
  fixture.dependencies.checkForUpdate = async () => {
    fixture.counts.checks += 1;
    throw new Error('offline');
  };
  const result = await runStartupUpdateManager(fixture.dependencies);
  assert.equal(result.category, 'check-failed');
  assert.deepEqual(fixture.counts, { checks: 1, fetches: 0, reloads: 0 });
});

test('check timeout ignores a late available result', async () => {
  const fixture = makeDependencies({ checkTimeoutMs: 2 });
  const late = deferred<ReturnType<typeof availableCheck>>();
  fixture.dependencies.checkForUpdate = async () => {
    fixture.counts.checks += 1;
    return late.promise;
  };
  const result = await runStartupUpdateManager(fixture.dependencies);
  assert.equal(result.category, 'check-timeout');
  late.resolve(availableCheck());
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(fixture.counts, { checks: 1, fetches: 0, reloads: 0 });
  assert.deepEqual(fixture.overlays, []);
});

test('fetch failure removes overlay and does not reload', async () => {
  const fixture = makeDependencies();
  fixture.dependencies.checkForUpdate = async () => {
    fixture.counts.checks += 1;
    return availableCheck();
  };
  fixture.dependencies.fetchUpdate = async () => {
    fixture.counts.fetches += 1;
    throw new Error('offline');
  };
  const result = await runStartupUpdateManager(fixture.dependencies);
  assert.equal(result.category, 'fetch-failed');
  assert.deepEqual(fixture.counts, { checks: 1, fetches: 1, reloads: 0 });
  assert.deepEqual(fixture.overlays, [true, false]);
});

test('fetch timeout ignores late completion and removes overlay', async () => {
  const fixture = makeDependencies({ fetchTimeoutMs: 2 });
  const late = deferred<{ isNew: true; manifest: { id: string } }>();
  fixture.dependencies.checkForUpdate = async () => {
    fixture.counts.checks += 1;
    return availableCheck();
  };
  fixture.dependencies.fetchUpdate = async () => {
    fixture.counts.fetches += 1;
    return late.promise;
  };
  const result = await runStartupUpdateManager(fixture.dependencies);
  assert.equal(result.category, 'fetch-timeout');
  late.resolve({ isNew: true, manifest: { id: 'target-update' } });
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(fixture.counts, { checks: 1, fetches: 1, reloads: 0 });
  assert.deepEqual(fixture.overlays, [true, false]);
});

test('reload marker is persisted before reload is requested', async () => {
  const fixture = makeDependencies();
  fixture.dependencies.checkForUpdate = async () => {
    fixture.counts.checks += 1;
    return availableCheck();
  };
  fixture.dependencies.reload = async () => {
    fixture.counts.reloads += 1;
    const persisted = JSON.parse(fixture.storage.value || '{}');
    assert.equal(persisted.pendingTargetUpdateId, 'target-update');
    assert.equal(persisted.lastFailureCategory, 'reload-requested');
  };
  await runStartupUpdateManager(fixture.dependencies);
  assert.equal(fixture.counts.reloads, 1);
});

test('successful target launch clears its pending marker', async () => {
  const fixture = makeDependencies({
    currentUpdateId: 'target-update',
    storage: memoryStorage({
      version: 1,
      pendingTargetUpdateId: 'target-update',
      attemptedAt: 1_000,
      runningUpdateId: 'old-update',
    }),
  });
  await runStartupUpdateManager(fixture.dependencies);
  const persisted = JSON.parse((fixture.dependencies.storage as ReturnType<typeof memoryStorage>).value || '{}');
  assert.equal(persisted.pendingTargetUpdateId, undefined);
  assert.equal(persisted.attemptedAt, undefined);
  assert.equal(persisted.runningUpdateId, 'target-update');
});

test('recent same-target pending marker prevents another fetch and reload', async () => {
  const now = 2_000_000;
  const fixture = makeDependencies({
    currentUpdateId: 'old-update',
    now: () => now,
    storage: memoryStorage({
      version: 1,
      pendingTargetUpdateId: 'target-update',
      attemptedAt: now - 1_000,
      runningUpdateId: 'old-update',
    }),
  });
  fixture.dependencies.checkForUpdate = async () => {
    fixture.counts.checks += 1;
    return availableCheck();
  };
  const result = await runStartupUpdateManager(fixture.dependencies);
  assert.equal(result.category, 'loop-guarded');
  assert.deepEqual(fixture.counts, { checks: 1, fetches: 0, reloads: 0 });
});

test('same target can retry after the loop guard window', async () => {
  const now = 4_000_000;
  const fixture = makeDependencies({
    now: () => now,
    storage: memoryStorage({
      version: 1,
      pendingTargetUpdateId: 'target-update',
      attemptedAt: now - DEFAULT_RELOAD_GUARD_MS,
    }),
  });
  fixture.dependencies.checkForUpdate = async () => {
    fixture.counts.checks += 1;
    return availableCheck();
  };
  const result = await runStartupUpdateManager(fixture.dependencies);
  assert.equal(result.category, 'reload-requested');
  assert.deepEqual(fixture.counts, { checks: 1, fetches: 1, reloads: 1 });
});

test('different target proceeds despite a recent pending marker', async () => {
  const now = 5_000_000;
  const fixture = makeDependencies({
    now: () => now,
    storage: memoryStorage({
      version: 1,
      pendingTargetUpdateId: 'old-target',
      attemptedAt: now - 1_000,
    }),
  });
  fixture.dependencies.checkForUpdate = async () => {
    fixture.counts.checks += 1;
    return availableCheck('new-target');
  };
  fixture.dependencies.fetchUpdate = async () => {
    fixture.counts.fetches += 1;
    return { isNew: true, manifest: { id: 'new-target' } };
  };
  const result = await runStartupUpdateManager(fixture.dependencies);
  assert.equal(result.category, 'reload-requested');
  assert.equal(result.targetUpdateId, 'new-target');
});

test('null current update ID is handled without a reload loop', async () => {
  const now = 6_000_000;
  const fixture = makeDependencies({
    currentUpdateId: null,
    now: () => now,
    storage: memoryStorage({
      version: 1,
      pendingTargetUpdateId: 'target-update',
      attemptedAt: now - 1_000,
    }),
  });
  fixture.dependencies.checkForUpdate = async () => {
    fixture.counts.checks += 1;
    return availableCheck();
  };
  const result = await runStartupUpdateManager(fixture.dependencies);
  assert.equal(result.category, 'loop-guarded');
  assert.equal(fixture.counts.reloads, 0);
});

test('corrupt persisted state is ignored safely', async () => {
  const fixture = makeDependencies({ storage: memoryStorage('{ definitely-not-json') });
  const result = await runStartupUpdateManager(fixture.dependencies);
  assert.equal(result.category, 'no-update');
  assert.equal(fixture.counts.checks, 1);
});

test('Strict Mode style effect rerun reuses completed process result', async () => {
  const fixture = makeDependencies();
  const coordinator = createStartupUpdateSingleFlight();
  const first = await coordinator.run(fixture.dependencies);
  const second = await coordinator.run(fixture.dependencies);
  assert.deepEqual(second, first);
  assert.deepEqual(fixture.counts, { checks: 1, fetches: 0, reloads: 0 });
});

test('App mounts one stable DutySync tree below the update provider', () => {
  const app = source('App.tsx');
  assert.match(app, /<UpdateManagerProvider>[\s\S]*<PremiumAppearanceProvider>[\s\S]*<DutySyncApp \/>[\s\S]*<\/PremiumAppearanceProvider>[\s\S]*<\/UpdateManagerProvider>/);
  assert.equal((app.match(/<UpdateManagerProvider>/g) || []).length, 1);
  assert.equal((app.match(/<DutySyncApp \/>/g) || []).length, 1);
  assert.equal((app.match(/<NavigationContainer/g) || []).length, 1);
  assert.equal((app.match(/<AppSessionProvider/g) || []).length, 1);
  assert.equal((app.match(/<NotificationProvider/g) || []).length, 1);
});

test('manager adds no AppState subscription', () => {
  const manager = source('app/updates/UpdateManagerProvider.tsx') + source('app/updates/updateManagerCore.ts');
  assert.doesNotMatch(manager, /AppState|addEventListener\s*\(\s*['"]change/);
});

test('manager adds no interval or polling loop', () => {
  const manager = source('app/updates/UpdateManagerProvider.tsx') + source('app/updates/updateManagerCore.ts');
  assert.doesNotMatch(manager, /setInterval|clearInterval|poll(?:ing)?/i);
});

test('manager imports no Firestore or Firebase query API', () => {
  const manager = source('app/updates/UpdateManagerProvider.tsx') + source('app/updates/updateManagerCore.ts');
  assert.doesNotMatch(manager, /firebase\/firestore|onSnapshot|getDoc|getDocs|collection\s*\(|query\s*\(/);
});

test('Android production version and runtime are derived from app.json', () => {
  const appJson = JSON.parse(source('app.json')).expo;
  const packageJson = JSON.parse(source('package.json'));
  const gradle = source('android/app/build.gradle');
  const strings = source('android/app/src/main/res/values/strings.xml');

  assert.equal(typeof appJson.version, 'string');
  assert.ok(Number.isInteger(appJson.android.versionCode));
  assert.equal(String(appJson.android.versionCode), String(appJson.ios.buildNumber));
  assert.equal(packageJson.scripts['android:aab'], 'npm run release:android');
  assert.match(gradle, /versionCode dutySyncVersionCode/);
  assert.match(gradle, /versionName dutySyncVersionName/);
  assert.match(gradle, /resValue "string", "expo_runtime_version", dutySyncVersionName/);
  assert.doesNotMatch(strings, /expo_runtime_version/);
});

test('notification registration files match the reviewed active B138 routing baseline', () => {
  const expected: Record<string, string> = {
    // The prior E0EF... pin belongs to b429903 and remains recorded in
    // b138-protection/notification-routing-lineage.json. EAS group f71a0463
    // proves that 1bb6a31 is the active B138 source for both platforms.
    'app/notifications/NotificationProvider.tsx': 'DBBFED1C45D0D118E55D021697DEC43D10ADBDD747984D9BF1D980ED0C4785CB',
    'app/notifications/deviceRegistration.ts': '2CF9759DF7BA98773F45755A4FD1969C166966EE08A844C3BBD6CECA93534277',
    'app/notifications/notificationRegistrationCoordinator.ts': '1EC6427363C1700C4CA65680CC71F2B55C8959BED536CD73FFE6910A3B7468E5',
  };
  const providerFile = 'app/notifications/NotificationProvider.tsx';
  const hashBytes = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex').toUpperCase();
  assert.equal(hashBytes(execFileSync('git', ['show', 'b42990349e256642cf1ea98e9ccd55120fe169f7:' + providerFile])),
    'E0EF1FAA9EB56E0BA2892D16FD0421D818276549F7B33898410F98C300EA0F14');
  assert.equal(hashBytes(execFileSync('git', ['show', '1bb6a31c032ff1059ffb10d485c4708a1ca31f67:' + providerFile])),
    expected[providerFile]);
  const registrationFile = 'app/notifications/deviceRegistration.ts';
  assert.equal(hashBytes(execFileSync('git', ['show', 'b42990349e256642cf1ea98e9ccd55120fe169f7:' + registrationFile])),
    '0C4601AC3B5A32E3C2710C2D0B440E4700C4388757C7BF1D33E79A3840D1A64E');
  assert.equal(hashBytes(execFileSync('git', ['show', '1bb6a31c032ff1059ffb10d485c4708a1ca31f67:' + registrationFile])),
    expected[registrationFile]);
  for (const [file, hash] of Object.entries(expected)) assert.equal(sha256(file), hash, file);
  assert.notEqual(hashBytes(Buffer.concat([readFileSync(path.join(root, providerFile)), Buffer.from('tamper')])),
    expected[providerFile], 'a modified protected provider must fail its pinned digest');
});

test('account deletion files preserve the reviewed baseline after Contact Us profile integration', () => {
  const expected: Record<string, string> = {
    'app/accountDeletionService.ts': '2AF587190914B3EA0161DEE19C43139FBC8ED1D3283CD363DB18ED16757E64BF',
    // Premium appearance delta reviewed against the original 13E232C2 HEAD.
    // All three account-deletion function bodies retain their original SHA256;
    // apple-account-deletion-smoke independently verifies 23 behavioral cases.
    'app/ProfileGroupDetailScreen.tsx': '4034FF46CB7B4CEB140B04B7A7BA624234AEED670232F62A4A6682AEEAA76390',
    'functions/selfDeleteAccount.js': '69470324914DB071616EFD535323B5BD1FA90AE75993D57833B20734A56092C1',
  };
  for (const [file, hash] of Object.entries(expected)) assert.equal(sha256(file), hash, file);
});

test('production channel runtime URL and launch policy remain unchanged', () => {
  const appJson = JSON.parse(source('app.json')).expo;
  const eas = JSON.parse(source('eas.json'));
  const manifest = source('android/app/src/main/AndroidManifest.xml');
  const gradle = source('android/app/build.gradle');
  assert.equal(typeof appJson.version, 'string');
  assert.notEqual(appJson.version.trim(), '');
  assert.deepEqual(appJson.runtimeVersion, { policy: 'appVersion' });
  assert.equal(appJson.updates.url, 'https://u.expo.dev/7fec363c-a8f6-43da-981b-4e9499e5cb4e');
  assert.equal(eas.build.production.channel, 'production');
  assert.match(manifest, /EXPO_UPDATES_CHECK_ON_LAUNCH" android:value="ALWAYS"/);
  assert.match(manifest, /EXPO_UPDATES_LAUNCH_WAIT_MS" android:value="0"/);
  assert.match(manifest, /EXPO_RUNTIME_VERSION" android:value="@string\/expo_runtime_version"/);
  assert.match(gradle, /resValue "string", "expo_runtime_version", dutySyncVersionName/);
});

test('overlay is absent while checking and appears only after availability', async () => {
  const fixture = makeDependencies();
  const check = deferred<ReturnType<typeof availableCheck>>();
  fixture.dependencies.checkForUpdate = async () => {
    fixture.counts.checks += 1;
    return check.promise;
  };
  const operation = runStartupUpdateManager(fixture.dependencies);
  await Promise.resolve();
  assert.deepEqual(fixture.overlays, []);
  check.resolve(availableCheck());
  await operation;
  assert.deepEqual(fixture.overlays, [true]);
});

test('negative availability never shows the overlay', async () => {
  const fixture = makeDependencies();
  await runStartupUpdateManager(fixture.dependencies);
  assert.deepEqual(fixture.overlays, []);
});

test('unsuccessful fetch result removes overlay and cannot reload', async () => {
  const fixture = makeDependencies();
  fixture.dependencies.checkForUpdate = async () => {
    fixture.counts.checks += 1;
    return availableCheck();
  };
  fixture.dependencies.fetchUpdate = async () => {
    fixture.counts.fetches += 1;
    return { isNew: false };
  };
  await runStartupUpdateManager(fixture.dependencies);
  assert.deepEqual(fixture.overlays, [true, false]);
  assert.equal(fixture.counts.reloads, 0);
});

test('missing target ID cannot request reload', async () => {
  const fixture = makeDependencies();
  fixture.dependencies.checkForUpdate = async () => {
    fixture.counts.checks += 1;
    return { isAvailable: true };
  };
  fixture.dependencies.fetchUpdate = async () => {
    fixture.counts.fetches += 1;
    return { isNew: true };
  };
  const result = await runStartupUpdateManager(fixture.dependencies);
  assert.equal(result.category, 'fetch-failed');
  assert.equal(fixture.counts.reloads, 0);
});

test('fetch manifest ID is used when check manifest lacks an ID', async () => {
  const fixture = makeDependencies();
  fixture.dependencies.checkForUpdate = async () => {
    fixture.counts.checks += 1;
    return { isAvailable: true };
  };
  const result = await runStartupUpdateManager(fixture.dependencies);
  assert.equal(result.targetUpdateId, 'target-update');
  assert.equal(fixture.counts.reloads, 1);
});

test('safe storage key and fields contain no URL manifest or credentials', async () => {
  const fixture = makeDependencies();
  fixture.dependencies.checkForUpdate = async () => {
    fixture.counts.checks += 1;
    return availableCheck();
  };
  await runStartupUpdateManager(fixture.dependencies);
  assert.equal(OTA_MANAGER_STORAGE_KEY, 'dutysync:ota-manager:v1');
  const persisted = JSON.parse(fixture.storage.value || '{}');
  assert.deepEqual(Object.keys(persisted).sort(), [
    'attemptedAt',
    'lastFailureCategory',
    'lastSuccessfulManagerBootAt',
    'pendingTargetUpdateId',
    'runningUpdateId',
    'version',
  ]);
});

test('production adapter directly delegates reload to Expo Updates', () => {
  const provider = source('app/updates/UpdateManagerProvider.tsx');
  assert.match(provider, /reload:\s*Updates\.reloadAsync/);
  assert.doesNotMatch(provider, /reload:\s*async[\s\S]*Updates\.reloadAsync/);
});

test('reload rejection exits safely without repeating the request', async () => {
  const fixture = makeDependencies();
  fixture.dependencies.checkForUpdate = async () => {
    fixture.counts.checks += 1;
    return availableCheck();
  };
  fixture.dependencies.reload = async () => {
    fixture.counts.reloads += 1;
    throw new Error('reload rejected');
  };
  const coordinator = createStartupUpdateSingleFlight();
  const first = await coordinator.run(fixture.dependencies);
  const second = await coordinator.run(fixture.dependencies);
  assert.equal(first.category, 'fetch-failed');
  assert.deepEqual(second, first);
  assert.deepEqual(fixture.counts, { checks: 1, fetches: 1, reloads: 1 });
  assert.deepEqual(fixture.overlays, [true, false]);
});

test('overlay is non-dismissible and includes required accessible copy', () => {
  const overlay = source('app/updates/UpdateOverlay.tsx');
  assert.match(overlay, /Updating DutySync/);
  assert.match(overlay, /Installing the latest improvements\.\.\./);
  assert.match(overlay, /accessibilityRole="progressbar"/);
  assert.doesNotMatch(overlay, /Cancel/);
});

test('all expected OTA manager source files exist', () => {
  for (const file of [
    'app/updates/updateManagerCore.ts',
    'app/updates/UpdateManagerProvider.tsx',
    'app/updates/UpdateOverlay.tsx',
  ]) {
    assert.equal(existsSync(path.join(root, file)), true, file);
  }
});

async function main() {
  let passed = 0;
  for (const entry of tests) {
    try {
      await entry.run();
      passed += 1;
      console.log(`PASS ${passed}: ${entry.name}`);
    } catch (error) {
      console.error(`FAIL: ${entry.name}`);
      throw error;
    }
  }

  console.log(`OTA UPDATE MANAGER SMOKE: ${passed}/${tests.length} passed`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
