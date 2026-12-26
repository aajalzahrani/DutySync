import type { AppControlMode, AppControlPolicy } from './appControlTypes';

export const APP_CONTROL_POLICY_CONFIRMATION = 'PUBLISH MANDATORY POLICY';

export function compareSemanticVersions(left: unknown, right: unknown) {
  const leftParts = String(left || '0').replace(/^v/i, '').split('-')[0].split('.').map((part) => Number(part) || 0);
  const rightParts = String(right || '0').replace(/^v/i, '').split('-')[0].split('.').map((part) => Number(part) || 0);
  const length = Math.max(leftParts.length, rightParts.length);
  for (let index = 0; index < length; index += 1) {
    const difference = (leftParts[index] || 0) - (rightParts[index] || 0);
    if (difference !== 0) return difference > 0 ? 1 : -1;
  }
  return 0;
}

export function emptyPolicyDraft(): AppControlPolicy {
  const native = {
    minimumApplicationVersion: null,
    latestApplicationVersion: null,
    storeUrl: null,
    requiredRuntimeVersion: null,
    requiredUpdateId: null,
    minimumOtaCreatedAt: null,
    blockedUpdateIds: [],
  };
  return {
    schemaVersion: 2,
    status: 'draft',
    mode: 'off',
    ios: { ...native, minimumBuildNumber: null, latestBuildNumber: null },
    android: { ...native, minimumVersionCode: null, latestVersionCode: null },
    web: { minimumPortalRevision: null, maintenanceEnabled: false },
    message: { en: '', ar: '' },
    effectiveAt: null,
    expiresAt: null,
    gracePeriodMinutes: 0,
    allowOfflineGrace: false,
    revision: 0,
  };
}

export function modeLabel(mode: AppControlMode) {
  if (mode === 'mandatory_store') return 'Mandatory Store Update';
  if (mode === 'mandatory_ota') return 'Mandatory OTA Update';
  if (mode === 'maintenance') return 'Maintenance';
  if (mode === 'recommended') return 'Recommended Update';
  return 'Off';
}

export function policyIsActive(policy: AppControlPolicy | null, now = Date.now()) {
  if (!policy || policy.status !== 'published' || policy.mode === 'off') return false;
  if (policy.effectiveAt && now < policy.effectiveAt) return false;
  if (policy.expiresAt && now >= policy.expiresAt) return false;
  return true;
}
