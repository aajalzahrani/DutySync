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

export function hasUniqueNotificationIdentityProof(
  documents: readonly { id: string; data: () => any }[],
  identity: NotificationIdentityContext,
  isActive: (value: any) => boolean,
): boolean {
  if (documents.length >= 3) return false;
  const active = documents.filter(document => isActive(document.data()));
  return active.length === 1
    && active[0].id === identity.employeeDocumentId
    && exactNotificationEmployeeId(active[0].data().employeeIdExact) === identity.employeeIdExact;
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
  // Identity aliases are not a safe Firestore LIST authorization boundary.
  // Historical aliases are resolved by getMyNotificationHistory against the
  // protected principal, never by a client-selected OR query.
  if (text(identity.authUid)) {
    return buildAuthenticatedNotificationQuery(db, identity.authUid, pageLimit);
  }
  throw new Error('Sign in required to load notifications.');
}

export function buildAuthenticatedNotificationQuery(db: Firestore, authUid: string, pageLimit: number) {
  if (!text(authUid)) throw new Error('Notification identity is unavailable.');
  return query(
    collection(db, 'notifications'),
    where('recipientAuthUid', '==', text(authUid)),
    orderBy(CANONICAL_NOTIFICATION_TIMESTAMP_FIELD, 'desc'),
    limit(pageLimit),
  );
}

export function notificationMatchesIdentity(
  raw: any,
  identity: NotificationIdentityContext,
): boolean {
  if (notificationHasIdentityConflict(raw, identity)) return false;
  const recipientAuthUid = text(raw?.recipientAuthUid);
  // Alias consistency is not historical authorship. Match the authoritative
  // server inbox and offline cache: a verified recipient UID is mandatory.
  return !!identity.authUid && !!recipientAuthUid && recipientAuthUid === identity.authUid;
}

/** Consistency check, not immutable ownership/provenance evidence. */
export function notificationHasIdentityConflict(raw: any, identity: NotificationIdentityContext): boolean {
  const strictText = (value: unknown) => typeof value === 'string' ? value.trim() : '';
  if (!raw || !identity || !strictText(identity.authUid)
    || !strictText(identity.employeeDocumentId) || !strictText(identity.employeeIdExact)) return true;
  // Reject malformed, future, or unreviewed schema versions before any UID
  // precedence, legacy alias fallback, or on-device cache reuse.
  const schemaVersion = raw.recipientIdentitySchemaVersion;
  if (schemaVersion != null && (typeof schemaVersion !== 'number'
    || !Number.isSafeInteger(schemaVersion) || (schemaVersion !== 1 && schemaVersion !== 2))) return true;
  const canonical = ['recipientAuthUid', 'recipientEmployeeDocumentId', 'recipientEmployeeIdExact', 'employeeDocId'];
  if (canonical.some(field => raw[field] != null && typeof raw[field] !== 'string')) return true;
  if (strictText(raw.recipientAuthUid) && strictText(raw.recipientAuthUid) !== identity.authUid) return true;
  if (strictText(raw.recipientEmployeeDocumentId)
    && strictText(raw.recipientEmployeeDocumentId) !== identity.employeeDocumentId) return true;
  if (strictText(raw.employeeDocId) && strictText(raw.employeeDocId) !== identity.employeeDocumentId) return true;
  if (strictText(raw.recipientEmployeeIdExact)
    && exactNotificationEmployeeId(raw.recipientEmployeeIdExact) !== exactNotificationEmployeeId(identity.employeeIdExact)) return true;
  const accepted = new Set([strictText(identity.employeeIdLegacyNormalized), strictText(identity.employeeIdExact),
    exactNotificationEmployeeId(identity.employeeIdExact)].filter(Boolean));
  return ['recipientEmployeeId', 'userId', 'employeeId', 'receiverEmployeeId'].some(field => raw[field] != null
    && (typeof raw[field] !== 'string' || !!strictText(raw[field]) && !accepted.has(strictText(raw[field]))));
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
