import { buildDraftSaveUiGateModel } from "./draftSaveUiGateModel";
import { summarizeControlledDraftSaveReadiness } from "./controlledDraftSaveReadinessSummary";

export interface GoalTwoControlledSaveReadiness {
  localOnly: true;
  dryRunOnly: true;
  goalName: "Controlled draft save readiness";
  goalReadyForCodexReview: boolean;
  readyForRealFirebaseWrite: false;
  readyForRealSave: false;
  readyForAssignments: false;
  readyForPublish: false;
  nextAllowedAfterPass: "emulator_or_hard_gated_write_phase";
  nextStillForbidden: readonly string[];
  goalLines: readonly string[];
}

export function buildGoalTwoControlledSaveReadiness(): GoalTwoControlledSaveReadiness {
  const readiness = summarizeControlledDraftSaveReadiness();
  const uiGate = buildDraftSaveUiGateModel();

  return {
    localOnly: true,
    dryRunOnly: true,
    goalName: "Controlled draft save readiness",
    goalReadyForCodexReview: readiness.readyForCodexReview && uiGate.showPreviewStatusOnly,
    readyForRealFirebaseWrite: false,
    readyForRealSave: false,
    readyForAssignments: false,
    readyForPublish: false,
    nextAllowedAfterPass: "emulator_or_hard_gated_write_phase",
    nextStillForbidden: [
      "No assignment draft creation.",
      "No employee assignment.",
      "No production employee selection.",
      "No workspace mutation.",
      "No publish execution.",
      "No auto scheduler execution.",
    ],
    goalLines: [
      "Goal 2 readiness prepares controlled save design and hard gate only.",
      "Codex review is required before any write-capable phase.",
      "The next phase may be emulator-only or hard-gated write only if explicitly approved.",
      "Production publish and assignments remain forbidden.",
    ],
  };
}
