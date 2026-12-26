import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  evaluateAppControlRuntime,
  nextAppControlPolicyBoundary,
  normalizePublishedAppControlPolicy,
  type AppControlRuntimeEnvironment,
} from '../app/appControl/appControlRuntimeCore';
import {
  APP_CONTROL_OTA_STORAGE_KEY,
  createMandatoryAppControlOtaSingleFlight,
  runMandatoryAppControlOta,
} from '../app/appControl/appControlMandatoryOta';
import { emptyPolicyDraft } from '../app/appControl/appControlPolicy';

const root = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
let assertions = 0;

function check(value: unknown, message: string) {
  assert.ok(value, message);
  assertions += 1;
}

function environment(overrides: Partial<AppControlRuntimeEnvironment> = {}): AppControlRuntimeEnvironment {
  return {
    platform: 'android',
    role: 'employee',
    applicationVersion: '1.28.86',
    buildNumber: 136,
    runtimeVersion: '1.28.86',
    updateId: 'current-update',
    updateCreatedAt: Date.parse('2026-09-09T06:00:00Z'),
    emergencyLaunch: false,
    portalRevision: 1,
    ...overrides,
  };
}

function published(overrides: Record<string, unknown> = {}) {
  return normalizePublishedAppControlPolicy({
    ...emptyPolicyDraft(),
    status: 'published',
    revision: 4,
    ...overrides,
  });
}

async function main() {
  check(normalizePublishedAppControlPolicy({ status: 'draft', mode: 'off', revision: 1 }) === null, 'Draft policies cannot affect the runtime.');
  check(normalizePublishedAppControlPolicy({ status: 'published', mode: 'maintenance', revision: 0 }) === null, 'A published policy requires resolved revision metadata.');

  const storePolicy = published({
    mode: 'mandatory_store',
    android: {
      minimumApplicationVersion: '1.28.86',
      minimumVersionCode: 137,
      storeUrl: 'https://play.google.com/store/apps/details?id=test',
    },
  });
  check(evaluateAppControlRuntime(storePolicy, environment()).kind === 'mandatory_store', 'Android build below the minimum is blocked.');
  check(evaluateAppControlRuntime(storePolicy, environment({ buildNumber: 137 })).kind === 'allow', 'A release at the minimum remains usable.');

  const recommendation = published({
    mode: 'recommended',
    android: { latestApplicationVersion: '1.28.87', latestVersionCode: 137, storeUrl: 'https://play.google.com/store/apps/details?id=test' },
  });
  check(evaluateAppControlRuntime(recommendation, environment()).kind === 'recommended', 'A newer release produces a dismissible recommendation.');

  const maintenance = published({ mode: 'maintenance', web: { minimumPortalRevision: null, maintenanceEnabled: true }, message: { en: 'Maintenance', ar: '' } });
  check(evaluateAppControlRuntime(maintenance, environment()).kind === 'maintenance', 'Maintenance blocks a normal mobile session.');
  check(evaluateAppControlRuntime(maintenance, environment({ platform: 'web', role: 'operation' })).kind === 'maintenance', 'Maintenance applies to the web portal when enabled.');
  check(evaluateAppControlRuntime(maintenance, environment({ platform: 'web', role: 'owner' })).reason === 'owner_web_recovery', 'The verified Owner retains the web recovery path.');

  // App Control v2 core invariant: exact Update IDs never gate ordinary OTAs.
  const legacyExactPin = normalizePublishedAppControlPolicy({
    ...emptyPolicyDraft(),
    schemaVersion: 1,
    status: 'published',
    revision: 4,
    mode: 'mandatory_ota',
    android: {
      requiredRuntimeVersion: '1.28.86',
      requiredUpdateId: 'previous-update-id',
    },
  });
  check(evaluateAppControlRuntime(legacyExactPin, environment({ updateId: 'brand-new-eas-id' })).kind === 'allow', 'Legacy exact Update ID mismatch cannot block a v2 client.');

  const floor = Date.parse('2026-09-09T05:00:00Z');
  const otaFloorPolicy = published({
    mode: 'mandatory_ota',
    android: {
      requiredRuntimeVersion: '1.28.86',
      requiredUpdateId: 'ignored-legacy-pin',
      minimumOtaCreatedAt: floor,
      blockedUpdateIds: [],
      storeUrl: 'https://play.google.com/store/apps/details?id=test',
    },
  });
  check(evaluateAppControlRuntime(otaFloorPolicy, environment({ updateId: 'any-new-id', updateCreatedAt: floor + 1 })).kind === 'allow', 'Any compatible OTA at or above the timestamp floor is allowed regardless of Update ID.');
  check(evaluateAppControlRuntime(otaFloorPolicy, environment({ updateId: 'older-id', updateCreatedAt: floor - 1 })).reason === 'minimum_ota_required', 'An OTA below the configured timestamp floor is blocked.');
  check(evaluateAppControlRuntime(otaFloorPolicy, environment({ updateCreatedAt: null })).reason === 'ota_metadata_unavailable', 'Missing OTA timestamp metadata fails open instead of bricking the app.');
  check(evaluateAppControlRuntime(otaFloorPolicy, environment({ updateCreatedAt: floor - 1, emergencyLaunch: true })).reason === 'emergency_launch_recovery', 'Expo emergency recovery can never be blocked by App Control.');

  const blockPolicy = published({
    mode: 'mandatory_ota',
    android: {
      requiredRuntimeVersion: '1.28.86',
      minimumOtaCreatedAt: null,
      blockedUpdateIds: ['BAD-UPDATE-ID', 'bad-update-id'],
      storeUrl: 'https://play.google.com/store/apps/details?id=test',
    },
  });
  check(evaluateAppControlRuntime(blockPolicy, environment({ updateId: 'bad-update-id' })).reason === 'blocked_ota', 'Explicitly blocked OTA IDs are denied.');
  check(evaluateAppControlRuntime(blockPolicy, environment({ updateId: 'different-update-id' })).kind === 'allow', 'Unlisted OTA IDs remain allowed.');
  check(evaluateAppControlRuntime(otaFloorPolicy, environment({ runtimeVersion: '1.28.85', updateCreatedAt: floor - 1 })).reason === 'runtime_incompatible', 'A constrained OTA on an incompatible runtime uses the Store path.');

  const now = Date.now();
  const gracePolicy = published({ mode: 'maintenance', allowOfflineGrace: true, gracePeriodMinutes: 10 });
  check(evaluateAppControlRuntime(gracePolicy, environment(), { now, cachedAt: now - 60_000, remoteLoadFailed: true }).reason === 'offline_grace', 'Configured offline grace is bounded from the cache timestamp.');
  check(evaluateAppControlRuntime(gracePolicy, environment(), { now, cachedAt: now - 11 * 60_000, remoteLoadFailed: true }).kind === 'maintenance', 'Cached mandatory policy is enforced after offline grace expires.');
  const futurePolicy = published({ mode: 'maintenance', effectiveAt: now + 10_000, expiresAt: now + 20_000 });
  check(nextAppControlPolicyBoundary(futurePolicy, now) === now + 10_000, 'The one-shot timer uses the next policy boundary.');

  function memoryStorage(initial: Record<string, string> = {}) {
    const values = new Map(Object.entries(initial));
    return {
      values,
      getItem: async (key: string) => values.get(key) || null,
      setItem: async (key: string, value: string) => { values.set(key, value); },
    };
  }

  let checkCalls = 0;
  let fetchCalls = 0;
  let reloadCalls = 0;
  const storage = memoryStorage();
  const minimumOtaCreatedAt = Date.parse('2026-09-09T05:00:00Z');
  const otaDependencies = {
    policyRevision: 4,
    minimumOtaCreatedAt,
    blockedUpdateIds: ['blocked-candidate'],
    currentUpdateId: 'current-update',
    currentUpdateCreatedAt: minimumOtaCreatedAt - 1,
    updatesEnabled: true,
    emergencyLaunch: false,
    storage,
    checkForUpdate: async () => {
      checkCalls += 1;
      return { isAvailable: true, manifest: { id: 'qualifying-update', createdAt: '2026-09-09T06:00:00Z' } };
    },
    fetchUpdate: async () => {
      fetchCalls += 1;
      return { isNew: true, manifest: { id: 'qualifying-update', createdAt: '2026-09-09T06:00:00Z' } };
    },
    reload: async () => { reloadCalls += 1; },
  };
  const otaResult = await runMandatoryAppControlOta(otaDependencies);
  check(otaResult.category === 'reload_requested', 'A qualifying mandatory OTA is fetched and reloaded.');
  check(checkCalls === 1 && fetchCalls === 1 && reloadCalls === 1, 'Mandatory OTA performs one check, one fetch, and one reload.');
  check(storage.values.has(APP_CONTROL_OTA_STORAGE_KEY), 'Reload-loop marker is persisted before reload.');
  const guardedResult = await runMandatoryAppControlOta(otaDependencies);
  check(guardedResult.category === 'loop_guarded' && checkCalls === 1, 'The same policy requirement and running update cannot reload-loop.');

  const blockedCandidateResult = await runMandatoryAppControlOta({
    ...otaDependencies,
    policyRevision: 5,
    storage: memoryStorage(),
    checkForUpdate: async () => ({ isAvailable: true, manifest: { id: 'blocked-candidate', createdAt: '2026-09-09T07:00:00Z' } }),
  });
  check(blockedCandidateResult.category === 'ineligible_update', 'A fetched/check candidate on the blocklist is never activated.');

  const staleCandidateResult = await runMandatoryAppControlOta({
    ...otaDependencies,
    policyRevision: 6,
    storage: memoryStorage(),
    checkForUpdate: async () => ({ isAvailable: true, manifest: { id: 'stale-candidate', createdAt: '2026-09-09T04:00:00Z' } }),
  });
  check(staleCandidateResult.category === 'ineligible_update', 'A candidate older than the configured floor is never activated.');

  const singleFlightStorage = memoryStorage();
  let releaseCheck: (() => void) | null = null;
  let markCheckStarted: (() => void) | null = null;
  const checkStarted = new Promise<void>((resolve) => { markCheckStarted = resolve; });
  let concurrentChecks = 0;
  const concurrent = createMandatoryAppControlOtaSingleFlight();
  const concurrentDependencies = {
    ...otaDependencies,
    policyRevision: 7,
    storage: singleFlightStorage,
    checkForUpdate: async () => {
      concurrentChecks += 1;
      await new Promise<void>((resolve) => {
        releaseCheck = resolve;
        markCheckStarted?.();
      });
      return { isAvailable: true, manifest: { id: 'qualifying-update', createdAt: '2026-09-09T06:00:00Z' } };
    },
  };
  const concurrentRequests = Array.from({ length: 100 }, () => concurrent.run(concurrentDependencies));
  await checkStarted;
  releaseCheck?.();
  await Promise.all(concurrentRequests);
  check(concurrentChecks === 1, 'One hundred callers share one mandatory OTA operation.');

  const providerSource = read('app/appControl/AppControlRuntimeProvider.tsx');
  const serviceSource = read('app/appControl/appControlService.ts');
  const appSource = read('App.tsx');
  const nativeScreen = read('app/appControl/AppControlScreen.tsx');
  const webScreen = read('app/appControl/AppControlScreen.web.tsx');
  check(providerSource.includes("session.verificationStatus === 'verified'"), 'Runtime policy waits for verified session identity.');
  check(providerSource.includes('requestSequenceRef'), 'Stale policy responses are ignored after account or session changes.');
  check(providerSource.includes('clearPublishedAppControlPolicyCache(previousAccount)'), 'Account switching clears the previous runtime cache.');
  check(providerSource.includes('Updates.createdAt') && providerSource.includes('Updates.isEmergencyLaunch'), 'Runtime environment includes OTA creation time and emergency recovery state.');
  check(!providerSource.includes('requiredUpdateId: native.requiredUpdateId'), 'Runtime provider no longer passes an exact OTA pin to the mandatory updater.');
  check(nativeScreen.includes('Minimum OTA Created At') && nativeScreen.includes('Blocked Update IDs'), 'Native App Control exposes the v2 OTA floor and blocklist.');
  check(webScreen.includes('Minimum OTA Created At') && webScreen.includes('Blocked Update IDs'), 'Web App Control exposes the v2 OTA floor and blocklist.');
  check(!providerSource.includes('onSnapshot(') && !serviceSource.includes('onSnapshot('), 'Runtime policy adds no Firestore listener.');
  check((serviceSource.match(/getDocFromServer\(reference\)/g) || []).length === 1, 'Runtime policy uses one authoritative document read implementation.');
  check(appSource.includes('<AppSessionProvider') && appSource.includes('<AppControlRuntimeProvider>'), 'App Control runs inside the existing verified session provider.');
  check(appSource.includes('loadForceUpdateState()'), 'The existing production Store update path remains present.');
  check(read('app/updates/UpdateManagerProvider.tsx').includes('createStartupUpdateSingleFlight'), 'The approved startup OTA manager remains unchanged and single-flight.');

  console.log(`App Control v2 runtime smoke passed: ${assertions} assertions.`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
