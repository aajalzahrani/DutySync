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
  const entitySnap = await getDoc(doc(db, target.entityCollection, target.entityId));
  return entitySnap.exists()
    && notificationEntityBelongsToUser(
      entitySnap.data(),
      employeeId,
      role,
      target.entityCollection,
    );
}

