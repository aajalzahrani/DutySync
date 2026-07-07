import { getSchedulingFeatureGate } from "./featureGate";

export interface SchedulingPreviewGateResult {
  canRenderPreview: boolean;
  reason: string | null;
}

/**
 * Development-only preview gate.
 *
 * This does not enable production navigation or Firebase.
 * It only allows manually rendering the local sample-data preview
 * if a developer explicitly imports the preview screen.
 */
export function getSchedulingLocalPreviewGate(): SchedulingPreviewGateResult {
  const featureGate = getSchedulingFeatureGate("schedulingEngineV1");

  if (featureGate.enabled) {
    return {
      canRenderPreview: true,
      reason: null,
    };
  }

  return {
    canRenderPreview: false,
    reason: featureGate.reason ?? "Scheduling Engine is disabled by feature flag.",
  };
}
