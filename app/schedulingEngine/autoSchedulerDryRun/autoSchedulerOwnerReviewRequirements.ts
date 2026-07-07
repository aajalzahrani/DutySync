export interface AutoSchedulerOwnerReviewRequirement {
  id: string;
  label: string;
  requiredBeforeExecution: true;
  implemented: false;
  notes: readonly string[];
}

export interface AutoSchedulerOwnerReviewRequirements {
  dryRunOnly: true;
  ownerReviewEnabled: false;
  ownerApprovalActionEnabled: false;
  executionApprovalEnabled: false;
  requirements: readonly AutoSchedulerOwnerReviewRequirement[];
}

export function buildAutoSchedulerOwnerReviewRequirements(): AutoSchedulerOwnerReviewRequirements {
  return {
    dryRunOnly: true,
    ownerReviewEnabled: false,
    ownerApprovalActionEnabled: false,
    executionApprovalEnabled: false,
    requirements: [
      {
        id: "input-review",
        label: "Owner input review",
        requiredBeforeExecution: true,
        implemented: false,
        notes: ["Owner must review inputs before any future scheduler execution."],
      },
      {
        id: "score-explainability",
        label: "Score explainability",
        requiredBeforeExecution: true,
        implemented: false,
        notes: ["Owner must see why candidates are ranked before execution."],
      },
      {
        id: "manual-override",
        label: "Manual override",
        requiredBeforeExecution: true,
        implemented: false,
        notes: ["Owner must be able to override future scheduler suggestions."],
      },
      {
        id: "dry-run-diff",
        label: "Dry-run diff review",
        requiredBeforeExecution: true,
        implemented: false,
        notes: ["Owner must see draft impact before any persistence or publish."],
      },
      {
        id: "rollback-safety",
        label: "Rollback safety",
        requiredBeforeExecution: true,
        implemented: false,
        notes: ["Rollback plan must exist before scheduler execution can affect workspace."],
      },
    ],
  };
}
