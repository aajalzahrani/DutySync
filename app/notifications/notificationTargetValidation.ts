import { doc, getDoc } from 'firebase/firestore';

import { db } from '../firebaseConfig';
import { notificationEntityBelongsToUser } from './notificationLifecycle';
import type { NotificationRouteTarget } from './notificationRouting';

export async function validateNotificationTarget(
  target: NotificationRouteTarget,
  employeeId: string,
  role: string,
) {
  if (!target.authorized) return false;
  if (!target.entityCollection || !target.entityId) return true;
  try {
    const entitySnap = await getDoc(doc(db, target.entityCollection, target.entityId));
    return entitySnap.exists()
      && notificationEntityBelongsToUser(
        entitySnap.data(),
        employeeId,
        role,
        target.entityCollection,
      );
  } catch (error) {
    // A revoked/deleted target must not leave a push tap pending forever.
    // Only an authoritative denial is an unavailable target. Connectivity and
    // authentication failures still propagate so callers preserve their retry.
    const code = (error as { code?: string })?.code;
    if (code === 'permission-denied' || code === 'firestore/permission-denied') return false;
    throw error;
  }
}

