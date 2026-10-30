import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  biometricFailureMessage,
  biometricPreferenceKey,
  shouldLockAfterHydration,
  shouldLockForAppState,
} from '../app/security/biometricPolicy';

const root = process.cwd();
let passed = 0;

function source(relativePath: string) {
  return fs.readFileSync(path.join(root, relativePath), 'utf8');
}

function test(name: string, run: () => void) {
  run();
  passed += 1;
  console.log(`PASS ${name}`);
}

test('preference is scoped by authenticated account on this device', () => {
  assert.notEqual(biometricPreferenceKey('uid-a'), biometricPreferenceKey('uid-b'));
  assert.match(biometricPreferenceKey('uid-a'), /uid-a$/);
});

test('iOS active to inactive to background transition locks once', () => {
  assert.equal(shouldLockForAppState({ previousState: 'active', nextState: 'inactive', enabled: true, eligible: true, biometricActionInFlight: false }), false);
  assert.equal(shouldLockForAppState({ previousState: 'inactive', nextState: 'background', enabled: true, eligible: true, biometricActionInFlight: false }), true);
  assert.equal(shouldLockForAppState({ previousState: 'background', nextState: 'background', enabled: true, eligible: true, biometricActionInFlight: false }), false);
});

test('disabled, ineligible, and active biometric operations do not create a new lock', () => {
  assert.equal(shouldLockForAppState({ previousState: 'active', nextState: 'background', enabled: false, eligible: true, biometricActionInFlight: false }), false);
  assert.equal(shouldLockForAppState({ previousState: 'active', nextState: 'background', enabled: true, eligible: false, biometricActionInFlight: false }), false);
  assert.equal(shouldLockForAppState({ previousState: 'active', nextState: 'background', enabled: true, eligible: true, biometricActionInFlight: true }), false);
});

test('cached boot locks once while a fresh password sign-in is not challenged immediately', () => {
  assert.equal(shouldLockAfterHydration({ enabled: true, initialAccountHydration: true }), true);
  assert.equal(shouldLockAfterHydration({ enabled: true, initialAccountHydration: false }), false);
  assert.equal(shouldLockAfterHydration({ enabled: false, initialAccountHydration: true }), false);

  const app = source('App.tsx');
  assert.match(app, /if \(booting\)[\s\S]*<AppSessionProvider initialUser=\{initialUser\}/);
});

test('cancellation and lockout produce retryable user messages', () => {
  assert.match(biometricFailureMessage('user_cancel'), /DutySync password/i);
  assert.match(biometricFailureMessage('lockout'), /device credential/i);
  assert.match(biometricFailureMessage('passcode_not_set'), /passcode\/PIN/i);
});

test('native runtime keeps strong biometrics and enables system device-credential fallback', () => {
  const runtime = source('app/security/biometricRuntime.native.ts');
  assert.match(runtime, /disableDeviceFallback:\s*false/);
  assert.match(runtime, /fallbackLabel:\s*'Use Passcode'/);
  assert.match(runtime, /biometricsSecurityLevel:\s*'strong'/);
  assert.match(runtime, /BIOMETRIC_STRONG/);
  assert.match(runtime, /SecurityLevel\.SECRET/);
  assert.match(runtime, /deviceCredentialAvailable/);
});

test('TypeScript and platform runtimes expose one complete contract', () => {
  for (const relativePath of [
    'app/security/biometricRuntime.ts',
    'app/security/biometricRuntime.native.ts',
    'app/security/biometricRuntime.web.ts',
  ]) {
    const runtime = source(relativePath);
    assert.match(runtime, /getBiometricAvailability/);
    assert.match(runtime, /authenticateWithBiometrics/);
  }
});

test('provider is wired inside the authenticated session boundary', () => {
  const app = source('App.tsx');
  assert.match(app, /<AppSessionProvider[\s\S]*<BiometricLockProvider[\s\S]*<AppControlRuntimeProvider/);
  assert.match(app, /<\/AppControlRuntimeProvider>[\s\S]*<\/BiometricLockProvider>[\s\S]*<\/AppSessionProvider>/);
});

test('security UI is unavailable in Demo and View As', () => {
  const profile = source('app/ProfileScreen.tsx');
  const detail = source('app/ProfileGroupDetailScreen.tsx');
  assert.match(profile, /key:\s*'security'[\s\S]*visible:\s*!demo\s*&&\s*!session\.isViewAsActive/);
  assert.match(detail, /case 'security'[\s\S]*demo \|\| session\.isViewAsActive/);
  assert.match(detail, /groupKey === 'security'[\s\S]*biometric\.refreshAvailability\(\)/);
});

test('password fallback signs out and can explicitly exit View As', () => {
  const context = source('app/security/BiometricLockContext.tsx');
  const session = source('app/session/AppSessionContext.tsx');
  assert.match(context, /signOutSafely\(\{ force: true \}\)/);
  assert.match(session, /force && isViewAsRuntimeActive\(\)/);
  assert.match(session, /exitViewAs\(\)/);
});

test('Security UI explains biometric-first secure unlock with device credential fallback', () => {
  const profileDetail = source('app/ProfileGroupDetailScreen.tsx');
  const context = source('app/security/BiometricLockContext.tsx');
  assert.match(profileDetail, /Secure App Unlock/);
  assert.match(profileDetail, /device credential fallback/);
  assert.match(profileDetail, /DutySync never receives your biometric, PIN, pattern, password, or device passcode/);
  assert.match(context, /Use DutySync password instead/);
  assert.match(context, /Unlock securely/);
});

test('biometric preference adds no Firestore or Functions operations', () => {
  const biometricFiles = fs.readdirSync(path.join(root, 'app/security'))
    .filter((file) => /^biometric/i.test(file));
  assert.deepEqual(
    [...biometricFiles].sort(),
    [
      'BiometricLockContext.tsx',
      'biometricPolicy.ts',
      'biometricRuntime.native.ts',
      'biometricRuntime.ts',
      'biometricRuntime.web.ts',
      'biometricTypes.ts',
    ].sort(),
  );
  const combined = biometricFiles.map((file) => source(path.join('app/security', file))).join('\n');
  assert.doesNotMatch(combined, /firebase\/firestore|firebase\/functions|httpsCallable|setDoc|addDoc|updateDoc|deleteDoc|onSnapshot/);
});

test('Expo config and package use the SDK 54 compatible module', () => {
  const appJson = JSON.parse(source('app.json'));
  const packageJson = JSON.parse(source('package.json'));
  const plugin = appJson.expo.plugins.find((item: unknown) => Array.isArray(item) && item[0] === 'expo-local-authentication');
  assert.ok(plugin);
  assert.match(plugin[1].faceIDPermission, /DutySync.*Face ID/);
  assert.equal(packageJson.dependencies['expo-local-authentication'], '~17.0.9');
});

console.log(`Biometric app unlock smoke: ${passed}/${passed} passed`);
