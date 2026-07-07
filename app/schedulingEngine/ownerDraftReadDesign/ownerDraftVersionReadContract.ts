export interface OwnerDraftVersionReadContract {
  designOnly: true;
  versionReadRequiredBeforeApproval: true;
  versionReadEnabled: false;
  approvalEnabled: false;
  publishEnabled: false;
  versionLines: readonly string[];
}

export function buildOwnerDraftVersionReadContract(): OwnerDraftVersionReadContract {
  return {
    designOnly: true,
    versionReadRequiredBeforeApproval: true,
    versionReadEnabled: false,
    approvalEnabled: false,
    publishEnabled: false,
    versionLines: [
      "Owner review should show version history before approval.",
      "Version read remains disabled.",
      "Approval remains disabled.",
      "Publish remains disabled.",
    ],
  };
}
