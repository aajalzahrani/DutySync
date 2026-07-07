import { summarizeControlledDraftPersistenceDesign } from "../controlledDraftPersistenceDesign";
import { summarizeLocalConflictResolution } from "../localConflictResolution";
import { summarizeLocalDraftLifecycle } from "../localDraftLifecycle";
import { summarizeLocalDraftReviewPackage } from "../localDraftReviewPackage";
import { summarizeSaveRequestPreview } from "../saveRequestPreview";
import { buildLocalScheduleGoalOneCompletion } from "./localScheduleGoalOneCompletion";
import { buildLocalScheduleGoalRoadmap } from "./localScheduleGoalRoadmap";

export interface LocalScheduleFinalReviewSummary {
  localOnly: true;
  dryRunOnly: true;
  goalOneCompleteForLocalReview: boolean;
  readyForRealFirebaseWrite: false;
  readyForAssignments: false;
  readyForPublish: false;
  summaryLines: readonly string[];
  roadmapLines: readonly string[];
}

export function summarizeLocalScheduleFinalReview(): LocalScheduleFinalReviewSummary {
  const conflict = summarizeLocalConflictResolution();
  const lifecycle = summarizeLocalDraftLifecycle();
  const saveRequest = summarizeSaveRequestPreview();
  const reviewPackage = summarizeLocalDraftReviewPackage();
  const design = summarizeControlledDraftPersistenceDesign();
  const goal = buildLocalScheduleGoalOneCompletion();
  const roadmap = buildLocalScheduleGoalRoadmap();

  return {
    localOnly: true,
    dryRunOnly: true,
    goalOneCompleteForLocalReview: goal.goalCompleteForLocalReview,
    readyForRealFirebaseWrite: false,
    readyForAssignments: false,
    readyForPublish: false,
    summaryLines: [
      `Conflict issues: ${conflict.issueCount}`,
      `Lifecycle status: ${lifecycle.status}`,
      `Save request review ready: ${saveRequest.readyForSaveRequestReview ? "yes" : "no"}`,
      `Review package ready: ${reviewPackage.readyForLocalReview ? "yes" : "no"}`,
      `Persistence design ready: ${design.readyForDesignReview ? "yes" : "no"}`,
      `Goal 1 local review complete: ${goal.goalCompleteForLocalReview ? "yes" : "no"}`,
      "No real Firebase write, assignment, workspace mutation, or publish is enabled.",
    ],
    roadmapLines: roadmap.items.map((item) => `${item.title}: ${item.status}`),
  };
}
