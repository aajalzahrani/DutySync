import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Application from 'expo-application';
import * as Updates from 'expo-updates';
import React, { createContext, type PropsWithChildren, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '../icons/DutySyncIonicons';

import { useAppSession } from '../session/AppSessionContext';
import { colors } from '../theme';
import { createMandatoryAppControlOtaSingleFlight, type MandatoryOtaResult } from './appControlMandatoryOta';
import {
  evaluateAppControlRuntime,
  nextAppControlPolicyBoundary,
  type AppControlRuntimeDecision,
  type AppControlRuntimeEnvironment,
  type AppControlPlatform,
} from './appControlRuntimeCore';
import {
  clearPublishedAppControlPolicyCache,
  loadPublishedAppControlPolicy,
} from './appControlService';
import type { AppControlPolicy } from './appControlTypes';
import { policyReadiness } from './appControlStartup';

type RuntimeContextValue = Readonly<{
  policy: AppControlPolicy | null;
  decision: AppControlRuntimeDecision;
  refreshing: boolean;
  refresh: () => Promise<void>;
}>;

const emptyDecision: AppControlRuntimeDecision = {
  kind: 'allow',
  policy: null,
  reason: 'no_active_policy',
  message: '',
  storeUrl: '',
};

const AppControlRuntimeContext = createContext<RuntimeContextValue>({
  policy: null,
  decision: emptyDecision,
  refreshing: false,
  refresh: async () => undefined,
});

const otaOperation = createMandatoryAppControlOtaSingleFlight();

function normalizedPlatform(): AppControlPlatform {
  if (Platform.OS === 'ios') return 'ios';
  if (Platform.OS === 'android') return 'android';
  return 'web';
}

function currentEnvironment(role: string): AppControlRuntimeEnvironment {
  const build = Number(Application.nativeBuildVersion || 0);
  const updateCreatedAt = Updates.createdAt instanceof Date ? Updates.createdAt.getTime() : null;
  return {
    platform: normalizedPlatform(),
    role,
    applicationVersion: String(Application.nativeApplicationVersion || '0').trim(),
    buildNumber: Number.isSafeInteger(build) && build >= 0 ? build : 0,
    runtimeVersion: String(Updates.runtimeVersion || '').trim(),
    updateId: String(Updates.updateId || '').trim(),
    updateCreatedAt: Number.isFinite(Number(updateCreatedAt)) ? Number(updateCreatedAt) : null,
    emergencyLaunch: Updates.isEmergencyLaunch === true,
    portalRevision: 1,
  };
}

function recommendedDismissalKey(accountKey: string, revision: number) {
  return `dutysync:app-control-recommended:v1:${accountKey}:${revision}`;
}

function displayMessage(decision: AppControlRuntimeDecision) {
  return decision.message || (
    decision.kind === 'maintenance'
      ? 'DutySync is temporarily unavailable for scheduled maintenance.'
      : decision.kind === 'mandatory_ota'
        ? 'A required DutySync update is ready to install.'
        : 'A newer DutySync release is required to continue.'
  );
}

function RuntimeButton({ title, icon, secondary, disabled, onPress }: {
  title: string;
  icon: any;
  secondary?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.appControlRuntime);
  const styles = appearance.styles;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, secondary && styles.buttonSecondary, disabled && styles.buttonDisabled]}
    >
      <Ionicons name={icon} size={18} color={secondary ? appearance.color(colors.text, 'text') : '#FFFFFF'} />
      <Text style={[styles.buttonText, secondary && styles.buttonTextSecondary]}>{title}</Text>
    </Pressable>
  );
}

function BlockingPolicyScreen({
  decision,
  otaResult,
  otaBusy,
  onRetry,
}: {
  decision: AppControlRuntimeDecision;
  otaResult: MandatoryOtaResult | null;
  otaBusy: boolean;
  onRetry: () => void;
}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.appControlRuntime);
  const styles = appearance.styles;
  const maintenance = decision.kind === 'maintenance';
  const ota = decision.kind === 'mandatory_ota';

  const [storeOpenFailed, setStoreOpenFailed] = useState(false);

  async function openStore() {
    if (!decision.storeUrl) return;
    setStoreOpenFailed(false);
    try {
      await Linking.openURL(decision.storeUrl);
    } catch {
      setStoreOpenFailed(true);
    }
  }

  return (
    <View style={styles.blockingScreen}>
      <View style={styles.blockingCard}>
        <View style={styles.iconWrap}>
          <Ionicons name={maintenance ? 'construct-outline' : ota ? 'cloud-download-outline' : 'storefront-outline'} size={38} color={appearance.color(colors.coral, 'accent')} />
        </View>
        <Text style={styles.kicker}>DUTYSYNC</Text>
        <Text style={styles.blockingTitle}>{maintenance ? 'Maintenance' : ota ? 'Update Required' : 'New Version Required'}</Text>
        <Text style={styles.message}>{displayMessage(decision)}</Text>
        {storeOpenFailed && decision.storeUrl ? <Text accessibilityLiveRegion="polite" style={styles.statusText}>The app store could not be opened. Check your connection and try again.</Text> : null}
        {ota && otaBusy ? <View style={styles.progressRow}><ActivityIndicator color={appearance.color(colors.coral, 'accent')} /><Text style={styles.progressText}>Installing update</Text></View> : null}
        {ota && otaResult && otaResult.category !== 'reload_requested' ? <Text style={styles.statusText}>The required update could not be verified. Try again when your connection is stable.</Text> : null}
        <View style={styles.buttonRow}>
          {!maintenance && decision.storeUrl ? <RuntimeButton title="Open Store" icon="open-outline" onPress={() => void openStore()} /> : null}
          {!maintenance ? <RuntimeButton title={otaBusy ? 'Checking' : 'Retry'} icon="refresh" secondary disabled={otaBusy} onPress={onRetry} /> : null}
        </View>
      </View>
    </View>
  );
}

export function AppControlRuntimeProvider({ children }: PropsWithChildren) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.appControlRuntime);
  const styles = appearance.styles;
  const session = useAppSession();
  const accountKey = String(session.authUid || '').trim();
  const authorizedSession = Boolean(
    accountKey
    && session.verificationStatus === 'verified'
    && session.effectiveAccess?.allowed
    && !session.isDemo,
  );
  const [policy, setPolicy] = useState<AppControlPolicy | null>(null);
  const [cachedAt, setCachedAt] = useState<number | null>(null);
  const [failedAccount, setFailedAccount] = useState('');
  const [verifiedAccount, setVerifiedAccount] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [recommendedDismissed, setRecommendedDismissed] = useState(false);
  const [otaBusy, setOtaBusy] = useState(false);
  const [otaResult, setOtaResult] = useState<MandatoryOtaResult | null>(null);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const requestSequenceRef = useRef(0);
  const previousAccountRef = useRef('');

  const role = String(session.canonicalRole || session.currentUser?.role || '').trim().toLowerCase();
  const environment = useMemo(() => currentEnvironment(role), [role]);
  const readiness = policyReadiness(authorizedSession ? accountKey : '', verifiedAccount, failedAccount);
  const decision = useMemo(
    () => readiness === 'verified' ? evaluateAppControlRuntime(policy, environment, { cachedAt, now: clockNow }) : emptyDecision,
    [readiness, cachedAt, clockNow, environment, policy],
  );

  const refresh = useCallback(async () => {
    if (!authorizedSession) return;
    const requestSequence = ++requestSequenceRef.current;
    setRefreshing(true);
    if (failedAccount === accountKey) setVerifiedAccount('');
    setFailedAccount('');
    try {
      const next = await loadPublishedAppControlPolicy(accountKey);
      if (requestSequence !== requestSequenceRef.current) return;
      setPolicy(next);
      setVerifiedAccount(accountKey);
      setCachedAt(next ? Date.now() : null);
      setFailedAccount('');
    } catch {
      if (requestSequence !== requestSequenceRef.current) return;
      setFailedAccount(accountKey);
    } finally {
      if (requestSequence === requestSequenceRef.current) setRefreshing(false);
    }
  }, [accountKey, authorizedSession, failedAccount]);

  useEffect(() => {
    if (decision.kind !== 'mandatory_store' || environment.platform === 'web' || refreshing) return;
    let previousState = AppState.currentState;
    const subscription = AppState.addEventListener('change', (nextState) => {
      const returning = previousState !== 'active' && nextState === 'active';
      previousState = nextState;
      if (returning) void refresh();
    });
    return () => subscription.remove();
  }, [decision.kind, environment.platform, refresh, refreshing]);

  useEffect(() => {
    const boundary = nextAppControlPolicyBoundary(policy, clockNow);
    if (!boundary) return;
    const delay = Math.min(Math.max(boundary - Date.now() + 50, 50), 2_147_000_000);
    const timer = setTimeout(() => setClockNow(Date.now()), delay);
    return () => clearTimeout(timer);
  }, [clockNow, policy]);

  useEffect(() => {
    const previousAccount = previousAccountRef.current;
    previousAccountRef.current = accountKey;
    if (previousAccount && previousAccount !== accountKey) void clearPublishedAppControlPolicyCache(previousAccount);

    const requestSequence = ++requestSequenceRef.current;
    setPolicy(null);
    setVerifiedAccount('');
    setCachedAt(null);
    setFailedAccount('');
    setRecommendedDismissed(false);
    setOtaResult(null);
    setOtaBusy(false);
    setClockNow(Date.now());

    if (!authorizedSession) {
      setRefreshing(false);
      return;
    }
    let active = true;

    void (async () => {
      if (!active || requestSequence !== requestSequenceRef.current) return;
      setRefreshing(true);
      try {
        const remote = await loadPublishedAppControlPolicy(accountKey);
        if (!active || requestSequence !== requestSequenceRef.current) return;
        setPolicy(remote);
        setVerifiedAccount(accountKey);
        setCachedAt(remote ? Date.now() : null);
        setFailedAccount('');
      } catch {
        if (!active || requestSequence !== requestSequenceRef.current) return;
        setFailedAccount(accountKey);
      } finally {
        if (active && requestSequence === requestSequenceRef.current) setRefreshing(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [accountKey, authorizedSession]);

  useEffect(() => {
    let active = true;
    const revision = Number(decision.policy?.revision || 0);
    if (decision.kind !== 'recommended' || !revision || !accountKey) {
      setRecommendedDismissed(false);
      return;
    }
    if (session.isViewAsActive) {
      setRecommendedDismissed(false);
      return;
    }
    void AsyncStorage.getItem(recommendedDismissalKey(accountKey, revision)).then((value) => {
      if (active) setRecommendedDismissed(value === 'dismissed');
    }).catch(() => null);
    return () => {
      active = false;
    };
  }, [accountKey, decision.kind, decision.policy?.revision, session.isViewAsActive]);

  const runMandatoryOta = useCallback(async () => {
    if (decision.kind !== 'mandatory_ota' || !decision.policy) return;
    const native = environment.platform === 'ios' ? decision.policy.ios : decision.policy.android;
    const operationAccount = accountKey;
    setOtaBusy(true);
    setOtaResult(null);
    const result = await otaOperation.run({
      policyRevision: decision.policy.revision,
      minimumOtaCreatedAt: native.minimumOtaCreatedAt,
      blockedUpdateIds: native.blockedUpdateIds,
      currentUpdateId: environment.updateId,
      currentUpdateCreatedAt: environment.updateCreatedAt,
      updatesEnabled: Updates.isEnabled,
      emergencyLaunch: Updates.isEmergencyLaunch,
      storage: AsyncStorage,
      checkForUpdate: Updates.checkForUpdateAsync,
      fetchUpdate: Updates.fetchUpdateAsync,
      reload: Updates.reloadAsync,
    });
    if (operationAccount === previousAccountRef.current && requestSequenceRef.current > 0) {
      setOtaResult(result);
      setOtaBusy(false);
    }
  }, [accountKey, decision, environment]);

  useEffect(() => {
    if (decision.kind === 'mandatory_ota') void runMandatoryOta();
  }, [decision.kind, decision.policy?.revision, runMandatoryOta]);

  const context = useMemo<RuntimeContextValue>(
    () => ({ policy: readiness === 'verified' ? policy : null, decision, refreshing, refresh }),
    [decision, policy, readiness, refresh, refreshing],
  );

  if (readiness === 'checking' || readiness === 'unavailable') {
    const checking = readiness === 'checking' || refreshing;
    return (
      <AppControlRuntimeContext.Provider value={context}>
        <View style={styles.blockingScreen}>
          <View style={styles.blockingCard} accessibilityLiveRegion="polite">
            {checking ? <ActivityIndicator color={appearance.color(colors.coral, 'accent')} /> : null}
            <Text style={styles.blockingTitle}>{checking ? 'Checking for updates' : 'Connection required'}</Text>
            {!checking ? <Text style={styles.message}>Connect to verify the current DutySync release policy.</Text> : null}
            {!checking ? <RuntimeButton title="Retry" icon="refresh" onPress={() => void refresh()} /> : null}
          </View>
        </View>
      </AppControlRuntimeContext.Provider>
    );
  }

  if (decision.kind === 'maintenance' || decision.kind === 'mandatory_store' || decision.kind === 'mandatory_ota') {
    return (
      <AppControlRuntimeContext.Provider value={context}>
        <BlockingPolicyScreen decision={decision} otaResult={otaResult} otaBusy={otaBusy} onRetry={() => decision.kind === 'mandatory_ota' ? void runMandatoryOta() : void refresh()} />
      </AppControlRuntimeContext.Provider>
    );
  }

  async function dismissRecommended() {
    const revision = Number(decision.policy?.revision || 0);
    setRecommendedDismissed(true);
    if (session.isViewAsActive) return;
    if (accountKey && revision) await AsyncStorage.setItem(recommendedDismissalKey(accountKey, revision), 'dismissed').catch(() => null);
  }

  async function openRecommendedStore() {
    if (decision.storeUrl) await Linking.openURL(decision.storeUrl).catch(() => null);
  }

  return (
    <AppControlRuntimeContext.Provider value={context}>
      <View style={styles.appHost}>
        {children}
        {decision.kind === 'recommended' && !recommendedDismissed ? (
          <View style={styles.recommendedBanner}>
            <View style={styles.recommendedText}>
              <Text style={styles.recommendedTitle}>DutySync update available</Text>
              <Text numberOfLines={2} style={styles.recommendedMessage}>{displayMessage(decision)}</Text>
            </View>
            {decision.storeUrl ? <RuntimeButton title="Update" icon="open-outline" onPress={() => void openRecommendedStore()} /> : null}
            <Pressable accessibilityRole="button" accessibilityLabel="Dismiss update recommendation" onPress={() => void dismissRecommended()} style={styles.dismissButton}>
              <Ionicons name="close" size={20} color={appearance.color(colors.text, 'text')} />
            </Pressable>
          </View>
        ) : null}
      </View>
    </AppControlRuntimeContext.Provider>
  );
}

export function useAppControlRuntime() {
  return useContext(AppControlRuntimeContext);
}

const baseReviewedStyles = StyleSheet.create({
  appHost: { flex: 1 },
  blockingScreen: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: colors.cream },
  blockingCard: { width: '100%', maxWidth: 520, alignItems: 'center', gap: 12, padding: 24, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 8 },
  iconWrap: { width: 68, height: 68, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coralSoft, borderRadius: 8 },
  kicker: { color: colors.coral, fontSize: 10, fontWeight: '900' },
  blockingTitle: { color: colors.text, fontSize: 25, fontWeight: '900', textAlign: 'center' },
  message: { maxWidth: 420, color: colors.mutedText, fontSize: 14, lineHeight: 21, textAlign: 'center' },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  progressText: { color: colors.text, fontSize: 12, fontWeight: '800' },
  statusText: { maxWidth: 420, color: '#9B3A36', fontSize: 12, lineHeight: 18, textAlign: 'center' },
  buttonRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 6 },
  button: { minHeight: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 14, backgroundColor: colors.navy, borderRadius: 7 },
  buttonSecondary: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder },
  buttonDisabled: { opacity: 0.5 },
  buttonText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900' },
  buttonTextSecondary: { color: colors.text },
  recommendedBanner: { position: 'absolute', left: 16, right: 16, bottom: 18, maxWidth: 760, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 8, shadowColor: '#061B35', shadowOpacity: 0.15, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 8 },
  recommendedText: { flex: 1, minWidth: 0 },
  recommendedTitle: { color: colors.text, fontSize: 13, fontWeight: '900' },
  recommendedMessage: { color: colors.mutedText, fontSize: 11, lineHeight: 16, marginTop: 2 },
  dismissButton: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
});
