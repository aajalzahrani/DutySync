/** Display cache only. Never use these client bytes to authorize a server read
 * or acknowledgement, nor as historical provenance for a migration. */
import { notificationHasIdentityConflict, type NotificationIdentityContext } from './notificationQuery';
export const NOTIFICATION_CACHE_VERSION = 3;
export const NOTIFICATION_CACHE_ROW_LIMIT = 200;
type CacheRow = { id: string; recipientAuthUid?: string; recipientEmployeeDocumentId?: string;
  recipientEmployeeIdExact?: string; recipientEmployeeId?: string; userId?: string; employeeId?: string };
type CacheEnvelope = { version: number; readerAuthUid: string; readerIdentityKey: string;
  historyVerified: boolean; cachedAt: number; rows: CacheRow[] };
const text = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
export function canReadNotificationSession(status: string, uid: string, authenticatedUid: string): boolean {
  return (status === 'verified' || status === 'stale_offline') && !!text(uid) && uid === authenticatedUid;
}
function cacheRowAllowed(row: any, uid: string, historyVerified: boolean, identity?: NotificationIdentityContext): row is CacheRow {
  if (!row || typeof row !== 'object' || !text(row.id) || row.id.includes('/')) return false;
  // Any entry point (even a UID-only fallback without the full identity context)
  // must reject malformed or unreviewed identity schema versions.
  const version = row.recipientIdentitySchemaVersion;
  if (version != null && (typeof version !== 'number'
    || !Number.isSafeInteger(version) || (version !== 1 && version !== 2))) return false;
  if (identity) {
    if (identity.authUid !== uid || notificationHasIdentityConflict(row, identity)) return false;
  } else {
    // An opaque cache key is not a verified employee identity. Without current
    // session bindings only a UID-only row can be checked; never infer aliases.
    if (row.recipientAuthUid !== uid || ['recipientEmployeeDocumentId','recipientEmployeeIdExact',
      'recipientEmployeeId','userId','employeeId','employeeDocId','receiverEmployeeId'].some(key => row[key] != null && row[key] !== '')) return false;
  }
  // R3: UID-less cache entries are never identity evidence, even when a prior
  // server history request reported success. Offline cache cannot confer ownership.
  return row.recipientAuthUid === uid;
}
export function createNotificationCache(rows: readonly CacheRow[], uid: string, identityKey: string,
  historyVerified: boolean, now = Date.now(), identity?: NotificationIdentityContext): CacheEnvelope {
  return {version:NOTIFICATION_CACHE_VERSION,readerAuthUid:uid,readerIdentityKey:identityKey,
    historyVerified,cachedAt:now,rows:rows.filter(row => cacheRowAllowed(row,uid,historyVerified,identity)).slice(0,NOTIFICATION_CACHE_ROW_LIMIT)};
}
export function readNotificationCache(value: any, uid: string, identityKey: string, identity?: NotificationIdentityContext): CacheRow[] {
  if (!text(uid) || !text(identityKey) || value?.version !== NOTIFICATION_CACHE_VERSION
    || value.readerAuthUid !== uid || value.readerIdentityKey !== identityKey
    || !Number.isFinite(value.cachedAt) || !Array.isArray(value.rows)
    || value.rows.length > NOTIFICATION_CACHE_ROW_LIMIT) return [];
  return value.rows.filter((row: unknown) => cacheRowAllowed(row,uid,value.historyVerified === true,identity));
}
