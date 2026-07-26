import { collection, getDocs, query, where } from 'firebase/firestore';

import { db } from './firebaseConfig';
import {
  createManagedEmployeeScopeCoordinator,
  type ManagerScopeQueryBoundary,
} from './managerScopeCore';

export {
  MANAGER_REFERENCE_FIELDS,
  MANAGER_SCOPE_CACHE_MAX_ENTRIES,
  MANAGER_SCOPE_QUERY_CONCURRENCY_LIMIT,
  chunkIds,
} from './managerScopeCore';

const firestoreManagerScopeQuery: ManagerScopeQueryBoundary = async (field, operator, value) => {
  const snapshot = await getDocs(query(collection(db, 'employees'), where(field, operator, value)));
  return snapshot.docs.map((document) => ({
    id: document.id,
    data: document.data() as Record<string, any>,
  }));
};

const sharedManagerScopeCoordinator = createManagedEmployeeScopeCoordinator(firestoreManagerScopeQuery);

export function loadManagedEmployeeIds(user: any, includeSelf = true) {
  return sharedManagerScopeCoordinator.load(user, includeSelf);
}

export function refreshManagedEmployeeIds(user: any, includeSelf = true) {
  return sharedManagerScopeCoordinator.refresh(user, includeSelf);
}

export function clearManagedEmployeeScopeCache(user?: any, includeSelf?: boolean) {
  sharedManagerScopeCoordinator.clear(user, includeSelf);
}
