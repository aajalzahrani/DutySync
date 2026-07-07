export type SchedulingNextDecision =
  | "pause_for_codex_review"
  | "wire_hidden_route"
  | "start_firebase_read_only"
  | "start_guarded_writes"
  | "start_scheduler_preview";

export interface SchedulingDecisionOption {
  decision: SchedulingNextDecision;
  recommendedNow: boolean;
  risk: "low" | "medium" | "high";
  why: string;
  requiredBeforeStart: string[];
}

export const SCHEDULING_NEXT_DECISION_MATRIX: readonly SchedulingDecisionOption[] = [
  {
    decision: "pause_for_codex_review",
    recommendedNow: true,
    risk: "low",
    why: "The codebase has accumulated enough hidden scheduling infrastructure to justify a second audit.",
    requiredBeforeStart: [
      "Commit all scheduling changes.",
      "Run npx tsc --noEmit.",
      "Provide Codex the review prompt.",
    ],
  },
  {
    decision: "wire_hidden_route",
    recommendedNow: false,
    risk: "medium",
    why: "This changes visibility/navigation, even if gated.",
    requiredBeforeStart: [
      "Codex PASS or PASS WITH MINOR FIXES.",
      "Owner approves hidden route location.",
      "Feature flag remains false by default.",
    ],
  },
  {
    decision: "start_firebase_read_only",
    recommendedNow: false,
    risk: "medium",
    why: "This introduces real data reads.",
    requiredBeforeStart: [
      "Owner approves Firebase read-only.",
      "Firestore read rules reviewed.",
      "No writes.",
    ],
  },
  {
    decision: "start_guarded_writes",
    recommendedNow: false,
    risk: "high",
    why: "This writes scheduling profiles.",
    requiredBeforeStart: [
      "Profile review workflow approved.",
      "Read-only mode validated.",
      "Write adapter guarded and audited.",
    ],
  },
  {
    decision: "start_scheduler_preview",
    recommendedNow: false,
    risk: "high",
    why: "This begins scheduling logic and should wait for profile quality.",
    requiredBeforeStart: [
      "Profiles reviewed.",
      "Settings approved.",
      "Analyzer built first.",
    ],
  },
];

export function getRecommendedSchedulingNextDecision(): SchedulingDecisionOption {
  return SCHEDULING_NEXT_DECISION_MATRIX.find((option) => option.recommendedNow) ?? SCHEDULING_NEXT_DECISION_MATRIX[0];
}
