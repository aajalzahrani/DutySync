import { schedulingEmployeeProjectionId } from './schedulingCalendarProjection';
import { schedulingInputSignature } from './schedulingDraftSnapshot';

export type EmployeeProjectionManifest = {
  schemaVersion: 1;
  employeeProjectionCount: number;
  employeeProjectionIdsHash: string;
};

function canonicalEmployeeIds(value: any): string[] {
  const workforce = Array.isArray(value?.inputSnapshot?.workforce?.included)
    ? value.inputSnapshot.workforce.included.map((item: any) => String(item?.employeeId || '').trim())
    : [];
  const assignments = Array.isArray(value?.assignments)
    ? value.assignments.map((item: any) => String(item?.employeeId || '').trim())
    : [];
  return [...new Set([...workforce, ...assignments].filter(Boolean))].sort();
}

export function buildEmployeeProjectionManifest(value: any): EmployeeProjectionManifest {
  const projectionIds = canonicalEmployeeIds(value).map(schedulingEmployeeProjectionId).sort();
  return {
    schemaVersion: 1,
    employeeProjectionCount: projectionIds.length,
    employeeProjectionIdsHash: schedulingInputSignature({ projectionIds }),
  };
}

export function validateEmployeeProjectionCompleteness(input: {
  version: any;
  projectionDocuments: Array<{ id: string; data?: Record<string, any> }>;
}): { valid: boolean; reason: string | null; expectedCount: number; actualCount: number } {
  const computedManifest = buildEmployeeProjectionManifest(input.version);
  const storedManifest = input.version?.employeeProjectionManifest as Partial<EmployeeProjectionManifest> | null | undefined;
  const declaredCountValue = storedManifest?.employeeProjectionCount ?? input.version?.employeeProjectionCount;
  const declaredCount = declaredCountValue == null ? null : Number(declaredCountValue);
  const expectedCount = computedManifest.employeeProjectionCount;
  const projectionIds = [...new Set(input.projectionDocuments.map((item) => String(item.id || '').trim()).filter(Boolean))].sort();
  const actualCount = projectionIds.length;

  if (declaredCount != null && (!Number.isInteger(declaredCount) || declaredCount < 0)) {
    return { valid: false, reason: 'The rollback target has an invalid employee projection count.', expectedCount, actualCount };
  }
  if (declaredCount != null && declaredCount !== expectedCount) {
    return { valid: false, reason: `The rollback target projection metadata declares ${declaredCount} employee projection(s), but the immutable version requires ${expectedCount}.`, expectedCount, actualCount };
  }
  if (storedManifest?.employeeProjectionIdsHash && storedManifest.employeeProjectionIdsHash !== computedManifest.employeeProjectionIdsHash) {
    return { valid: false, reason: 'The rollback target projection manifest does not match the immutable schedule version.', expectedCount, actualCount };
  }
  if (String(input.version?.projectionStatus || 'ready') !== 'ready') {
    return { valid: false, reason: 'The rollback target employee projections are not marked ready.', expectedCount, actualCount };
  }
  if (actualCount !== expectedCount) {
    return { valid: false, reason: `The rollback target has ${actualCount} employee projection(s), but ${expectedCount} are required.`, expectedCount, actualCount };
  }

  const actualHash = schedulingInputSignature({ projectionIds });
  const expectedHash = computedManifest.employeeProjectionIdsHash;
  if (expectedHash && actualHash !== expectedHash) {
    return { valid: false, reason: 'The rollback target employee projection manifest does not match the stored employee projections.', expectedCount, actualCount };
  }

  const versionId = String(input.version?.versionId || '').trim();
  const mismatchedVersion = input.projectionDocuments.some((item) => {
    const value = String(item.data?.versionId || '').trim();
    return value && versionId && value !== versionId;
  });
  if (mismatchedVersion) {
    return { valid: false, reason: 'One or more employee projections belong to another schedule version.', expectedCount, actualCount };
  }

  return { valid: true, reason: null, expectedCount, actualCount };
}
