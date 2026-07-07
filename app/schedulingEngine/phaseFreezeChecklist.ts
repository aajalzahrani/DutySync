export type SchedulingPhaseFreezeStatus =
  | "open"
  | "frozen"
  | "requires_owner_decision";

export interface SchedulingPhaseFreezeChecklist {
  phase: string;
  status: SchedulingPhaseFreezeStatus;
  freezeNowRecommended: boolean;
  reason: string;
  allowedNextActions: string[];
  blockedNextActions: string[];
}

export function getSchedulingPhaseFreezeChecklist(): SchedulingPhaseFreezeChecklist {
  return {
    phase: "pre_real_data_hidden_ui",
    status: "requires_owner_decision",
    freezeNowRecommended: true,
    reason: "Core foundation and hidden UI support are ready; next steps affect visibility or real data access.",
    allowedNextActions: [
      "Run Codex review again on app/schedulingEngine and hidden screen.",
      "Owner reviews UI direction.",
      "Decide hidden route location.",
      "Prepare read-only Firebase implementation plan.",
    ],
    blockedNextActions: [
      "Production feature flag enablement.",
      "Firebase writes.",
      "Auto scheduling.",
      "Current roster/sync/publish changes.",
      "Creating schedulingV1_employees.",
    ],
  };
}

export function shouldPauseBeforeNextSchedulingPhase(): boolean {
  return getSchedulingPhaseFreezeChecklist().freezeNowRecommended;
}
