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
    applicationVersion: '1.28.84',
    buildNumber: 134,
    runtimeVersion: '1.28.84',
    updateId: 'current-update',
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
    minimumApplicationVersion: '1.28.84',
    minimumVersionCode: 135,
    storeUrl: 'https://play.google.com/store/apps/details?id=test',
  },
});
check(evaluateAppControlRuntime(storePolicy, environment()).kind === 'mandatory_store', 'Android build below the minimum is blocked.');
check(evaluateAppControlRuntime(storePolicy, environment({ buildNumber: 135 })).kind === 'allow', 'A release at the minimum remains usable.');

const recommendation = published({
  mode: 'recommended',
  android: { latestApplicationVersion: '1.28.85', latestVersionCode: 135, storeUrl: 'https://play.google.com/store/apps/details?id=test' },
});
check(evaluateAppControlRuntime(recommendation, environment()).kind === 'recommended', 'A newer release produces a dismissible recommendation.');

const maintenance = published({ mode: 'maintenance', web: { minimumPortalRevision: null, maintenanceEnabled: true }, message: { en: 'Maintenance', ar: '' } });
check(evaluateAppControlRuntime(maintenance, environment()).kind === 'maintenance', 'Maintenance blocks a normal mobile session.');
check(evaluateAppControlRuntime(maintenance, environment({ platform: 'web', role: 'operation' })).kind === 'maintenance', 'Maintenance applies to the web portal when enabled.');
check(evaluateAppControlRuntime(maintenance, environment({ platform: 'web', role: 'owner' })).reason === 'owner_web_recovery', 'The verified Owner retains the web recovery path.');

const otaPolicy = published({
  mode: 'mandatory_ota',
  android: { requiredRuntimeVersion: '1.28.84', requiredUpdateId: 'required-update', storeUrl: 'https://play.google.com/store/apps/details?id=test' },
});
check(evaluateAppControlRuntime(otaPolicy, environment()).kind === 'mandatory_ota', 'A missing compatible required OTA is blocked.');
check(evaluateAppControlRuntime(otaPolicy, environment({ updateId: 'required-update' })).kind === 'allow', 'The required OTA releases the gate after activation.');
check(evaluateAppControlRuntime(otaPolicy, environment({ runtimeVersion: '1.28.83' })).reason === 'runtime_incompatible', 'An incompatible runtime uses the Store path.');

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
const otaDependencies = {
  policyRevision: 4,
  requiredUpdateId: 'required-update',
  currentUpdateId: 'current-update',
  updatesEnabled: true,
  emergencyLaunch: false,
  storage,
  checkForUpdate: async () => { checkCalls += 1; return { isAvailable: true, manifest: { id: 'required-update' } }; },
  fetchUpdate: async () => { fetchCalls += 1; return { isNew: true, manifest: { id: 'required-update' } }; },
  reload: async () => { reloadCalls += 1; },
};
const otaResult = await runMandatoryAppControlOta(otaDependencies);
check(otaResult.category === 'reload_requested', 'The matching mandatory OTA is fetched and reloaded.');
check(checkCalls === 1 && fetchCalls === 1 && reloadCalls === 1, 'Mandatory OTA performs one check, one fetch, and one reload.');
check(storage.values.has(APP_CONTROL_OTA_STORAGE_KEY), 'Reload-loop marker is persisted before reload.');
const guardedResult = await runMandatoryAppControlOta(otaDependencies);
check(guardedResult.category === 'loop_guarded' && checkCalls === 1, 'The same policy and running update cannot reload-loop.');

const singleFlightStorage = memoryStorage();
let releaseCheck: (() => void) | null = null;
let markCheckStarted: (() => void) | null = null;
const checkStarted = new Promise<void>((resolve) => { markCheckStarted = resolve; });
let concurrentChecks = 0;
const concurrent = createMandatoryAppControlOtaSingleFlight();
const concurrentDependencies = {
  ...otaDependencies,
  storage: singleFlightStorage,
  checkForUpdate: async () => {
    concurrentChecks += 1;
    await new Promise<void>((resolve) => {
      releaseCheck = resolve;
      markCheckStarted?.();
    });
    return { isAvailable: true, manifest: { id: 'required-update' } };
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
check(providerSource.includes("session.verificationStatus === 'verified'"), 'Runtime policy waits for verified session identity.');
check(providerSource.includes('requestSequenceRef'), 'Stale policy responses are ignored after account or session changes.');
check(providerSource.includes('clearPublishedAppControlPolicyCache(previousAccount)'), 'Account switching clears the previous runtime cache.');
check(!providerSource.includes('onSnapshot(') && !serviceSource.includes('onSnapshot('), 'Runtime policy adds no Firestore listener.');
check((serviceSource.match(/getDocFromServer\(reference\)/g) || []).length === 1, 'Runtime policy uses one authoritative document read implementation.');
check(appSource.includes('<AppSessionProvider') && appSource.includes('<AppControlRuntimeProvider>'), 'App Control runs inside the existing verified session provider.');
check(appSource.includes('loadForceUpdateState()'), 'The existing production Store update path remains present.');
check(read('app/updates/UpdateManagerProvider.tsx').includes('createStartupUpdateSingleFlight'), 'The approved startup OTA manager remains unchanged and single-flight.');

console.log(`App Control runtime smoke passed: ${assertions} assertions.`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
