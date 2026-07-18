import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, Platform } from 'react-native';
import { collection, getDocs, limit, onSnapshot, query, where } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';

import { auth, cloudFunctions, db } from '../firebaseConfig';
import { getDemoAlerts } from '../demoData';
import { loadNotificationReadBatch } from '../firestoreReadPolicy';
import { shouldShowUserAlert } from '../notificationVisibility';
import { useAppSession } from '../session/AppSessionContext';
import {
  getCurrentNotificationPermission,
  hasSeenNotificationPermissionExplanation,
  markNotificationPermissionExplanationSeen,
  registerCurrentNotificationDevice,
  setCurrentNotificationDeviceEnabled,
  type NotificationDeviceState,
} from './deviceRegistration';

export type NotificationItem = {
  id: string;
  notificationId: string;
  recipientEmployeeId: string;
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
  entityId: string;
  entityType: string;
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
const PAGE_SIZE = 50;
const CACHE_PREFIX = 'dutysync:notifications:provider:v1';

function itemTime(item: NotificationItem) {
  if (item.createdAt?.toDate) return item.createdAt.toDate().getTime();
  if (typeof item.createdAt?.seconds === 'number') return item.createdAt.seconds * 1000;
  const parsed = new Date(item.createdAt || 0).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizeNotification(id: string, raw: any): NotificationItem {
  const requestId = String(raw?.requestId || '');
  const bookingId = String(raw?.bookingId || '');
  const swapId = String(raw?.swapId || '');
  const eventId = String(raw?.eventId || '');
  const entityId = String(raw?.entityId || raw?.targetId || raw?.relatedId || requestId || bookingId || swapId || eventId || '');
  return {
    id,
    notificationId: String(raw?.notificationId || id),
    recipientEmployeeId: String(raw?.recipientEmployeeId || raw?.userId || raw?.employeeId || ''),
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
    entityId,
    entityType: String(raw?.entityType || raw?.targetType || raw?.type || ''),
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
  return Array.from(byId.values()).sort((a, b) => itemTime(b) - itemTime(a));
}

export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const { currentUser, employeeId, verificationStatus, isDemo } = useAppSession();
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pageLimit, setPageLimit] = useState(PAGE_SIZE);
  const [hasMore, setHasMore] = useState(false);
  const [currentDeviceState, setCurrentDeviceState] = useState<NotificationDeviceState | null>(null);
  const canonicalRowsRef = useRef<NotificationItem[]>([]);
  const canonicalReadyRef = useRef(false);
  const legacyRowsRef = useRef<NotificationItem[]>([]);
  const promptInFlightRef = useRef(false);

  const cacheKey = `${CACHE_PREFIX}:${employeeId || 'signed-out'}`;

  const publish = useCallback((canonical = canonicalRowsRef.current, legacy = legacyRowsRef.current) => {
    const merged = mergeNotifications(canonical, legacy).slice(0, pageLimit);
    setNotifications(merged);
    setHasMore(canonical.length >= pageLimit || legacy.length >= pageLimit);
    setLoading(false);
    AsyncStorage.setItem(cacheKey, JSON.stringify({ rows: merged, cachedAt: Date.now() })).catch(() => null);
  }, [cacheKey, pageLimit]);

  const refresh = useCallback(async (options?: { includeCanonical?: boolean }) => {
    if (!employeeId || isDemo || Platform.OS === 'web') return;
    setError('');
    try {
      const { canonical, legacyUser, legacyEmployee } = await loadNotificationReadBatch({
        includeCanonical: options?.includeCanonical,
        readCanonical: () => getDocs(query(collection(db, 'notifications'), where('recipientEmployeeId', '==', employeeId), limit(pageLimit))),
        readLegacyUser: () => getDocs(query(collection(db, 'notifications'), where('userId', '==', employeeId), limit(pageLimit))),
        readLegacyEmployee: () => getDocs(query(collection(db, 'notifications'), where('employeeId', '==', employeeId), limit(pageLimit))),
      });
      if (canonical) {
        canonicalRowsRef.current = canonical.docs.map((docSnap) => normalizeNotification(docSnap.id, docSnap.data()));
        canonicalReadyRef.current = true;
      }
      legacyRowsRef.current = [...legacyUser.docs, ...legacyEmployee.docs].map((docSnap) => normalizeNotification(docSnap.id, docSnap.data()));
      if (canonicalReadyRef.current) publish();
    } catch (refreshError) {
      console.log('Notification refresh error:', refreshError);
      setError('Could not refresh notifications. Pull to retry.');
    }
  }, [employeeId, isDemo, pageLimit, publish]);

  const refreshCurrentDevice = useCallback(async (requestPermission = false) => {
    if (!currentUser || isDemo || verificationStatus !== 'verified') return null;
    const state = await registerCurrentNotificationDevice(currentUser, { requestPermission });
    setCurrentDeviceState(state);
    return state;
  }, [currentUser, isDemo, verificationStatus]);

  const setDeviceEnabled = useCallback(async (enabled: boolean) => {
    if (!currentUser || isDemo || verificationStatus !== 'verified') return null;
    const state = await setCurrentNotificationDeviceEnabled(currentUser, enabled);
    setCurrentDeviceState(state);
    return state;
  }, [currentUser, isDemo, verificationStatus]);

  useEffect(() => {
    canonicalRowsRef.current = [];
    canonicalReadyRef.current = false;
    legacyRowsRef.current = [];
    setPageLimit(PAGE_SIZE);
    setError('');
    if (!employeeId) {
      setNotifications([]);
      setLoading(false);
      setCurrentDeviceState(null);
      void Notifications.setBadgeCountAsync(0).catch(() => false);
      return;
    }
    if (isDemo) {
      const rows = getDemoAlerts().map((item: any) => normalizeNotification(item.id, item));
      canonicalRowsRef.current = rows;
      publish(rows, []);
      return;
    }
    setLoading(true);
    AsyncStorage.getItem(cacheKey).then((raw) => {
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.rows)) setNotifications(parsed.rows.map((item: any) => normalizeNotification(item.id, item)));
    }).catch(() => null);
  // Reset only when the account changes. Depending on publish would reset
  // pagination whenever pageLimit changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheKey, employeeId, isDemo]);

  useEffect(() => {
    if (!employeeId || isDemo || Platform.OS === 'web') return;
    const liveQuery = query(collection(db, 'notifications'), where('recipientEmployeeId', '==', employeeId), limit(pageLimit));
    const unsubscribe = onSnapshot(liveQuery, (snapshot) => {
      canonicalRowsRef.current = snapshot.docs.map((docSnap) => normalizeNotification(docSnap.id, docSnap.data()));
      canonicalReadyRef.current = true;
      publish();
    }, (listenerError) => {
      console.log('Notification listener error:', listenerError);
      setError('Notifications are temporarily unavailable.');
      setLoading(false);
    });
    void refresh({ includeCanonical: false });
    return unsubscribe;
  }, [employeeId, isDemo, pageLimit, publish, refresh]);

  useEffect(() => {
    if (!currentUser || isDemo || verificationStatus !== 'verified' || Platform.OS === 'web') return;
    let active = true;
    async function prepareDevice() {
      const permission = await getCurrentNotificationPermission();
      if (!active) return;
      const explained = await hasSeenNotificationPermissionExplanation();
      if (permission === 'undetermined' && !explained && !promptInFlightRef.current) {
        promptInFlightRef.current = true;
        Alert.alert(
          'Enable notifications?',
          'Receive RCA updates, equipment tracking, request and swap updates.',
          [
            { text: 'Not Now', style: 'cancel', onPress: () => { void markNotificationPermissionExplanationSeen(); promptInFlightRef.current = false; } },
            { text: 'Continue', onPress: () => { void markNotificationPermissionExplanationSeen().then(() => refreshCurrentDevice(true)); promptInFlightRef.current = false; } },
          ],
          { cancelable: false },
        );
        return;
      }
      const state = await registerCurrentNotificationDevice(currentUser, { requestPermission: false });
      if (active) setCurrentDeviceState(state);
    }
    void prepareDevice();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshCurrentDevice(false);
    });
    const tokenSubscription = Notifications.addPushTokenListener(() => {
      void refreshCurrentDevice(true);
    });
    return () => { active = false; subscription.remove(); tokenSubscription.remove(); };
  }, [currentUser, isDemo, refreshCurrentDevice, verificationStatus]);

  const unreadCount = useMemo(() => notifications.filter((item) => !item.isRead).length, [notifications]);
  useEffect(() => { void Notifications.setBadgeCountAsync(unreadCount).catch(() => false); }, [unreadCount]);

  const markRead = useCallback(async (notificationId: string) => {
    const target = notifications.find((item) => item.id === notificationId);
    if (!target || target.isRead) return true;
    setNotifications((current) => current.map((item) => item.id === notificationId ? { ...item, isRead: true } : item));
    setError('');
    try {
      const idToken = await auth.currentUser?.getIdToken?.().catch(() => '');
      const callable = httpsCallable(cloudFunctions, 'markNotificationRead');
      await callable({ notificationId, idToken: idToken || '' });
      return true;
    } catch (markError) {
      console.log('Mark notification read error:', markError);
      setNotifications((current) => current.map((item) => item.id === notificationId ? target : item));
      setError('Could not mark this notification as read. Tap to retry.');
      return false;
    }
  }, [notifications]);

  const loadMore = useCallback(() => setPageLimit((current) => current + PAGE_SIZE), []);
  const value = useMemo<NotificationContextValue>(() => ({ notifications, unreadCount, loading, error, hasMore, currentDeviceState, markRead, loadMore, refresh, refreshCurrentDevice, setDeviceEnabled }), [currentDeviceState, error, hasMore, loadMore, loading, markRead, notifications, refresh, refreshCurrentDevice, setDeviceEnabled, unreadCount]);
  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
}

export function useNotificationCenter() {
  const value = useContext(NotificationContext);
  if (!value) throw new Error('useNotificationCenter must be used inside NotificationProvider.');
  return value;
}
