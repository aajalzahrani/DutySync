import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState } from 'react-native';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { collection, doc, getDoc, getDocs, limit, query, where } from 'firebase/firestore';

import { auth, db } from '../firebaseConfig';
import { clearDeletedAccountLocalData } from '../accountDeletionService';
import { canonicalEmployeeId, evaluateEffectiveEmployeeAccess } from '../employeeAccess';
import { isDemoUser } from '../demoData';
import {
  shouldClearProductionSession,
  shouldPersistProductionSession,
} from '../demo/demoSessionBoundary';
import { clearManagedEmployeeScopeCache } from '../managerScope';
import { getRoleCapabilities, normalizeRole, type CanonicalRole, type RoleCapabilities } from '../roles';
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

export type SessionVerificationStatus = 'loading' | 'verified' | 'stale_offline' | 'signed_out' | 'blocked';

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
  viewAsLabel: string;
  viewAsKey: string;
  startViewAsRole: (role: CanonicalRole) => void;
  startViewAsEmployee: (user: any) => void;
  refreshSession: () => Promise<any | null>;
  setSessionUser: (user: any | null, status?: SessionVerificationStatus) => Promise<void>;
  signOutSafely: (options?: { force?: boolean }) => Promise<void>;
  completeAccountDeletionLocally: () => Promise<void>;
};

const AppSessionContext = createContext<AppSessionValue | null>(null);

async function loadEmployeeForSession(cachedUser: any, authUid: string) {
  if (authUid) {
    const byUid = await getDocs(query(collection(db, 'employees'), where('authUid', '==', authUid), limit(1)));
    if (!byUid.empty) {
      const match = byUid.docs[0];
      return { id: match.id, ...(match.data() as any) };
    }
  }
  const cachedAuthUid = String(cachedUser?.authUid || '').trim();
  if (cachedAuthUid && cachedAuthUid !== authUid) return null;
  const directIds = Array.from(new Set([cachedUser?.id, cachedUser?.employeeIdNormalized, cachedUser?.employeeId].map((value) => String(value || '').trim()).filter(Boolean)));
  for (const id of directIds) {
    const snap = await getDoc(doc(db, 'employees', id));
    if (snap.exists()) return { id: snap.id, ...(snap.data() as any) };
  }
  return null;
}

export function AppSessionProvider({ initialUser, initialStatus, children }: { initialUser?: any; initialStatus?: SessionVerificationStatus; children: React.ReactNode }) {
  const [currentUser, setCurrentUser] = useState<any | null>(initialUser || null);
  const [verificationStatus, setVerificationStatus] = useState<SessionVerificationStatus>(initialStatus || (initialUser ? 'verified' : 'signed_out'));
  const [viewAsState, setViewAsState] = useState<ViewAsState | null>(null);
  const latestUserRef = useRef(currentUser);
  const refreshInFlightRef = useRef<Promise<any | null> | null>(null);
  const lastForegroundRefreshRef = useRef(initialStatus === 'verified' ? Date.now() : 0);
  const initialAuthStateHandledRef = useRef(false);

  useEffect(() => { latestUserRef.current = currentUser; }, [currentUser]);

  const exitViewAs = useCallback(() => {
    setViewAsState(null);
    setViewAsRuntimeState(null);
  }, []);

  const setSessionUser = useCallback(async (user: any | null, status?: SessionVerificationStatus) => {
    const previousUser = latestUserRef.current;
    const previousAccount = String(previousUser?.authUid || '').trim();
    const nextAccount = String(user?.authUid || '').trim();
    if (!user || (previousAccount && previousAccount !== nextAccount)) clearAppControlCache();
    if (!user || (previousAccount && previousAccount !== nextAccount)) exitViewAs();
    latestUserRef.current = user;
    setCurrentUser(user);
    setVerificationStatus(status || (user ? 'verified' : 'signed_out'));
    if (shouldPersistProductionSession(user)) {
      await AsyncStorage.setItem('currentUser', JSON.stringify(user));
    } else if (!user && shouldClearProductionSession(previousUser)) {
      await AsyncStorage.removeItem('currentUser');
    }
  }, [exitViewAs]);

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
    if (force && isViewAsRuntimeActive()) exitViewAs();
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
    await setSessionUser(null, 'signed_out');
  }, [exitViewAs, setSessionUser]);

  const completeAccountDeletionLocally = useCallback(async () => {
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
    await setSessionUser(null, 'signed_out').catch(async () => {
      latestUserRef.current = null;
      setCurrentUser(null);
      setVerificationStatus('signed_out');
      await AsyncStorage.removeItem('currentUser').catch(() => null);
    });
  }, [setSessionUser]);

  useEffect(() => onAuthStateChanged(auth, (authUser) => {
    if (!authUser) {
      exitViewAs();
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
  }), [exitViewAs, initialStatus, refreshSession]);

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
  const canUseViewAs = verificationStatus === 'verified'
    && canonicalRole === 'owner'
    && !isDemoUser(currentUser)
    && isViewAsOwnerEmail(auth.currentUser?.email);

  const startViewAsRole = useCallback((role: CanonicalRole) => {
    if (!canUseViewAs || !currentUser) return;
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
    setViewAsState(next);
    setViewAsRuntimeState({
      active: true,
      mode: next.mode,
      role: next.role,
      employeeDocumentId: next.employeeDocumentId,
      employeeId,
      label: next.label,
    });
  }, [canUseViewAs, currentUser, employeeId]);

  const startViewAsEmployee = useCallback((target: any) => {
    if (!canUseViewAs || !target) return;
    let targetEmployeeId = '';
    try {
      targetEmployeeId = canonicalEmployeeId(target?.employeeIdNormalized || target?.employeeId || target?.id);
    } catch {
      return;
    }
    const targetDocumentId = String(target?.employeeDocumentId || target?.documentId || target?.id || '').trim();
    if (!targetDocumentId || !targetEmployeeId) return;
    const normalizedRole = normalizeRole(target?.role);
    const user = {
      ...target,
      employeeDocumentId: targetDocumentId,
      employeeId: targetEmployeeId,
      employeeIdNormalized: targetEmployeeId,
      role: normalizedRole,
    };
    const label = String(target?.fullName || target?.employeeName || targetEmployeeId).trim();
    const next: ViewAsState = {
      mode: 'employee',
      role: normalizedRole,
      user,
      label,
      employeeDocumentId: targetDocumentId,
    };
    setViewAsState(next);
    setViewAsRuntimeState({
      active: true,
      mode: next.mode,
      role: next.role,
      employeeDocumentId: next.employeeDocumentId,
      employeeId: targetEmployeeId,
      label: next.label,
    });
  }, [canUseViewAs]);

  const viewerUser = viewAsState?.user || currentUser;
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
    isDemo: isDemoUser(currentUser),
    viewerUser,
    viewerEmployeeId,
    viewerCanonicalRole,
    isViewAsActive: !!viewAsState,
    canUseViewAs,
    viewAsLabel: viewAsState?.label || '',
    viewAsKey: viewAsState ? `view-as:${viewAsState.mode}:${viewAsState.employeeDocumentId}:${viewAsState.role}` : 'real-user',
    startViewAsRole,
    startViewAsEmployee,
    refreshSession,
    setSessionUser,
    signOutSafely,
    completeAccountDeletionLocally,
  }), [canUseViewAs, canonicalRole, capabilities, completeAccountDeletionLocally, currentUser, effectiveAccess, employeeId, refreshSession, setSessionUser, signOutSafely, startViewAsEmployee, startViewAsRole, verificationStatus, viewAsState, viewerCanonicalRole, viewerEmployeeId, viewerUser]);

  return <AppSessionContext.Provider value={value}>{children}</AppSessionContext.Provider>;
}

export function useAppSession() {
  const value = useContext(AppSessionContext);
  if (!value) throw new Error('useAppSession must be used inside AppSessionProvider.');
  return value;
}
