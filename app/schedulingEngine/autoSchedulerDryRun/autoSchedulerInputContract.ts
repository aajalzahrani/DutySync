export type AutoSchedulerDryRunPhase = "contract_only_dry_run";

export type AutoSchedulerPreviewShiftName = "Day" | "Night" | "Admin";

export interface AutoSchedulerInputContract {
  phase: AutoSchedulerDryRunPhase;
  contractOnly: true;
  dryRunOnly: true;
  realAutoSchedulingEnabled: false;
  scheduleGenerationEnabled: false;
  assignmentDraftCreationEnabled: false;
  employeeSelectionEnabled: false;
  firebaseWriteEnabled: false;
  workspaceMutationEnabled: false;
  publishEnabled: false;
  requiredInputLines: readonly string[];
  blockedPathLines: readonly string[];
}

export function buildAutoSchedulerInputContract(): AutoSchedulerInputContract {
  return {
    phase: "contract_only_dry_run",
    contractOnly: true,
    dryRunOnly: true,
    realAutoSchedulingEnabled: false,
    scheduleGenerationEnabled: false,
    assignmentDraftCreationEnabled: false,
    employeeSelectionEnabled: false,
    firebaseWriteEnabled: false,
    workspaceMutationEnabled: false,
    publishEnabled: false,
    requiredInputLines: [
      "Coverage targets must exist before real scheduling.",
      "Employee availability must be reviewed before real scheduling.",
      "Eligibility rules must be reviewed before real scheduling.",
      "Fairness and workload rules must be approved before real scheduling.",
      "Ramadan-sensitive rules must be reviewed before real scheduling.",
      "Publish and rollback safety must be approved before real scheduling.",
    ],
    blockedPathLines: [
      "No real auto scheduling.",
      "No generated schedule.",
      "No assignment draft.",
      "No employee selection.",
      "No workspace mutation.",
      "No Firebase write.",
      "No publish path.",
    ],
  };
}
