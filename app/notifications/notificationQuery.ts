import {
  collection,
  limit,
  orderBy,
  query,
  where,
  type Firestore,
} from 'firebase/firestore';

export const CANONICAL_NOTIFICATION_PAGE_SIZE = 50;
export const CANONICAL_NOTIFICATION_RECIPIENT_FIELD = 'recipientEmployeeId';
export const CANONICAL_NOTIFICATION_TIMESTAMP_FIELD = 'createdAt';

export function buildCanonicalNotificationQuery(db: Firestore, employeeId: string, pageLimit: number) {
  return query(
    collection(db, 'notifications'),
    where(CANONICAL_NOTIFICATION_RECIPIENT_FIELD, '==', employeeId),
    orderBy(CANONICAL_NOTIFICATION_TIMESTAMP_FIELD, 'desc'),
    limit(pageLimit),
  );
}

export function notificationTimestampMillis(value: any) {
  if (value?.toDate) return value.toDate().getTime();
  if (typeof value?.seconds === 'number') return value.seconds * 1000;
  const parsed = new Date(value || 0).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

export function compareNotificationsNewestFirst(
  a: { id: string; createdAt?: any },
  b: { id: string; createdAt?: any },
) {
  const timeDifference = notificationTimestampMillis(b.createdAt) - notificationTimestampMillis(a.createdAt);
  if (timeDifference !== 0) return timeDifference;
  const firstId = String(a.id);
  const secondId = String(b.id);
  if (firstId === secondId) return 0;
  return firstId < secondId ? -1 : 1;
}
