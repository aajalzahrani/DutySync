import { trialNowIso } from "./trialClock";
import type { RealisticOwnerTrialState, TrialPublishSimulation } from "./realisticOwnerTrialModeTypes";

export function buildTrialPublishSimulation(state: RealisticOwnerTrialState): TrialPublishSimulation {
  const draft = state.loadedDraft ?? state.savedDraft;
  const changedSlotCount = draft?.placements.length ?? 0;

  return {
    simulationId: "trial-publish-simulation-001",
    draftId: draft?.draftId ?? "missing-trial-draft",
    simulatedAt: trialNowIso(),
    localOnly: true,
    productionWrite: false,
    productionRead: false,
    realPublish: false,
    currentScheduleMutation: false,
    assignmentCreation: false,
    workspaceMutation: false,
    changedSlotCount,
    blockedReason: "Final publish is disabled. This is a local simulation only.",
    resultLines: draft
      ? [
          `Would change ${changedSlotCount} trial slots if this were a real publish.`,
          `Conflict count: ${draft.validation.conflictCount}`,
          `Warning count: ${draft.validation.warningCount}`,
          "No production write occurred.",
          "No current schedule mutation occurred.",
          "No assignments were created.",
          "No workspace mutation occurred.",
        ]
      : [
          "No trial draft exists yet.",
          "No production write occurred.",
          "No current schedule mutation occurred.",
        ],
  };
}

export function trialSimulatePublish(state: RealisticOwnerTrialState): RealisticOwnerTrialState {
  const publishSimulation = buildTrialPublishSimulation(state);

  return {
    ...state,
    step: "publish_simulated",
    publishSimulation,
    actionLog: [
      `Publish simulation completed for ${publishSimulation.draftId}.`,
      publishSimulation.blockedReason,
      ...state.actionLog,
    ],
  };
}
