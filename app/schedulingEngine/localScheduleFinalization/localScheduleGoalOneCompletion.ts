import { summarizeControlledDraftPersistenceDesign } from "../controlledDraftPersistenceDesign";
import { summarizeLocalDraftReviewPackage } from "../localDraftReviewPackage";
import { summarizePersistenceReadinessPreflight } from "../persistenceReadinessPreflight";

export interface LocalScheduleGoalOneCompletion {
  localOnly: true;
  dryRunOnly: true;
  goalName: "Local schedule board ready for review";
  goalCompleteForLocalReview: boolean;
  readyForRealFirebaseWrite: false;
  readyForAssignments: false;
  readyForPublish: false;
  completionLines: readonly string[];
}

export function buildLocalScheduleGoalOneCompletion(): LocalScheduleGoalOneCompletion {
  const review = summarizeLocalDraftReviewPackage();
  const preflight = summarizePersistenceReadinessPreflight();
  const design = summarizeControlledDraftPersistenceDesign();

  return {
    localOnly: true,
    dryRunOnly: true,
    goalName: "Local schedule board ready for review",
    goalCompleteForLocalReview:
      review.readyForLocalReview &&
      preflight.readyForCodexReview &&
      design.readyForDesignReview,
    readyForRealFirebaseWrite: false,
    readyForAssignments: false,
    readyForPublish: false,
    completionLines: [
      `Review package ready: ${review.readyForLocalReview ? "yes" : "no"}`,
      `Preflight review ready: ${preflight.readyForCodexReview ? "yes" : "no"}`,
      `Persistence design review ready: ${design.readyForDesignReview ? "yes" : "no"}`,
      "Local board, validation, suggestions, lifecycle, review package, and persistence design are present.",
      "Real Firebase writes remain disabled.",
      "Assignments and publish remain disabled.",
    ],
  };
}
