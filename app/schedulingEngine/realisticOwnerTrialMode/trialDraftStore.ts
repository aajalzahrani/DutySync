import { buildRealisticTrialDraft } from "./trialDraftFactory";
import { trialNowIso } from "./trialClock";
import type { RealisticOwnerTrialState, RealisticTrialDraft, TrialVersion } from "./realisticOwnerTrialModeTypes";

export function buildInitialRealisticOwnerTrialState(): RealisticOwnerTrialState {
  return {
    step: "idle",
    savedDraft: null,
    loadedDraft: null,
    versions: [],
    ownerReview: null,
    publishSimulation: null,
    actionLog: ["Trial mode ready. No production access is enabled."],
  };
}

export function trialSaveDraft(
  state: RealisticOwnerTrialState,
  ownerUid = "owner-trial",
  ownerEmail = "owner@example.com",
): RealisticOwnerTrialState {
  const draft = buildRealisticTrialDraft(ownerUid, ownerEmail);

  return {
    ...state,
    step: "draft_saved",
    savedDraft: draft,
    loadedDraft: null,
    ownerReview: null,
    publishSimulation: null,
    actionLog: [
      `Saved local trial draft ${draft.draftId}.`,
      "No production write occurred.",
      ...state.actionLog,
    ],
  };
}

export function trialLoadDraft(state: RealisticOwnerTrialState): RealisticOwnerTrialState {
  const draft = state.savedDraft;

  return {
    ...state,
    step: draft ? "draft_loaded" : "idle",
    loadedDraft: draft,
    actionLog: [
      draft ? `Loaded local trial draft ${draft.draftId}.` : "No local trial draft exists yet.",
      "No production read occurred.",
      ...state.actionLog,
    ],
  };
}

export function trialCreateVersion(state: RealisticOwnerTrialState): RealisticOwnerTrialState {
  const draft: RealisticTrialDraft | null = state.loadedDraft ?? state.savedDraft;

  if (!draft) {
    return {
      ...state,
      step: "idle",
      actionLog: ["Create version skipped. Save or load a trial draft first.", ...state.actionLog],
    };
  }

  const nextVersionNumber = state.versions.length + 1;
  const version: TrialVersion = {
    versionId: `v${nextVersionNumber}`,
    draftId: draft.draftId,
    versionNumber: nextVersionNumber,
    createdAt: trialNowIso(),
    localOnly: true,
    productionWrite: false,
    notes: "Local owner trial version. No production write.",
  };

  return {
    ...state,
    step: "version_created",
    versions: [...state.versions, version],
    actionLog: [
      `Created local trial version ${version.versionId}.`,
      "No production write occurred.",
      ...state.actionLog,
    ],
  };
}
