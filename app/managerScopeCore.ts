export const MANAGER_REFERENCE_FIELDS = ['lineManagerId', 'lineManagerEmployeeId', 'lineManager'] as const;
export const MANAGER_SCOPE_QUERY_CONCURRENCY_LIMIT = 4;
export const MANAGER_SCOPE_CACHE_MAX_ENTRIES = 10;

type ManagerReferenceField = typeof MANAGER_REFERENCE_FIELDS[number];

export type EmployeeScopeDocument = {
  id: string;
  data: Record<string, any>;
};

export type ManagerScopeQueryBoundary = (
  field: ManagerReferenceField,
  operator: '==' | 'in',
  value: string | string[],
) => Promise<EmployeeScopeDocument[]>;

type EmployeeScopeRow = {
  id: string;
  employeeId: string;
  lineManagerId: string;
  lineManagerEmployeeId: string;
  isActive: boolean;
};

type ScopeCacheEntry = {
  result?: readonly string[];
  inFlight?: Promise<string[]>;
};

export function normalizeManagerReferenceFieldsForStorage(input: Record<string, any>) {
  const normalized: Record<string, any> = {};
  MANAGER_REFERENCE_FIELDS.forEach((field) => {
    if (!Object.prototype.hasOwnProperty.call(input, field)) return;
    const value = input[field];
    normalized[field] = value === null || value === undefined || value === ''
      ? value
      : String(value);
  });
  return normalized;
}

function managerKey(user: any) {
  return String(user?.employeeId || user?.id || '').trim();
}

function scopeCacheKey(user: any, includeSelf: boolean) {
  const id = managerKey(user);
  const authIdentity = String(user?.authUid || '').trim();
  return `${authIdentity || 'employee'}:${id}:${includeSelf ? 'self' : 'reports'}`;
}

function normalizeEmployee(document: EmployeeScopeDocument): EmployeeScopeRow {
  const raw = document.data;
  return {
    id: document.id,
    employeeId: String(raw?.employeeId || document.id || '').trim(),
    lineManagerId: String(raw?.lineManagerId || '').trim(),
    lineManagerEmployeeId: String(raw?.lineManagerEmployeeId || raw?.lineManager || '').trim(),
    isActive: raw?.isActive === true,
  };
}

function reportsTo(employee: EmployeeScopeRow, managerId: string) {
  return Boolean(managerId) && (employee.lineManagerId === managerId || employee.lineManagerEmployeeId === managerId);
}

async function runWithConcurrencyLimit<T>(
  tasks: Array<() => Promise<T>>,
  limitCount = MANAGER_SCOPE_QUERY_CONCURRENCY_LIMIT,
) {
  if (!tasks.length) return [] as T[];
  const results = new Array<T>(tasks.length);
  let nextIndex = 0;
  let failure: unknown;

  async function worker() {
    while (failure === undefined) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= tasks.length) return;
      try {
        results[index] = await tasks[index]();
      } catch (error) {
        failure = error;
      }
    }
  }

  const workers = Array.from(
    { length: Math.min(limitCount, tasks.length) },
    () => worker(),
  );
  await Promise.all(workers);
  if (failure !== undefined) throw failure;
  return results;
}

function mergeDocuments(groups: EmployeeScopeDocument[][]) {
  const byDocumentId = new Map<string, EmployeeScopeDocument>();
  groups.forEach((documents) => {
    documents.forEach((document) => {
      if (!byDocumentId.has(document.id)) byDocumentId.set(document.id, document);
    });
  });
  return Array.from(byDocumentId.values());
}

export async function resolveManagedEmployeeIds(
  user: any,
  includeSelf: boolean,
  queryBoundary: ManagerScopeQueryBoundary,
) {
  const id = managerKey(user);
  if (!id) return [];

  const directGroups = await runWithConcurrencyLimit(
    MANAGER_REFERENCE_FIELDS.map((field) => () => queryBoundary(field, '==', id)),
  );
  const direct = mergeDocuments(directGroups)
    .map(normalizeEmployee)
    .filter((employee) => employee.isActive && reportsTo(employee, id));
  const directIds = Array.from(new Set(
    direct.map((employee) => employee.employeeId || employee.id).filter(Boolean),
  ));

  const secondLevelGroups: EmployeeScopeDocument[][] = [];
  const directIdChunks = chunkIds(directIds);
  if (directIdChunks.length) {
    const queriedGroups = await runWithConcurrencyLimit(
      directIdChunks.flatMap((ids) => MANAGER_REFERENCE_FIELDS.map(
        (field) => () => queryBoundary(field, 'in', ids),
      )),
    );
    secondLevelGroups.push(...queriedGroups);
  }
  const directIdSet = new Set(directIds);
  const directDocumentIds = new Set(direct.map((employee) => employee.id));
  const secondLevel = mergeDocuments(secondLevelGroups)
    .filter((document) => !directDocumentIds.has(document.id))
    .map(normalizeEmployee)
    .filter((employee) => {
      if (!employee.isActive) return false;
      const employeeManagerId = employee.lineManagerEmployeeId || employee.lineManagerId;
      return directIdSet.has(employeeManagerId);
    });

  const allowed = new Set<string>();
  if (includeSelf) allowed.add(id);
  direct.forEach((employee) => allowed.add(employee.employeeId || employee.id));
  secondLevel.forEach((employee) => allowed.add(employee.employeeId || employee.id));
  return Array.from(allowed).filter(Boolean);
}

export function createManagedEmployeeScopeCoordinator(queryBoundary: ManagerScopeQueryBoundary) {
  const cache = new Map<string, ScopeCacheEntry>();

  function touch(key: string, entry: ScopeCacheEntry) {
    cache.delete(key);
    cache.set(key, entry);
    while (cache.size > MANAGER_SCOPE_CACHE_MAX_ENTRIES) {
      const oldestKey = cache.keys().next().value as string | undefined;
      if (!oldestKey) break;
      cache.delete(oldestKey);
    }
  }

  function load(user: any, includeSelf = true) {
    const id = managerKey(user);
    if (!id) return Promise.resolve([]);
    const key = scopeCacheKey(user, includeSelf);
    const cached = cache.get(key);
    if (cached?.result) {
      touch(key, cached);
      return Promise.resolve([...cached.result]);
    }
    if (cached?.inFlight) {
      touch(key, cached);
      return cached.inFlight;
    }

    const entry: ScopeCacheEntry = {};
    const promise = resolveManagedEmployeeIds(user, includeSelf, queryBoundary)
      .then((result) => {
        if (cache.get(key) === entry) {
          entry.result = Object.freeze([...result]);
          entry.inFlight = undefined;
          touch(key, entry);
        }
        return [...result];
      })
      .catch((error) => {
        if (cache.get(key) === entry) cache.delete(key);
        throw error;
      });
    entry.inFlight = promise;
    touch(key, entry);
    return promise;
  }

  function refresh(user: any, includeSelf = true) {
    const id = managerKey(user);
    if (!id) return Promise.resolve([]);
    const key = scopeCacheKey(user, includeSelf);
    const current = cache.get(key);
    if (current?.inFlight) return current.inFlight;
    cache.delete(key);
    return load(user, includeSelf);
  }

  function clear(user?: any, includeSelf?: boolean) {
    if (!user) {
      cache.clear();
      return;
    }
    if (typeof includeSelf === 'boolean') {
      cache.delete(scopeCacheKey(user, includeSelf));
      return;
    }
    cache.delete(scopeCacheKey(user, true));
    cache.delete(scopeCacheKey(user, false));
  }

  return {
    load,
    refresh,
    clear,
    getCacheSize: () => cache.size,
  };
}

export type ProjectedManagerScopeQueryBoundary = (
  managerId: string,
) => Promise<EmployeeScopeDocument[]>;

function normalizeProjectedScopeDocument(document: EmployeeScopeDocument) {
  const raw = document.data || {};
  const managerIds = Array.isArray(raw.managerIds)
    ? raw.managerIds.map((value: any) => String(value || '').trim()).filter(Boolean)
    : [];
  return {
    id: document.id,
    employeeId: String(raw.employeeId || document.id || '').trim(),
    managerIds,
    isActive: raw.isActive === true,
  };
}

export async function resolveManagedEmployeeIdsFromProjection(
  user: any,
  includeSelf: boolean,
  queryBoundary: ProjectedManagerScopeQueryBoundary,
) {
  const id = managerKey(user);
  if (!id) return [];

  const documents = await queryBoundary(id);
  const allowed = new Set<string>();
  if (includeSelf) allowed.add(id);

  documents
    .map(normalizeProjectedScopeDocument)
    .filter((employee) => employee.isActive && employee.managerIds.includes(id))
    .forEach((employee) => {
      const employeeId = employee.employeeId || employee.id;
      if (employeeId) allowed.add(employeeId);
    });

  return Array.from(allowed).filter(Boolean);
}

export function createProjectedManagedEmployeeScopeCoordinator(
  queryBoundary: ProjectedManagerScopeQueryBoundary,
) {
  const cache = new Map<string, ScopeCacheEntry>();

  function touch(key: string, entry: ScopeCacheEntry) {
    cache.delete(key);
    cache.set(key, entry);
    while (cache.size > MANAGER_SCOPE_CACHE_MAX_ENTRIES) {
      const oldestKey = cache.keys().next().value as string | undefined;
      if (!oldestKey) break;
      cache.delete(oldestKey);
    }
  }

  function load(user: any, includeSelf = true) {
    const id = managerKey(user);
    if (!id) return Promise.resolve([]);
    const key = scopeCacheKey(user, includeSelf);
    const cached = cache.get(key);
    if (cached?.result) {
      touch(key, cached);
      return Promise.resolve([...cached.result]);
    }
    if (cached?.inFlight) {
      touch(key, cached);
      return cached.inFlight;
    }

    const entry: ScopeCacheEntry = {};
    const promise = resolveManagedEmployeeIdsFromProjection(user, includeSelf, queryBoundary)
      .then((result) => {
        if (cache.get(key) === entry) {
          entry.result = Object.freeze([...result]);
          entry.inFlight = undefined;
          touch(key, entry);
        }
        return [...result];
      })
      .catch((error) => {
        if (cache.get(key) === entry) cache.delete(key);
        throw error;
      });
    entry.inFlight = promise;
    touch(key, entry);
    return promise;
  }

  function refresh(user: any, includeSelf = true) {
    const id = managerKey(user);
    if (!id) return Promise.resolve([]);
    const key = scopeCacheKey(user, includeSelf);
    const current = cache.get(key);
    if (current?.inFlight) return current.inFlight;
    cache.delete(key);
    return load(user, includeSelf);
  }

  function clear(user?: any, includeSelf?: boolean) {
    if (!user) {
      cache.clear();
      return;
    }
    if (typeof includeSelf === 'boolean') {
      cache.delete(scopeCacheKey(user, includeSelf));
      return;
    }
    cache.delete(scopeCacheKey(user, true));
    cache.delete(scopeCacheKey(user, false));
  }

  return {
    load,
    refresh,
    clear,
    getCacheSize: () => cache.size,
  };
}

export function chunkIds(ids: string[], size = 30) {
  const clean = Array.from(new Set(ids.filter(Boolean)));
  const chunks: string[][] = [];
  for (let i = 0; i < clean.length; i += size) chunks.push(clean.slice(i, i + size));
  return chunks;
}
