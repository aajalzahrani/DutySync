import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { db } from './firebaseConfig';

export type NotificationType =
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
    isRead: raw.isRead === true,
    createdAt: raw.createdAt || null,
  };
}

export function useNotifications(primaryKey?: string, secondaryKey?: string) {
  const [buckets, setBuckets] = useState<Record<string, NotificationItem[]>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const keys = Array.from(
      new Set(
        [primaryKey, secondaryKey]
          .map((x) => String(x || '').trim())
          .filter(Boolean)
      )
    );

    if (keys.length === 0) {
      setBuckets({});
      setLoading(false);
      return;
    }

    setLoading(true);

    const unsubscribes: Array<() => void> = [];
    const fields = ['employeeDocId', 'employeeId', 'userId'];

    keys.forEach((key) => {
      fields.forEach((field) => {
        const bucketKey = `${field}:${key}`;

        const q = query(
          collection(db, 'notifications'),
          where(field, '==', key),
          limit(80)
        );

        const unsub = onSnapshot(
          q,
          (snapshot) => {
            const list = snapshot.docs.map((d) =>
              normalizeNotification(d.id, d.data())
            );

            setBuckets((prev) => ({
              ...prev,
              [bucketKey]: list,
            }));

            setLoading(false);
          },
          (error) => {
            console.log('Notifications snapshot error:', error);
            setBuckets((prev) => ({
              ...prev,
              [bucketKey]: [],
            }));
            setLoading(false);
          }
        );

        unsubscribes.push(unsub);
      });
    });

    return () => {
      unsubscribes.forEach((u) => u());
    };
  }, [primaryKey, secondaryKey]);

  const notifications = useMemo(() => {
    const map = new Map<string, NotificationItem>();

    Object.values(buckets)
      .flat()
      .forEach((item) => {
        map.set(item.id, item);
      });

    return Array.from(map.values()).sort(
      (a, b) => getSortableTime(b) - getSortableTime(a)
    );
  }, [buckets]);

  const unreadCount = useMemo(() => {
    return notifications.filter((item) => !item.isRead).length;
  }, [notifications]);

  return {
    notifications,
    loading,
    unreadCount,
  };
}