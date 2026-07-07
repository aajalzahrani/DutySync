import { SCHEDULING_FEATURES } from "./features";

export type SchedulingFeatureName = keyof typeof SCHEDULING_FEATURES;

export interface SchedulingFeatureGateResult {
  enabled: boolean;
  featureName: SchedulingFeatureName;
  reason?: string;
}

export function getSchedulingFeatureGate(featureName: SchedulingFeatureName): SchedulingFeatureGateResult {
  const enabled = SCHEDULING_FEATURES[featureName];

  return {
    enabled,
    featureName,
    reason: enabled ? undefined : `${featureName} is disabled by feature flag.`,
  };
}

export function isSchedulingFeatureEnabled(featureName: SchedulingFeatureName): boolean {
  return getSchedulingFeatureGate(featureName).enabled;
}

export function assertSchedulingFeatureEnabled(featureName: SchedulingFeatureName): void {
  const gate = getSchedulingFeatureGate(featureName);

  if (!gate.enabled) {
    throw new Error(gate.reason ?? `${featureName} is disabled.`);
  }
}
