import type { SchedulingOwnerPublishApprovalContract } from "./schedulingOwnerPublishApprovalContract";

export interface SchedulingPublishApprovalUiContract {
  ownerOnly: true;
  dryRunOnly: boolean;
  primaryButtonLabel: string;
  warningText: string;
  canExecuteLivePublish: false;
  summary: SchedulingOwnerPublishApprovalContract["summary"];
  blockers: readonly string[];
}

export function buildSchedulingPublishApprovalUiContract(input: SchedulingOwnerPublishApprovalContract): SchedulingPublishApprovalUiContract {
  return {
    ownerOnly: true,
    dryRunOnly: true,
    primaryButtonLabel: input.canApprovePublish ? "Run publish dry-run" : "Publish locked",
    warningText: "Publish is not live-enabled. Dry-run only until Firebase publish paths are confirmed.",
    canExecuteLivePublish: false,
    summary: input.summary,
    blockers: input.blockers,
  };
}
