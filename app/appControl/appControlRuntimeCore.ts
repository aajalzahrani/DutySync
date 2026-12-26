import type { AppControlPolicy, NativeReleasePolicy } from './appControlTypes';
import { compareSemanticVersions, policyIsActive } from './appControlPolicy';

export type AppControlPlatform = 'ios' | 'android' | 'web';

export type AppControlRuntimeEnvironment = Readonly<{
  platform: AppControlPlatform;
  role: string;
  applicationVersion: string;
  buildNumber: number;
  runtimeVersion: string;
  updateId: string;
  updateCreatedAt: number | null;
  emergencyLaunch: boolean;
  portalRevision?: number;
}>;

export type AppControlRuntimeDecision = Readonly<{
  kind: 'allow' | 'recommended' | 'mandatory_store' | 'mandatory_ota' | 'maintenance';
  policy: AppControlPolicy | null;
  reason:
    | 'no_active_policy'
    | 'owner_web_recovery'
    | 'offline_grace'
    | 'emergency_launch_recovery'
    | 'up_to_date'
    | 'recommended_update'
    | 'minimum_release_required'
    | 'blocked_ota'
    | 'minimum_ota_required'
    | 'ota_metadata_unavailable'
    | 'runtime_incompatible'
    | 'maintenance';
  message: string;
  storeUrl: string;
}>;

type DecisionOptions = Readonly<{
  now?: number;
  cachedAt?: number | null;
  remoteLoadFailed?: boolean;
}>;

function clean(value: unknown) {
  return String(value ?? '').trim();
}

function timestampMillis(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof (value as any)?.toMillis === 'function') {
    const millis = Number((value as any).toMillis());
    return Number.isFinite(millis) ? millis : null;
  }
  if (typeof value === 'object') {
    const seconds = Number((value as any)?.seconds ?? (value as any)?._seconds);
    const nanoseconds = Number((value as any)?.nanoseconds ?? (value as any)?._nanoseconds ?? 0);
    if (Number.isFinite(seconds)) return (seconds * 1000) + Math.floor((Number.isFinite(nanoseconds) ? nanoseconds : 0) / 1_000_000);
  }
  const parsed = typeof value === 'number' ? value : Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : null;
}

function nullableInteger(value: unknown) {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function normalizedUpdateId(value: unknown) {
  return clean(value).toLowerCase();
}

function normalizeBlockedUpdateIds(value: unknown) {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value.map((item) => normalizedUpdateId(item)).filter(Boolean))).slice(0, 50);
}

function normalizeAdvertisementRouting(value: unknown) {
  if (!value || typeof value !== 'object') return undefined;
  const result: Record<string, string[]> = {};
  for (const [role, ids] of Object.entries(value as Record<string, unknown>)) {
    const key = clean(role).toLowerCase();
    if (!key || !Array.isArray(ids)) continue;
    const uniqueIds = Array.from(new Set(ids.map((id) => clean(id)).filter(Boolean))).slice(0, 20);
    if (uniqueIds.length) result[key] = uniqueIds;
  }
  return Object.keys(result).length ? result : undefined;
}

function normalizeNativePolicy(value: any, platform: 'ios' | 'android'): NativeReleasePolicy {
  const input = value && typeof value === 'object' ? value : {};
  const result: NativeReleasePolicy = {
    minimumApplicationVersion: clean(input.minimumApplicationVersion) || null,
    latestApplicationVersion: clean(input.latestApplicationVersion) || null,
    storeUrl: clean(input.storeUrl) || null,
    requiredRuntimeVersion: clean(input.requiredRuntimeVersion) || null,
    requiredUpdateId: clean(input.requiredUpdateId) || null,
    minimumOtaCreatedAt: timestampMillis(input.minimumOtaCreatedAt),
    blockedUpdateIds: normalizeBlockedUpdateIds(input.blockedUpdateIds),
  };
  if (platform === 'ios') {
    result.minimumBuildNumber = nullableInteger(input.minimumBuildNumber);
    result.latestBuildNumber = nullableInteger(input.latestBuildNumber);
  } else {
    result.minimumVersionCode = nullableInteger(input.minimumVersionCode);
    result.latestVersionCode = nullableInteger(input.latestVersionCode);
  }
  return result;
}

export function normalizePublishedAppControlPolicy(value: unknown): AppControlPolicy | null {
  if (!value || typeof value !== 'object') return null;
  const input = value as Record<string, any>;
  const mode = clean(input.mode).toLowerCase();
  if (!['off', 'recommended', 'mandatory_store', 'mandatory_ota', 'maintenance'].includes(mode)) return null;
  if (input.status !== 'published') return null;
  const revision = nullableInteger(input.revision);
  if (!revision || revision < 1) return null;
  const effectiveAt = timestampMillis(input.effectiveAt);
  const expiresAt = timestampMillis(input.expiresAt);
  if (input.effectiveAt != null && effectiveAt === null) return null;
  if (input.expiresAt != null && expiresAt === null) return null;
  if (effectiveAt !== null && expiresAt !== null && expiresAt <= effectiveAt) return null;

  return {
    schemaVersion: Number(input.schemaVersion) === 2 ? 2 : 1,
    status: 'published',
    mode: mode as AppControlPolicy['mode'],
    ios: normalizeNativePolicy(input.ios, 'ios'),
    android: normalizeNativePolicy(input.android, 'android'),
    web: {
      minimumPortalRevision: nullableInteger(input.web?.minimumPortalRevision),
      maintenanceEnabled: input.web?.maintenanceEnabled === true,
    },
    message: {
      en: clean(input.message?.en).slice(0, 600),
      ar: clean(input.message?.ar).slice(0, 600),
    },
    effectiveAt,
    expiresAt,
    gracePeriodMinutes: nullableInteger(input.gracePeriodMinutes) || 0,
    allowOfflineGrace: input.allowOfflineGrace === true,
    revision,
    basePublishedRevision: nullableInteger(input.basePublishedRevision) || undefined,
    advertisementIdsByRole: normalizeAdvertisementRouting(input.advertisementIdsByRole),
    advertisementRoutingRevision: nullableInteger(input.advertisementRoutingRevision) || undefined,
  };
}

export function nextAppControlPolicyBoundary(policy: AppControlPolicy | null, now = Date.now()) {
  if (!policy || policy.status !== 'published') return null;
  const candidates = [policy.effectiveAt, policy.expiresAt]
    .map((value) => Number(value || 0))
    .filter((value) => Number.isFinite(value) && value > now);
  return candidates.length ? Math.min(...candidates) : null;
}

function nativePolicyFor(policy: AppControlPolicy, platform: AppControlPlatform) {
  if (platform === 'ios') return policy.ios;
  if (platform === 'android') return policy.android;
  return null;
}

function nativeBuildRequirement(policy: NativeReleasePolicy, platform: AppControlPlatform) {
  return platform === 'ios'
    ? Number(policy.minimumBuildNumber || 0)
    : platform === 'android'
      ? Number(policy.minimumVersionCode || 0)
      : 0;
}

function nativeLatestBuild(policy: NativeReleasePolicy, platform: AppControlPlatform) {
  return platform === 'ios'
    ? Number(policy.latestBuildNumber || 0)
    : platform === 'android'
      ? Number(policy.latestVersionCode || 0)
      : 0;
}

function isBelowMinimum(policy: NativeReleasePolicy, environment: AppControlRuntimeEnvironment) {
  const minimumBuild = nativeBuildRequirement(policy, environment.platform);
  const versionBelow = Boolean(
    policy.minimumApplicationVersion
      && compareSemanticVersions(environment.applicationVersion, policy.minimumApplicationVersion) < 0,
  );
  return versionBelow || (minimumBuild > 0 && environment.buildNumber < minimumBuild);
}

function hasRecommendedUpdate(policy: NativeReleasePolicy, environment: AppControlRuntimeEnvironment) {
  const latestBuild = nativeLatestBuild(policy, environment.platform);
  const versionAhead = Boolean(
    policy.latestApplicationVersion
      && compareSemanticVersions(environment.applicationVersion, policy.latestApplicationVersion) < 0,
  );
  return versionAhead || (latestBuild > 0 && environment.buildNumber < latestBuild) || isBelowMinimum(policy, environment);
}

function policyMessage(policy: AppControlPolicy) {
  return policy.message.en || policy.message.ar || 'DutySync requires attention before you continue.';
}

function allow(policy: AppControlPolicy | null, reason: AppControlRuntimeDecision['reason']): AppControlRuntimeDecision {
  return { kind: 'allow', policy, reason, message: policy ? policyMessage(policy) : '', storeUrl: '' };
}

function otaConstraintFor(policy: NativeReleasePolicy) {
  return {
    minimumOtaCreatedAt: Number(policy.minimumOtaCreatedAt || 0),
    blockedUpdateIds: new Set((policy.blockedUpdateIds || []).map((id) => normalizedUpdateId(id)).filter(Boolean)),
  };
}

export function evaluateAppControlRuntime(
  policy: AppControlPolicy | null,
  environment: AppControlRuntimeEnvironment,
  options: DecisionOptions = {},
): AppControlRuntimeDecision {
  const now = options.now ?? Date.now();
  if (!policyIsActive(policy, now)) return allow(policy, 'no_active_policy');
  if (environment.platform === 'web' && environment.role === 'owner') return allow(policy, 'owner_web_recovery');

  if (options.remoteLoadFailed && policy?.allowOfflineGrace && policy.gracePeriodMinutes > 0) {
    const cachedAt = Number(options.cachedAt || 0);
    const graceMs = policy.gracePeriodMinutes * 60 * 1000;
    if (cachedAt > 0 && now >= cachedAt && now - cachedAt < graceMs) return allow(policy, 'offline_grace');
  }

  if (policy!.mode === 'maintenance') {
    if (environment.platform === 'web' && !policy!.web.maintenanceEnabled) return allow(policy, 'up_to_date');
    return { kind: 'maintenance', policy, reason: 'maintenance', message: policyMessage(policy!), storeUrl: '' };
  }

  if (environment.platform === 'web') {
    const minimumRevision = Number(policy!.web.minimumPortalRevision || 0);
    if (minimumRevision > 0 && Number(environment.portalRevision || 0) < minimumRevision) {
      return { kind: 'maintenance', policy, reason: 'minimum_release_required', message: policyMessage(policy!), storeUrl: '' };
    }
    return allow(policy, 'up_to_date');
  }

  const native = nativePolicyFor(policy!, environment.platform)!;
  if (policy!.mode === 'recommended') {
    if (!hasRecommendedUpdate(native, environment)) return allow(policy, 'up_to_date');
    return { kind: 'recommended', policy, reason: 'recommended_update', message: policyMessage(policy!), storeUrl: native.storeUrl || '' };
  }

  if (policy!.mode === 'mandatory_store') {
    if (!isBelowMinimum(native, environment)) return allow(policy, 'up_to_date');
    return { kind: 'mandatory_store', policy, reason: 'minimum_release_required', message: policyMessage(policy!), storeUrl: native.storeUrl || '' };
  }

  if (policy!.mode === 'mandatory_ota') {
    // App Control v2 deliberately does not use requiredUpdateId equality as an
    // admission gate. This prevents every normal OTA publish from invalidating
    // the currently running app simply because EAS assigned a new UUID.
    if (isBelowMinimum(native,environment)) return {kind:'mandatory_store',policy,reason:'minimum_release_required',message:policyMessage(policy!),storeUrl:native.storeUrl||''};
    const constraint = otaConstraintFor(native);
    const hasFloor = constraint.minimumOtaCreatedAt > 0;
    const hasBlockedIds = constraint.blockedUpdateIds.size > 0;

    if (!hasFloor && !hasBlockedIds) return allow(policy, 'up_to_date');

    if (native.requiredRuntimeVersion && native.requiredRuntimeVersion !== environment.runtimeVersion) {
      return {kind:'mandatory_store',policy,reason:'runtime_incompatible',message:policyMessage(policy!),storeUrl:native.storeUrl||''};
    }

    // Never let a policy lock the app while expo-updates is already running
    // its native emergency recovery path.
    if (environment.emergencyLaunch) return {kind:'mandatory_store',policy,reason:'emergency_launch_recovery',message:policyMessage(policy!),storeUrl:native.storeUrl||''};

    const currentUpdateId = normalizedUpdateId(environment.updateId);
    if (currentUpdateId && constraint.blockedUpdateIds.has(currentUpdateId)) {
      return { kind: 'mandatory_ota', policy, reason: 'blocked_ota', message: policyMessage(policy!), storeUrl: native.storeUrl || '' };
    }

    if (hasFloor) {
      const currentCreatedAt = Number(environment.updateCreatedAt || 0);
      // Missing metadata cannot prove a mandatory security update. A blocklist is
      // still enforced because it can be evaluated without a timestamp.
      if (!currentCreatedAt) return {kind:'mandatory_ota',policy,reason:'ota_metadata_unavailable',message:policyMessage(policy!),storeUrl:native.storeUrl||''};
      if (currentCreatedAt < constraint.minimumOtaCreatedAt) {
        return { kind: 'mandatory_ota', policy, reason: 'minimum_ota_required', message: policyMessage(policy!), storeUrl: native.storeUrl || '' };
      }
    }

    return allow(policy, 'up_to_date');
  }

  return allow(policy, 'up_to_date');
}
