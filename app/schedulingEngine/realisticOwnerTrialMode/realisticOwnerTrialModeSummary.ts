import { REALISTIC_OWNER_TRIAL_MODE_FLAGS } from "./realisticOwnerTrialModeFlags";
import { buildInitialRealisticOwnerTrialState, trialCreateVersion, trialLoadDraft, trialSaveDraft } from "./trialDraftStore";
import { trialPrepareOwnerReview } from "./trialOwnerReview";
import { trialSimulatePublish } from "./trialPublishSimulation";

export interface RealisticOwnerTrialModeSummary {
  ownerTrialModeEnabled: boolean;
  readyForApkTrial: boolean;
  productionWrite: false;
  productionRead: false;
  realPublish: false;
  visibleProductionSave: false;
  approvalExecution: false;
  assignments: false;
  workspaceMutation: false;
  currentScheduleMutation: false;
  summaryLines: readonly string[];
}

export function summarizeRealisticOwnerTrialMode(): RealisticOwnerTrialModeSummary {
  const saved = trialSaveDraft(buildInitialRealisticOwnerTrialState());
  const loaded = trialLoadDraft(saved);
  const versioned = trialCreateVersion(loaded);
  const reviewed = trialPrepareOwnerReview(versioned);
  const simulated = trialSimulatePublish(reviewed);

  return {
    ownerTrialModeEnabled: REALISTIC_OWNER_TRIAL_MODE_FLAGS.ownerTrialModeEnabled,
    readyForApkTrial:
      Boolean(simulated.savedDraft) &&
      Boolean(simulated.loadedDraft) &&
      simulated.versions.length === 1 &&
      Boolean(simulated.ownerReview?.readyForOwnerReview) &&
      Boolean(simulated.publishSimulation) &&
      !simulated.publishSimulation?.productionWrite &&
      !simulated.publishSimulation?.realPublish,
    productionWrite: false,
    productionRead: false,
    realPublish: false,
    visibleProductionSave: false,
    approvalExecution: false,
    assignments: false,
    workspaceMutation: false,
    currentScheduleMutation: false,
    summaryLines: [
      "Owner trial mode is enabled for APK testing.",
      "Trial Save/Load/Version/Review/Publish Simulation are local-only.",
      "Final publish is simulation-only.",
      "Production write/read are disabled.",
      "Assignments, workspace mutation, and current schedule mutation are disabled.",
    ],
  };
}
