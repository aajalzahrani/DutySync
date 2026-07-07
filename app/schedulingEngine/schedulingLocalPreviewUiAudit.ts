import { SCHEDULING_FEATURES } from "./features";
import { buildLocalSchedulingPreferencePreviewData } from "./schedulingPreferenceLocalPreviewData";
import { buildSchedulingPreferenceReviewModel } from "./schedulingPreferenceReviewModel";
import { createDefaultSchedulingRuleSet } from "./schedulingRuleDefaults";
import { evaluateSchedulingRuleReadiness } from "./schedulingRuleReadiness";

export interface SchedulingLocalPreviewUiAudit {
  featureEnabled: boolean;
  usesLocalPreferenceData: true;
  usesLocalRuleData: true;
  firebaseReads: false;
  firebaseWrites: false;
  scheduleGeneration: false;
  safeToShipLocked: boolean;
  previewRows: number;
  ruleReadyForLocalPreview: boolean;
}

export function buildSchedulingLocalPreviewUiAudit(): SchedulingLocalPreviewUiAudit {
  const preferenceData = buildLocalSchedulingPreferencePreviewData();
  const preferenceModel = buildSchedulingPreferenceReviewModel(preferenceData);
  const ruleSet = createDefaultSchedulingRuleSet();
  const readiness = evaluateSchedulingRuleReadiness(ruleSet);
  const featureEnabled = Boolean(SCHEDULING_FEATURES.schedulingEngineV1);

  return {
    featureEnabled,
    usesLocalPreferenceData: true,
    usesLocalRuleData: true,
    firebaseReads: false,
    firebaseWrites: false,
    scheduleGeneration: false,
    safeToShipLocked: !featureEnabled,
    previewRows: preferenceModel.rows.length,
    ruleReadyForLocalPreview: readiness.readyForLocalPreview,
  };
}
