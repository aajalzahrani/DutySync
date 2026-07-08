import type { SchedulingOwnerPublishApprovalContract } from "./schedulingOwnerPublishApprovalContract";

export interface SchedulingPublishApprovalUiContract {
  ownerOnly: true;
  dryRunOnly: boolean;
  primaryButtonLabel: string;
  warningText: string;
  canExecuteLivePublish: boolean;
  summary: SchedulingOwnerPublishApprovalContract["summary"];
  blockers: readonly string[];
}

export function buildSchedulingPublishApprovalUiContract(input: SchedulingOwnerPublishApprovalContract): SchedulingPublishApprovalUiContract {
  return {
    ownerOnly: true,
    dryRunOnly: !input.canApprovePublish,
    primaryButtonLabel: input.canApprovePublish ? "Issue Schedule" : "Publish locked",
    warningText: input.canApprovePublish
      ? "This will issue the schedule through the approved versioned publish path."
      : "Publish remains locked until all owner approvals and safety gates pass.",
    canExecuteLivePublish: input.canApprovePublish,
    summary: input.summary,
    blockers: input.blockers,
  };
}
