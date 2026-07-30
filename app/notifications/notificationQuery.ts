import {
  collection,
  limit,
  or,
  orderBy,
  query,
  where,
  type Firestore,
} from 'firebase/firestore';

export const CANONICAL_NOTIFICATION_PAGE_SIZE = 50;
export const CANONICAL_NOTIFICATION_RECIPIENT_FIELD = 'recipientEmployeeId';
export const CANONICAL_NOTIFICATION_TIMESTAMP_FIELD = 'createdAt';

export type NotificationIdentityContext = {
  authUid: string;
  employeeDocumentId: string;
  employeeIdExact: string;
  employeeIdLegacyNormalized: string;
  legacyUnique: boolean;
};

function text(value: unknown): string {
  return String(value ?? '').trim();
}

export function exactNotificationEmployeeId(value: unknown): string {
  return text(value).normalize('NFKC').replace(/\s+/g, '').toUpperCase();
}

export function buildNotificationIdentityContext(
  user: any,
  authUid: string,
  employeeIdLegacyNormalized: string,
  legacyUnique = false,
): NotificationIdentityContext {
  return {
    authUid: text(authUid || user?.authUid),
    employeeDocumentId: text(
      user?.employeeDocumentId || user?.employeeDocId || user?.documentId || user?.id,
    ),
    employeeIdExact: exactNotificationEmployeeId(
      user?.employeeIdExact
        || user?.employeeIdRaw
        || user?.staffProfile?.employeeId
        || user?.employeeId
        || user?.id,
    ),
    employeeIdLegacyNormalized: text(employeeIdLegacyNormalized),
    legacyUnique,
  };
}

export function buildCanonicalNotificationQuery(
  db: Firestore,
  identityOrEmployeeId: NotificationIdentityContext | string,
  pageLimit: number,
) {
  if (typeof identityOrEmployeeId === 'string') {
    return query(
      collection(db, 'notifications'),
      where(CANONICAL_NOTIFICATION_RECIPIENT_FIELD, '==', identityOrEmployeeId),
      orderBy(CANONICAL_NOTIFICATION_TIMESTAMP_FIELD, 'desc'),
      limit(pageLimit),
    );
  }
  const identity = identityOrEmployeeId;
  const filters = [
    identity.authUid ? where('recipientAuthUid', '==', identity.authUid) : null,
    identity.employeeDocumentId
      ? where('recipientEmployeeDocumentId', '==', identity.employeeDocumentId)
      : null,
    identity.employeeIdExact
      ? where('recipientEmployeeIdExact', '==', identity.employeeIdExact)
      : null,
    identity.employeeIdExact
      ? where(CANONICAL_NOTIFICATION_RECIPIENT_FIELD, '==', identity.employeeIdExact)
      : null,
    identity.legacyUnique
      && identity.employeeIdLegacyNormalized
      && identity.employeeIdLegacyNormalized !== identity.employeeIdExact
      ? where(
        CANONICAL_NOTIFICATION_RECIPIENT_FIELD,
        '==',
        identity.employeeIdLegacyNormalized,
      )
      : null,
  ].filter((item): item is ReturnType<typeof where> => item !== null);
  if (!filters.length) throw new Error('Notification identity is unavailable.');
  if (filters.length === 1) {
    return query(
      collection(db, 'notifications'),
      filters[0],
      orderBy(CANONICAL_NOTIFICATION_TIMESTAMP_FIELD, 'desc'),
      limit(pageLimit),
    );
  }
  return query(
    collection(db, 'notifications'),
    or(...filters),
    orderBy(CANONICAL_NOTIFICATION_TIMESTAMP_FIELD, 'desc'),
    limit(pageLimit),
  );
}

export function notificationMatchesIdentity(
  raw: any,
  identity: NotificationIdentityContext,
): boolean {
  const schemaVersion = Number(raw?.recipientIdentitySchemaVersion || 1);
  const recipientAuthUid = text(raw?.recipientAuthUid);
  const recipientDocumentId = text(raw?.recipientEmployeeDocumentId);
  const recipientExact = exactNotificationEmployeeId(raw?.recipientEmployeeIdExact);
  if (schemaVersion >= 2 || recipientAuthUid || recipientDocumentId || recipientExact) {
    if (recipientAuthUid) return !!identity.authUid && recipientAuthUid === identity.authUid;
    if (recipientDocumentId) {
      return !!identity.employeeDocumentId
        && recipientDocumentId === identity.employeeDocumentId;
    }
    if (recipientExact) {
      return !!identity.employeeIdExact && recipientExact === identity.employeeIdExact;
    }
    return false;
  }
  if (!identity.legacyUnique) return false;
  const legacyRecipient = text(
    raw?.recipientEmployeeId || raw?.userId || raw?.employeeId,
  );
  return !!legacyRecipient
    && legacyRecipient === identity.employeeIdLegacyNormalized;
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
