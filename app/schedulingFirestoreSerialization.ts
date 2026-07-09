export const APPROVED_SCHEDULING_SETUP_COLLECTIONS = [
  'schedulingRuleSets',
  'schedulingCodeCatalog',
  'schedulingGroups',
  'schedulingWorkingAreas',
] as const;

export type ApprovedSchedulingSetupCollection = typeof APPROVED_SCHEDULING_SETUP_COLLECTIONS[number];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object') return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function sanitizeValue(value: unknown): unknown {
  if (typeof value === 'undefined') return undefined;

  if (Array.isArray(value)) {
    return value.map((item) => (typeof item === 'undefined' ? null : sanitizeValue(item)));
  }

  if (!isPlainObject(value)) {
    return value;
  }

  return Object.entries(value).reduce<Record<string, unknown>>((next, [key, child]) => {
    if (typeof child === 'undefined') return next;
    next[key] = sanitizeValue(child);
    return next;
  }, {});
}

export function sanitizeSchedulingFirestoreData<T>(value: T): T {
  return sanitizeValue(value) as T;
}

export function assertNoUndefinedSchedulingData(value: unknown, path = 'payload') {
  if (typeof value === 'undefined') {
    throw new Error(`Scheduling Firestore payload contains undefined at ${path}`);
  }

  if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoUndefinedSchedulingData(item, `${path}[${index}]`));
    return;
  }

  if (!isPlainObject(value)) return;

  Object.entries(value).forEach(([key, child]) => {
    assertNoUndefinedSchedulingData(child, `${path}.${key}`);
  });
}

export function isApprovedSchedulingSetupCollection(value: string): value is ApprovedSchedulingSetupCollection {
  return APPROVED_SCHEDULING_SETUP_COLLECTIONS.includes(value as ApprovedSchedulingSetupCollection);
}

export function assertApprovedSchedulingSetupPath(collectionPath: string, documentId: string) {
  if (!isApprovedSchedulingSetupCollection(collectionPath)) {
    throw new Error(`Unapproved scheduling setup collection: ${collectionPath}`);
  }

  if (!String(documentId || '').trim()) {
    throw new Error(`Missing scheduling setup document id for ${collectionPath}`);
  }
}
