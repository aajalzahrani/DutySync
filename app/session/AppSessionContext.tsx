import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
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
  clearNotificationAccountState,
  disableCurrentNotificationDeviceForLogout,
} from '../notifications/deviceRegistration';
import { startPerformancePhase } from '../performance/performanceLogger';
import { clearAppControlCache } from '../appControl/appControlService';

export type SessionVerificationStatus = 'loading' | 'verified' | 'stale_offline' | 'signed_out' | 'blocked';

type AppSessionValue = {
  currentUser: any | null;
  employeeId: string;
  authUid: string;
  canonicalRole: CanonicalRole;
  capabilities: RoleCapabilities;
  effectiveAccess: ReturnType<typeof evaluateEffectiveEmployeeAccess> | null;
  verificationStatus: SessionVerificationStatus;
  isDemo: boolean;
  refreshSession: () => Promise<any | null>;
  setSessionUser: (user: any | null, status?: SessionVerificationStatus) => Promise<void>;
  signOutSafely: () => Promise<void>;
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
  const latestUserRef = useRef(currentUser);
  const refreshInFlightRef = useRef<Promise<any | null> | null>(null);
  const lastForegroundRefreshRef = useRef(initialStatus === 'verified' ? Date.now() : 0);
  const initialAuthStateHandledRef = useRef(false);

  useEffect(() => { latestUserRef.current = currentUser; }, [currentUser]);

  const setSessionUser = useCallback(async (user: any | null, status?: SessionVerificationStatus) => {
    const previousUser = latestUserRef.current;
    const previousAccount = String(previousUser?.authUid || '').trim();
    const nextAccount = String(user?.authUid || '').trim();
    if (!user || (previousAccount && previousAccount !== nextAccount)) clearAppControlCache();
    latestUserRef.current = user;
    setCurrentUser(user);
    setVerificationStatus(status || (user ? 'verified' : 'signed_out'));
    if (shouldPersistProductionSession(user)) {
      await AsyncStorage.setItem('currentUser', JSON.stringify(user));
    } else if (!user && shouldClearProductionSession(previousUser)) {
      await AsyncStorage.removeItem('currentUser');
    }
  }, []);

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

  const signOutSafely = useCallback(async () => {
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
  }, [setSessionUser]);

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
  }), [initialStatus, refreshSession]);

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
  const value = useMemo<AppSessionValue>(() => ({
    currentUser,
    employeeId,
    authUid: String(auth.currentUser?.uid || currentUser?.authUid || ''),
    canonicalRole,
    capabilities,
    effectiveAccess,
    verificationStatus,
    isDemo: isDemoUser(currentUser),
    refreshSession,
    setSessionUser,
    signOutSafely,
    completeAccountDeletionLocally,
  }), [canonicalRole, capabilities, completeAccountDeletionLocally, currentUser, effectiveAccess, employeeId, refreshSession, setSessionUser, signOutSafely, verificationStatus]);

  return <AppSessionContext.Provider value={value}>{children}</AppSessionContext.Provider>;
}

export function useAppSession() {
  const value = useContext(AppSessionContext);
  if (!value) throw new Error('useAppSession must be used inside AppSessionProvider.');
  return value;
}
