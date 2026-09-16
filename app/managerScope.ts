import { cloudFunctions } from './firebaseConfig';
import { httpsCallable } from './viewAs/guardedFunctions';
import {
  createProjectedManagedEmployeeScopeCoordinator,
  type ProjectedManagerScopeQueryBoundary,
} from './managerScopeCore';

export {
  MANAGER_REFERENCE_FIELDS,
  MANAGER_SCOPE_CACHE_MAX_ENTRIES,
  MANAGER_SCOPE_QUERY_CONCURRENCY_LIMIT,
  chunkIds,
} from './managerScopeCore';

const readEmployeeDirectory = httpsCallable(cloudFunctions, 'readEmployeeDirectory');

const serverProjectedManagerScopeQuery: ProjectedManagerScopeQueryBoundary = async (managerId) => {
  const response = await readEmployeeDirectory({ action: 'manager_scope', managerId });
  const payload = (response.data || {}) as any;
  const records = Array.isArray(payload?.records) ? payload.records : [];
  return records.map((record: any) => ({
    id: String(record?.id || record?.employeeId || '').trim(),
    data: {
      employeeId: String(record?.employeeId || record?.id || '').trim(),
      managerIds: Array.isArray(record?.managerIds)
        ? record.managerIds.map((value: any) => String(value || '').trim()).filter(Boolean)
        : [],
      isActive: record?.isActive === true,
    },
  })).filter((document: { id: string }) => Boolean(document.id));
};

const sharedManagerScopeCoordinator = createProjectedManagedEmployeeScopeCoordinator(
  serverProjectedManagerScopeQuery,
);

export function loadManagedEmployeeIds(user: any, includeSelf = true) {
  return sharedManagerScopeCoordinator.load(user, includeSelf);
}

export function refreshManagedEmployeeIds(user: any, includeSelf = true) {
  return sharedManagerScopeCoordinator.refresh(user, includeSelf);
}

export function clearManagedEmployeeScopeCache(user?: any, includeSelf?: boolean) {
  sharedManagerScopeCoordinator.clear(user, includeSelf);
}
