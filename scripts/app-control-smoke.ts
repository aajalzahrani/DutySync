import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

import { APP_CONTROL_POLICY_CONFIRMATION, compareSemanticVersions, emptyPolicyDraft, policyIsActive } from '../app/appControl/appControlPolicy';

const root = path.resolve(__dirname, '..');
const requireFromScript = createRequire(__filename);
const backend = requireFromScript(path.join(root, 'functions', 'appControl.js'));
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
let assertions = 0;

function check(value: unknown, message: string) {
  assert.ok(value, message);
  assertions += 1;
}

check(compareSemanticVersions('1.28.10', '1.28.9') > 0, 'Client semantic versions compare numerically.');
check(compareSemanticVersions('1.28.84', '1.28.84') === 0, 'Equal client versions compare equally.');
check(backend.compareVersions('1.30.0', '1.29.99') > 0, 'Backend semantic versions compare numerically.');
check(APP_CONTROL_POLICY_CONFIRMATION === backend.POLICY_CONFIRMATION, 'Client and backend confirmation contracts match.');

const offDraft = emptyPolicyDraft();
const normalizedOff = backend.normalizePolicyDraft(offDraft);
const offValidation = backend.validatePolicy(normalizedOff, []);
check(normalizedOff.schemaVersion === 2, 'Backend normalizes policy drafts to App Control schema v2.');
check(offValidation.valid, 'Off policy is valid without release fields.');
check(!policyIsActive({ ...offDraft, status: 'published' }), 'Off policy is not active.');
check(policyIsActive({ ...offDraft, status: 'published', mode: 'maintenance', effectiveAt: Date.now() - 1000, expiresAt: Date.now() + 1000 }), 'Scheduled active policy is detected.');
check(!policyIsActive({ ...offDraft, status: 'published', mode: 'maintenance', effectiveAt: Date.now() + 1000 }), 'Future policy remains inactive.');

const mandatoryStore = backend.normalizePolicyDraft({
  ...offDraft,
  mode: 'mandatory_store',
  ios: { minimumApplicationVersion: '1.28.84', minimumBuildNumber: 134, storeUrl: 'https://apps.apple.com/app/id123' },
  android: { minimumApplicationVersion: '1.28.84', minimumVersionCode: 134, storeUrl: 'https://play.google.com/store/apps/details?id=test' },
});
const mandatoryValidation = backend.validatePolicy(mandatoryStore, [
  { platform: 'ios', applicationVersion: '1.28.84', buildNumber: 134 },
  { platform: 'android', applicationVersion: '1.28.84', versionCode: 134 },
]);
check(mandatoryValidation.valid, 'Valid mandatory Store policy passes.');
check(mandatoryValidation.requiresCriticalConfirmation, 'Mandatory Store policy requires typed confirmation.');
const missingAndroidStore = backend.normalizePolicyDraft({
  ...mandatoryStore,
  android: { minimumVersionCode: 134 },
});
check(!backend.validatePolicy(missingAndroidStore).valid, 'An Android minimum requires its own Store link.');
const iosOnlyStore = backend.normalizePolicyDraft({ ...mandatoryStore, android: {} });
check(backend.validatePolicy(iosOnlyStore).valid, 'A Store link is optional on an unconstrained platform.');

const mandatoryOta = backend.normalizePolicyDraft({
  ...offDraft,
  mode: 'mandatory_ota',
  ios: {
    requiredRuntimeVersion: '1.28.86',
    requiredUpdateId: 'legacy-pin-must-be-cleared',
    minimumOtaCreatedAt: Date.parse('2026-09-09T05:00:00Z'),
    blockedUpdateIds: ['BAD-IOS-ID', 'bad-ios-id'],
  },
  android: {
    requiredRuntimeVersion: '1.28.86',
    requiredUpdateId: 'legacy-pin-must-be-cleared',
    minimumOtaCreatedAt: null,
    blockedUpdateIds: ['BAD-ANDROID-ID'],
  },
});
const mandatoryOtaValidation = backend.validatePolicy(mandatoryOta, []);
check(mandatoryOtaValidation.valid, 'Mandatory OTA v2 accepts timestamp floors and explicit blocklists.');
check(mandatoryOtaValidation.requiresCriticalConfirmation, 'Mandatory OTA v2 remains a critical policy.');
check(mandatoryOta.ios.requiredUpdateId === null && mandatoryOta.android.requiredUpdateId === null, 'Backend clears legacy exact Update ID pins on v2 draft normalization.');
check(mandatoryOta.ios.blockedUpdateIds.length === 1 && mandatoryOta.ios.blockedUpdateIds[0] === 'bad-ios-id', 'Backend canonicalizes and deduplicates blocked Update IDs.');

const emptyMandatoryOta = backend.validatePolicy(backend.normalizePolicyDraft({
  ...offDraft,
  mode: 'mandatory_ota',
  ios: { requiredRuntimeVersion: '1.28.86' },
  android: { requiredRuntimeVersion: '1.28.86' },
}), []);
check(!emptyMandatoryOta.valid, 'Mandatory OTA v2 cannot publish without a timestamp floor or blocklist.');

const missingRuntimeForConstraint = backend.validatePolicy(backend.normalizePolicyDraft({
  ...offDraft,
  mode: 'mandatory_ota',
  ios: { minimumOtaCreatedAt: Date.parse('2026-09-09T05:00:00Z') },
  android: {},
}), []);
check(!missingRuntimeForConstraint.valid, 'A constrained OTA platform requires an explicit runtime version.');

const excessiveMinimum = backend.validatePolicy(backend.normalizePolicyDraft({
  ...mandatoryStore,
  ios: { ...mandatoryStore.ios, minimumBuildNumber: 999 },
}), [{ platform: 'ios', applicationVersion: '1.28.84', buildNumber: 134 }]);
check(excessiveMinimum.warnings.length > 0, 'Minimum above known release produces a critical warning.');

assert.throws(() => backend.normalizePolicyDraft({ ...offDraft, mode: 'unknown' }), /invalid_policy_mode/);
assertions += 1;
assert.throws(() => backend.normalizePolicyDraft({ ...offDraft, ios: { storeUrl: 'http://unsafe.example' } }), /invalid_ios_store_url/);
assertions += 1;
assert.throws(() => backend.normalizeAdvertisement({ titleEn: 'Notice', platforms: ['web'], placements: ['home'], destinationUrl: 'javascript:alert(1)' }), /invalid_ad_destination_url/);
assertions += 1;

const advertisement = backend.normalizeAdvertisement({
  titleEn: 'Service notice',
  bodyEn: 'Scheduled maintenance.',
  platforms: ['web', 'ios'],
  placements: ['home'],
  allowedRoles: ['employee'],
  destinationUrl: 'https://example.test/notice',
});
check(advertisement.status === 'draft', 'Advertisement starts as a draft.');
check(advertisement.destinationUrl.startsWith('https://'), 'Advertisement destination is HTTPS.');

const serviceSource = read('app/appControl/appControlService.ts');
const backendSource = read('functions/appControl.js');
const indexSource = read('functions/index.js');
const screenSource = read('app/appControl/AppControlScreen.tsx');
const webScreenSource = read('app/appControl/AppControlScreen.web.tsx');
check(backendSource.includes('requiredUpdateId: null'), 'Backend v2 never persists a new exact Update ID pin.');
check(backendSource.includes('minimumOtaCreatedAt') && backendSource.includes('blockedUpdateIds'), 'Backend v2 persists OTA floor/blocklist constraints.');
check(screenSource.includes('Minimum OTA Created At') && !screenSource.includes('label="Required Update ID"'), 'Native App Control removes the exact-ID release control.');
check(webScreenSource.includes('Minimum OTA Created At') && !webScreenSource.includes('label="Required Update ID"'), 'Web App Control removes the exact-ID release control.');
for (const marker of ['setDoc(', 'addDoc(', 'updateDoc(', 'deleteDoc(', 'writeBatch(', 'runTransaction(']) {
  check(!serviceSource.includes(marker), `Client App Control service has no direct ${marker} mutation.`);
}
for (const callable of [
  'loadAppControl', 'saveAppControlDraft', 'validateAppControlDraft', 'previewAppControlImpact',
  'publishAppControlPolicy', 'rollbackAppControlPolicy', 'registerKnownAppRelease',
  'saveAdvertisementDraft', 'publishAdvertisement', 'pauseAdvertisement',
  'resumeAdvertisement', 'archiveAdvertisement', 'rollbackAdvertisement',
]) {
  check(indexSource.includes(callable), `${callable} is exported through the existing Functions runtime.`);
}
check(backendSource.includes('let employee = await findUniqueEmployee("authUid", uid);'), 'Backend resolves Owner from authenticated Firebase UID.');
check(backendSource.includes('db.collection("employees").where(field, "==", clean).limit(2).get()'), 'Backend employee identity resolver requires one unique Firestore employee match.');
check(backendSource.includes('evaluateEmployeeAccess(data, todayIsoRiyadh()).allowed'), 'Backend verifies dynamic employee access.');
check(backendSource.includes('normalizeRole(data.role) !== "owner"'), 'Backend enforces normalized Owner role.');
check(backendSource.includes('appControlAuditLogs'), 'Mutations create immutable audit records.');
const authorizedMatch = screenSource.match(/const\s+authorized\s*=\s*([^;]+);/);
check(!!authorizedMatch, 'Shared App Control screen declares an explicit authorization boundary.');
const authorizedExpression = authorizedMatch?.[1] || '';
check(authorizedExpression.includes("session.verificationStatus === 'verified'"), 'Shared App Control screen requires a verified session.');
check(authorizedExpression.includes('session.effectiveAccess?.allowed'), 'Shared App Control screen requires effective employee access.');
check(authorizedExpression.includes("session.viewerCanonicalRole === 'owner'"), 'Shared App Control screen requires the effective viewer role to be Owner.');
check(authorizedExpression.includes('!session.isDemo'), 'Shared App Control screen excludes Demo sessions.');
check(screenSource.includes('initialLoading'), 'Initial loading is separate from refresh.');
check(screenSource.includes('refreshing'), 'Refreshing preserves prior content.');

console.log(`App Control smoke passed: ${assertions} assertions.`);
