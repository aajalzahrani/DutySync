import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, Platform } from 'react-native';
import { onSnapshot } from 'firebase/firestore';

import { auth, db } from '../firebaseConfig';
import { useDemoMode } from '../demo/DemoModeContext';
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
  buildAuthenticatedNotificationQuery,
  buildNotificationIdentityContext,
  CANONICAL_NOTIFICATION_PAGE_SIZE,
  compareNotificationsNewestFirst,
  notificationMatchesIdentity,
  notificationHasIdentityConflict,
  type NotificationIdentityContext,
} from './notificationQuery';
import { markNotificationReadOnce } from './notificationReadService';
import { createServerNotificationHistoryPager } from './notificationHistoryService';
import { canReadNotificationSession, createNotificationCache, readNotificationCache } from './notificationCachePolicy';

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
  recordId: string;
  dateKey: string;
  dailyClinicalAudience: string;
  directoryId: string;
  timeBalanceSubtype: string;
  timeBackRequestId: string;
  claimId: string;
  loadStatsDate: string;
  loadStatsShift: string;
  loadStatsGroup: string;
  loadStatsReminderStage: string;
  loadStatsReminderRun: string;
  manpowerService?: string;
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
// No automatic migration: v1 cache bytes lack a verified reader scope.
const CACHE_PREFIX = 'dutysync:notifications:provider:v3';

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
    recordId: String(raw?.recordId || raw?.data?.recordId || ''),
    dateKey: String(raw?.dateKey || raw?.data?.dateKey || ''),
    dailyClinicalAudience: String(raw?.dailyClinicalAudience || raw?.data?.dailyClinicalAudience || '').trim().toLowerCase(),
    directoryId: String(raw?.directoryId || raw?.data?.directoryId || ''),
    timeBalanceSubtype: String(raw?.timeBalanceSubtype || raw?.data?.timeBalanceSubtype || ''),
    timeBackRequestId: String(raw?.timeBackRequestId || raw?.data?.timeBackRequestId || ''),
    claimId: String(raw?.claimId || raw?.data?.claimId || ''),
    loadStatsDate: String(raw?.loadStatsDate || ''),
    loadStatsShift: String(raw?.loadStatsShift || '').toUpperCase(),
    loadStatsGroup: String(raw?.loadStatsGroup || '').toLowerCase(),
    loadStatsReminderStage: String(raw?.loadStatsReminderStage || '').toLowerCase(),
    loadStatsReminderRun: String(raw?.loadStatsReminderRun || ''),
    manpowerService: String(raw?.manpowerService || ''),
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
  const historyPagerRef = useRef<ReturnType<typeof createServerNotificationHistoryPager> | null>(null);
  const historyModeRef = useRef('');
  const historyHasMoreRef = useRef(false);
  const acknowledgedReadIdsRef = useRef(new Set<string>());
  const identityKeyRef = useRef('');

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
  const cacheIdentity = useMemo(() => buildNotificationIdentityContext(
    notificationUser,notificationAuthUid,notificationEmployeeId,false,
  ), [identitySourceKey]);
  identityKeyRef.current = identitySourceKey;
  useEffect(() => () => {
    identityKeyRef.current = '';
    historyPagerRef.current?.reset('');
  }, []);
  useEffect(() => { historyModeRef.current = ''; historyPagerRef.current?.reset(''); }, [identitySourceKey]);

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
    // The server bridge verifies historical uniqueness from protected data.
    // No client alias lookup is needed for the live UID-only stream.
    setNotificationIdentity({ ...base, legacyUnique: false });
    return () => { active = false; };
  // The stable identity key prevents a session refresh with unchanged identity
  // from tearing down and recreating the notification listener.
  }, [identitySourceKey]);

  const publish = useCallback((canonical = canonicalRowsRef.current, legacy = legacyRowsRef.current) => {
    const historyMode = historyModeRef.current === identityKeyRef.current;
    const merged = (historyMode ? mergeNotifications(legacy, canonical) : mergeNotifications(canonical, legacy))
      .slice(0, historyMode ? Math.max(PAGE_SIZE, legacy.length) : pageLimit)
      .map(item => acknowledgedReadIdsRef.current.has(item.id) ? { ...item, isRead: true } : item);
    setNotifications(merged);
    setHasMore(historyMode ? historyHasMoreRef.current : canonical.length >= pageLimit || legacy.length >= pageLimit);
    setLoading(false);
    if (!isDemo && !isViewAsActive
      && canReadNotificationSession(verificationStatus,notificationAuthUid,auth.currentUser?.uid || '')) {
      const cached = createNotificationCache(merged,notificationAuthUid,identitySourceKey,historyMode,Date.now(),cacheIdentity);
      AsyncStorage.setItem(cacheKey, JSON.stringify(cached)).catch(() => null);
    }
  }, [cacheKey, cacheIdentity, identitySourceKey, isDemo, isViewAsActive, notificationAuthUid, pageLimit, verificationStatus]);

  const refresh = useCallback(async (options?: { includeCanonical?: boolean }) => {
    if (!notificationEmployeeId || !notificationIdentity || isViewAsActive || Platform.OS === 'web') return;
    if (isDemo) {
      const rows = demoMode.state.notifications
        .filter((item) => item.employeeId === demoMode.activeUser.employeeId)
        .map((item) => normalizeNotification(item.id, item));
      canonicalRowsRef.current = rows;
      canonicalReadyRef.current = true;
      publish(rows, []);
      return;
    }
    if (!canReadNotificationSession(verificationStatus,notificationAuthUid,auth.currentUser?.uid || '')) return;
    setError('');
    const requestedIdentity = identitySourceKey;
    const performance = startPerformancePhase('notifications', 'explicit-refresh');
    const loadServerHistory = async () => {
      if (isViewAsActive || !notificationAuthUid || auth.currentUser?.uid !== notificationAuthUid) throw new Error('Sign in required.');
      if (!historyPagerRef.current) historyPagerRef.current = createServerNotificationHistoryPager();
      const history = await historyPagerRef.current.load(notificationAuthUid, options?.includeCanonical !== false);
      if (identityKeyRef.current !== requestedIdentity || auth.currentUser?.uid !== notificationAuthUid) return;
      const rows = history.rows.filter(row => !notificationHasIdentityConflict(row, notificationIdentity))
        .map(row => normalizeNotification(row.id, row));
      canonicalReadyRef.current = true;
      legacyRowsRef.current = rows;
      historyModeRef.current = requestedIdentity;
      historyHasMoreRef.current = history.hasMore;
      publish();
      setError(history.historyScope === 'uid-only' ? 'Some notifications may be temporarily unavailable.' : '');
    };
    try {
      await loadServerHistory();
      performance.success({ source: 'history' });
    } catch (refreshError) {
      performance.failure(refreshError);
      if (identityKeyRef.current !== requestedIdentity) return;
      console.log('Notification refresh error:', refreshError);
      setError(dataLoadErrorMessage(refreshError, 'Could not refresh notifications. Pull to retry.'));
      setLoading(false);
    }
  }, [demoMode.activeUser.employeeId, demoMode.state.notifications, identitySourceKey, isDemo, isViewAsActive, notificationAuthUid, notificationEmployeeId, notificationIdentity, pageLimit, publish, verificationStatus]);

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
    const requestedIdentity = identitySourceKey;
    const accountId = String(auth.currentUser?.uid || '').trim();
    if (!accountId) return null;
    const state = await setCurrentNotificationDeviceEnabled(currentUser, enabled);
    if (identityKeyRef.current === requestedIdentity && auth.currentUser?.uid === accountId) {
      setCurrentDeviceState(state);
    }
    return state;
  }, [currentUser, identitySourceKey, isDemo, isViewAsActive, verificationStatus]);

  useEffect(() => {
    canonicalRowsRef.current = [];
    canonicalReadyRef.current = false;
    legacyRowsRef.current = [];
    historyHasMoreRef.current = false;
    acknowledgedReadIdsRef.current.clear();
    setNotifications([]);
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
    if (isViewAsActive) {
      // A preview cannot load the selected employee's notification inbox.
      // Do not leave the global notification provider loading indefinitely.
      setLoading(false);
      return;
    }
    if (!canReadNotificationSession(verificationStatus,notificationAuthUid,auth.currentUser?.uid || '')) {
      setLoading(false);
      return;
    }
    let active = true;
    const requestedIdentity = identitySourceKey;
    const performance = startPerformancePhase('notifications', 'cache-read');
    // Only this authenticated account's known prior namespace is retired.
    // This runs after the new JS starts, NOT when an OTA is merely published.
    AsyncStorage.removeItem(`dutysync:notifications:provider:v2:${notificationAuthUid}`)
      .then(() => AsyncStorage.getItem(cacheKey)).then((raw) => {
      if (!active || identityKeyRef.current !== requestedIdentity
        || !canReadNotificationSession(verificationStatus,notificationAuthUid,auth.currentUser?.uid || '')) return;
      if (!raw) {
        performance.success({ hit: false });
        return;
      }
      const parsed = JSON.parse(raw);
      const cachedRows = readNotificationCache(parsed,notificationAuthUid,requestedIdentity,cacheIdentity);
      if (cachedRows.length) {
        setNotifications(cachedRows.map((item) => normalizeNotification(item.id, item)));
        setLoading(false);
      }
      performance.success({ hit: cachedRows.length > 0 });
    }).catch((cacheError) => {
      performance.failure(cacheError);
    });
    return () => { active = false; };
  // Reset only when the account changes. Depending on publish would reset
  // pagination whenever pageLimit changes.
  }, [cacheKey, demoMode.activeUser.employeeId, demoMode.state.notifications, identitySourceKey, isDemo, isViewAsActive, notificationAuthUid, notificationEmployeeId, verificationStatus]);

  useEffect(() => {
    if (!notificationEmployeeId || !notificationIdentity || isDemo || Platform.OS === 'web') return;
    // The read-only employee directory deliberately does not reveal authUid.
    // A named View As preview MUST NOT open a cross-account or UID-less inbox.
    // Without this guard, buildCanonicalNotificationQuery throws synchronously
    // inside this provider effect and can unmount the entire app (blank screen).
    if (isViewAsActive && (!notificationAuthUid ||
        notificationAuthUid !== String(auth.currentUser?.uid || '').trim())) return;
    if (!isViewAsActive && !canReadNotificationSession(verificationStatus,notificationAuthUid,auth.currentUser?.uid || '')) return;
    const performance = startPerformancePhase('notifications', 'canonical-listener-initial');
    let initialSettled = false;
    let active = true;
    const requestedIdentity = identitySourceKey;
    let unsubscribe = () => {};
    let subscriptionEpoch = 0;
    const subscribe = (authenticatedOnly: boolean) => {
      if (!active || identityKeyRef.current !== requestedIdentity) return;
      const requestedEpoch = ++subscriptionEpoch;
      const liveQuery = authenticatedOnly
        ? buildAuthenticatedNotificationQuery(db, notificationAuthUid, pageLimit)
        : buildCanonicalNotificationQuery(db, notificationIdentity, pageLimit);
      unsubscribe = onSnapshot(liveQuery, (snapshot) => {
        if (!active || subscriptionEpoch !== requestedEpoch || identityKeyRef.current !== requestedIdentity) return;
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
        if (!active || subscriptionEpoch !== requestedEpoch || identityKeyRef.current !== requestedIdentity) return;
        if (!initialSettled) {
          initialSettled = true;
          performance.failure(listenerError);
        }
        console.log('Notification listener error:', listenerError);
        setError(dataLoadErrorMessage(listenerError, 'Notifications are temporarily unavailable.'));
        setLoading(false);
        // A listener error is terminal. Ignore late snapshots/errors from it,
        // including repeated permission errors; do not fan out subscriptions.
        subscriptionEpoch += 1;
        unsubscribe();
        if (String(listenerError.code || '').includes('permission-denied')) {
          if (!authenticatedOnly && !isViewAsActive && notificationAuthUid && auth.currentUser?.uid === notificationAuthUid) {
            // A failed Firestore listener is terminal. Replace it, never add a
            // parallel subscription, and keep verified historical pages separate.
            subscribe(true);
          }
          void refresh();
        }
      });
    };
    subscribe(!isViewAsActive && !!notificationAuthUid);
    void refresh({ includeCanonical: false });
    return () => { active = false; unsubscribe(); };
  }, [identitySourceKey, isDemo, isViewAsActive, notificationAuthUid, notificationEmployeeId, notificationIdentity, pageLimit, publish, refresh, verificationStatus]);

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
        // UID-less source-linked writers are intentionally not guessed into a
        // UID. Refresh their bounded server history on foreground, not a timer.
        void refresh();
      }
    });
    const tokenSubscription = Notifications.addPushTokenListener((token) => {
      void refreshCurrentDevice(false, notificationTokenChangeKey(token?.data));
    });
    const receivedSubscription = Notifications.addNotificationReceivedListener((notification) => {
      if (!active || notification.request.content.data?.recipientAuthUid) return;
      void refresh();
    });
    return () => { active = false; subscription.remove(); tokenSubscription.remove(); receivedSubscription.remove(); };
  }, [currentUser, isDemo, isViewAsActive, refreshCurrentDevice, refresh, verificationStatus]);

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
    const requestedIdentity = identitySourceKey;
    try {
      const marked = await markNotificationReadOnce(notificationId);
      if (identityKeyRef.current !== requestedIdentity || auth.currentUser?.uid !== notificationAuthUid) return false;
      if (!marked) throw new Error('Notification read state was not updated.');
      historyPagerRef.current?.markRead(notificationId);
      acknowledgedReadIdsRef.current.add(notificationId);
      canonicalRowsRef.current = canonicalRowsRef.current.map(item => item.id === notificationId ? { ...item, isRead: true } : item);
      legacyRowsRef.current = legacyRowsRef.current.map(item => item.id === notificationId ? { ...item, isRead: true } : item);
      return true;
    } catch (markError) {
      if (identityKeyRef.current !== requestedIdentity) return false;
      console.log('Mark notification read error:', markError);
      setNotifications((current) => current.map((item) => item.id === notificationId ? target : item));
      setError('Could not mark this notification as read. Tap to retry.');
      return false;
    }
  }, [demoMode, identitySourceKey, isDemo, isViewAsActive, notificationAuthUid, notifications]);

  // Page the bounded server bridge; never expand the Firestore live listener
  // on every tap (which re-reads the entire prefix).
  const loadMore = useCallback(() => { void refresh({ includeCanonical: false }); }, [refresh]);
  const value = useMemo<NotificationContextValue>(() => ({ notifications, unreadCount, loading, error, hasMore, currentDeviceState, markRead, loadMore, refresh, refreshCurrentDevice, setDeviceEnabled }), [currentDeviceState, error, hasMore, loadMore, loading, markRead, notifications, refresh, refreshCurrentDevice, setDeviceEnabled, unreadCount]);
  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
}

export function useNotificationCenter() {
  const value = useContext(NotificationContext);
  if (!value) throw new Error('useNotificationCenter must be used inside NotificationProvider.');
  return value;
}
