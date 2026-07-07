import { buildCoverageTargetEntryUiSafetyReport } from "./coverageTargetEntryUiSafety";
import { evaluateCoverageTargetEntryReadiness } from "./coverageTargetEntryReadiness";

export interface CoverageTargetEntryLocalOnlyContract {
  localOnly: true;
  textInputAllowed: true;
  localReducerAllowed: true;
  undoAllowed: true;
  resetAllowed: true;
  ownerApprovalAllowed: false;
  firebaseReadAllowed: false;
  firebaseWriteAllowed: false;
  assignmentAllowed: false;
  workspaceMutationAllowed: false;
  publishAllowed: false;
  autoSchedulingAllowed: false;
  contractSafe: boolean;
  contractLines: readonly string[];
}

export function buildCoverageTargetEntryLocalOnlyContract(): CoverageTargetEntryLocalOnlyContract {
  const safety = buildCoverageTargetEntryUiSafetyReport();
  const readiness = evaluateCoverageTargetEntryReadiness();

  const contractSafe =
    safety.safeForLocalPreview &&
    readiness.readyForLocalEditing &&
    !readiness.readyForOwnerReviewAction &&
    !readiness.readyForFirebaseWrite &&
    !readiness.readyForAssignments &&
    !readiness.readyForManualPlanning;

  return {
    localOnly: true,
    textInputAllowed: true,
    localReducerAllowed: true,
    undoAllowed: true,
    resetAllowed: true,
    ownerApprovalAllowed: false,
    firebaseReadAllowed: false,
    firebaseWriteAllowed: false,
    assignmentAllowed: false,
    workspaceMutationAllowed: false,
    publishAllowed: false,
    autoSchedulingAllowed: false,
    contractSafe,
    contractLines: [
      "TextInput is allowed only for local draft state.",
      "Reducer/session transitions are pure local transformations.",
      "Undo/reset are local only.",
      "Owner approval is blocked.",
      "Firebase read/write is blocked.",
      "Assignments and workspace mutations are blocked.",
      "Publishing and auto scheduling are blocked.",
    ],
  };
}
