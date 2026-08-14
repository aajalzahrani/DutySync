import { httpsCallable } from '../viewAs/guardedFunctions';

import { auth, cloudFunctions } from '../firebaseConfig';
import {
  createNotificationReadCoordinator,
  type MarkReadDependencies,
} from './notificationReadCoordinator';

const coordinator = createNotificationReadCoordinator();

function productionDependencies(): MarkReadDependencies {
  return {
    authUid: () => String(auth.currentUser?.uid || ''),
    getIdToken: async () => String(await auth.currentUser?.getIdToken?.().catch(() => '') || ''),
    invoke: async (payload) => {
      const callable = httpsCallable(cloudFunctions, 'markNotificationRead');
      await callable(payload);
    },
    now: () => Date.now(),
  };
}

export function clearNotificationReadCoordinatorForTests() {
  coordinator.clear();
}

export function markNotificationReadOnce(
  notificationId: string,
  dependencies: MarkReadDependencies = productionDependencies(),
) {
  return coordinator.request(notificationId, dependencies);
}

