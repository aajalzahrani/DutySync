export interface PublishOwnerConfirmationRequirement {
  id: string;
  label: string;
  requiredBeforeRealPublish: true;
  implemented: false;
  notes: readonly string[];
}

export interface PublishOwnerConfirmationRequirements {
  dryRunOnly: true;
  realConfirmationEnabled: false;
  confirmationDialogEnabled: false;
  approvalActionEnabled: false;
  requirements: readonly PublishOwnerConfirmationRequirement[];
}

export function buildPublishOwnerConfirmationRequirements(): PublishOwnerConfirmationRequirements {
  return {
    dryRunOnly: true,
    realConfirmationEnabled: false,
    confirmationDialogEnabled: false,
    approvalActionEnabled: false,
    requirements: [
      {
        id: "owner-explicit-confirmation",
        label: "Owner explicit confirmation",
        requiredBeforeRealPublish: true,
        implemented: false,
        notes: ["Must be designed before any real publish path is introduced."],
      },
      {
        id: "publish-diff-review",
        label: "Publish diff review",
        requiredBeforeRealPublish: true,
        implemented: false,
        notes: ["Owner must see exact before/after effects before real publish."],
      },
      {
        id: "rollback-plan",
        label: "Rollback plan",
        requiredBeforeRealPublish: true,
        implemented: false,
        notes: ["Rollback must be designed before workspace mutation."],
      },
      {
        id: "audit-trail",
        label: "Audit trail",
        requiredBeforeRealPublish: true,
        implemented: false,
        notes: ["Audit logging must be reviewed before any real publish."],
      },
      {
        id: "permission-boundary",
        label: "Permission boundary",
        requiredBeforeRealPublish: true,
        implemented: false,
        notes: ["Owner-only publish gate must be separately reviewed."],
      },
    ],
  };
}
