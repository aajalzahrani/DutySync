export interface SchedulingPreferenceScreenPlan {
  status: "model_ready_screen_not_wired";
  safeToRenderLocally: true;
  firebaseRequired: false;
  writesAllowed: false;
  recommendedPlacement: string;
  rowsToShow: readonly string[];
  nextSteps: readonly string[];
}

export const SCHEDULING_PREFERENCE_SCREEN_PLAN: SchedulingPreferenceScreenPlan = {
  status: "model_ready_screen_not_wired",
  safeToRenderLocally: true,
  firebaseRequired: false,
  writesAllowed: false,
  recommendedPlacement: "SchedulingProfileReviewPreviewScreen local preview section",
  rowsToShow: [
    "Employee ID",
    "Religion group",
    "Preferred shifts",
    "Avoided shifts",
    "Max consecutive shifts",
    "Min rest days after block",
    "Weekend limit",
    "Needs owner review",
  ],
  nextSteps: [
    "Add a local-only preference summary section to the Scheduling Engine screen.",
    "Keep Firebase disconnected.",
    "Do not add editing yet.",
    "Do not generate schedules yet.",
  ],
} as const;
