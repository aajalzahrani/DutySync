export type PublishSafetyPhase = "contract_only_dry_run";

export interface PublishSafetyContract {
  phase: PublishSafetyPhase;
  contractOnly: true;
  dryRunOnly: true;
  realPublishEnabled: false;
  workspaceMutationEnabled: false;
  firebaseWriteEnabled: false;
  assignmentCreationEnabled: false;
  approvalActionEnabled: false;
  autoSchedulingEnabled: false;
  existingPublishBehaviorTouched: false;
  existingSyncBehaviorTouched: false;
  requiredFutureGates: readonly string[];
  blockedPaths: readonly string[];
}

export function buildPublishSafetyContract(): PublishSafetyContract {
  return {
    phase: "contract_only_dry_run",
    contractOnly: true,
    dryRunOnly: true,
    realPublishEnabled: false,
    workspaceMutationEnabled: false,
    firebaseWriteEnabled: false,
    assignmentCreationEnabled: false,
    approvalActionEnabled: false,
    autoSchedulingEnabled: false,
    existingPublishBehaviorTouched: false,
    existingSyncBehaviorTouched: false,
    requiredFutureGates: [
      "Owner explicit confirmation must be designed in a separate phase.",
      "Workspace mutation payload must be reviewed in a separate phase.",
      "Firebase writes must be reviewed in a separate phase.",
      "Rollback strategy must be reviewed before real publish.",
      "Audit logging must be reviewed before real publish.",
      "Manual assignment drafts must be reviewed before real publish.",
    ],
    blockedPaths: [
      "No real schedule publish.",
      "No workspace slot mutation.",
      "No Firebase write.",
      "No assignment draft.",
      "No employee assignment.",
      "No owner approval action.",
      "No auto scheduling.",
      "No optimizer.",
      "No current sync or publish behavior changes.",
    ],
  };
}
