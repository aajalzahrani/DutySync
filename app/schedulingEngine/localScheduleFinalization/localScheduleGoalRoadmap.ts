export interface LocalScheduleGoalRoadmapItem {
  id: string;
  title: string;
  status: "complete_local" | "next_after_review" | "blocked";
  notes: readonly string[];
}

export interface LocalScheduleGoalRoadmap {
  localOnly: true;
  dryRunOnly: true;
  currentGoalCompleteAfterReview: boolean;
  items: readonly LocalScheduleGoalRoadmapItem[];
}

export function buildLocalScheduleGoalRoadmap(): LocalScheduleGoalRoadmap {
  return {
    localOnly: true,
    dryRunOnly: true,
    currentGoalCompleteAfterReview: true,
    items: [
      {
        id: "goal-1-local-board",
        title: "Local board ready for review",
        status: "complete_local",
        notes: ["Completed by Phase 325-372 after Codex review."],
      },
      {
        id: "goal-2-controlled-save",
        title: "First controlled draft save",
        status: "next_after_review",
        notes: ["Requires separate Codex PASS before any Firebase write path."],
      },
      {
        id: "goal-3-owner-review",
        title: "Owner review and version history",
        status: "blocked",
        notes: ["Blocked until controlled save is reviewed."],
      },
      {
        id: "goal-4-publish",
        title: "Publish execution",
        status: "blocked",
        notes: ["Blocked until rollback, audit, approval, and diff are reviewed."],
      },
    ],
  };
}
