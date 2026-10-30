import { collection, documentId, getDocsFromServer, limit, orderBy, query, startAfter, where, type QueryConstraint, type QueryDocumentSnapshot } from 'firebase/firestore';
import { auth, db } from '../firebaseConfig';
import { isViewAsActive } from '../viewAs/viewAsRuntime';
import { isExecutiveShowcaseRuntimeActive } from '../showcase/executiveShowcaseRuntime';

const PAGE_SIZE = 50;
export const UID_HISTORY_CURSOR_PREFIX = 'uid-history:v1:';

function currentUid(): string {
  if (isViewAsActive() || isExecutiveShowcaseRuntimeActive()) throw new Error('Notifications are unavailable.');
  const uid = String(auth.currentUser?.uid || '').trim();
  if (!uid) throw new Error('Sign in required.');
  return uid;
}
function assertSession(uid: string) {
  if (currentUid() !== uid) throw new Error('Notification session changed.');
}

/** Degraded UID-owned history only when the additive server endpoint does not
 * exist. NEVER queries an employee alias, invents ownership or masks denial.
 * Cursors are session-local snapshot handles, not caller-selected identities.
 */
export function createUidNotificationHistoryReader() {
  let account = '';
  let generation = 0;
  let sequence = 0;
  const cursors = new Map<string, QueryDocumentSnapshot>();
  return async (cursor: string | null) => {
    const uid = currentUid();
    if (account !== uid) { account = uid; generation += 1; cursors.clear(); }
    if (cursor === null) { generation += 1; cursors.clear(); }
    const requestGeneration = generation;
    if (cursor && (!cursor.startsWith(UID_HISTORY_CURSOR_PREFIX) || !cursors.has(cursor))) {
      throw new Error('Notifications are unavailable.');
    }
    const constraints: QueryConstraint[] = [where('recipientAuthUid', '==', uid), orderBy('createdAt', 'desc'), orderBy(documentId(), 'desc')];
    if (cursor) constraints.push(startAfter(cursors.get(cursor)!));
    constraints.push(limit(PAGE_SIZE + 1));
    const snapshot = await getDocsFromServer(query(collection(db, 'notifications'), ...constraints));
    assertSession(uid);
    if (generation !== requestGeneration) throw new Error('Notification session changed.');
    const scanned = snapshot.docs.slice(0, PAGE_SIZE);
    // Defensive filter is not the security boundary: the server query itself
    // always contains auth UID equality, including when deployed Rules are old.
    const items = scanned.filter(doc => doc.data().recipientAuthUid === uid).map(doc => ({ ...doc.data(), id: doc.id }));
    let nextCursor: string | null = null;
    if (snapshot.size > PAGE_SIZE && scanned.length) {
      nextCursor = `${UID_HISTORY_CURSOR_PREFIX}${generation}:${++sequence}`;
      cursors.set(nextCursor, scanned[scanned.length - 1]);
      while (cursors.size > 4) cursors.delete(cursors.keys().next().value!);
    }
    return { version: 1, items, nextCursor, legacyStatus: 'unresolved' as const, historyScope: 'uid-only' as const };
  };
}

/** Query both document ID AND authenticated recipient; never GET a potentially
 * foreign document and filter its content after retrieval on permissive Rules.
 */
export async function resolveUidNotificationRecord(notificationId: string) {
  if (!notificationId || notificationId.includes('/') || ['.', '..'].includes(notificationId)
    || Array.from(notificationId).reduce((bytes, char) => bytes + (char.codePointAt(0)! <= 0x7f ? 1
      : char.codePointAt(0)! <= 0x7ff ? 2 : char.codePointAt(0)! <= 0xffff ? 3 : 4), 0) > 1500) throw new Error('Notifications are unavailable.');
  const uid = currentUid();
  const result = await getDocsFromServer(query(collection(db, 'notifications'),
    where('recipientAuthUid', '==', uid), where(documentId(), '==', notificationId), limit(1))).catch((error: any) => {
      // A document-ID constrained query can be denied for an unowned record
      // rather than yielding zero rows. Return no record, just like the server
      // lookup. Never retry a broader query or retrieve/filter foreign content.
      if (error?.code === 'permission-denied') return null;
      throw error;
    });
  assertSession(uid);
  const doc = result?.docs.find(row => row.id === notificationId && row.data().recipientAuthUid === uid);
  return doc ? { ...doc.data(), id: doc.id } : null;
}
