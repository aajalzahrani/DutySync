import { createCoverageTargetEntrySession } from "./coverageTargetEntrySession";

export interface CoverageTargetEntryUiSafetyReport {
  localOnly: true;
  rendersTextInputs: true;
  textInputsPersistToFirebase: false;
  approvalActionEnabled: false;
  assignmentsEnabled: false;
  workspaceMutationEnabled: false;
  publishEnabled: false;
  safeForLocalPreview: boolean;
  safetyLines: readonly string[];
}

export function buildCoverageTargetEntryUiSafetyReport(): CoverageTargetEntryUiSafetyReport {
  const session = createCoverageTargetEntrySession();

  return {
    localOnly: true,
    rendersTextInputs: true,
    textInputsPersistToFirebase: false,
    approvalActionEnabled: false,
    assignmentsEnabled: false,
    workspaceMutationEnabled: false,
    publishEnabled: false,
    safeForLocalPreview:
      session.localOnly &&
      !session.canCommitToFirebase &&
      !session.canApproveTargets &&
      !session.canCreateAssignments &&
      !session.canMutateWorkspace,
    safetyLines: [
      "TextInput values update local reducer state only.",
      "No Firebase write is available.",
      "No owner approval action is available.",
      "No assignment draft is created.",
      "No workspace slot is mutated.",
      "No publish action is available.",
    ],
  };
}
