import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, View } from 'react-native';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';

import { auth, db } from '../firebaseConfig';
import { clearDeletedAccountLocalData } from '../accountDeletionService';
import { canonicalEmployeeId, evaluateEffectiveEmployeeAccess } from '../employeeAccess';
import { startFeatureGatesListener } from '../ownerFeatureGates';
import { isDemoUser } from '../demoData';
import { DEMO_PERSONAS } from '../demo/demoRepository';
import { resetDemoState } from '../demo/demoStore';
import {
  shouldClearProductionSession,
  shouldPersistProductionSession,
} from '../demo/demoSessionBoundary';
import { clearManagedEmployeeScopeCache } from '../managerScope';
import { resolveViewAsEmployeeSelection } from '../viewAs/viewAsSelectionPolicy';
import { getRoleCapabilities, normalizeRole, type CanonicalRole, type RoleCapabilities } from '../roles';
import { hasAcceptedCurrentPolicy } from '../policy';
import { colors } from '../theme';
import {
  isViewAsActive as isViewAsRuntimeActive,
  isViewAsOwnerEmail,
  setViewAsRuntimeState,
  type ViewAsMode,
} from '../viewAs/viewAsRuntime';
import {
  clearNotificationAccountState,
  disableCurrentNotificationDeviceForLogout,
} from '../notifications/deviceRegistration';
import { startPerformancePhase } from '../performance/performanceLogger';
import { clearAppControlCache } from '../appControl/appControlService';
import {
  clearDeviceAccountBindingRuntimeCache,
  ensureCurrentDeviceAccountBinding,
  isDeviceAccountBindingConflict,
} from '../security/deviceAccountBinding';
import {
  createExecutiveShowcaseSession,
  normalizeExecutiveShowcaseConfig,
  type ExecutiveShowcaseConfig,
  type ExecutiveShowcaseSession,
  type ExecutiveShowcaseSessionMode,
} from '../showcase/executiveShowcaseTypes';
import {
  clearActiveExecutiveShowcaseSession,
  executiveShowcaseDemoStateKey,
  executiveShowcaseRcaStateKey,
  loadActiveExecutiveShowcaseSession,
  persistActiveExecutiveShowcaseSession,
} from '../showcase/executiveShowcaseStorage';
import {
  executiveShowcaseEmployeeId,
  getAssignedExecutiveShowcaseConfig,
  isAssignedExecutiveShowcaseUser,
} from '../showcase/executiveShowcaseAssignment';
import { setExecutiveShowcaseRuntimeState } from '../showcase/executiveShowcaseRuntime';

export type SessionVerificationStatus = 'loading' | 'verified' | 'stale_offline' | 'signed_out' | 'blocked';

export type ViewAsStartResult = { ok: true } | { ok: false; message: string };

type ViewAsState = {
  mode: ViewAsMode;
  role: CanonicalRole;
  user: any;
  label: string;
  employeeDocumentId: string;
};

type AppSessionValue = {
  currentUser: any | null;
  employeeId: string;
  authUid: string;
  canonicalRole: CanonicalRole;
  capabilities: RoleCapabilities;
  effectiveAccess: ReturnType<typeof evaluateEffectiveEmployeeAccess> | null;
  verificationStatus: SessionVerificationStatus;
  isDemo: boolean;
  viewerUser: any | null;
  viewerEmployeeId: string;
  viewerCanonicalRole: CanonicalRole;
  isViewAsActive: boolean;
  canUseViewAs: boolean;
  isShowcaseActive: boolean;
  canUseExecutiveShowcase: boolean;
  showcaseConfig: ExecutiveShowcaseConfig | null;
  showcaseMode: ExecutiveShowcaseSessionMode | null;
  isAssignedShowcaseSession: boolean;
  showcaseSessionId: string;
  showcaseExpiresAt: number;
  showcaseRemainingMs: number;
  startExecutiveShowcase: (config: ExecutiveShowcaseConfig) => Promise<void>;
  exitExecutiveShowcase: () => Promise<void>;
  resetExecutiveShowcaseData: () => Promise<void>;
  viewAsLabel: string;
  viewAsKey: string;
  startViewAsRole: (role: CanonicalRole) => ViewAsStartResult;
  startViewAsEmployee: (user: any) => ViewAsStartResult;
  exitViewAs: () => void;
  refreshSession: () => Promise<any | null>;
  setSessionUser: (user: any | null, status?: SessionVerificationStatus) => Promise<void>;
  signOutSafely: (options?: { force?: boolean }) => Promise<void>;
  completeAccountDeletionLocally: () => Promise<void>;
};

const AppSessionContext = createContext<AppSessionValue | null>(null);

async function loadEmployeeForSession(cachedUser: any, authUid: string) {
  const uid = String(authUid || '').trim();
  if (!uid) return null;
  const cachedAuthUid = String(cachedUser?.authUid || '').trim();
  if (cachedAuthUid && cachedAuthUid !== uid) return null;
  const byUid = await getDocs(query(collection(db, 'employees'), where('authUid', '==', uid), limit(2)));
  if (byUid.size !== 1) return null;
  const match = byUid.docs[0];
  return { id: match.id, ...(match.data() as any) };
}


function executiveShowcaseAccountKey(user: any) {
  return String(
    auth.currentUser?.uid
      || user?.authUid
      || executiveShowcaseEmployeeId(user)
      || user?.id
      || '',
  ).trim();
}

function assignedShowcaseConfigWhenReady(user: any) {
  if (!user || user?.mustChangePassword === true || !hasAcceptedCurrentPolicy(user)) return null;
  return getAssignedExecutiveShowcaseConfig(user);
}

export function AppSessionProvider({ initialUser, initialStatus, children }: { initialUser?: any; initialStatus?: SessionVerificationStatus; children: React.ReactNode }) {
  const [currentUser, setCurrentUser] = useState<any | null>(initialUser || null);
  const [verificationStatus, setVerificationStatus] = useState<SessionVerificationStatus>(initialStatus || (initialUser ? 'verified' : 'signed_out'));
  const [viewAsState, setViewAsState] = useState<ViewAsState | null>(null);
  const [showcaseState, setShowcaseState] = useState<ExecutiveShowcaseSession | null>(() => {
    const config = initialStatus === 'verified' ? assignedShowcaseConfigWhenReady(initialUser) : null;
    const accountKey = config ? executiveShowcaseAccountKey(initialUser) : '';
    if (!config || !accountKey) return null;
    const provisional = createExecutiveShowcaseSession({ accountKey, mode: 'assigned_user', config });
    setExecutiveShowcaseRuntimeState({ active: true, sessionId: provisional.sessionId, expiresAt: provisional.expiresAt, config: provisional.config });
    return provisional;
  });
  const [showcaseHydrated, setShowcaseHydrated] = useState(() => !Boolean(initialStatus === 'verified' && assignedShowcaseConfigWhenReady(initialUser)));
  const [showcaseNow, setShowcaseNow] = useState(Date.now());
  const showcaseStateRef = useRef<ExecutiveShowcaseSession | null>(null);
  const latestUserRef = useRef(currentUser);
  const refreshInFlightRef = useRef<Promise<any | null> | null>(null);
  const lastForegroundRefreshRef = useRef(initialStatus === 'verified' ? Date.now() : 0);
  const initialAuthStateHandledRef = useRef(false);
  const previewOwnerUidRef = useRef('');

  useEffect(() => { latestUserRef.current = currentUser; }, [currentUser]);
  useEffect(() => { showcaseStateRef.current = showcaseState; }, [showcaseState]);

  const clearShowcaseRuntime = useCallback(async (session?: ExecutiveShowcaseSession | null) => {
    const active = session || showcaseStateRef.current;
    setExecutiveShowcaseRuntimeState(null);
    setShowcaseState(null);
    showcaseStateRef.current = null;
    resetDemoState();
    if (active) {
      await clearActiveExecutiveShowcaseSession(active.accountKey, active.sessionId).catch(() => null);
    }
  }, []);

  const activateShowcaseSession = useCallback((session: ExecutiveShowcaseSession) => {
    showcaseStateRef.current = session;
    setShowcaseState(session);
    setShowcaseNow(Date.now());
    setExecutiveShowcaseRuntimeState({ active: true, sessionId: session.sessionId, expiresAt: session.expiresAt, config: session.config });
  }, []);

  const createFreshAssignedShowcase = useCallback(async (user: any, config: ExecutiveShowcaseConfig, accountKey: string) => {
    const previous = await loadActiveExecutiveShowcaseSession(accountKey).catch(() => null);
    if (previous) await clearActiveExecutiveShowcaseSession(previous.accountKey, previous.sessionId).catch(() => null);
    resetDemoState();
    const next = createExecutiveShowcaseSession({ accountKey, mode: 'assigned_user', config });
    await persistActiveExecutiveShowcaseSession(next);
    activateShowcaseSession(next);
    return next;
  }, [activateShowcaseSession]);

  const ensureAssignedShowcase = useCallback(async (user: any) => {
    const config = assignedShowcaseConfigWhenReady(user);
    if (!config) return null;
    const accountKey = executiveShowcaseAccountKey(user);
    if (!accountKey) throw new Error('Could not resolve the assigned Executive Showcase account.');
    const stored = await loadActiveExecutiveShowcaseSession(accountKey).catch(() => null);
    if (stored && stored.mode === 'assigned_user' && stored.expiresAt > Date.now()) {
      activateShowcaseSession({ ...stored, config: normalizeExecutiveShowcaseConfig(config) });
      return stored;
    }
    return createFreshAssignedShowcase(user, config, accountKey);
  }, [activateShowcaseSession, createFreshAssignedShowcase]);

  const exitViewAs = useCallback(() => {
    previewOwnerUidRef.current = '';
    // Invalidate viewer-specific scope before restoring the real Owner view.
    clearManagedEmployeeScopeCache();
    setViewAsRuntimeState(null);
    setViewAsState(null);
  }, []);

  const setSessionUser = useCallback(async (user: any | null, status?: SessionVerificationStatus) => {
    const previousUser = latestUserRef.current;
    const previousAccount = String(previousUser?.authUid || executiveShowcaseEmployeeId(previousUser) || '').trim();
    const nextAccount = String(user?.authUid || executiveShowcaseEmployeeId(user) || '').trim();
    const accountChanged = Boolean(previousAccount && previousAccount !== nextAccount);
    if (!user || accountChanged) clearAppControlCache();
    if (!user || accountChanged) exitViewAs();
    if (!user || accountChanged) await clearShowcaseRuntime(showcaseStateRef.current);

    if (user && status !== 'blocked' && assignedShowcaseConfigWhenReady(user)) {
      await ensureAssignedShowcase(user);
    } else if (showcaseStateRef.current?.mode === 'assigned_user') {
      await clearShowcaseRuntime(showcaseStateRef.current);
    }

    latestUserRef.current = user;
    setCurrentUser(user);
    setVerificationStatus(status || (user ? 'verified' : 'signed_out'));
    setShowcaseHydrated(true);
    if (shouldPersistProductionSession(user)) {
      await AsyncStorage.setItem('currentUser', JSON.stringify(user));
    } else if (!user && shouldClearProductionSession(previousUser)) {
      await AsyncStorage.removeItem('currentUser');
    }
  }, [clearShowcaseRuntime, ensureAssignedShowcase, exitViewAs]);

  const refreshSession = useCallback(async () => {
    if (refreshInFlightRef.current) return refreshInFlightRef.current;
    const promise = (async () => {
      const performance = startPerformancePhase('app-session', 'employee-revalidation');
      const cached = latestUserRef.current;
      if (cached && isDemoUser(cached)) {
        setVerificationStatus('verified');
        performance.success({ source: 'demo' });
        return cached;
      }
      if (!auth.currentUser) {
        setVerificationStatus('signed_out');
        performance.success({ source: 'signed-out' });
        return null;
      }
      setVerificationStatus((current) => current === 'verified' ? current : 'loading');
      try {
        await ensureCurrentDeviceAccountBinding();
        const latest = await loadEmployeeForSession(cached, auth.currentUser.uid);
        if (!latest) {
          setVerificationStatus('blocked');
          performance.failure({ code: 'employee-not-found' });
          return null;
        }
        let employeeId = '';
        try {
          employeeId = canonicalEmployeeId(latest.employeeIdNormalized || latest.employeeId || latest.id);
        } catch {
          setVerificationStatus('blocked');
          performance.failure({ code: 'invalid-employee-id' });
          return null;
        }
        const effectiveAccess = evaluateEffectiveEmployeeAccess(latest);
        const employeeDocumentId = String(
          latest.employeeDocumentId || latest.documentId || latest.id || '',
        ).trim();
        const employeeIdExact = String(
          latest.employeeIdExact
            || latest.employeeIdRaw
            || latest.staffProfile?.employeeId
            || latest.employeeId
            || latest.id
            || '',
        ).trim().normalize('NFKC');
        const merged = {
          ...(cached || {}),
          ...latest,
          employeeId,
          employeeIdNormalized: employeeId,
          employeeDocumentId,
          employeeIdExact,
        };
        latestUserRef.current = merged;
        setCurrentUser(merged);
        setVerificationStatus(effectiveAccess.allowed ? 'verified' : 'blocked');
        await AsyncStorage.setItem('currentUser', JSON.stringify(merged));
        performance.success({ source: 'firestore', allowed: effectiveAccess.allowed });
        return merged;
      } catch (error) {
        performance.failure(error);
        console.log('Session revalidation warning:', error);
        if (isDeviceAccountBindingConflict(error)) {
          clearDeviceAccountBindingRuntimeCache();
          await signOut(auth).catch(() => null);
          latestUserRef.current = null;
          setCurrentUser(null);
          setVerificationStatus('signed_out');
          await AsyncStorage.removeItem('currentUser').catch(() => null);
          return null;
        }
        const authenticatedUid = String(auth.currentUser?.uid || '').trim();
        const cachedAuthUid = String(cached?.authUid || '').trim();
        const sameAccount = Boolean(cached && authenticatedUid && cachedAuthUid === authenticatedUid);
        if (sameAccount) {
          setVerificationStatus('stale_offline');
          return cached;
        }
        latestUserRef.current = null;
        setCurrentUser(null);
        setVerificationStatus(authenticatedUid ? 'blocked' : 'signed_out');
        return null;
      }
    })().finally(() => { refreshInFlightRef.current = null; });
    refreshInFlightRef.current = promise;
    return promise;
  }, []);

  const signOutSafely = useCallback(async (options?: { force?: boolean }) => {
    const force = options?.force === true;
    if (isViewAsRuntimeActive() && !force) {
      Alert.alert('View As is read-only', 'Exit View As before signing out of your real account.');
      return;
    }
    if (showcaseStateRef.current && !force) {
      Alert.alert('Executive Showcase is active', 'End the showcase before signing out of your real Owner account.');
      return;
    }
    if (force && isViewAsRuntimeActive()) exitViewAs();
    if (force && showcaseStateRef.current) await clearShowcaseRuntime(showcaseStateRef.current);
    const user = latestUserRef.current;
    if (isDemoUser(user)) {
      await setSessionUser(null, 'signed_out');
      return;
    }
    if (user && !isDemoUser(user) && auth.currentUser) {
      await disableCurrentNotificationDeviceForLogout(user).catch(() => null);
    }
    await Notifications.setBadgeCountAsync(0).catch(() => false);
    await clearNotificationAccountState().catch(() => null);
    clearManagedEmployeeScopeCache();
    await signOut(auth).catch((error) => console.log('Sign out warning:', error));
    clearDeviceAccountBindingRuntimeCache();
    await setSessionUser(null, 'signed_out');
  }, [clearShowcaseRuntime, exitViewAs, setSessionUser]);

  const completeAccountDeletionLocally = useCallback(async () => {
    if (showcaseStateRef.current) await clearShowcaseRuntime(showcaseStateRef.current);
    const user = latestUserRef.current;
    let employeeId = '';
    try {
      employeeId = canonicalEmployeeId(user?.employeeIdNormalized || user?.employeeId || user?.id);
    } catch {
      employeeId = String(user?.employeeIdNormalized || user?.employeeId || user?.id || '').trim();
    }
    await Notifications.setBadgeCountAsync(0).catch(() => false);
    await clearDeletedAccountLocalData(employeeId).catch(() => null);
    clearManagedEmployeeScopeCache();
    await signOut(auth).catch(() => null);
    clearDeviceAccountBindingRuntimeCache();
    await setSessionUser(null, 'signed_out').catch(async () => {
      latestUserRef.current = null;
      setCurrentUser(null);
      setVerificationStatus('signed_out');
      await AsyncStorage.removeItem('currentUser').catch(() => null);
    });
  }, [clearShowcaseRuntime, setSessionUser]);

  useEffect(() => startFeatureGatesListener(), []);

  useEffect(() => onAuthStateChanged(auth, (authUser) => {
    if (previewOwnerUidRef.current && authUser?.uid !== previewOwnerUidRef.current) {
      exitViewAs();
      latestUserRef.current = null;
      setCurrentUser(null);
      setVerificationStatus(authUser ? 'loading' : 'signed_out');
    }
    if (!authUser) {
      exitViewAs();
      if (showcaseStateRef.current) void clearShowcaseRuntime(showcaseStateRef.current);
      if (!isDemoUser(latestUserRef.current)) {
        setCurrentUser(null);
        setVerificationStatus('signed_out');
      }
      return;
    }
    if (!initialAuthStateHandledRef.current) {
      initialAuthStateHandledRef.current = true;
      const cachedAuthUid = String(latestUserRef.current?.authUid || '').trim();
      if (initialStatus === 'verified' && cachedAuthUid && cachedAuthUid === authUser.uid) {
        lastForegroundRefreshRef.current = Date.now();
        return;
      }
    }
    void refreshSession();
  }), [clearShowcaseRuntime, exitViewAs, initialStatus, refreshSession]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active' || !auth.currentUser) return;
      if (Date.now() - lastForegroundRefreshRef.current < 5 * 60 * 1000) return;
      lastForegroundRefreshRef.current = Date.now();
      void refreshSession();
    });
    return () => subscription.remove();
  }, [refreshSession]);

  const employeeId = useMemo(() => {
    try { return canonicalEmployeeId(currentUser?.employeeIdNormalized || currentUser?.employeeId || currentUser?.id); } catch { return ''; }
  }, [currentUser]);
  const canonicalRole = normalizeRole(currentUser?.role);
  const capabilities = getRoleCapabilities(canonicalRole);
  const effectiveAccess = currentUser ? evaluateEffectiveEmployeeAccess(currentUser) : null;
  const canUseExecutiveShowcase = verificationStatus === 'verified'
    && canonicalRole === 'owner'
    && !isDemoUser(currentUser)
    && !viewAsState
    && !showcaseState;

  const startExecutiveShowcase = useCallback(async (config: ExecutiveShowcaseConfig) => {
    const realUser = latestUserRef.current;
    if (!realUser || normalizeRole(realUser?.role) !== 'owner' || isDemoUser(realUser) || verificationStatus !== 'verified' || viewAsState) {
      throw new Error('A verified real Owner session is required to start Executive Showcase.');
    }
    const accountKey = executiveShowcaseAccountKey(realUser);
    if (!accountKey) throw new Error('Could not resolve the Owner account for this showcase.');
    const next = createExecutiveShowcaseSession({
      accountKey,
      mode: 'owner_preview',
      config: normalizeExecutiveShowcaseConfig(config),
    });
    resetDemoState();
    await persistActiveExecutiveShowcaseSession(next);
    activateShowcaseSession(next);
  }, [activateShowcaseSession, verificationStatus, viewAsState]);

  const exitExecutiveShowcase = useCallback(async () => {
    await clearShowcaseRuntime(showcaseStateRef.current);
  }, [clearShowcaseRuntime]);

  const resetExecutiveShowcaseData = useCallback(async () => {
    const active = showcaseStateRef.current;
    if (!active) return;
    await AsyncStorage.multiRemove([
      executiveShowcaseDemoStateKey(active.sessionId),
      executiveShowcaseRcaStateKey(active.sessionId),
    ]).catch(() => null);
    resetDemoState();
  }, []);

  const rotateAssignedExecutiveShowcase = useCallback(async () => {
    const active = showcaseStateRef.current;
    if (!active || active.mode !== 'assigned_user') return;
    // Never drop an already-isolated assigned session into Production mid-login.
    // If the Owner changed the entitlement while this session is open, that change
    // takes effect on the next real sign-in; the current sandbox stays isolated.
    const config = assignedShowcaseConfigWhenReady(latestUserRef.current) || active.config;
    await clearActiveExecutiveShowcaseSession(active.accountKey, active.sessionId).catch(() => null);
    resetDemoState();
    const next = createExecutiveShowcaseSession({ accountKey: active.accountKey, mode: 'assigned_user', config });
    await persistActiveExecutiveShowcaseSession(next);
    activateShowcaseSession(next);
  }, [activateShowcaseSession]);

  const canUseViewAs = verificationStatus === 'verified'
    && canonicalRole === 'owner'
    && !isDemoUser(currentUser)
    && !showcaseState
    && isViewAsOwnerEmail(auth.currentUser?.email);

  useEffect(() => {
    let active = true;
    const assignedConfig = verificationStatus === 'verified' ? assignedShowcaseConfigWhenReady(currentUser) : null;
    if (!assignedConfig || !currentUser) {
      setShowcaseHydrated(true);
      return () => { active = false; };
    }
    const accountKey = executiveShowcaseAccountKey(currentUser);
    if (!accountKey) {
      setShowcaseHydrated(true);
      return () => { active = false; };
    }
    void loadActiveExecutiveShowcaseSession(accountKey).then(async (stored) => {
      if (!active) return;
      if (stored && stored.mode === 'assigned_user' && stored.expiresAt > Date.now()) {
        activateShowcaseSession({ ...stored, config: normalizeExecutiveShowcaseConfig(assignedConfig) });
      } else {
        if (stored) await clearActiveExecutiveShowcaseSession(stored.accountKey, stored.sessionId).catch(() => null);
        if (!active) return;
        await createFreshAssignedShowcase(currentUser, assignedConfig, accountKey);
      }
    }).finally(() => {
      if (active) setShowcaseHydrated(true);
    });
    return () => { active = false; };
  }, [activateShowcaseSession, createFreshAssignedShowcase, currentUser?.accessExperience, currentUser?.authUid, currentUser?.employeeId, currentUser?.employeeIdNormalized, currentUser?.executiveShowcase, verificationStatus]);

  useEffect(() => {
    let active = true;
    if (verificationStatus !== 'verified' || canonicalRole !== 'owner' || isDemoUser(currentUser) || viewAsState || isAssignedExecutiveShowcaseUser(currentUser)) return () => { active = false; };
    const accountKey = executiveShowcaseAccountKey(currentUser);
    if (!accountKey) return () => { active = false; };
    void loadActiveExecutiveShowcaseSession(accountKey).then(async (stored) => {
      if (!active || !stored || stored.mode !== 'owner_preview') return;
      if (stored.expiresAt <= Date.now()) {
        await clearActiveExecutiveShowcaseSession(stored.accountKey, stored.sessionId).catch(() => null);
        return;
      }
      activateShowcaseSession(stored);
    });
    return () => { active = false; };
  }, [activateShowcaseSession, canonicalRole, currentUser?.authUid, currentUser?.employeeId, currentUser?.id, verificationStatus, viewAsState]);

  useEffect(() => {
    if (!showcaseState) return;
    let rotating = false;
    const tick = () => {
      const now = Date.now();
      setShowcaseNow(now);
      if (showcaseState.expiresAt > now || rotating) return;
      rotating = true;
      if (showcaseState.mode === 'assigned_user') {
        void rotateAssignedExecutiveShowcase().finally(() => { rotating = false; });
      } else {
        void clearShowcaseRuntime(showcaseState).finally(() => { rotating = false; });
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [clearShowcaseRuntime, rotateAssignedExecutiveShowcase, showcaseState]);

  const startViewAsRole = useCallback((role: CanonicalRole): ViewAsStartResult => {
    if (!canUseViewAs || !currentUser) return { ok: false, message: 'Preview is unavailable right now.' };
    if (!auth.currentUser?.uid || currentUser.authUid !== auth.currentUser.uid) return { ok: false, message: 'Preview is unavailable right now.' };
    previewOwnerUidRef.current = auth.currentUser.uid;
    const normalizedRole = normalizeRole(role);
    const user = { ...currentUser, role: normalizedRole };
    const label = normalizedRole.replace(/_/g, ' ');
    const next: ViewAsState = {
      mode: 'role',
      role: normalizedRole,
      user,
      label: label.split(/\s+/).map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(' '),
      employeeDocumentId: String(currentUser?.employeeDocumentId || currentUser?.documentId || currentUser?.id || '').trim(),
    };
    clearManagedEmployeeScopeCache();
    setViewAsRuntimeState({
      active: true,
      mode: next.mode,
      role: next.role,
      employeeDocumentId: next.employeeDocumentId,
      employeeId,
      label: next.label,
    });
    setViewAsState(next);
    return { ok: true };
  }, [canUseViewAs, currentUser, employeeId]);

  const startViewAsEmployee = useCallback((target: any): ViewAsStartResult => {
    if (!canUseViewAs || !target) return { ok: false, message: 'Preview is unavailable right now.' };
    if (!auth.currentUser?.uid || latestUserRef.current?.authUid !== auth.currentUser.uid) return { ok: false, message: 'Preview is unavailable right now.' };
    if (!evaluateEffectiveEmployeeAccess(target).allowed) {
      return { ok: false, message: 'This employee is not available for preview.' };
    }
    const selection = resolveViewAsEmployeeSelection(target);
    if (!selection) {
      return { ok: false, message: 'This employee record needs an ID before it can be previewed.' };
    }
    const normalizedRole = normalizeRole(target?.role);
    previewOwnerUidRef.current = auth.currentUser.uid;
    const user = {
      ...target,
      employeeDocumentId: selection.documentId,
      employeeId: selection.employeeId,
      employeeIdNormalized: selection.employeeId,
      role: normalizedRole,
    };
    const label = String(target?.fullName || target?.employeeName || selection.employeeId).trim();
    const next: ViewAsState = {
      mode: 'employee',
      role: normalizedRole,
      user,
      label,
      employeeDocumentId: selection.documentId,
    };
    clearManagedEmployeeScopeCache();
    setViewAsRuntimeState({
      active: true,
      mode: next.mode,
      role: next.role,
      employeeDocumentId: next.employeeDocumentId,
      employeeId: selection.employeeId,
      label: next.label,
    });
    setViewAsState(next);
    return { ok: true };
  }, [canUseViewAs]);

  const showcaseUser = showcaseState ? { ...DEMO_PERSONAS.line_manager, isShowcase: true } : null;
  const viewerUser = showcaseUser || viewAsState?.user || currentUser;
  const viewerEmployeeId = useMemo(() => {
    try { return canonicalEmployeeId(viewerUser?.employeeIdNormalized || viewerUser?.employeeId || viewerUser?.id); } catch { return ''; }
  }, [viewerUser]);
  const viewerCanonicalRole = normalizeRole(viewerUser?.role);
  const value = useMemo<AppSessionValue>(() => ({
    currentUser,
    employeeId,
    authUid: String(auth.currentUser?.uid || currentUser?.authUid || ''),
    canonicalRole,
    capabilities,
    effectiveAccess,
    verificationStatus,
    isDemo: isDemoUser(viewerUser),
    viewerUser,
    viewerEmployeeId,
    viewerCanonicalRole,
    isViewAsActive: !!viewAsState,
    canUseViewAs,
    isShowcaseActive: !!showcaseState,
    canUseExecutiveShowcase,
    showcaseConfig: showcaseState?.config || null,
    showcaseMode: showcaseState?.mode || null,
    isAssignedShowcaseSession: showcaseState?.mode === 'assigned_user',
    showcaseSessionId: showcaseState?.sessionId || '',
    showcaseExpiresAt: showcaseState?.expiresAt || 0,
    showcaseRemainingMs: showcaseState ? Math.max(0, showcaseState.expiresAt - showcaseNow) : 0,
    startExecutiveShowcase,
    exitExecutiveShowcase,
    resetExecutiveShowcaseData,
    viewAsLabel: viewAsState?.label || '',
    viewAsKey: showcaseState ? `executive-showcase:${showcaseState.sessionId}` : viewAsState ? `view-as:${viewAsState.mode}:${viewAsState.employeeDocumentId}:${viewAsState.role}` : 'real-user',
    startViewAsRole,
    startViewAsEmployee,
    exitViewAs,
    refreshSession,
    setSessionUser,
    signOutSafely,
    completeAccountDeletionLocally,
  }), [canUseExecutiveShowcase, canUseViewAs, canonicalRole, capabilities, completeAccountDeletionLocally, currentUser, effectiveAccess, employeeId, exitExecutiveShowcase, refreshSession, resetExecutiveShowcaseData, setSessionUser, showcaseNow, showcaseState, signOutSafely, startExecutiveShowcase, startViewAsEmployee, startViewAsRole, exitViewAs, verificationStatus, viewAsState, viewerCanonicalRole, viewerEmployeeId, viewerUser]);

  if (!showcaseHydrated) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.cream }}>
        <ActivityIndicator color={colors.coral} />
      </View>
    );
  }

  return <AppSessionContext.Provider value={value}>{children}</AppSessionContext.Provider>;
}

export function useAppSession() {
  const value = useContext(AppSessionContext);
  if (!value) throw new Error('useAppSession must be used inside AppSessionProvider.');
  return value;
}
