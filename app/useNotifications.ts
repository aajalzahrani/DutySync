import { useEffect, useRef, useState } from 'react';
import { DeviceEventEmitter, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  collection,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { db } from './firebaseConfig';
import { getDemoAlerts, isDemoUser } from './demoData';
import { shouldShowUserAlert } from './notificationVisibility';

export type NotificationType =
  | 'event'
  | 'request'
  | 'swap'
  | 'booking'
  | 'approval'
  | 'rejection'
  | 'system';

export interface NotificationItem {
  id: string;
  userId: string;
  employeeDocId: string;
  employeeId: string;
  type: NotificationType;
  relatedId: string;
  requestId: string;
  bookingId: string;
  title: string;
  message: string;
  status: string;
  isRead: boolean;
  createdAt?: any;
}

const CACHE_PREFIX = 'dutysync:notifications:v2';

function getSortableTime(item: any) {
  if (item?.createdAt?.toDate && typeof item.createdAt.toDate === 'function') {
    return item.createdAt.toDate().getTime();
  }

  if (item?.createdAt) {
    const d = new Date(item.createdAt);
    if (!Number.isNaN(d.getTime())) return d.getTime();
  }

  return 0;
}

function normalizeType(value: any): NotificationType {
  const t = String(value || '').toLowerCase();

  if (t === 'swap') return 'swap';
  if (t === 'event') return 'event';
  if (t === 'booking') return 'booking';
  if (t === 'approval') return 'approval';
  if (t === 'rejection') return 'rejection';
  if (t === 'system') return 'system';

  return 'request';
}

function normalizeNotification(id: string, raw: any): NotificationItem {
  const requestId = String(raw.requestId || '');
  const bookingId = String(raw.bookingId || '');
  const relatedId = String(raw.relatedId || requestId || bookingId || '');

  return {
    id,
    userId: String(raw.userId || ''),
    employeeDocId: String(raw.employeeDocId || ''),
    employeeId: String(raw.employeeId || ''),
    type: normalizeType(raw.type),
    relatedId,
    requestId,
    bookingId,
    title: String(raw.title || ''),
    message: String(raw.message || raw.body || ''),
    status: String(raw.status || ''),
    isRead: raw.isRead === true || raw.read === true,
    createdAt: raw.createdAt || null,
  };
}

function isVisibleNotification(item: NotificationItem) {
  return shouldShowUserAlert(item);
}

export function useNotifications(primaryKey?: string, secondaryKey?: string) {
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [unreadCount, setUnreadCount] = useState(0);
  const localOverrideUntil = useRef(0);
  const latestUnreadCount = useRef(0);
  const isWeb = typeof document !== 'undefined';

  useEffect(() => {
    latestUnreadCount.current = unreadCount;
  }, [unreadCount]);

  useEffect(() => {
    let mounted = true;
    const keys = Array.from(
      new Set(
        [primaryKey, secondaryKey]
          .map((x) => String(x || '').trim())
          .filter(Boolean)
      )
    );

    if (keys.length === 0) {
      setNotifications([]);
      setLoading(false);
      return;
    }

    if (isWeb) {
      setNotifications([]);
      setUnreadCount(0);
      setLoading(false);
      return;
    }

    if (keys.some(isDemoUser)) {
      const demoAlerts = getDemoAlerts()
        .map((item: any) => normalizeNotification(item.id, item))
        .filter(isVisibleNotification);
      setNotifications(demoAlerts);
      setUnreadCount(demoAlerts.filter((item) => !item.isRead).length);
      setLoading(false);
      return;
    }

    const cacheKey = `${CACHE_PREFIX}:${keys.join('_')}`;

    function applyVisibleSnapshot(fresh: NotificationItem[], count: number, source: string) {
      if (!mounted) return;
      if (Date.now() < localOverrideUntil.current && count > latestUnreadCount.current) return;
      setNotifications(fresh);
      setUnreadCount(count);
      AsyncStorage.setItem(cacheKey, JSON.stringify({
        unreadCount: count,
        notifications: fresh,
        cachedAt: Date.now(),
        source,
      })).catch(() => {});
    }

    async function loadCachedNotifications() {
      try {
        setLoading(true);

        const cached = await AsyncStorage.getItem(cacheKey);
        if (cached && mounted) {
          const parsed = JSON.parse(cached);
          if (typeof parsed?.unreadCount === 'number' && Date.now() - Number(parsed.cachedAt || 0) < 2 * 60 * 1000) {
            setUnreadCount(parsed.unreadCount);
            setNotifications(
              Array.isArray(parsed.notifications)
                ? parsed.notifications.map((item: any) => normalizeNotification(item.id, item)).filter(isVisibleNotification)
                : []
            );
            setLoading(false);
          }
        }
      } catch (error) {
        console.log('Notifications load error:', error);
        if (mounted) setNotifications([]);
      }
    }

    loadCachedNotifications();

    const localReadSubscription =
      Platform.OS === 'web' || !DeviceEventEmitter?.addListener
        ? { remove() {} }
        : DeviceEventEmitter.addListener('dutysync:notifications:read', (payload: any) => {
            const eventKeys = Array.isArray(payload?.keys) ? payload.keys.map((key: any) => String(key || '').trim()).filter(Boolean) : [];
            if (!eventKeys.some((key: string) => keys.includes(key))) return;
            const nextUnread = Math.max(0, Number(payload?.unreadCount || 0));
            localOverrideUntil.current = Date.now() + 10000;
            setUnreadCount(nextUnread);
            latestUnreadCount.current = nextUnread;
            AsyncStorage.setItem(cacheKey, JSON.stringify({
              unreadCount: nextUnread,
              notifications: [],
              cachedAt: Date.now(),
              source: 'local-read',
            })).catch(() => {});
          });

    const liveQueryResults = new Map<number, NotificationItem[]>();
    const liveQueries = keys.flatMap((key) => [
      query(collection(db, 'notifications'), where('userId', '==', key), limit(40)),
      query(collection(db, 'notifications'), where('employeeId', '==', key), limit(40)),
    ]);

    const publishLiveResults = () => {
      const map = new Map<string, NotificationItem>();
      liveQueryResults.forEach((items) => {
        items.forEach((item) => map.set(item.id, item));
      });
      const fresh = Array.from(map.values())
        .filter(isVisibleNotification)
        .sort((a, b) => getSortableTime(b) - getSortableTime(a))
        .slice(0, 80);
      applyVisibleSnapshot(fresh, fresh.filter((item) => !item.isRead).length, 'visible-realtime');
      if (mounted) setLoading(false);
    };

    const unsubscribes = liveQueries.map((liveQuery, index) => onSnapshot(liveQuery, (snap) => {
      liveQueryResults.set(index, snap.docs.map((d) => normalizeNotification(d.id, d.data())));
      publishLiveResults();
    }, (error) => {
      console.log('Notification listener error:', error);
      if (mounted) setLoading(false);
    }));

    return () => {
      mounted = false;
      localReadSubscription.remove();
      unsubscribes.forEach((unsubscribe) => unsubscribe());
    };
  }, [isWeb, primaryKey, secondaryKey]);

  return {
    notifications,
    loading,
    unreadCount,
  };
}
