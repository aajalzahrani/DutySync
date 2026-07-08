import { buildSchedulingDraftReviewScreenContract, type SchedulingDraftReviewScreenContract, type SchedulingDraftReviewScreenContractInput } from "./schedulingDraftReviewScreenContract";

export interface SchedulingDraftReviewViewModel extends SchedulingDraftReviewScreenContract {
  publishStatusLabel: "Publish locked";
  dryRunOnly: true;
}

export function buildSchedulingDraftReviewViewModel(input: SchedulingDraftReviewScreenContractInput): SchedulingDraftReviewViewModel {
  return {
    ...buildSchedulingDraftReviewScreenContract(input),
    publishStatusLabel: "Publish locked",
    dryRunOnly: true,
  };
}
