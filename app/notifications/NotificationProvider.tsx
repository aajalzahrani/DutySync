import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, Platform } from 'react-native';
import { collection, getDocs, limit, onSnapshot, query, where } from 'firebase/firestore';

import { auth, db } from '../firebaseConfig';
import { useDemoMode } from '../demo/DemoModeContext';
import { evaluateEffectiveEmployeeAccess } from '../employeeAccess';
import { loadNotificationReadBatch } from '../firestoreReadPolicy';
import { shouldShowUserAlert } from '../notificationVisibility';
import { useAppSession } from '../session/AppSessionContext';
import { dataLoadErrorMessage } from '../dataLoading/dataLoadingCore';
import { startPerformancePhase } from '../performance/performanceLogger';
import {
  hasSeenNotificationPermissionExplanation,
  markNotificationPermissionExplanationSeen,
  notificationTokenChangeKey,
  registerCurrentNotificationDevice,
  setCurrentNotificationDeviceEnabled,
  type NotificationDeviceState,
} from './deviceRegistration';
import {
  buildCanonicalNotificationQuery,
  buildNotificationIdentityContext,
  CANONICAL_NOTIFICATION_PAGE_SIZE,
  compareNotificationsNewestFirst,
  exactNotificationEmployeeId,
  notificationMatchesIdentity,
  type NotificationIdentityContext,
} from './notificationQuery';
import { markNotificationReadOnce } from './notificationReadService';

export type NotificationItem = {
  id: string;
  notificationId: string;
  recipientEmployeeId: string;
  recipientAuthUid: string;
  recipientEmployeeDocumentId: string;
  recipientEmployeeIdExact: string;
  recipientIdentitySchemaVersion: number;
  userId: string;
  employeeId: string;
  type: string;
  title: string;
  message: string;
  status: string;
  relatedId: string;
  requestId: string;
  bookingId: string;
  swapId: string;
  eventId: string;
  activityId: string;
  sessionId: string;
  loadStatsDate: string;
  loadStatsShift: string;
  loadStatsGroup: string;
  loadStatsReminderStage: string;
  loadStatsReminderRun: string;
  personnelNotificationKind: string;
  personnelLane: string;
  personnelRequirementKey: string;
  personnelSubmissionId: string;
  personnelSubmissionKind: string;
  personnelFilter: string;
  expiryDate: string;
  queueCount: string;
  popupOnFirstAppEntry: boolean;
  entityId: string;
  entityType: string;
  targetId: string;
  targetType: string;
  targetRoute: string;
  isRead: boolean;
  createdAt?: any;
};

type NotificationContextValue = {
  notifications: NotificationItem[];
  unreadCount: number;
  loading: boolean;
  error: string;
  hasMore: boolean;
  currentDeviceState: NotificationDeviceState | null;
  markRead: (notificationId: string) => Promise<boolean>;
  loadMore: () => void;
  refresh: () => Promise<void>;
  refreshCurrentDevice: (requestPermission?: boolean) => Promise<NotificationDeviceState | null>;
  setDeviceEnabled: (enabled: boolean) => Promise<NotificationDeviceState | null>;
};

const NotificationContext = createContext<NotificationContextValue | null>(null);
const PAGE_SIZE = CANONICAL_NOTIFICATION_PAGE_SIZE;
const CACHE_PREFIX = 'dutysync:notifications:provider:v1';

function normalizeNotification(id: string, raw: any): NotificationItem {
  const requestId = String(raw?.requestId || '');
  const bookingId = String(raw?.bookingId || '');
  const swapId = String(raw?.swapId || '');
  const eventId = String(raw?.eventId || '');
  const activityId = String(raw?.activityId || '');
  const sessionId = String(raw?.sessionId || '');
  const entityId = String(raw?.entityId || raw?.targetId || raw?.relatedId || requestId || bookingId || swapId || eventId || sessionId || activityId || '');
  return {
    id,
    notificationId: String(raw?.notificationId || id),
    recipientEmployeeId: String(raw?.recipientEmployeeId || raw?.userId || raw?.employeeId || ''),
    recipientAuthUid: String(raw?.recipientAuthUid || ''),
    recipientEmployeeDocumentId: String(raw?.recipientEmployeeDocumentId || ''),
    recipientEmployeeIdExact: String(raw?.recipientEmployeeIdExact || ''),
    recipientIdentitySchemaVersion: Number(raw?.recipientIdentitySchemaVersion || 1),
    userId: String(raw?.userId || ''),
    employeeId: String(raw?.employeeId || ''),
    type: String(raw?.type || '').trim().toLowerCase(),
    title: String(raw?.title || 'Alert'),
    message: String(raw?.message || raw?.body || ''),
    status: String(raw?.status || '').trim().toLowerCase(),
    relatedId: String(raw?.relatedId || entityId),
    requestId,
    bookingId,
    swapId,
    eventId,
    activityId,
    sessionId,
    loadStatsDate: String(raw?.loadStatsDate || ''),
    loadStatsShift: String(raw?.loadStatsShift || '').toUpperCase(),
    loadStatsGroup: String(raw?.loadStatsGroup || '').toLowerCase(),
    loadStatsReminderStage: String(raw?.loadStatsReminderStage || '').toLowerCase(),
    loadStatsReminderRun: String(raw?.loadStatsReminderRun || ''),
    personnelNotificationKind: String(raw?.personnelNotificationKind || '').toLowerCase(),
    personnelLane: String(raw?.personnelLane || '').toLowerCase(),
    personnelRequirementKey: String(raw?.personnelRequirementKey || '').trim().toLowerCase(),
    personnelSubmissionId: String(raw?.personnelSubmissionId || '').trim(),
    personnelSubmissionKind: String(raw?.personnelSubmissionKind || '').trim().toLowerCase(),
    personnelFilter: String(raw?.personnelFilter || '').trim().toLowerCase(),
    expiryDate: String(raw?.expiryDate || ''),
    queueCount: String(raw?.queueCount || ''),
    popupOnFirstAppEntry: raw?.popupOnFirstAppEntry === true || String(raw?.popupOnFirstAppEntry || '').toLowerCase() === 'true',
    entityId,
    entityType: String(raw?.entityType || raw?.targetType || raw?.type || ''),
    targetId: String(raw?.targetId || entityId),
    targetType: String(raw?.targetType || raw?.entityType || raw?.type || ''),
    targetRoute: String(raw?.targetRoute || ''),
    isRead: raw?.isRead === true || raw?.read === true,
    createdAt: raw?.createdAt || null,
  };
}

function mergeNotifications(...groups: NotificationItem[][]) {
  const byId = new Map<string, NotificationItem>();
  groups.flat().forEach((item) => {
    if (item?.id && shouldShowUserAlert(item)) byId.set(item.id, item);
  });
  return Array.from(byId.values()).sort(compareNotificationsNewestFirst);
}

export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const {
    currentUser,
    employeeId,
    authUid,
    viewerUser,
    viewerEmployeeId,
    isViewAsActive,
    verificationStatus,
    isDemo,
  } = useAppSession();
  const demoMode = useDemoMode();
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pageLimit, setPageLimit] = useState(PAGE_SIZE);
  const [hasMore, setHasMore] = useState(false);
  const [currentDeviceState, setCurrentDeviceState] = useState<NotificationDeviceState | null>(null);
  const [notificationIdentity, setNotificationIdentity] = useState<NotificationIdentityContext | null>(null);
  const canonicalRowsRef = useRef<NotificationItem[]>([]);
  const canonicalReadyRef = useRef(false);
  const legacyRowsRef = useRef<NotificationItem[]>([]);
  const promptInFlightRef = useRef(false);
  const popupInFlightRef = useRef(false);
  const [appActiveEpoch, setAppActiveEpoch] = useState(0);

  const notificationUser = viewerUser || currentUser;
  const notificationEmployeeId = viewerEmployeeId || employeeId;
  const notificationAuthUid = isViewAsActive ? String(notificationUser?.authUid || '').trim() : authUid;
  const cacheKey = isViewAsActive
    ? `${CACHE_PREFIX}:view-as:${notificationUser?.employeeDocumentId || notificationUser?.id || notificationEmployeeId || 'preview'}`
    : `${CACHE_PREFIX}:${authUid || employeeId || 'signed-out'}`;
  const identitySourceKey = [
    notificationAuthUid,
    notificationUser?.employeeDocumentId || notificationUser?.employeeDocId || notificationUser?.documentId || notificationUser?.id || '',
    notificationUser?.employeeIdExact || notificationUser?.employeeIdRaw || notificationUser?.staffProfile?.employeeId || notificationUser?.employeeId || '',
    notificationEmployeeId,
    isViewAsActive ? 'view-as' : (isDemo ? 'demo' : 'production'),
  ].join('|');

  useEffect(() => {
    let active = true;
    if (!notificationEmployeeId || !notificationUser) {
      setNotificationIdentity(null);
      return () => { active = false; };
    }
    const base = buildNotificationIdentityContext(notificationUser, notificationAuthUid, notificationEmployeeId, isDemo);
    if (isDemo) {
      setNotificationIdentity(base);
      return () => { active = false; };
    }
    setNotificationIdentity(null);
    const performance = startPerformancePhase('notifications', 'identity-safety-check');
    void getDocs(query(
      collection(db, 'employeeNotificationIdentities'),
      where('employeeIdNormalized', '==', notificationEmployeeId),
      limit(3),
    )).then((snapshot) => {
      if (!active) return;
      const activeExactIds = new Set(snapshot.docs
        .filter((item) => evaluateEffectiveEmployeeAccess(item.data()).allowed)
        .map((item) => exactNotificationEmployeeId(
          item.data()?.employeeIdExact
            || item.data()?.employeeIdRaw
            || item.data()?.staffProfile?.employeeId
            || item.data()?.employeeId
            || item.id,
        ))
        .filter(Boolean));
      setNotificationIdentity({
        ...base,
        legacyUnique: activeExactIds.size === 1
          && activeExactIds.has(base.employeeIdExact),
      });
      performance.success({ matches: snapshot.size });
    }).catch((identityError) => {
      performance.failure(identityError);
      if (active) setNotificationIdentity({ ...base, legacyUnique: false });
    });
    return () => { active = false; };
  // The stable identity key prevents a session refresh with unchanged identity
  // from tearing down and recreating the notification listener.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identitySourceKey]);

  const publish = useCallback((canonical = canonicalRowsRef.current, legacy = legacyRowsRef.current) => {
    const merged = mergeNotifications(canonical, legacy).slice(0, pageLimit);
    setNotifications(merged);
    setHasMore(canonical.length >= pageLimit || legacy.length >= pageLimit);
    setLoading(false);
    if (!isDemo && !isViewAsActive) AsyncStorage.setItem(cacheKey, JSON.stringify({ rows: merged, cachedAt: Date.now() })).catch(() => null);
  }, [cacheKey, isDemo, isViewAsActive, pageLimit]);

  const refresh = useCallback(async (options?: { includeCanonical?: boolean }) => {
    if (!notificationEmployeeId || !notificationIdentity || Platform.OS === 'web') return;
    if (isDemo) {
      const rows = demoMode.state.notifications
        .filter((item) => item.employeeId === demoMode.activeUser.employeeId)
        .map((item) => normalizeNotification(item.id, item));
      canonicalRowsRef.current = rows;
      canonicalReadyRef.current = true;
      publish(rows, []);
      return;
    }
    setError('');
    const performance = startPerformancePhase('notifications', 'explicit-refresh');
    try {
      const loadRows = (docs: any[]) => docs
        .filter((docSnap) => notificationMatchesIdentity(docSnap.data(), notificationIdentity))
        .map((docSnap) => normalizeNotification(docSnap.id, docSnap.data()));
      const readCanonical = () => getDocs(
        buildCanonicalNotificationQuery(db, notificationIdentity, pageLimit),
      );
      let canonical: any;
      let legacyUser: any = { docs: [] };
      let legacyEmployee: any = { docs: [] };
      if (notificationIdentity.legacyUnique) {
        ({ canonical, legacyUser, legacyEmployee } = await loadNotificationReadBatch({
          includeCanonical: options?.includeCanonical,
          readCanonical,
          readLegacyUser: () => getDocs(query(
            collection(db, 'notifications'),
            where('userId', '==', notificationIdentity.employeeIdLegacyNormalized),
            limit(pageLimit),
          )),
          readLegacyEmployee: () => getDocs(query(
            collection(db, 'notifications'),
            where('employeeId', '==', notificationIdentity.employeeIdLegacyNormalized),
            limit(pageLimit),
          )),
        }));
      } else if (options?.includeCanonical !== false) {
        canonical = await readCanonical();
      }
      if (canonical) {
        canonicalRowsRef.current = loadRows(canonical.docs);
        canonicalReadyRef.current = true;
      }
      legacyRowsRef.current = loadRows([...legacyUser.docs, ...legacyEmployee.docs]);
      if (canonicalReadyRef.current) publish();
      performance.success({ canonical: canonicalRowsRef.current.length, legacy: legacyRowsRef.current.length });
    } catch (refreshError) {
      performance.failure(refreshError);
      console.log('Notification refresh error:', refreshError);
      setError(dataLoadErrorMessage(refreshError, 'Could not refresh notifications. Pull to retry.'));
    }
  }, [demoMode.activeUser.employeeId, demoMode.state.notifications, isDemo, notificationEmployeeId, notificationIdentity, pageLimit, publish]);

  const refreshCurrentDevice = useCallback(async (requestPermission = false, tokenChangeKey = '') => {
    if (isViewAsActive || !currentUser || isDemo || verificationStatus !== 'verified') return null;
    const accountId = String(auth.currentUser?.uid || '').trim();
    const state = await registerCurrentNotificationDevice(currentUser, {
      requestPermission,
      source: tokenChangeKey ? 'token' : requestPermission ? 'permission' : 'foreground',
      tokenChangeKey,
    });
    if (accountId && String(auth.currentUser?.uid || '').trim() === accountId) setCurrentDeviceState(state);
    return state;
  }, [currentUser, isDemo, isViewAsActive, verificationStatus]);

  const setDeviceEnabled = useCallback(async (enabled: boolean) => {
    if (isViewAsActive || !currentUser || isDemo || verificationStatus !== 'verified') return null;
    const state = await setCurrentNotificationDeviceEnabled(currentUser, enabled);
    setCurrentDeviceState(state);
    return state;
  }, [currentUser, isDemo, isViewAsActive, verificationStatus]);

  useEffect(() => {
    canonicalRowsRef.current = [];
    canonicalReadyRef.current = false;
    legacyRowsRef.current = [];
    setPageLimit(PAGE_SIZE);
    setError('');
    if (!notificationEmployeeId) {
      setNotifications([]);
      setLoading(false);
      setCurrentDeviceState(null);
      void Notifications.setBadgeCountAsync(0).catch(() => false);
      return;
    }
    if (isDemo) {
      const rows = demoMode.state.notifications
        .filter((item) => item.employeeId === demoMode.activeUser.employeeId)
        .map((item) => normalizeNotification(item.id, item));
      canonicalRowsRef.current = rows;
      publish(rows, []);
      return;
    }
    setLoading(true);
    if (isViewAsActive) return;
    let active = true;
    const performance = startPerformancePhase('notifications', 'cache-read');
    AsyncStorage.getItem(cacheKey).then((raw) => {
      if (!active) return;
      if (!raw) {
        performance.success({ hit: false });
        return;
      }
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.rows)) {
        setNotifications(parsed.rows.map((item: any) => normalizeNotification(item.id, item)));
        setLoading(false);
      }
      performance.success({ hit: Array.isArray(parsed?.rows) });
    }).catch((cacheError) => {
      performance.failure(cacheError);
    });
    return () => { active = false; };
  // Reset only when the account changes. Depending on publish would reset
  // pagination whenever pageLimit changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheKey, demoMode.activeUser.employeeId, demoMode.state.notifications, isDemo, isViewAsActive, notificationEmployeeId, publish]);

  useEffect(() => {
    if (!notificationEmployeeId || !notificationIdentity || isDemo || Platform.OS === 'web') return;
    const performance = startPerformancePhase('notifications', 'canonical-listener-initial');
    let initialSettled = false;
    const liveQuery = buildCanonicalNotificationQuery(db, notificationIdentity, pageLimit);
    const unsubscribe = onSnapshot(liveQuery, (snapshot) => {
      canonicalRowsRef.current = snapshot.docs
        .filter((docSnap) => notificationMatchesIdentity(docSnap.data(), notificationIdentity))
        .map((docSnap) => normalizeNotification(docSnap.id, docSnap.data()));
      canonicalReadyRef.current = true;
      publish();
      if (!initialSettled) {
        initialSettled = true;
        performance.success({ rows: snapshot.size });
      }
    }, (listenerError) => {
      if (!initialSettled) {
        initialSettled = true;
        performance.failure(listenerError);
      }
      console.log('Notification listener error:', listenerError);
      setError(dataLoadErrorMessage(listenerError, 'Notifications are temporarily unavailable.'));
      setLoading(false);
    });
    void refresh({ includeCanonical: false });
    return unsubscribe;
  }, [isDemo, notificationEmployeeId, notificationIdentity, pageLimit, publish, refresh]);

  useEffect(() => {
    if (isViewAsActive || !currentUser || isDemo || verificationStatus !== 'verified' || Platform.OS === 'web') return;
    let active = true;
    async function prepareDevice() {
      const explained = await hasSeenNotificationPermissionExplanation();
      const state = await registerCurrentNotificationDevice(currentUser, {
        requestPermission: false,
        source: 'startup',
        deferUndetermined: !explained,
      });
      if (!active) return;
      if (state.permissionStatus === 'undetermined' && !explained && !promptInFlightRef.current) {
        promptInFlightRef.current = true;
        Alert.alert(
          'Enable notifications?',
          'Receive DutySync requests, schedule updates, swaps, and operational reminders such as Load Stats handover alerts.',
          [
            { text: 'Not Now', style: 'cancel', onPress: () => { void markNotificationPermissionExplanationSeen(); promptInFlightRef.current = false; } },
            { text: 'Continue', onPress: () => { void markNotificationPermissionExplanationSeen().then(() => refreshCurrentDevice(true)); promptInFlightRef.current = false; } },
          ],
          { cancelable: false },
        );
        return;
      }
      setCurrentDeviceState(state);
    }
    void prepareDevice();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        setAppActiveEpoch((current) => current + 1);
        void refreshCurrentDevice(false);
      }
    });
    const tokenSubscription = Notifications.addPushTokenListener((token) => {
      void refreshCurrentDevice(false, notificationTokenChangeKey(token?.data));
    });
    return () => { active = false; subscription.remove(); tokenSubscription.remove(); };
  }, [currentUser, isDemo, isViewAsActive, refreshCurrentDevice, verificationStatus]);

  useEffect(() => {
    if (
      Platform.OS === 'web'
      || isViewAsActive
      || isDemo
      || verificationStatus !== 'verified'
      || AppState.currentState !== 'active'
      || popupInFlightRef.current
    ) return;

    const candidates = notifications
      .filter((item) => item.popupOnFirstAppEntry === true)
      .sort(compareNotificationsNewestFirst);

    if (!candidates.length) return;

    let cancelled = false;
    async function presentNextPopup() {
      for (const item of candidates) {
        const accountKey = authUid || employeeId || 'account';
        const seenKey = `dutysync:notifications:popup:v1:${accountKey}:${item.id}`;
        const seen = await AsyncStorage.getItem(seenKey).catch(() => null);
        if (cancelled || seen) continue;

        popupInFlightRef.current = true;
        Alert.alert(
          item.title || 'DutySync',
          item.message || 'You have a new certificate update.',
          [{
            text: 'OK',
            onPress: () => {
              void AsyncStorage.setItem(seenKey, String(Date.now())).finally(() => {
                popupInFlightRef.current = false;
                setAppActiveEpoch((current) => current + 1);
              });
            },
          }],
          { cancelable: false },
        );
        return;
      }
    }
    void presentNextPopup();
    return () => { cancelled = true; };
  }, [appActiveEpoch, authUid, employeeId, isDemo, isViewAsActive, notifications, verificationStatus]);

  const unreadCount = useMemo(() => notifications.filter((item) => !item.isRead).length, [notifications]);
  useEffect(() => {
    if (isViewAsActive) return;
    void Notifications.setBadgeCountAsync(unreadCount).catch(() => false);
  }, [isViewAsActive, unreadCount]);

  const markRead = useCallback(async (notificationId: string) => {
    const target = notifications.find((item) => item.id === notificationId);
    if (!target || target.isRead) return true;
    if (isDemo) {
      demoMode.dispatch({ type: 'mark_notification_read', notificationId });
      return true;
    }
    if (isViewAsActive) {
      setNotifications((current) => current.map((item) => item.id === notificationId ? { ...item, isRead: true } : item));
      return true;
    }
    setNotifications((current) => current.map((item) => item.id === notificationId ? { ...item, isRead: true } : item));
    setError('');
    try {
      const marked = await markNotificationReadOnce(notificationId);
      if (!marked) throw new Error('Notification read state was not updated.');
      return true;
    } catch (markError) {
      console.log('Mark notification read error:', markError);
      setNotifications((current) => current.map((item) => item.id === notificationId ? target : item));
      setError('Could not mark this notification as read. Tap to retry.');
      return false;
    }
  }, [demoMode, isDemo, isViewAsActive, notifications]);

  const loadMore = useCallback(() => setPageLimit((current) => current + PAGE_SIZE), []);
  const value = useMemo<NotificationContextValue>(() => ({ notifications, unreadCount, loading, error, hasMore, currentDeviceState, markRead, loadMore, refresh, refreshCurrentDevice, setDeviceEnabled }), [currentDeviceState, error, hasMore, loadMore, loading, markRead, notifications, refresh, refreshCurrentDevice, setDeviceEnabled, unreadCount]);
  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
}

export function useNotificationCenter() {
  const value = useContext(NotificationContext);
  if (!value) throw new Error('useNotificationCenter must be used inside NotificationProvider.');
  return value;
}
