import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { isDemoUser } from '../demoData';
import { startPerformancePhase } from '../performance/performanceLogger';
import Ionicons from '../icons/DutySyncIonicons';
import { useAppSession } from '../session/AppSessionContext';
import { colors, shadow } from '../theme';
import {
  biometricFailureMessage,
  biometricPreferenceKey,
  shouldLockAfterHydration,
  shouldLockForAppState,
} from './biometricPolicy';
import {
  authenticateWithBiometrics,
  getBiometricAvailability,
  type BiometricAvailability,
} from './biometricRuntime';
import type { BiometricChangeResult } from './biometricTypes';

type BiometricLockValue = {
  hydrated: boolean;
  enabled: boolean;
  locked: boolean;
  busy: boolean;
  availability: BiometricAvailability;
  setEnabled: (nextEnabled: boolean) => Promise<BiometricChangeResult>;
  testUnlock: () => Promise<BiometricChangeResult>;
  refreshAvailability: () => Promise<BiometricAvailability>;
};

const unavailable: BiometricAvailability = {
  supported: false,
  enrolled: false,
  strongEnough: false,
  deviceCredentialAvailable: false,
  label: 'Secure device unlock',
  reason: 'unavailable',
};

const BiometricLockContext = createContext<BiometricLockValue | null>(null);

function availabilityMessage(availability: BiometricAvailability) {
  if (Platform.OS === 'web') return 'Secure app unlock is available on iPhone and Android.';
  if (availability.reason === 'not_enrolled') {
    return 'Set up Face ID, Touch ID, fingerprint, or a secure device passcode/PIN in your device settings first.';
  }
  if (availability.reason === 'weak_only') {
    return 'Set up a secure device PIN, pattern, password, or a strong biometric method first.';
  }
  if (availability.reason === 'no_hardware') {
    return 'Set up a secure device passcode, PIN, pattern, or password first.';
  }
  return 'Secure device authentication is temporarily unavailable.';
}

export function BiometricLockProvider({
  children,
  onSignedOut,
}: {
  children: React.ReactNode;
  onSignedOut?: () => void;
}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.biometric);
  const s = appearance.styles;
  const session = useAppSession();
  const accountId = String(session.authUid || session.currentUser?.authUid || '').trim();
  const eligibleAccount = Boolean(accountId && session.currentUser && !isDemoUser(session.currentUser) && Platform.OS !== 'web');
  const [hydrated, setHydrated] = useState(false);
  const [enabled, setEnabledState] = useState(false);
  const [locked, setLocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [appState, setAppState] = useState(AppState.currentState);
  const [availability, setAvailability] = useState<BiometricAvailability>(unavailable);
  const [unlockError, setUnlockError] = useState('');
  const accountIdRef = useRef(accountId);
  const eligibleRef = useRef(eligibleAccount);
  const enabledRef = useRef(enabled);
  const busyRef = useRef(false);
  const accountEpochRef = useRef(0);
  const initialHydrationRef = useRef(true);
  const autoPromptedRef = useRef(false);
  const appStateRef = useRef(AppState.currentState);
  const actionInFlightRef = useRef<Promise<BiometricChangeResult> | null>(null);

  accountIdRef.current = accountId;
  eligibleRef.current = eligibleAccount;
  enabledRef.current = enabled;

  const setBusyState = useCallback((next: boolean) => {
    busyRef.current = next;
    setBusy(next);
  }, []);

  const isCurrentAccount = useCallback((capturedAccountId: string, capturedEpoch: number) => (
    capturedAccountId === accountIdRef.current
      && capturedEpoch === accountEpochRef.current
      && eligibleRef.current
  ), []);

  const refreshAvailability = useCallback(async () => {
    const capturedAccountId = accountIdRef.current;
    const capturedEpoch = accountEpochRef.current;
    const next = await getBiometricAvailability();
    if (isCurrentAccount(capturedAccountId, capturedEpoch)) setAvailability(next);
    return next;
  }, [isCurrentAccount]);

  const runExclusive = useCallback((action: () => Promise<BiometricChangeResult>) => {
    if (actionInFlightRef.current) return actionInFlightRef.current;
    setBusyState(true);
    const promise = action().finally(() => {
      if (actionInFlightRef.current === promise) actionInFlightRef.current = null;
      setBusyState(false);
    });
    actionInFlightRef.current = promise;
    return promise;
  }, [setBusyState]);

  const verifyBiometric = useCallback((promptMessage: string) => runExclusive(async () => {
    const capturedAccountId = accountIdRef.current;
    const capturedEpoch = accountEpochRef.current;
    const nextAvailability = await getBiometricAvailability();
    if (!isCurrentAccount(capturedAccountId, capturedEpoch)) {
      return { ok: false, message: 'Your session changed. Sign in and try again.' };
    }
    setAvailability(nextAvailability);
    if (nextAvailability.reason !== 'ready') {
      const message = availabilityMessage(nextAvailability);
      setUnlockError(message);
      return { ok: false, message };
    }
    const result = await authenticateWithBiometrics(promptMessage);
    if (!isCurrentAccount(capturedAccountId, capturedEpoch)) {
      return { ok: false, message: 'Your session changed. Sign in and try again.' };
    }
    if (result.success === false) {
      const message = biometricFailureMessage(result.error);
      setUnlockError(message);
      return { ok: false, message };
    }
    setUnlockError('');
    return { ok: true };
  }), [isCurrentAccount, runExclusive]);

  const unlock = useCallback(async (promptMessage = 'Unlock DutySync'): Promise<BiometricChangeResult> => {
    const result = await verifyBiometric(promptMessage);
    if (result.ok && eligibleRef.current) setLocked(false);
    return result;
  }, [verifyBiometric]);

  useEffect(() => {
    const capturedAccountId = accountId;
    const capturedEpoch = accountEpochRef.current + 1;
    accountEpochRef.current = capturedEpoch;
    const initialAccountHydration = initialHydrationRef.current;
    initialHydrationRef.current = false;
    let active = true;

    setHydrated(false);
    setEnabledState(false);
    setLocked(false);
    setUnlockError('');
    autoPromptedRef.current = false;

    async function hydrate() {
      if (!eligibleAccount) {
        if (active) {
          setAvailability(unavailable);
          setHydrated(true);
        }
        return;
      }
      const hydrationPerformance = startPerformancePhase('startup', 'security-hydration');
      let stored: string | null;
      let nextAvailability: BiometricAvailability;
      try {
        [stored, nextAvailability] = await Promise.all([
          AsyncStorage.getItem(biometricPreferenceKey(capturedAccountId)).catch(() => null),
          getBiometricAvailability(),
        ]);
        hydrationPerformance.success();
      } catch (error) {
        hydrationPerformance.failure(error);
        throw error;
      }
      if (!active || !isCurrentAccount(capturedAccountId, capturedEpoch)) return;
      const nextEnabled = stored === 'enabled';
      setAvailability(nextAvailability);
      setEnabledState(nextEnabled);
      setLocked(shouldLockAfterHydration({ enabled: nextEnabled, initialAccountHydration }));
      setHydrated(true);
    }

    void hydrate();
    return () => { active = false; };
  }, [accountId, eligibleAccount, isCurrentAccount]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      const previousState = appStateRef.current;
      appStateRef.current = nextState;
      setAppState(nextState);
      if (shouldLockForAppState({
        previousState,
        nextState,
        enabled: enabledRef.current,
        eligible: eligibleRef.current,
        biometricActionInFlight: busyRef.current,
      })) {
        autoPromptedRef.current = false;
        setUnlockError('');
        setLocked(true);
      }
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!hydrated || !enabled || !locked || busy || appState !== 'active' || autoPromptedRef.current) return;
    autoPromptedRef.current = true;
    void unlock('Unlock DutySync');
  }, [appState, busy, enabled, hydrated, locked, unlock]);

  const setEnabled = useCallback((nextEnabled: boolean) => runExclusive(async () => {
    const capturedAccountId = accountIdRef.current;
    const capturedEpoch = accountEpochRef.current;
    if (!capturedAccountId || !eligibleRef.current) {
      return { ok: false, message: Platform.OS === 'web' ? 'Secure app unlock is not available on web.' : 'Sign in to change this setting.' };
    }
    const nextAvailability = await getBiometricAvailability();
    if (!isCurrentAccount(capturedAccountId, capturedEpoch)) {
      return { ok: false, message: 'Your session changed. Sign in and try again.' };
    }
    setAvailability(nextAvailability);
    if (nextAvailability.reason !== 'ready') {
      return { ok: false, message: availabilityMessage(nextAvailability) };
    }
    const verification = await authenticateWithBiometrics(nextEnabled ? 'Turn on DutySync Secure App Unlock' : 'Turn off DutySync Secure App Unlock');
    if (!isCurrentAccount(capturedAccountId, capturedEpoch)) {
      return { ok: false, message: 'Your session changed. Sign in and try again.' };
    }
    if (verification.success === false) return { ok: false, message: biometricFailureMessage(verification.error) };
    try {
      if (nextEnabled) await AsyncStorage.setItem(biometricPreferenceKey(capturedAccountId), 'enabled');
      else await AsyncStorage.removeItem(biometricPreferenceKey(capturedAccountId));
      if (!isCurrentAccount(capturedAccountId, capturedEpoch)) {
        if (nextEnabled) await AsyncStorage.removeItem(biometricPreferenceKey(capturedAccountId)).catch(() => null);
        return { ok: false, message: 'Your session changed. Sign in and try again.' };
      }
      setEnabledState(nextEnabled);
      setLocked(false);
      setUnlockError('');
      autoPromptedRef.current = false;
      return { ok: true };
    } catch {
      return { ok: false, message: 'The biometric preference could not be saved on this device.' };
    }
  }), [isCurrentAccount, runExclusive]);

  const testUnlock = useCallback(async () => {
    if (!enabled) return { ok: false as const, message: 'Turn on secure app unlock first.' };
    return unlock('Verify DutySync Secure App Unlock');
  }, [availability.label, enabled, unlock]);

  const usePasswordInstead = useCallback(async () => {
    const capturedAccountId = accountIdRef.current;
    if (!capturedAccountId || busyRef.current) return;
    setBusyState(true);
    try {
      await AsyncStorage.removeItem(biometricPreferenceKey(capturedAccountId)).catch(() => null);
      setEnabledState(false);
      setLocked(false);
      setUnlockError('');
      await session.signOutSafely({ force: true });
      onSignedOut?.();
    } finally {
      setBusyState(false);
    }
  }, [onSignedOut, session, setBusyState]);

  const value = useMemo<BiometricLockValue>(() => ({
    hydrated,
    enabled,
    locked,
    busy,
    availability,
    setEnabled,
    testUnlock,
    refreshAvailability,
  }), [availability, busy, enabled, hydrated, locked, refreshAvailability, setEnabled, testUnlock]);

  const checkingSecurity = eligibleAccount && !hydrated;
  const showingLock = eligibleAccount && hydrated && enabled && locked;

  return (
    <BiometricLockContext.Provider value={value}>
      {children}
      {(checkingSecurity || showingLock) && (
        <View style={s.overlay} accessibilityViewIsModal>
          <View style={s.brandMark}>
            <Ionicons name="shield-checkmark-outline" size={30} color={appearance.color(colors.coral, 'accent')} />
          </View>
          <Text style={s.kicker}>DUTYSYNC SECURITY</Text>
          <Text style={s.title}>{checkingSecurity ? 'Checking Security' : 'App Locked'}</Text>
          {checkingSecurity ? (
            <ActivityIndicator style={s.checkingIndicator} color={appearance.color(colors.coral, 'accent')} />
          ) : (
            <>
              <Text style={s.subtitle}>
                {availability.strongEnough && availability.deviceCredentialAvailable
                  ? `Verify with ${availability.label} or your device credential to continue.`
                  : `Verify with ${availability.label} to continue.`}
              </Text>
              {!!unlockError && <Text style={s.errorText}>{unlockError}</Text>}
              <TouchableOpacity
                style={[s.primaryButton, busy && s.buttonDisabled]}
                activeOpacity={0.88}
                disabled={busy}
                onPress={() => { void unlock('Unlock DutySync'); }}
                accessibilityRole="button"
                accessibilityLabel="Unlock DutySync securely"
              >
                {busy ? <ActivityIndicator color={colors.white} /> : <Ionicons name="finger-print-outline" size={22} color={colors.white} />}
                <Text style={s.primaryButtonText}>{busy ? 'Verifying...' : 'Unlock securely'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={s.secondaryButton}
                activeOpacity={0.86}
                disabled={busy}
                onPress={() => { void usePasswordInstead(); }}
                accessibilityRole="button"
              >
                <Text style={s.secondaryButtonText}>Use DutySync password instead</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      )}
    </BiometricLockContext.Provider>
  );
}

export function useBiometricLock() {
  const value = useContext(BiometricLockContext);
  if (!value) throw new Error('useBiometricLock must be used inside BiometricLockProvider.');
  return value;
}

const baseReviewedStyles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 10000,
    elevation: 10000,
    backgroundColor: colors.cream,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  brandMark: {
    width: 64,
    height: 64,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    ...shadow.soft,
  },
  kicker: { marginTop: 20, color: colors.coral, fontSize: 11, fontWeight: '900', letterSpacing: 1.5 },
  title: { marginTop: 8, color: colors.navy, fontSize: 30, lineHeight: 36, fontWeight: '900', textAlign: 'center' },
  subtitle: { marginTop: 10, color: colors.mutedText, fontSize: 15, lineHeight: 22, fontWeight: '600', textAlign: 'center' },
  checkingIndicator: { marginTop: 24 },
  errorText: { marginTop: 12, maxWidth: 340, color: colors.coral, fontSize: 12, lineHeight: 18, fontWeight: '700', textAlign: 'center' },
  primaryButton: {
    marginTop: 28,
    width: '100%',
    maxWidth: 360,
    minHeight: 54,
    borderRadius: 18,
    backgroundColor: colors.navy,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    ...shadow.soft,
  },
  buttonDisabled: { opacity: 0.7 },
  primaryButtonText: { color: colors.white, fontSize: 15, fontWeight: '900' },
  secondaryButton: { marginTop: 12, minHeight: 44, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  secondaryButtonText: { color: colors.navy, fontSize: 14, fontWeight: '900' },
});
